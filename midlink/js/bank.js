/* MIDLink · bank statements
   A bank row gets a MID only when one Kashier transaction agrees on all four:
   card number (first 6 + last 4), authorization code, amount and date.
   Where the statement carries an RRN and Kashier's export has it too (Banque
   Misr), RRN + amount is tried first. National Bank statements have no RRN.
   The last 4 never block a match: on phones the bank prints another number for the
   same card than Kashier has. When they differ, the code, amount, date and first 6 do.
   Refunds and reversals can carry another day at Kashier than at the bank: the card,
   code and amount find them, the closest day first.
   A refund whose code is not the same on both sides is found by its first 6, amount
   and date, when one merchant fits and no other row of the sheet can claim it.
   Declined transactions and, for a National Bank sheet, other banks' are left out.
   Nothing is guessed: two merchants for the same keys = no MID. */
(function (root) {
  'use strict';
  var nk = function (h) { return String(h == null ? '' : h).toLowerCase().replace(/[^a-z0-9]/g, ''); };
  var NAMES = {
    card: ['cardnumber', 'cardno', 'cardholderno', 'cardholdernumber', 'maskedpan', 'pan', 'card'],
    auth: ['authorizationid', 'authorizationcode', 'authorizationno', 'authorisationcode', 'authcode', 'authno', 'authid', 'auth', 'transapprovalno', 'transactionapprovalno', 'approvalcode', 'approvalno'],
    amt: ['transactionamount', 'transamount', 'tranamount', 'trxamount', 'txnamount', 'grossamount', 'amount'],
    date: ['transactiondate', 'transdate', 'trandate', 'trxdate', 'txndate', 'date'],
    holder: ['cardholdername'],
    bank: ['credentialsbank', 'bank'],
    kind: ['transactiontype', 'trxtype', 'operationtype', 'operation'],
    rrn: ['rrn', 'bankrrn', 'retrievalreferencenumber', 'retrievalreference', 'referencenumber', 'referenceno']
  };
  /* National Bank's statement puts the authorization code under "Trans. Batch No." */
  var BATCH = ['transbatchno', 'transactionbatchno'];
  function columns(head) {
    var ks = (head || []).map(nk), m = {};
    var first = function (list) { for (var i = 0; i < list.length; i++) { var j = ks.indexOf(list[i]); if (j >= 0) return j; } return -1; };
    Object.keys(NAMES).forEach(function (f) { m[f] = first(NAMES[f]); });
    if (m.auth < 0) m.auth = ks.findIndex(function (k) { return /^(auth|approval)/.test(k); });
    if (m.card >= 0 && m.auth < 0) m.auth = first(BATCH);
    return m;
  }
  /** the columns of a bank statement tab, or null when it is not one */
  function detect(head) {
    var m = columns(head);
    if (m.auth < 0 && !(m.card >= 0 && m.rrn >= 0)) return null;
    m.lacks = ['card', 'auth', 'amt', 'date'].filter(function (f) { return m[f] < 0; });
    return m;
  }

  var card = function (v) { var d = String(v == null ? '' : v).replace(/\D/g, ''); return d.length < 4 ? null : { six: d.length >= 10 ? d.slice(0, 6) : '', four: d.slice(-4) }; };
  var auth = function (v) { return String(v == null ? '' : v).trim().toUpperCase().replace(/^0+/, ''); };
  var cents = function (v) {
    if (v == null || v === '') return 0;
    var n = typeof v === 'number' ? v : parseFloat(String(v).replace(/[^0-9.]/g, ''));
    return isFinite(n) ? Math.round(Math.abs(n) * 100) : 0;
  };
  var MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  /** a calendar day as a whole number, so two days can be compared */
  function day(v) {
    var no = function (y, m, d) { y = +y; if (y < 100) y += 2000; return m >= 1 && m <= 12 && d >= 1 && d <= 31 ? Date.UTC(y, m - 1, d) / 864e5 : null; };
    /* Excel days can come back a few milliseconds before midnight */
    if (v instanceof Date) { if (isNaN(v)) return null; var t = new Date(+v + 12e4); return no(t.getFullYear(), t.getMonth() + 1, t.getDate()); }
    if (typeof v === 'number' && v > 2e4 && v < 8e4) return Math.floor(v) - 25569;
    var s = String(v == null ? '' : v).trim(), m;
    if ((m = /^(\d{4})[-\/. ](\d{1,2})[-\/. ](\d{1,2})/.exec(s))) return no(m[1], +m[2], +m[3]);
    if ((m = /^(\d{1,2})[-\/. ]+([A-Za-z]{3})[a-z]*[-\/., ]+(\d{4}|\d{2})/.exec(s))) return no(m[3], MON[m[2].toLowerCase()] || 0, +m[1]);
    if ((m = /^(\d{1,2})[-\/. ]+(\d{1,2})[-\/. ]+(\d{4}|\d{2})/.exec(s))) return no(m[3], +m[2], +m[1]);
    return null;
  }
  var rrn = function (v) { var s = String(v == null ? '' : v).trim(); return /^\d{8,14}$/.test(s) ? s.replace(/^0+/, '') : ''; };

  /* ---------- the keys of the sheet to fill, so a big export keeps only its rows ---------- */
  var bankOf = function (v) { return String(v == null ? '' : v).trim().toLowerCase(); };
  function wants() { return { four: new Set(), rrn: new Set(), banks: new Set(), back: new Map() }; }
  function want(w, m, row) {
    var c = m.amt >= 0 ? cents(row[m.amt]) : 0, a = m.auth >= 0 ? auth(row[m.auth]) : '', r = m.rrn >= 0 ? rrn(row[m.rrn]) : '';
    if (!c) return;
    w.banks.add(bankOf(m.bank >= 0 ? row[m.bank] : ''));
    if (a) w.four.add(a + '|' + c);
    var k = m.card >= 0 && card(row[m.card]);
    if (k && k.six && isBack(m, row)) { var b = k.six + '|' + c; w.back.set(b, (w.back.get(b) || 0) + 1); }
    if (r) w.rrn.add(r + '|' + c);
  }

  /* ---------- Kashier's side ---------- */
  /** w: from wants(), or nothing to keep every row */
  function index(w) { return { four: new Map(), rrn: new Map(), back: new Map(), rows: 0, w: w || null, nbe: !!w && w.banks.size === 1 && w.banks.has('nbe'), left: { declined: 0, bank: 0 } }; }
  var put = function (map, k, t) { var a = map.get(k); if (a) a.push(t); else map.set(k, [t]); };
  function add(ix, cols, row, mid, store, tx, type, status) {
    var g = function (f) { return cols[f] >= 0 ? row[cols[f]] : null; };
    var c = cents(g('amt')); if (!c) return;
    if (/reject|fail|declin/i.test(String(status || ''))) { ix.left.declined++; return; }
    if (ix.nbe && bankOf(g('bank')) && bankOf(g('bank')) !== 'nbe') { ix.left.bank++; return; }
    var a = auth(g('auth')), r = rrn(g('rrn')), k = card(g('card')), d = day(g('date')), w = ix.w;
    var four = !!(a && k && d != null); if (four) ix.rows++;
    if (four && w && !w.four.has(a + '|' + c)) four = false;
    if (r && w && !w.rrn.has(r + '|' + c)) r = '';
    var undo = /refund|reversal|void/i.test(String(type || '')), b = undo && w && k && k.six && d != null && w.back.has(k.six + '|' + c) ? k.six + '|' + c : '';
    if (!four && !r && !b) return;
    var t = { mid: String(mid), store: store, tx: String(tx == null ? '' : tx).trim(), back: undo, card: k, day: d, claimed: four, pan: show(g('card')) };
    if (four) put(ix.four, a + '|' + c, t);
    if (r) put(ix.rrn, r + '|' + c, t);
    if (b) put(ix.back, b, t);
  }

  /* ---------- the bank's side ---------- */
  var mids = function (list) { var o = new Map(); list.forEach(function (t) { if (!o.has(t.mid)) o.set(t.mid, t); }); return Array.from(o.values()); };
  /** the transaction behind a match: a payment and its refund share the keys, so the
      direction decides. Several left = all of them are given */
  function txOf(list, mid, back) {
    var l = list.filter(function (t) { return t.mid === mid; });
    var x = l.filter(function (t) { return t.back === back; }); if (x.length) l = x;
    return l.map(function (t) { return t.tx; }).filter(function (x, i, a) { return x && a.indexOf(x) === i; }).join(' / ');
  }
  var isBack = function (m, row) {
    var v = row[m.amt];
    return (typeof v === 'number' ? v < 0 : /\bCR\b|^\s*[-(]/i.test(String(v == null ? '' : v))) || (m.kind >= 0 && /refund|reversal|void/i.test(String(row[m.kind] || '')));
  };
  var show = function (v) { return String(v == null ? '' : v).trim(); };
  var iso = function (d) { return new Date(d * 864e5).toISOString().slice(0, 10); };
  /** false = not a transaction line (merchant totals carry neither card nor code) */
  function isRow(m, row) {
    var c = m.card >= 0 && card(row[m.card]), a = m.auth >= 0 && auth(row[m.auth]);
    return !!(c || (a && /\d/.test(a) && m.amt >= 0 && cents(row[m.amt])));
  }
  function match(ix, m, row) {
    var g = function (f) { return m[f] >= 0 ? row[m[f]] : null; }, c = cents(g('amt')), none = { mid: 'NOT FOUND' }, clash = false, back = isBack(m, row), money = (c / 100).toFixed(2);
    if (!c) return none;
    var r = rrn(g('rrn'));
    if (r) {
      var all = ix.rrn.get(r + '|' + c) || [], byR = mids(all);
      if (byR.length === 1) return { mid: byR[0].mid, store: byR[0].store, tx: txOf(all, byR[0].mid, back), how: 'rrn', val: show(g('rrn')) + ' · ' + money };
      clash = byR.length > 1;
    }
    var k = card(g('card')), a = auth(g('auth')), d = day(g('date'));
    if (k && a && d != null) {
      var same = ix.four.get(a + '|' + c) || [];
      var full = function (t) { return t.card.four === k.four && (!t.card.six || !k.six || t.card.six === k.six); };
      var six = function (t) { return t.card.four !== k.four && k.six && t.card.six === k.six; };
      /* [name, transactions, days apart allowed] */
      var tries = [
        ['four', same.filter(full), 1],
        ['six', same.filter(six), 1],
        ['back', same.filter(function (t) { return t.back && t.card.six && k.six && (full(t) || (back && six(t))); }), 90]
      ];
      for (var i = 0; i < tries.length && !clash; i++) {
        var list = tries[i][1], off = list.reduce(function (n, t) { return Math.min(n, Math.abs(t.day - d)); }, Infinity);
        if (off > tries[i][2]) continue;
        var near = list.filter(function (t) { return Math.abs(t.day - d) === off; }), hit = mids(near);
        if (hit.length > 1) { clash = true; break; }
        return { mid: hit[0].mid, store: hit[0].store, tx: txOf(near, hit[0].mid, back), how: tries[i][0] + (off === 1 && i < 2 ? '1' : ''),
          undone: !back && near.every(function (t) { return t.back; }),
          val: [show(g('card')) + (full(near[0]) ? '' : ' (Kashier ' + hit[0].pan + ')'), show(g('auth')), money, iso(d) + (i === 2 ? ' (Kashier ' + iso(near[0].day) + ')' : '')].join(' · ') };
      }
    }
    /* a refund, by first 6 + amount + date: never one that another row's code points to,
       and not when the sheet has more such refunds than Kashier does */
    if (!clash && back && k && k.six && d != null && ix.w) {
      var key = k.six + '|' + c, all3 = (ix.back.get(key) || []).filter(function (t) { return Math.abs(t.day - d) <= 3; });
      var free = all3.filter(function (t) { return !t.claimed; }), one = mids(free);
      if (one.length > 1) clash = true;
      else if (one.length && all3.length >= ix.w.back.get(key)) return { mid: one[0].mid, store: one[0].store, tx: txOf(free, one[0].mid, back), how: 'refund', check: true,
        val: [show(g('card')) + ' (Kashier ' + one[0].pan + ')', money, iso(d) + ' (Kashier ' + iso(free[0].day) + ')'].join(' · ') };
    }
    return clash ? { mid: 'CONFLICT' } : none;
  }

  root.MBANK = { detect: detect, columns: columns, wants: wants, want: want, index: index, add: add, isRow: isRow, match: match, day: day };
})(window);
