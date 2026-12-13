/* =====================================================================
   Kashier Financial Ops — the Drive archive (Owner/Admin portal only)
   Every merchant statement and flag the team saves goes to the database
   first (database/004, 005). This copies them to Google Drive, then removes
   what is settled from the database (the owner's rule: nothing settled
   stays there):
   · a folder per year: "Kashier FinOps · Archive 2026"
   · a spreadsheet per bank + channel for the year: "BM POS 2026",
     "BM Online 2026", "NBE Online 2026"; NBE POS one per month
     ("NBE POS 2026-12") — every row, in statement-date order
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

  /* ---------- where things are: one registry row in the database (shared · portal · archive) ----------
     v2 (owner's choice, 2026-12-11): one spreadsheet per bank + channel for the year —
     "BM POS 2026", "BM Online 2026", "NBE Online 2026" — and NBE POS one per month
     ("NBE POS 2026-12"), because a year of NBE POS is far over Google's 20M cells. */
  async function registry() {
    var r = await KDB.select('shared', { select: 'value', tool: 'eq.portal', key: 'eq.archive' });
    var v = (r[0] && r[0].value) || {}; v.years = v.years || {}; v.files = v.files || {}; return v;
  }
  function saveRegistry(v) { return KDB.upsert('shared', [{ tool: 'portal', key: 'archive', value: v }], 'tool,key'); }
  /** which file a statement date goes to */
  function fileTitle(tool, channel, sdate) {
    var tab = TAB[tool + '|' + channel];
    return tab + ' ' + (tool === 'nbe-online' && channel === 'pos' ? sdate.slice(0, 7) : sdate.slice(0, 4));
  }

  async function folderFor(tok, reg, year) {
    var y = reg.years[year] = reg.years[year] || {};
    if (y.folder) return y.folder;
    var f = await gfetch(tok, 'POST', 'https://www.googleapis.com/drive/v3/files?fields=id', { name: 'Kashier FinOps · Archive ' + year, mimeType: 'application/vnd.google-apps.folder' });
    y.folder = f.id; await saveRegistry(reg); return f.id;
  }
  /* cols: the grid width. Google counts every cell of the grid (26 columns by default) toward
     the 20M-cell limit, so each tab is made exactly as wide as its rows. */
  async function newSheet(tok, folder, title, tabs, cols) {
    var f = await gfetch(tok, 'POST', 'https://www.googleapis.com/drive/v3/files?fields=id', { name: title, mimeType: 'application/vnd.google-apps.spreadsheet', parents: [folder] });
    var m = await S(tok, 'GET', encodeURIComponent(f.id) + '?fields=sheets.properties(sheetId,title)');
    var first = m.sheets[0].properties.sheetId;
    /* names only: no formatting of any kind (owner's rule — rows exactly as uploaded) */
    var grid = { columnCount: cols };
    var req = [{ updateSheetProperties: { properties: { sheetId: first, title: tabs[0], gridProperties: grid }, fields: 'title,gridProperties.columnCount' } }]
      .concat(tabs.slice(1).map(function (t) { return { addSheet: { properties: { title: t, gridProperties: grid } } }; }));
    await S(tok, 'POST', encodeURIComponent(f.id) + ':batchUpdate', { requests: req });
    return f.id;
  }
  async function msSheet(tok, reg, title, tab, cols) {
    if (reg.files[title]) return reg.files[title];
    var id = await newSheet(tok, await folderFor(tok, reg, /(\d{4})(-\d{2})?$/.exec(title)[1]), title, [tab], cols);
    reg.files[title] = id; await saveRegistry(reg); return id;
  }
  async function flagsSheet(tok, reg, year) {
    var y = reg.years[year] = reg.years[year] || {};
    if (y.flags) return y.flags;
    var id = await newSheet(tok, await folderFor(tok, reg, year), 'Flags ' + year, TABS, FLAG_HEAD.length);
    y.flags = id; await saveRegistry(reg); return id;
  }
  async function tabIds(tok, id) {
    var m = await S(tok, 'GET', encodeURIComponent(id) + '?fields=sheets.properties(sheetId,title,gridProperties.columnCount)'), o = {}, cols = {};
    (m.sheets || []).forEach(function (s) { o[s.properties.title] = s.properties.sheetId; cols[s.properties.title] = (s.properties.gridProperties || {}).columnCount || 26; });
    Object.defineProperty(o, 'cols', { value: cols });                // grid width per tab (not a tab name)
    return o;
  }
  var vals = async function (tok, id, a1, render) {
    var r = await S(tok, 'GET', encodeURIComponent(id) + '/values/' + encodeURIComponent(a1) + '?valueRenderOption=' + (render || 'UNFORMATTED_VALUE'));
    return r.values || [];
  };
  var append = function (tok, id, tab, values) {
    return S(tok, 'POST', encodeURIComponent(id) + '/values/' + encodeURIComponent(qt(tab) + '!A1') + ':append?valueInputOption=RAW&insertDataOption=INSERT_ROWS', { values: values });
  };

  /* ---------- statements → their bank + channel sheet, in date order ----------
     The day index (shared · <tool> · archive-days) says which rows each date holds,
     so a late statement (say 5 Feb) is inserted in its place without reading or
     sorting the whole tab (BM POS reaches ~1.6M rows a year). */
  async function archiveStatement(tok, reg, head) {
    var st = await KVault.loadStatement(head.tool, head.channel, head.sdate);
    if (!st || !st.rows) return { skipped: true };
    var bm = head.tool === 'rrn-check', tab = TAB[head.tool + '|' + head.channel], sd = head.sdate;
    var W = bm ? 11 : st.rows[0].length + 1;                       // BM: every column but "Source file" (keeps BM POS under the cell limit)
    var id = await msSheet(tok, reg, fileTitle(head.tool, head.channel, sd), tab, W), tabs = await tabIds(tok, id), sid = tabs[tab];
    if (tabs.cols[tab] < W) await S(tok, 'POST', encodeURIComponent(id) + ':batchUpdate', { requests: [{ appendDimension: { sheetId: sid, dimension: 'COLUMNS', length: W - tabs.cols[tab] } }] });
    var hdr = bm ? st.rows[0].slice(0, 11) : ['Statement date'].concat(st.rows[0]);
    var data = st.rows.slice(1).map(function (r) { return bm ? r.slice(0, 11) : [sd].concat(r); });
    var idx = await days(head.tool), chd = idx[head.channel] = idx[head.channel] || {};
    /* an old copy left behind when the line dropped after its new copy was written: take it out first */
    var dups = (idx['~dup'] || []).filter(function (x) { return x.id === id && x.channel === head.channel; });
    for (var q = 0; q < dups.length; q++) {
      var x = dups[q], probe = await vals(tok, id, qt(tab) + '!A' + x.from + ':A' + x.to, 'FORMATTED_VALUE');
      if (probe.length !== x.n || probe.some(function (r) { return String(r[0]) !== x.sdate; })) throw new Error(tab + ': rows ' + x.from + '–' + x.to + ' are not the old copy of ' + x.sdate + ' any more. Nothing was changed.');
      await S(tok, 'POST', encodeURIComponent(id) + ':batchUpdate', { requests: [{ deleteDimension: { range: { sheetId: sid, dimension: 'ROWS', startIndex: x.from - 1, endIndex: x.to } } }] });
      Object.keys(chd).forEach(function (d) { if (chd[d].id === id && chd[d].from > x.to) { chd[d].from -= x.n; chd[d].to -= x.n; } });
      idx['~dup'].splice(idx['~dup'].indexOf(x), 1); await saveDays(head.tool);
    }
    var mine = Object.keys(chd).filter(function (d) { return chd[d].id === id; });
    var lastRow = mine.reduce(function (m, d) { return Math.max(m, chd[d].to); }, 1);
    /* the sheet must look the way the index says, or nothing is touched */
    var edge = await vals(tok, id, qt(tab) + '!A' + lastRow + ':A' + (lastRow + 1), 'FORMATTED_VALUE');
    if (lastRow === 1 && !edge.length) await S(tok, 'PUT', encodeURIComponent(id) + '/values/' + encodeURIComponent(qt(tab) + '!A1') + '?valueInputOption=RAW', { values: [hdr] });
    else if (edge.length !== 1 || (lastRow > 1 ? !chd[String(edge[0][0])] : String(edge[0][0]) !== 'Statement date'))
      throw new Error(tab + ': the sheet does not end at row ' + lastRow + ' as the index says (was it edited by hand?). Nothing was changed.');
    var shift = function (from, by) { mine.forEach(function (d) { if (chd[d] && chd[d].from >= from) { chd[d].from += by; chd[d].to += by; } }); };
    var old = chd[sd] && chd[sd].id === id ? chd[sd] : null;
    if (old) {
      /* NBE: a day loaded again replaces it. BM: files can hold part of a day — keep both, each transaction once */
      if (bm) {
        var prev = await vals(tok, id, qt(tab) + '!A' + old.from + ':K' + old.to);
        var key = function (r) { var a = r.slice(0, 11).map(function (c) { return c == null ? '' : String(c); }); while (a.length < 11) a.push(''); return JSON.stringify(a); };
        var seen = new Set(prev.map(key)), add = data.filter(function (r) { var k = key(r); if (seen.has(k)) return false; seen.add(k); return true; });
        if (!add.length) { await done(head, st, id); return { tab: tab, sdate: sd, rows: 0, sheet: id, same: true }; }
        data = prev.concat(add);
      }
    }
    /* where it goes: in place of the old copy (the new rows go in first, the old ones come out
       only once they are written, so a failure never loses a row), else before the first later
       date in this file, else at the end */
    var next = old ? sd : mine.filter(function (d) { return d > sd; }).sort()[0], at = old ? old.from : next ? chd[next].from : lastRow + 1, n = data.length;
    if (next) {
      await S(tok, 'POST', encodeURIComponent(id) + ':batchUpdate', { requests: [{ insertDimension: { range: { sheetId: sid, dimension: 'ROWS', startIndex: at - 1, endIndex: at - 1 + n }, inheritFromBefore: at > 2 } }] });
      shift(at, n);
      try {
        for (var j = 0; j < n; j += 20000) await S(tok, 'PUT', encodeURIComponent(id) + '/values/' + encodeURIComponent(qt(tab) + '!A' + (at + j)) + '?valueInputOption=RAW', { values: data.slice(j, j + 20000) });
      } catch (e) {                                                  // take the half-written block out again; the index never knew it
        try { await S(tok, 'POST', encodeURIComponent(id) + ':batchUpdate', { requests: [{ deleteDimension: { range: { sheetId: sid, dimension: 'ROWS', startIndex: at - 1, endIndex: at - 1 + n } } }] }); shift(at + n, -n); }
        catch (e2) { await saveDays(head.tool); }
        throw e;
      }
      if (old) {
        try { await S(tok, 'POST', encodeURIComponent(id) + ':batchUpdate', { requests: [{ deleteDimension: { range: { sheetId: sid, dimension: 'ROWS', startIndex: old.from - 1, endIndex: old.to } } }] }); }
        catch (e) {                                                  // the new copy is in; note the old one so the next run takes it out
          (idx['~dup'] = idx['~dup'] || []).push({ id: id, channel: head.channel, sdate: sd, from: old.from, to: old.to, n: old.n });
          chd[sd] = { id: id, tab: tab, from: at, to: at + n - 1, n: n, net: bm ? null : st.net_cents };
          await saveDays(head.tool); throw e;
        }
        delete chd[sd]; shift(old.to + 1, -old.n);
      }
    } else {
      for (var k = 0; k < n; k += 20000) await append(tok, id, tab, data.slice(k, k + 20000));
    }
    chd[sd] = { id: id, tab: tab, from: at, to: at + n - 1, n: n, net: bm ? null : st.net_cents };
    await saveDays(head.tool);                                       // the index knows the rows as soon as they are in
    /* tie-out: the rows now in the sheet for this date, and their neighbours */
    var chk = await vals(tok, id, qt(tab) + '!A' + Math.max(1, at - 1) + ':A' + (at + n), 'FORMATTED_VALUE'), off = at > 1 ? 1 : 0;
    var got = chk.slice(off, off + n).filter(function (r) { return String(r[0]) === sd; }).length;
    var after = chk[off + n] ? String(chk[off + n][0]) : '';
    var before = off ? String(chk[0][0]) : '';
    if (got !== n || (after && after <= sd) || (before && before !== 'Statement date' && before >= sd)) {
      await saveDays(head.tool);
      throw new Error(tab + ' ' + sd + ': the sheet holds ' + got + ' of ' + n + ' rows in place. Nothing was deleted from the database.');
    }
    if (bm ? n < st.rows.length - 1 : n !== st.rows.length - 1) throw new Error(tab + ' ' + sd + ': ' + n + ' rows written, the database has ' + (st.rows.length - 1) + '. Nothing was deleted.');
    await saveDays(head.tool);
    await done(head, st, id);
    return { tab: tab, sdate: sd, rows: n, sheet: id };
  }
  /* in the sheet → out of the database (only if nobody saved it again meanwhile) */
  async function done(head, st, id) {
    var q = { tool: 'eq.' + head.tool, channel: 'eq.' + head.channel, sdate: 'eq.' + head.sdate, sig: 'eq.' + st.sig };
    await KDB.update('statements', q, { archived_at: now(), archive_id: id });
    await KDB.remove('statements', Object.assign({ archived_at: 'not.is.null' }, q));
  }
  function saveDays(tool) { return KDB.upsert('shared', [{ tool: tool, key: 'archive-days', value: DAYS[tool] }], 'tool,key'); }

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
    var q = await KDB.select('flags', { select: 'tool,channel,fkey,fdate,amount,merchant,row,status,result,note,first_seen,checked_at', archived_at: 'is.null', order: 'fdate.asc', limit: 1000 });   // the server's page size; run() asks again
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
      /* gone = not in the newest flags file (the bank paid it) or taken out by the owner: its row leaves the sheet */
      var gone = [];
      list.forEach(function (f) {
        if (f.result && f.result.gone) { if (at[f.fkey]) gone.push(at[f.fkey]); return; }
        var v = flagRow(f); if (at[f.fkey]) upd.push({ range: qt(tab) + '!A' + at[f.fkey], values: [v] }); else add.push(v);
      });
      if (upd.length) await S(tok, 'POST', encodeURIComponent(id) + '/values:batchUpdate', { valueInputOption: 'RAW', data: upd });
      if (add.length) await append(tok, id, tab, add);
      if (gone.length) {
        gone.sort(function (a, b) { return b - a; });                // bottom up, so each row number still holds
        await S(tok, 'POST', encodeURIComponent(id) + ':batchUpdate', { requests: gone.map(function (r) { return { deleteDimension: { range: { sheetId: tabs[tab], dimension: 'ROWS', startIndex: r - 1, endIndex: r } } }; }) });
      }
      await S(tok, 'POST', encodeURIComponent(id) + ':batchUpdate', { requests: [{ sortRange: { range: { sheetId: tabs[tab], startRowIndex: 1 }, sortSpecs: [{ dimensionIndex: 0, sortOrder: 'ASCENDING' }] } }] });
      /* marked as copied; settled or closed ones keep only their key in the database */
      var stamp = now();
      /* two batches: one upsert must send the same columns in every row */
      var isDone = function (f) { return f.status === 'found' || f.status === 'settled' || f.status === 'closed'; };
      var shut = list.filter(isDone), open = list.filter(function (f) { return !isDone(f); });
      for (var i = 0; i < shut.length; i += 500)
        await KDB.upsert('flags', shut.slice(i, i + 500).map(function (f) { out.closed++; return { tool: f.tool, channel: f.channel, fkey: f.fkey, archived_at: stamp, archive_id: id, status: 'closed', row: {}, result: {} }; }), 'tool,channel,fkey');
      for (var j = 0; j < open.length; j += 500)
        await KDB.upsert('flags', open.slice(j, j + 500).map(function (f) { return { tool: f.tool, channel: f.channel, fkey: f.fkey, archived_at: stamp, archive_id: id }; }), 'tool,channel,fkey');
      out.flags += list.length;
    }
    return out;
  }

  /* ---------- the run: called by the portal's daily / manual team-sheet copy ---------- */
  var busy = false;
  /* one archiver at a time across every open portal (each tab, each person):
     a lease in shared · portal · archive-lock, renewed while it runs */
  var LEASE = 5 * 60000, lease = '';
  var lockRow = async function () { var r = (await KDB.select('shared', { select: 'value', tool: 'eq.portal', key: 'eq.archive-lock' }))[0]; return (r && r.value) || {}; };
  var setLock = function (v) { return KDB.upsert('shared', [{ tool: 'portal', key: 'archive-lock', value: v }], 'tool,key'); };
  async function takeLock() {
    var cur = await lockRow();
    if (cur.until > Date.now()) return false;
    var me = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    await setLock({ me: me, by: (KDB.email && KDB.email()) || '', until: Date.now() + LEASE });
    await new Promise(function (z) { setTimeout(z, KArchive.lockWait); });   // let a portal that wrote at the same moment win or lose cleanly
    if ((await lockRow()).me !== me) return false;
    lease = me; return true;
  }
  async function keepLock() {
    if ((await lockRow()).me !== lease) { var e = new Error('Another portal took over the archive. Stopped here; it carries on.'); e.lost = true; throw e; }
    await setLock({ me: lease, by: (KDB.email && KDB.email()) || '', until: Date.now() + LEASE });
  }
  async function dropLock() { try { if (lease && (await lockRow()).me === lease) await setLock({ me: '', until: 0 }); } catch (e) {} lease = ''; }

  async function run(opt) {
    opt = opt || {};
    if (busy || !window.KVault || !KVault.on()) return null;
    var tok = opt.token; if (!tok) return null;
    if (opt.scope && String(opt.scope).split(' ').indexOf(DRIVE_SCOPE) < 0) throw new Error('Allow Google Drive (files made by the portal) to write the archive.');
    busy = true;
    var out = { statements: 0, rows: 0, flags: 0, closed: 0, errors: [] };
    try { if (!(await takeLock())) { busy = false; return null; } } catch (e) { busy = false; throw e; }
    try {
      var reg = await registry(); DAYS = {};
      var queue = await KDB.select('statements', { select: 'tool,channel,sdate,rows_n', order: 'sdate.asc', limit: 200 });
      for (var i = 0; i < queue.length; i++) {
        try { await keepLock(); var r = await archiveStatement(tok, reg, queue[i]); if (!r.skipped) { out.statements++; out.rows += r.rows; } }
        catch (e) { console.error('archive', queue[i], e); out.errors.push(queue[i].sdate + ' ' + (TAB[queue[i].tool + '|' + queue[i].channel] || '') + ': ' + e.message); if (e.status === 401 || e.status === 403 || e.lost) break; }
      }
      /* 1000 at a time (the server's page): each pass marks its flags copied, so the next one gets the rest */
      try { for (var p = 0, f; p < 50; p++) { await keepLock(); f = await archiveFlags(tok, reg); out.flags += f.flags; out.closed += f.closed; if (f.flags < 1000) break; } }
      catch (e) { console.error('archive flags', e); out.errors.push('Flags: ' + e.message); }
      out.folders = reg.years;
      return out;
    } finally { await dropLock(); busy = false; }
  }

  var KArchive = window.KArchive = { DRIVE_SCOPE: DRIVE_SCOPE, run: run, registry: registry, TABS: TABS, lockWait: 1500 };
})();
