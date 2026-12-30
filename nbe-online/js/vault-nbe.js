/* NBE Reconciliation ↔ team database (../vault.js) and the Drive archive.
   1. Kashier's NOT_MATCHED transactions (the "nbe.nm" list in this browser)
      are kept in the team database, one flag per channel + Kashier row ID:
      a new run adds only new ones, and a status set by anyone on the team
      (searching / matched / sent to Finance) reaches everyone.
   2. A saved statement that the Owner/Admin portal moved to the Drive archive
      can still be picked by date: it is read back from that month's sheet.
   Uses what the page exports on window.NBE (its script runs inside a closure). */
(function () {
  'use strict';
  var TOOL = 'nbe-online';
  var on = function () { return !!(window.KVault && KVault.on()); };
  var MAP = { open: 'open', matched: 'found', resolved: 'found', finance: 'settled', dropped: 'closed' };   // dropped = duplicate / PSP (js/drop-nbe.js)                       // this tool's words → the flags table's
  var BACK = { open: 'open', missing: 'open', found: 'matched', wrong_tx: 'matched', settled: 'finance' };
  var RES = ['matchedAt', 'matchedBy', 'ktx', 'kmid', 'financeAt', 'financeBy', 'dropWhy', 'dupOf', 'droppedAt', 'resolvedAt', 'resolvedBy'];
  /* 'found' is matched by Kashier's export, or marked resolved by a person (it says by whom) */
  var back = function (d) { return d.status === 'found' && d.result && d.result.resolvedBy ? 'resolved' : BACK[d.status] || 'open'; };
  var fkey = function (k) { return k.slice(k.indexOf('|') + 1).slice(0, 200); };
  var busy = {}, again = {};

  /** both ways for one channel: new or changed here → database; set by someone else → here */
  async function sync(ch) {
    if (!on()) return;
    if (busy[ch]) { again[ch] = true; return; }
    busy[ch] = true;
    try {
      var db = {}; (await KVault.listFlags(TOOL, ch)).forEach(function (f) { db[f.fkey] = f; });
      var reg = NBE.lsGet(NBE.NM, {}) || {}, add = [], chg = [], dirty = false, mine = {};
      Object.keys(reg).forEach(function (k) {
        var x = reg[k]; if (x.ch !== ch) return;
        var key = fkey(k), d = db[key], st = MAP[x.state] || 'open'; mine[key] = 1;
        if (d && d.status === 'closed') {                                                               // archived and closed: never sent again
          if (x.state === 'open' && d.result && d.result.dropWhy) { x.state = 'dropped'; RES.forEach(function (f) { if (d.result[f] !== undefined) x[f] = d.result[f]; }); dirty = true; }   // someone left it out
          if (x.synced !== st) { x.synced = st; dirty = true; } return;
        }
        if (d && d.status !== st && x.synced === st) {                                                     // someone else changed it
          x.state = back(d); RES.forEach(function (f) { if (d.result && d.result[f] !== undefined) x[f] = d.result[f]; });
          x.synced = d.status; dirty = true; return;
        }
        if (!d) add.push({ fkey: key, fdate: /^\d{4}-\d{2}-\d{2}$/.test(x.sd || '') ? x.sd : null, amount: typeof x.net === 'number' ? x.net : null, merchant: x.name || '',
          row: { id: x.id, sd: x.sd, mid: x.mid, raw: x.raw, name: x.name, card: x.card, td: x.td, appr: x.appr, amt: x.amt, net: x.net, found: x.found, by: x.by, twice: x.twice } });
        if (!d ? st !== 'open' : d.status !== st) { var res = {}; RES.forEach(function (f) { if (x[f] !== undefined) res[f] = x[f]; }); chg.push({ fkey: key, status: st, result: res }); }
        if (x.synced !== st) { x.synced = st; dirty = true; }
      });
      /* flags this browser has never seen (another person's run, or another computer) */
      Object.keys(db).forEach(function (key) {
        var d = db[key]; if (mine[key] || d.status === 'closed' || !d.row || !d.row.sd) return;
        var x = Object.assign({}, d.row, { ch: ch, state: back(d), synced: d.status });
        RES.forEach(function (f) { if (d.result && d.result[f] !== undefined) x[f] = d.result[f]; });
        reg[ch + '|' + key] = x; dirty = true;
      });
      if (add.length) await KVault.addFlags(TOOL, ch, add);
      if (chg.length) await KVault.setFlags(TOOL, ch, chg);
      if (dirty) { NBE.lsSet(NBE.NM, reg); if (window.NBDROP) NBDROP.clean(); if (window.NBE && NBE.refresh) NBE.refresh(); }
    } catch (e) { console.error('NBE flags', e); }
    finally { busy[ch] = false; if (again[ch]) { again[ch] = false; sync(ch); } }
  }

  /* ---------- statements the portal moved to the Drive archive ---------- */
  var DAYS = null;
  async function days(force) {
    if (!on()) return {};
    if (DAYS && !force) return DAYS;
    try { var r = await KDB.select('shared', { select: 'value', tool: 'eq.' + TOOL, key: 'eq.archive-days' }); DAYS = (r[0] && r[0].value) || {}; }
    catch (e) { DAYS = {}; }
    return DAYS;
  }
  /** rows of one archived date, header first, as they were saved (the archive's date column taken off) */
  async function loadArchived(ch, sd) {
    var a = ((await days()) [ch] || {})[sd];
    if (!a) throw new Error('No archived statement for ' + NBE.dd(sd) + '.');
    var tok = await NBE.googleToken(true);
    var q = function (r) { return 'ranges=' + encodeURIComponent("'" + a.tab.replace(/'/g, "''") + "'!" + r); };
    var res = await fetch('https://sheets.googleapis.com/v4/spreadsheets/' + encodeURIComponent(a.id) + '/values:batchGet?' + q('1:1') + '&' + q(a.from + ':' + a.to) + '&valueRenderOption=UNFORMATTED_VALUE', { headers: { Authorization: 'Bearer ' + tok } });
    if (res.status === 403 || res.status === 404) throw new Error('You cannot open the archive sheet for ' + NBE.dd(sd) + '. Ask the Owner to share the “Kashier FinOps · Archive ' + sd.slice(0, 4) + '” Drive folder with you.');
    if (!res.ok) throw new Error('Google Sheets did not answer (' + res.status + ').');
    var v = (await res.json()).valueRanges || [], head = ((v[0] && v[0].values) || [[]])[0], body = (v[1] && v[1].values) || [];
    /* tie-out: every row is this date, the count and the net are what was archived */
    if (body.some(function (r) { return String(r[0]) !== sd; }) || body.length !== a.n)
      throw new Error('The archive for ' + NBE.dd(sd) + ' moved since it was indexed (' + body.length + ' rows vs ' + a.n + '). Ask the Owner/Admin to press “Archive statements and flags to Drive”, then try again.');
    var rows = [head.slice(1)].concat(body.map(function (r) { return r.slice(1).map(function (c) { return c == null ? '' : typeof c === 'number' ? c : String(c); }); }));
    if (a.net !== null && a.net !== undefined) { var c = 0; for (var i = 1; i < rows.length; i++) c += NBE.cents(rows[i][11]); if (c !== Number(a.net)) throw new Error('The archive for ' + NBE.dd(sd) + ' does not tie out: net ' + (c / 100).toFixed(2) + ' vs ' + (Number(a.net) / 100).toFixed(2) + ' archived.'); }
    return { rows: rows, n: a.n, net: a.net, sheet: a.id };
  }

  window.NV = { sync: sync, days: days, loadArchived: loadArchived };
})();
