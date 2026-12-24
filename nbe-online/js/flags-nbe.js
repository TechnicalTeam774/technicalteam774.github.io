/* NBE Reconciliation · Flags
   Kashier's flags for NBE, checked against NBE's merchant statements.
   NBE statements carry no RRN, so a flag is settled only when one statement
   row has all four: the card number (first 6 + last 4), the authorization
   code, the amount (payment or refund) and the transaction date.
   Every flag is kept in the team database (flags table, tool nbe-online):
   a re-upload adds only new ones and each keeps its status. The statements
   come from the database, or from the Drive archive once they moved there.
   Uses what the page exports on window.NBE, ../vault.js and js/vault-nbe.js. */
(function () {
  'use strict';
  var TOOL = 'nbe-online';
  var esc2 = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var low = function (h) { return String(h == null ? '' : h).toLowerCase().trim(); };
  var SPEC = { tx: ['transaction id'], date: ['transaction date', 'date'], amt: ['amount'], card: ['card number', 'card no', 'card'], auth: ['authorization code', 'auth code', 'approval code', 'authorization', 'approval'],
    chan: ['channel'], merchant: ['store name', 'merchant name'], mid: ['merchant id'], type: ['transaction type', 'operation', 'type'] };
  var FL = { list: { online: null, pos: null }, busy: false, msg: '' };
  var on = function () { return !!(window.KVault && KVault.on()); };

  /* ---------- the four keys, the same way on both sides ---------- */
  var cardKey = function (v) { var d = String(v == null ? '' : v).replace(/\D/g, ''); return d.length >= 10 ? d.slice(0, 6) + '*' + d.slice(-4) : d; };
  var authKey = function (v) { var d = String(v == null ? '' : v).replace(/\D/g, '').replace(/^0+/, ''); return d; };
  var centsAbs = function (v) { return Math.abs(NBE.cents(v)); };
  var key4 = function (card, auth, c, date) { return cardKey(card) + '|' + authKey(auth) + '|' + c + '|' + date; };

  function headerAt(rows) {
    for (var r = 0; r < Math.min(rows.length, 30); r++) {
      var ks = (rows[r] || []).map(low), m = {};
      Object.keys(SPEC).forEach(function (f) {
        for (var i = 0; i < SPEC[f].length && m[f] === undefined; i++) { var j = ks.indexOf(SPEC[f][i]); if (j >= 0) m[f] = j; }
        if (m[f] === undefined) for (var k = 0; k < SPEC[f].length && m[f] === undefined; k++) { var x = ks.findIndex(function (h) { return h.indexOf(SPEC[f][k]) >= 0; }); if (x >= 0 && Object.keys(m).every(function (o) { return m[o] !== x; })) m[f] = x; }
      });
      if (m.card !== undefined && m.amt !== undefined && m.date !== undefined && m.auth !== undefined) return { hi: r, m: m };
    }
    return null;
  }

  var SLOT = null;
  /** a Kashier flags file → new flags in the database, split by channel */
  async function addFile(file) {
    if (!on()) { KFO.toast('Open NBE Reconciliation from the portal to keep flags for the team.', 'bad'); return; }
    var d = await NBE.readFile(file, SLOT), rows = (d.sheets[0] && d.sheets[0].rows) || [], h = headerAt(rows);
    if (!h) { KFO.toast(file.name + ': no Card number, Authorization code, Amount and Date columns found.', 'bad'); return; }
    var m = h.m, mdy = NBE.colIsMdy(rows, h.hi + 1, m.date), out = { online: [], pos: [] }, bad = 0, seen = {};
    for (var r = h.hi + 1; r < rows.length; r++) {
      var row = rows[r] || [], g = function (k) { return m[k] === undefined ? '' : row[m[k]]; };
      var date = NBE.pdate(g('date'), mdy), c = centsAbs(g('amt')), card = cardKey(g('card')), auth = authKey(g('auth'));
      if (!date || !c || !card || !auth) { if (row.some(function (x) { return x !== '' && x != null; })) bad++; continue; }
      var cv = low(g('chan')), ch = /pos|point of sale/.test(cv) ? 'pos' : /online|e-?commerce|ecom/.test(cv) ? 'online' : NBE.state.ch;
      var refund = /refund|reversal|void/i.test(String(g('type'))) || NBE.cents(g('amt')) < 0;
      var tx = String(g('tx') == null ? '' : g('tx')).trim(), fk = tx ? 'tx:' + tx : 'fp:' + key4(card, auth, c, date);
      if (seen[ch + fk]) continue; seen[ch + fk] = 1;
      out[ch].push({ fkey: fk.slice(0, 200), fdate: date, amount: (refund ? -c : c) / 100, merchant: String(g('merchant') || '').slice(0, 200),
        row: { tx: tx, date: date, card: card, auth: auth, cents: c, refund: refund, mid: String(g('mid') || ''), file: file.name.slice(0, 120) } });
    }
    var added = { online: 0, pos: 0 };
    for (var k in out) if (out[k].length) added[k] = await KVault.addFlags(TOOL, k, out[k]);
    FL.list = { online: null, pos: null };
    FL.msg = 'Read ' + KFO.num(out.online.length + out.pos.length) + ' flags (' + out.pos.length + ' POS, ' + out.online.length + ' Online) · ' + KFO.num(added.pos + added.online) + ' new' + (bad ? ' · ' + bad + ' rows without card, auth, amount or date were skipped' : '') + '.';
    KFO.log('Flags uploaded', NBE.CH[NBE.state.ch].name + ' · ' + file.name + ' · ' + (added.pos + added.online) + ' new');
    await check();
  }

  /* ---------- check: every open flag against the statements of its date and the days after ---------- */
  async function dates(ch) {
    var db = await KDB.select('statements', { select: 'sdate', tool: 'eq.' + TOOL, channel: 'eq.' + ch, limit: 1000 });
    var arc = ((await NV.days(true))[ch]) || {}, o = {};
    db.forEach(function (r) { o[r.sdate] = 'db'; }); Object.keys(arc).forEach(function (d) { if (!o[d]) o[d] = 'arc'; });
    return o;
  }
  var plus = function (iso, n) { var t = new Date(iso + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
  async function statementRows(ch, sd, where) {
    if (where === 'db') { var s = await KVault.loadStatement(TOOL, ch, sd); return s && s.rows; }
    return (await NV.loadArchived(ch, sd)).rows;
  }
  async function check() {
    if (FL.busy || !on()) return; FL.busy = true; paint();
    var ch = NBE.state.ch, changes = [];
    try {
      var flags = (await KVault.listFlags(TOOL, ch)).filter(function (f) { return /^(tx|fp):/.test(f.fkey) && f.row && f.row.card && ['open', 'missing'].indexOf(f.status) >= 0; });
      if (!flags.length) { FL.msg = FL.msg || 'No open flags for ' + NBE.CH[ch].name + '.'; return; }
      var have = await dates(ch), need = {};
      flags.forEach(function (f) { for (var i = 0; i <= 7; i++) { var d = plus(f.row.date, i); if (have[d]) need[d] = have[d]; } });
      /* one index of every statement row needed: the four keys → its statement date and net */
      var idx = new Map(), done = 0, ds = Object.keys(need).sort();
      for (var j = 0; j < ds.length; j++) {
        FL.msg = 'Reading ' + NBE.CH[ch].name + ' statements · ' + (j + 1) + ' of ' + ds.length + ' (' + NBE.dd(ds[j]) + ')…'; paint();
        var rows = await statementRows(ch, ds[j], need[ds[j]]), t = rows && NBE.msTable([{ name: 'MS', rows: rows }]);
        if (!t) continue;
        var m = t.m, mdy = NBE.colIsMdy(t.rows, t.hi + 1, m.tdate);
        for (var r = t.hi + 1; r < t.rows.length; r++) {
          var x = t.rows[r] || [], td = NBE.pdate(x[m.tdate], mdy); if (!td) continue;
          var k = key4(x[m.card], x[m.appr], centsAbs(x[m.amt]), td);
          var l = idx.get(k); if (!l) idx.set(k, l = []); l.push({ sd: ds[j], net: m.net === undefined ? null : NBE.cents(x[m.net]) });
        }
        done++;
      }
      var used = new Map();
      flags.forEach(function (f) {
        var k = key4(f.row.card, f.row.auth, f.row.cents, f.row.date), l = idx.get(k) || [], u = used.get(k) || 0, hit = l[u];
        if (hit) { used.set(k, u + 1); changes.push({ fkey: f.fkey, status: 'found', result: { sdate: hit.sd, how: 'card + auth + amount + date', net: hit.net } }); return; }
        /* not found: owed once the statements for the date and 3 days after are all in, else still open */
        var all = [0, 1, 2, 3].every(function (i) { return have[plus(f.row.date, i)]; }), st = all ? 'missing' : 'open';
        if (st !== f.status) changes.push({ fkey: f.fkey, status: st, result: {} });
      });
      if (changes.length) await KVault.setFlags(TOOL, ch, changes);
      var found = changes.filter(function (c) { return c.status === 'found'; }).length;
      FL.msg = 'Checked ' + KFO.num(flags.length) + ' open ' + NBE.CH[ch].name + ' flags against ' + done + ' statement date' + (done === 1 ? '' : 's') + ': ' + found + ' settled' + (changes.length - found ? ', ' + (changes.length - found) + ' changed status' : '') + '.';
      if (found) KFO.log('Flags checked', NBE.CH[ch].name + ' · ' + found + ' settled');
      try { if (window.parent !== window && parent.Portal && parent.Portal.kick) parent.Portal.kick(); } catch (e) {}
    } catch (e) { FL.msg = 'The check stopped: ' + (e.message || e); }
    finally { FL.busy = false; FL.list[ch] = null; paint(); }
  }

  /* ---------- the tab ---------- */
  var ST = { open: ['Open · statements not all in yet', 'info'], missing: ['Owed · not in any statement', 'bad'], found: ['Settled', 'ok'], settled: ['Settled', 'ok'], wrong_tx: ['Wrong transaction ID', 'warn'], closed: ['Closed (in the Flags sheet)', ''] };
  async function paint() {
    var box = document.getElementById('flOut'); if (!box) return;
    var ch = NBE.state.ch;
    if (FL.list[ch] === null && on() && !FL.busy) { FL.list[ch] = []; try { FL.list[ch] = (await KVault.listFlags(TOOL, ch)).filter(function (f) { return /^(tx|fp):/.test(f.fkey); }); } catch (e) { FL.list[ch] = []; } }
    var list = (FL.list[ch] || []).slice().sort(function (a, b) { return a.fdate < b.fdate ? 1 : -1; });
    var cnt = function (s) { return list.filter(function (f) { return s.indexOf(f.status) >= 0; }).length; };
    box.innerHTML = '<div class="k-card"><div class="k-card-b">' +
      '<label id="flDrop"><input type="file" id="flFile" accept=".xlsx,.xls,.csv" aria-label="Kashier flags file"></label><div class="k-row" style="gap:10px;flex-wrap:wrap;align-items:center;margin-top:12px">' +
      '<button class="k-btn" type="button" id="flCheck"' + (FL.busy ? ' disabled' : '') + '>Check ' + NBE.CH[ch].name + ' flags again</button><span class="k-spacer"></span><span class="k-sm k-faint">Settled only when card (first 6 + last 4), auth code, amount and date all match.</span></div>' +
      (FL.msg ? '<div class="k-note" style="margin-top:12px">' + esc2(FL.msg) + '</div>' : '') +
      (on() ? '' : '<div class="k-note warn" style="margin-top:12px">Open NBE Reconciliation from the portal to keep and check flags.</div>') + '</div></div>' +
      '<div class="k-stats" style="margin:14px 0">' + [['Open', cnt(['open'])], ['Owed by NBE', cnt(['missing'])], ['Settled', cnt(['found', 'settled'])], ['Closed', cnt(['closed'])]].map(function (x) { return '<div class="k-stat"><div class="k-k">' + x[0] + '</div><div class="k-v">' + KFO.num(x[1]) + '</div></div>'; }).join('') + '</div>' +
      '<div class="k-card"><div class="k-card-h"><h3>' + NBE.CH[ch].name + ' flags · ' + KFO.num(list.length) + '</h3></div><div class="k-tablewrap">' +
      (list.length ? '<table class="k-table"><thead><tr><th>Date</th><th>Card</th><th>Auth</th><th style="text-align:end">Amount</th><th>Merchant</th><th>Status</th><th>Found in</th></tr></thead><tbody>' + list.slice(0, 500).map(function (f) {
        var r = f.row || {}, s = ST[f.status] || [f.status, ''], res = f.result || {};
        return '<tr><td class="k-num">' + esc2(NBE.dd(f.fdate)) + '</td><td class="k-num">' + esc2(r.card || '') + '</td><td class="k-num">' + esc2(r.auth || '') + '</td><td class="k-num" style="text-align:end">' + (f.amount == null ? '' : KFO.money(Number(f.amount))) + (r.refund ? ' <span class="k-chip">refund</span>' : '') +
          '</td><td>' + esc2(f.merchant || '') + '</td><td><span class="k-dot ' + s[1] + '"></span> ' + esc2(s[0]) + '</td><td>' + esc2(res.sdate ? NBE.dd(res.sdate) : '') + '</td></tr>';
      }).join('') + '</tbody></table>' : '<div class="k-empty">No flags yet. Add the Kashier flags file for NBE.</div>') + '</div></div>';
    SLOT = UP.slot(document.getElementById('flDrop'), { key: 'flags', title: 'Add Kashier flags file', sub: 'Card number, authorization code, amount and date. POS and Online are told apart by themselves.',
      onFiles: function (l) { addFile(l[0]).catch(function (er) { if (er.code !== 'cancelled') KFO.toast(UP.why(er), 'bad'); }).then(function () { SLOT.paint([]); }); } });
    document.getElementById('flCheck').addEventListener('click', function () { FL.msg = ''; check(); });
  }
  window.NF = { paint: paint, check: check, addFile: addFile, key4: key4, headerAt: headerAt };
})();
