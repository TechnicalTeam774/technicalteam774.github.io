/* =====================================================================
   Kashier Financial Ops — the Drive archive (Owner/Admin portal only)
   Every merchant statement and flag the team saves goes to the database
   first (database/004, 005). This copies them to Google Drive, then removes
   what is settled from the database (the owner's rule: nothing settled
   stays there):
   · a folder per year: "Kashier FinOps · Archive 2026"
   · a spreadsheet per month: "MS Archive 2026-12", tabs NBE POS, NBE Online,
     BM POS, BM Online — every row, in statement-date order
   · a spreadsheet per year for flags: "Flags 2026", the same four tabs,
     one row per flag, its status kept up to date
   A statement is deleted from the database once its rows are in the sheet;
   a flag that is settled or closed keeps only its key (so a re-upload does
   not bring it back) once it is in the sheet. Open flags stay.
   ===================================================================== */
(function () {
  'use strict';
  var DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
  var TAB = { 'nbe-online|pos': 'NBE POS', 'nbe-online|online': 'NBE Online', 'rrn-check|pos': 'BM POS', 'rrn-check|online': 'BM Online' };
  var TABS = ['NBE POS', 'NBE Online', 'BM POS', 'BM Online'];
  var FLAG_HEAD = ['Flag date', 'Status', 'Key', 'Merchant', 'Amount', 'First seen', 'Last checked', 'Settled on', 'Matched on', 'Correct transaction ID', 'Note', 'Flag row'];
  var STATUS = { open: 'Open · no statement yet', missing: 'Owed · not in any statement', found: 'Settled', wrong_tx: 'Settled · wrong transaction ID', settled: 'Settled', closed: 'Closed' };
  var qt = function (t) { return "'" + String(t).replace(/'/g, "''") + "'"; };
  var now = function () { return new Date().toISOString(); };
  var cairo = function (t) { return t ? KFO.cairo(Date.parse(t)) : ''; };

  function gfetch(tok, method, url, body) {
    var h = { Authorization: 'Bearer ' + tok }; if (body !== undefined) h['Content-Type'] = 'application/json';
    return fetch(url, { method: method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) }).then(function (r) {
      if (r.ok) return r.status === 204 ? null : r.json();
      return r.text().then(function (t) { var m = t; try { m = JSON.parse(t).error.message || t; } catch (e) {} var e = new Error('Google (' + r.status + '): ' + m); e.status = r.status; throw e; });
    });
  }
  var S = function (tok, method, path, body) { return gfetch(tok, method, 'https://sheets.googleapis.com/v4/spreadsheets/' + path, body); };

  /* ---------- where things are: one registry row in the database (shared · portal · archive) ---------- */
  async function registry() {
    var r = await KDB.select('shared', { select: 'value', tool: 'eq.portal', key: 'eq.archive' });
    var v = (r[0] && r[0].value) || {}; v.years = v.years || {}; v.months = v.months || {}; return v;
  }
  function saveRegistry(v) { return KDB.upsert('shared', [{ tool: 'portal', key: 'archive', value: v }], 'tool,key'); }

  async function folderFor(tok, reg, year) {
    var y = reg.years[year] = reg.years[year] || {};
    if (y.folder) return y.folder;
    var f = await gfetch(tok, 'POST', 'https://www.googleapis.com/drive/v3/files?fields=id', { name: 'Kashier FinOps · Archive ' + year, mimeType: 'application/vnd.google-apps.folder' });
    y.folder = f.id; await saveRegistry(reg); return f.id;
  }
  async function newSheet(tok, folder, title) {
    var f = await gfetch(tok, 'POST', 'https://www.googleapis.com/drive/v3/files?fields=id', { name: title, mimeType: 'application/vnd.google-apps.spreadsheet', parents: [folder] });
    var m = await S(tok, 'GET', encodeURIComponent(f.id) + '?fields=sheets.properties(sheetId,title)');
    var first = m.sheets[0].properties.sheetId;
    var req = [{ updateSheetProperties: { properties: { sheetId: first, title: TABS[0], gridProperties: { frozenRowCount: 1 } }, fields: 'title,gridProperties.frozenRowCount' } }]
      .concat(TABS.slice(1).map(function (t) { return { addSheet: { properties: { title: t, gridProperties: { frozenRowCount: 1 } } } }; }));
    await S(tok, 'POST', encodeURIComponent(f.id) + ':batchUpdate', { requests: req });
    return f.id;
  }
  async function monthSheet(tok, reg, ym) {
    if (reg.months[ym]) return reg.months[ym];
    var id = await newSheet(tok, await folderFor(tok, reg, ym.slice(0, 4)), 'MS Archive ' + ym);
    reg.months[ym] = id; await saveRegistry(reg); return id;
  }
  async function flagsSheet(tok, reg, year) {
    var y = reg.years[year] = reg.years[year] || {};
    if (y.flags) return y.flags;
    var id = await newSheet(tok, await folderFor(tok, reg, year), 'Flags ' + year);
    y.flags = id; await saveRegistry(reg); return id;
  }
  async function tabIds(tok, id) {
    var m = await S(tok, 'GET', encodeURIComponent(id) + '?fields=sheets.properties(sheetId,title)'), o = {};
    (m.sheets || []).forEach(function (s) { o[s.properties.title] = s.properties.sheetId; });
    return o;
  }
  var colA = async function (tok, id, tab) {
    var r = await S(tok, 'GET', encodeURIComponent(id) + '/values/' + encodeURIComponent(qt(tab) + '!A:A') + '?valueRenderOption=FORMATTED_VALUE');
    return (r.values || []).map(function (x) { return String(x[0] == null ? '' : x[0]); });
  };
  var append = function (tok, id, tab, values) {
    return S(tok, 'POST', encodeURIComponent(id) + '/values/' + encodeURIComponent(qt(tab) + '!A1') + ':append?valueInputOption=RAW&insertDataOption=INSERT_ROWS', { values: values });
  };

  /* ---------- statements → the month's sheet ---------- */
  async function archiveStatement(tok, reg, head) {
    var st = await KVault.loadStatement(head.tool, head.channel, head.sdate);
    if (!st || !st.rows) return { skipped: true };
    var tab = TAB[head.tool + '|' + head.channel], ym = head.sdate.slice(0, 7);
    var id = await monthSheet(tok, reg, ym), tabs = await tabIds(tok, id);
    var bm = head.tool === 'rrn-check';
    /* NBE rows get the ISO statement date in front so the tab sorts; BM rows already start with it */
    var hdr = bm ? st.rows[0] : ['Statement date'].concat(st.rows[0]);
    var data = st.rows.slice(1).map(function (r) { return bm ? r : [head.sdate].concat(r); });
    var a = await colA(tok, id, tab);
    if (!a.length || !a[0]) await S(tok, 'PUT', encodeURIComponent(id) + '/values/' + encodeURIComponent(qt(tab) + '!A1') + '?valueInputOption=RAW', { values: [hdr] });
    /* the same date already in the sheet: NBE is a whole day (replace it), BM files can hold part of a day (keep both, once) */
    var at = []; for (var i = 1; i < a.length; i++) if (a[i] === head.sdate) at.push(i);
    if (at.length) {
      if (bm) {
        var lo = at[0] + 1, hi = at[at.length - 1] + 1;
        var old = await S(tok, 'GET', encodeURIComponent(id) + '/values/' + encodeURIComponent(qt(tab) + '!A' + lo + ':' + 'L' + hi) + '?valueRenderOption=UNFORMATTED_VALUE');
        /* the same transaction in two files counts once: compare every column but the file name */
        var key = function (r) { return JSON.stringify(r.slice(0, 11).map(String)); };
        var seen = new Set(data.map(key));
        (old.values || []).forEach(function (r) { if (String(r[0]) !== head.sdate) return; var k = key(r); if (!seen.has(k)) { seen.add(k); data.push(r); } });
      }
      var blocks = []; at.forEach(function (i) { var b = blocks[blocks.length - 1]; if (b && b[1] === i) b[1] = i + 1; else blocks.push([i, i + 1]); });
      blocks.reverse();
      await S(tok, 'POST', encodeURIComponent(id) + ':batchUpdate', { requests: blocks.map(function (b) { return { deleteDimension: { range: { sheetId: tabs[tab], dimension: 'ROWS', startIndex: b[0], endIndex: b[1] } } }; }) });
    }
    for (var j = 0; j < data.length; j += 20000) await append(tok, id, tab, data.slice(j, j + 20000));
    await S(tok, 'POST', encodeURIComponent(id) + ':batchUpdate', { requests: [{ sortRange: { range: { sheetId: tabs[tab], startRowIndex: 1 }, sortSpecs: [{ dimensionIndex: 0, sortOrder: 'ASCENDING' }] } }] });
    /* tie-out: the rows for this date in the sheet now */
    var after = await colA(tok, id, tab), n = after.filter(function (x) { return x === head.sdate; }).length;
    if (bm ? n < st.rows.length - 1 : n !== st.rows.length - 1) throw new Error(tab + ' ' + head.sdate + ': the sheet holds ' + n + ' rows, the database ' + (st.rows.length - 1) + '. Nothing was deleted.');
    /* where each date sits in this tab now, so the tools can still open an archived date (shared · <tool> · archive-days) */
    var idx = await days(head.tool), chd = idx[head.channel] = idx[head.channel] || {}, rng = {};
    for (var k = 1; k < after.length; k++) { var d = after[k]; if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) continue; var x = rng[d] || (rng[d] = { from: k + 1, to: k + 1 }); x.to = k + 1; }
    Object.keys(rng).forEach(function (d) { var old = chd[d] || {}; chd[d] = { id: id, tab: tab, from: rng[d].from, to: rng[d].to, n: rng[d].to - rng[d].from + 1, net: d === head.sdate ? (bm ? null : st.net_cents) : (old.net === undefined ? null : old.net) }; });
    await KDB.upsert('shared', [{ tool: head.tool, key: 'archive-days', value: idx }], 'tool,key');
    /* in the sheet → out of the database (only if nobody saved it again meanwhile) */
    var q = { tool: 'eq.' + head.tool, channel: 'eq.' + head.channel, sdate: 'eq.' + head.sdate, sig: 'eq.' + st.sig };
    await KDB.update('statements', q, { archived_at: now(), archive_id: id });
    await KDB.remove('statements', Object.assign({ archived_at: 'not.is.null' }, q));
    return { tab: tab, sdate: head.sdate, rows: n, sheet: id };
  }

  var DAYS = {};
  async function days(tool) {
    if (!DAYS[tool]) { var r = await KDB.select('shared', { select: 'value', tool: 'eq.' + tool, key: 'eq.archive-days' }); DAYS[tool] = (r[0] && r[0].value) || {}; }
    return DAYS[tool];
  }

  /* ---------- flags → the year's flags sheet ---------- */
  function flagRow(f) {
    var r = f.result || {};
    return [f.fdate || '', STATUS[f.status] || f.status, f.fkey, f.merchant || '', f.amount == null ? '' : Number(f.amount), cairo(f.first_seen), cairo(f.checked_at),
      r.sdate || r.matchedAt && cairo(new Date(r.matchedAt).toISOString()) || '', r.how || (r.ktx ? 'Kashier transaction ' + r.ktx : r.financeAt ? 'Sent to Finance' : ''), r.correct_tx || '', f.note || '', JSON.stringify(f.row || {})];
  }
  async function archiveFlags(tok, reg) {
    var q = await KDB.select('flags', { select: 'tool,channel,fkey,fdate,amount,merchant,row,status,result,note,first_seen,checked_at', archived_at: 'is.null', order: 'fdate.asc', limit: 5000 });
    var groups = {};
    q.forEach(function (f) { var y = String(f.fdate || f.first_seen || now()).slice(0, 4), k = y + '|' + TAB[f.tool + '|' + f.channel]; (groups[k] = groups[k] || []).push(f); });
    var out = { flags: 0, closed: 0 };
    for (var k in groups) {
      var year = k.split('|')[0], tab = k.split('|')[1], list = groups[k];
      var id = await flagsSheet(tok, reg, year), tabs = await tabIds(tok, id);
      var keys = await S(tok, 'GET', encodeURIComponent(id) + '/values/' + encodeURIComponent(qt(tab) + '!C:C'));
      var col = (keys.values || []).map(function (x) { return String(x[0] || ''); }), at = {};
      col.forEach(function (key, i) { if (i) at[key] = i + 1; });
      var upd = [], add = [];
      if (!col.length) upd.push({ range: qt(tab) + '!A1', values: [FLAG_HEAD] });
      list.forEach(function (f) { var v = flagRow(f); if (at[f.fkey]) upd.push({ range: qt(tab) + '!A' + at[f.fkey], values: [v] }); else add.push(v); });
      if (upd.length) await S(tok, 'POST', encodeURIComponent(id) + '/values:batchUpdate', { valueInputOption: 'RAW', data: upd });
      if (add.length) await append(tok, id, tab, add);
      await S(tok, 'POST', encodeURIComponent(id) + ':batchUpdate', { requests: [{ sortRange: { range: { sheetId: tabs[tab], startRowIndex: 1 }, sortSpecs: [{ dimensionIndex: 0, sortOrder: 'ASCENDING' }] } }] });
      /* marked as copied; settled or closed ones keep only their key in the database */
      var stamp = now();
      for (var i = 0; i < list.length; i += 500) {
        var part = list.slice(i, i + 500);
        await KDB.upsert('flags', part.map(function (f) {
          var done = f.status === 'found' || f.status === 'settled' || f.status === 'closed';
          var r = { tool: f.tool, channel: f.channel, fkey: f.fkey, archived_at: stamp, archive_id: id };
          if (done) { r.status = 'closed'; r.row = {}; r.result = {}; out.closed++; }
          return r;
        }), 'tool,channel,fkey');
      }
      out.flags += list.length;
    }
    return out;
  }

  /* ---------- the run: called by the portal's daily / manual team-sheet copy ---------- */
  var busy = false;
  async function run(opt) {
    opt = opt || {};
    if (busy || !window.KVault || !KVault.on()) return null;
    var tok = opt.token; if (!tok) return null;
    if (opt.scope && String(opt.scope).split(' ').indexOf(DRIVE_SCOPE) < 0) throw new Error('Allow Google Drive (files made by the portal) to write the archive.');
    busy = true;
    var out = { statements: 0, rows: 0, flags: 0, closed: 0, errors: [] };
    try {
      var reg = await registry(); DAYS = {};
      var queue = await KDB.select('statements', { select: 'tool,channel,sdate,rows_n', order: 'sdate.asc', limit: 200 });
      for (var i = 0; i < queue.length; i++) {
        try { var r = await archiveStatement(tok, reg, queue[i]); if (!r.skipped) { out.statements++; out.rows += r.rows; } }
        catch (e) { console.error('archive', queue[i], e); out.errors.push(queue[i].sdate + ' ' + (TAB[queue[i].tool + '|' + queue[i].channel] || '') + ': ' + e.message); if (e.status === 401 || e.status === 403) break; }
      }
      try { var f = await archiveFlags(tok, reg); out.flags = f.flags; out.closed = f.closed; }
      catch (e) { console.error('archive flags', e); out.errors.push('Flags: ' + e.message); }
      out.folders = reg.years;
      return out;
    } finally { busy = false; }
  }

  window.KArchive = { DRIVE_SCOPE: DRIVE_SCOPE, run: run, registry: registry, TABS: TABS };
})();
