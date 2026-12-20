/* Flags Check (was RRN Check) ↔ team database (../vault.js).
   1. Every Banque Misr statement added here is saved by statement date
      (POS → "BM POS", E-Commerce → "BM Online"); the Owner/Admin portal then
      copies it to the year's Drive archive and removes it from the database.
   2. Every flag ever uploaded is kept; a re-upload adds only the new ones,
      and each flag keeps its status (owed, settled, wrong transaction ID).
   Uses app.js's globals (DB, FL, RES, CORR, ch, mapCols, …). */
(function () {
  'use strict';
  var TOOL = 'rrn-check';
  var chan = function (c) { return c === 'ecom' ? 'online' : 'pos'; };
  var HDR = ['Statement date', 'Merchant Number', 'Merchant Name', 'Terminal ID', 'Batch', 'Transaction date', 'Card Number', 'Amount', 'Net Amount', 'Auth Code', 'RRN', 'Source file'];
  var SAVED = {};            /* channel → { fkey: saved flag } as last read or written */
  var busy = false;
  var on = function () { return !!(window.KVault && KVault.on()); };
  var say = function (id, t) { var e = $(id); if (e) e.textContent = t; };
  var cents = function (rows) { var c = 0; for (var i = 1; i < rows.length; i++) c += Math.round((Number(rows[i][8]) || 0) * 100); return c; };

  /* one statement file → rows by statement date (batch/statement date, else transaction date) */
  function byDate(rows, file) {
    var out = {}; if (!rows || !rows.length) return out;
    var M = mapCols(Object.keys(rows[0]), MS_SPEC);
    rows.forEach(function (r) {
      var mid = M.mid ? dig(r[M.mid]) : '', card = M.card ? dig(r[M.card]) : '', a = M.amt ? amt(r[M.amt]) : null;
      if (!mid || a == null) return;
      var td = M.date ? isoC(r[M.date]) : '', sd = (M.bdate ? isoC(r[M.bdate]) : '') || td;
      if (!sd) return;
      (out[sd] = out[sd] || []).push([sd, mid, M.name ? norm(r[M.name]) : '', M.term ? norm(r[M.term]) : '', M.batch ? norm(r[M.batch]) : '', td,
        card ? card.slice(0, 6) + '******' + card.slice(-4) : '', a, M.net ? (amt(r[M.net]) || 0) : 0,
        M.auth ? dig(r[M.auth]).padStart(6, '0') : '', M.rrn ? dig(r[M.rrn]) : '', file]);
    });
    return out;
  }
  async function statementsAdded(c, names) {
    if (!on()) return;
    var done = 0, days = 0, rows = 0, failed = [];
    for (var i = 0; i < names.length; i++) {
      say('addmsg', 'Saving to the team archive · ' + (i + 1) + ' of ' + names.length + ' …');
      try {
        var raw = await getRaw(c, names[i]); if (!raw) { failed.push(names[i] + ' (not kept in this browser)'); continue; }
        var g = byDate(raw, names[i]), ds = Object.keys(g).sort();
        for (var j = 0; j < ds.length; j++) {
          var r = await KVault.saveStatement({ tool: TOOL, channel: chan(c), sdate: ds[j], rows: [HDR].concat(g[ds[j]]), mode: 'merge', keyCols: 11, source: names[i], netCents: cents });
          days++; rows += g[ds[j]].length;
        }
        if (DB[c].files[names[i]]) DB[c].files[names[i]].vault = Date.now();
        done++;
      } catch (e) { console.error('archive', names[i], e); failed.push(names[i] + ' — ' + (e.message || e)); }
    }
    try { await save(); } catch (e) {}
    try { if (done && window.parent !== window && parent.Portal && parent.Portal.kick) parent.Portal.kick(); } catch (e) {}   // straight to the Drive sheet
    say('addmsg', done ? 'Saved ' + plain(done) + ' file' + (done === 1 ? '' : 's') + ' (' + plain(rows) + ' rows, ' + plain(days) + ' statement date' + (days === 1 ? '' : 's') + ') for the team archive.' + (failed.length ? ' ' + failed.length + ' not saved: ' + failed.slice(0, 3).join('; ') : '') : (failed.length ? 'Not saved for the archive: ' + failed.slice(0, 3).join('; ') : ''));
    paintVault();
  }
  /* statements loaded before this existed: send them once */
  async function backfill() {
    if (!on()) { alert('Open Flags Check from the portal (signed in) to save to the team archive.'); return; }
    var todo = Object.keys(DB[ch].files).filter(function (n) { return !DB[ch].files[n].vault; }).sort();
    if (!todo.length) { say('addmsg', 'Every ' + CH[ch].name + ' statement here is already saved for the archive.'); return; }
    if (!confirm('Save ' + todo.length + ' ' + CH[ch].name + ' statement file' + (todo.length === 1 ? '' : 's') + ' to the team archive?')) return;
    $('bVault').disabled = true;
    try { await statementsAdded(ch, todo); } finally { $('bVault').disabled = false; }
  }
  function paintVault() {
    var b = $('bVault'); if (!b) return;
    b.hidden = !on();
    var n = Object.keys(DB[ch].files).filter(function (k) { return !DB[ch].files[k].vault; }).length;
    b.textContent = n ? 'Save ' + plain(n) + ' to the team archive' : 'All saved to the team archive';
    b.disabled = !n;
  }

  /* ---------- flags ---------- */
  function keyOf(p, row) { return p.tx ? 'tx:' + p.tx : p.rrn ? 'rrn:' + p.rrn : 'fp:' + KVault.sig(JSON.stringify(row)); }
  /* the flag row as uploaded, dates as text, within the database's 8 KB per flag */
  function small(row) {
    var o = {}; Object.keys(row).forEach(function (k) { var v = row[k]; o[k] = v instanceof Date ? v.toISOString().slice(0, 10) : typeof v === 'string' ? v.slice(0, 500) : v; });
    while (JSON.stringify(o).length > 7000) { var ks = Object.keys(o); if (!ks.length) break; ks.sort(function (x, y) { return String(o[y]).length - String(o[x]).length; }); delete o[ks[0]]; }
    return o;
  }
  /* the same parsing as app.js's addFlags, for rows read back from the database */
  function build(name, rows) {
    var hdr = []; rows.forEach(function (r) { Object.keys(r).forEach(function (k) { if (hdr.indexOf(k) < 0) hdr.push(k); }); });
    var M = hdr.length ? mapCols(hdr, FL_SPEC) : {};
    return { name: name, hdr: hdr, rows: rows, saved: true, parsed: rows.map(function (r, i) {
      return { i: i, mid: M.mid ? dig(r[M.mid]) : '', store: M.store ? norm(r[M.store]) : '', mi: M.mi ? norm(r[M.mi]) : '', tx: M.tx ? norm(r[M.tx]) : '',
        date: M.date ? isoC(r[M.date]) : '', a: M.amt ? amt(r[M.amt]) : null, card: M.card ? norm(r[M.card]) : '', rrn: M.rrn ? dig(r[M.rrn]) : '', auth: M.auth ? norm(r[M.auth]) : '' };
    }) };
  }
  var PREV = { open: 'can\u2019t judge', missing: 'owed', found: 'settled', settled: 'settled', wrong_tx: 'wrong tx ID', closed: 'closed' };
  /* a flag saved before: the day it first came in, and what it was then */
  function seenOf(f) { return f ? { first: String(f.first_seen || '').slice(0, 10), prev: PREV[f.status] || f.status || '' } : null; }
  async function readSaved(c) {
    var list = await KVault.listFlags(TOOL, chan(c)), m = {};
    list.forEach(function (f) { m[f.fkey] = f; });
    SAVED[c] = m; return list;
  }
  /* the flags to check: every saved one that is not closed */
  function fromSaved(c) {
    var list = Object.keys(SAVED[c] || {}).map(function (k) { return SAVED[c][k]; }).filter(function (f) { return f.status !== 'closed' && f.row && Object.keys(f.row).length; });
    list.sort(function (a, b) { return String(a.fdate || '').localeCompare(String(b.fdate || '')) || a.fkey.localeCompare(b.fkey); });
    var F = build('Saved flags · ' + plain(list.length), list.map(function (f) { return f.row; }));
    F.keys = list.map(function (f) { return f.fkey; });
    F.parsed.forEach(function (p, i) { p.seen = seenOf(list[i]); });
    return F;
  }
  async function flagsAdded() {
    if (!on() || busy) return; busy = true;
    try {
      var msg = [];
      for (var c of ['pos', 'ecom']) {
        var F = FL[c]; if (!F || F.saved) continue;
        await readSaved(c);
        var list = F.parsed.map(function (p) { var row = small(F.rows[p.i]); return { fkey: keyOf(p, row), fdate: p.date || null, amount: p.a, merchant: p.store, row: row }; });
        /* every row of the sheet stays on screen: new ones say New, the rest say when they first came in */
        var before = SAVED[c] || {}, seenN = 0;
        F.keys = list.map(function (f) { return f.fkey; });
        F.parsed.forEach(function (p, i) { p.seen = seenOf(before[list[i].fkey]); if (p.seen) seenN++; });
        if (RESC[c] && RESC[c].F === F) RESC[c].rows.forEach(function (r) { r.seen = F.parsed[r.i].seen; });
        var n = await KVault.addFlags(TOOL, chan(c), list);
        /* the newest flags file is the full list: a saved flag that is not in it was paid by the bank → closed and off the sheet */
        var inFile = new Set(F.keys), today = new Date().toISOString().slice(0, 10);
        var paid = Object.keys(before).filter(function (k) { return !inFile.has(k) && before[k].status !== 'closed'; })
          .map(function (k) { return { fkey: k, status: 'closed', result: { gone: 'Not in the newest flags file (' + String(F.name || '').slice(0, 120) + ', ' + today + ')' } }; });
        var shut = paid.length ? await KVault.setFlags(TOOL, chan(c), paid) : 0;
        await readSaved(c);
        msg.push(CH[c].name + ': ' + plain(list.length) + ' rows · ' + plain(n) + ' new · ' + plain(seenN) + ' seen before' + (shut ? ' · ' + plain(shut) + ' no longer in the file, closed' : ''));
        await results(c);
      }
      if (msg.length) say('splitmsg', 'Saved for the team. ' + msg.join(' · ') + '. Every row of the file is checked and shown; flags missing from this file count as paid.');
      try { if (window.parent !== window && parent.Portal && parent.Portal.kick) parent.Portal.kick(); } catch (e) {}   // the Flags sheet follows
      paintTabs(); paintB(); chStrip(); if (RESC[ch] && RESC[ch].F === FL[ch]) draw();
    } catch (e) { console.error(e); say('splitmsg', 'The flags were not saved to the team database: ' + (e.message || e)); }
    finally { busy = false; }
  }
  /* opening the tool: bring the saved flags back */
  async function restore(c) {
    if (!on() || busy || FL[c]) { paintVault(); return; }
    busy = true;
    try {
      await readSaved(c);
      var F = fromSaved(c);
      if (F.rows.length && !FL[c]) { FL[c] = F; if (c === ch) { paintTabs(); paintB(); say('splitmsg', plain(F.rows.length) + ' saved flags brought back from the team database.'); if ((IX[c] || index(c)).count) run(); } }
    } catch (e) { console.error(e); }
    finally { busy = false; paintVault(); }
  }
  var ST = { ok: 'found', bad: 'missing', unk: 'open' };
  /* after a check: write each flag's new status; a wrong transaction ID or a closed flag stays as it is */
  async function results(c) {
    var F = FL[c], R = RESC[c]; if (!on() || !F || !F.keys || !SAVED[c] || !R || R.F !== F) return;
    var changes = [];
    R.rows.forEach(function (r) {
      var k = F.keys[r.i], old = SAVED[c][k]; if (!old || old.status === 'closed' || old.status === 'wrong_tx') return;
      var st = ST[r.st] || 'open', res = r.st === 'ok' ? { sdate: r.sdate, bdate: r.bdate, how: r.how.join(' + '), batch: r.batch, term: r.term, net: r.net, rrn: r.srrn, auth: r.sauth } : {};
      if (old.status !== st || JSON.stringify(old.result || {}) !== JSON.stringify(res)) { changes.push({ fkey: k, status: st, result: res }); old.status = st; old.result = res; }
    });
    try { var n = await KVault.setFlags(TOOL, chan(c), changes); if (n) say('splitmsg', plain(n) + ' flag' + (n === 1 ? '' : 's') + ' changed status and were saved for the team.'); }
    catch (e) { console.error(e); say('splitmsg', 'Statuses not saved to the team database: ' + (e.message || e)); }
  }
  /* the transactions file showed a flag points at the wrong transaction: keep it as wrong_tx */
  async function corrections(c) {
    var F = FL[c]; if (!on() || !F || !F.keys || !SAVED[c]) return;
    var changes = [];
    CORR.forEach(function (r, i) {
      if (r.st !== 'diff') return;
      var k = F.keys[i], old = SAVED[c][k]; if (!old || old.status === 'closed') return;
      var res = Object.assign({}, old.result || {}, { correct_tx: r.ctx, correct_mid: r.cmid, correct_store: r.cstore, correct_amount: r.ca, correct_date: r.cdate });
      if (old.status !== 'wrong_tx' || JSON.stringify(old.result || {}) !== JSON.stringify(res)) { changes.push({ fkey: k, status: 'wrong_tx', result: res }); old.status = 'wrong_tx'; old.result = res; }
    });
    try { var n = await KVault.setFlags(TOOL, chan(c), changes); if (n) say('splitmsg', plain(n) + ' flag' + (n === 1 ? '' : 's') + ' saved as "settled, wrong transaction ID".'); }
    catch (e) { console.error(e); }
  }

  var b = $('bVault'); if (b) b.addEventListener('click', backfill);
  window.RV = { on: on, statementsAdded: statementsAdded, backfill: backfill, flagsAdded: flagsAdded, restore: restore, results: results, corrections: corrections, byDate: byDate, saved: function () { return SAVED; } };
})();
