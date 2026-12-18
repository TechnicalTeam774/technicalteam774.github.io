/* Kashier Financial Ops — the portal: tool data as tables for the team sheet.
   Moved out of portal.js unchanged, so portal.js stays under 135 KB.
   Pure functions (they use only KFO); portal.js picks them up from
   window.PortalTables. Load after kit.js and before portal.js. */
(function () {
'use strict';
/* ------------------------------ tool data as tables ------------------------------ */
/* A readable copy of every tool's saved data in the team sheet: one tab per
   tool (or per list inside a tool), one row per record, per person. Rows are
   matched by Record ID and updated in place; columns you add at the end are
   left alone. Exact restores use the JSON copies in Backups. */
var FIXED = ['Record ID', 'User', 'Synced at (Cairo)'];
var DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
var isDate = function (k) { return /^\d{4}-\d{2}-\d{2}$/.test(k); };
var isObj = function (v) { return !!v && typeof v === 'object' && !Array.isArray(v); };
function cellOut(v) {
  if (v === undefined || v === null) return '';
  if (typeof v === 'number' || typeof v === 'boolean') return v;
  if (typeof v === 'object') { v = Array.isArray(v) && v.every(function (x) { return x === null || typeof x !== 'object'; }) ? v.join(', ') : JSON.stringify(v); }
  v = String(v); return v.length > 45000 ? v.slice(0, 45000) + '…' : v;
}
/* epoch times in fields such as at / ts / touched read as Cairo time */
var when = function (k, v) { return typeof v === 'number' && v > 1e12 && v < 4.1e12 && /(^|[_-])(at|t|ts|time|seen|touched|marked|created|updated|saved|date)$/i.test(k) ? KFO.cairo(v) : v; };
/** any list of records → { head, rows:[{key, cells}] } */
function tabulate(v, names) {
  names = names || {};
  var label = function (k) { return names[k] || k; };
  var fromList = function (list, keyCols) {
    var head = [];
    list.forEach(function (x) { Object.keys(isObj(x.v) ? x.v : { value: x.v }).forEach(function (k) { if (head.indexOf(k) < 0) head.push(k); }); });
    return { head: keyCols.concat(head.map(label)), rows: list.map(function (x) {
      var o = isObj(x.v) ? x.v : { value: x.v };
      return { key: x.key, cells: x.keys.concat(head.map(function (k) { return when(k, o[k]); })) };
    }) };
  };
  if (Array.isArray(v) && v.length && Array.isArray(v[0])) {                    // rows of cells
    var w = v.reduce(function (n, r) { return Math.max(n, Array.isArray(r) ? r.length : 1); }, 0), cols = [];
    for (var c = 0; c < w; c++) cols.push('Col ' + (c + 1));
    return { head: cols, rows: v.map(function (r, i) { r = Array.isArray(r) ? r : [r]; return { key: String(i + 1), cells: cols.map(function (x, c) { return r[c]; }) }; }) };
  }
  if (Array.isArray(v)) return fromList(v.map(function (x, i) { var k = isObj(x) && (x.id || x.key) ? String(x.id || x.key) : String(i + 1); return { key: k, keys: [], v: x }; }), []);
  if (!isObj(v)) return null;
  var ks = Object.keys(v);
  var listKey = ks.filter(function (k) { return Array.isArray(v[k]) && v[k].length && (isObj(v[k][0]) || Array.isArray(v[k][0])); })[0];
  if (listKey) {
    var extra = ks.filter(function (k) { return k !== listKey && (v[k] === null || typeof v[k] !== 'object'); });
    var t = tabulate(v[listKey], names);
    t.head = extra.map(label).concat(t.head);
    t.rows.forEach(function (r) { r.cells = extra.map(function (k) { return v[k]; }).concat(r.cells); });
    return t;
  }
  if (ks.length && ks.every(function (k) { return isObj(v[k]); })) {           // records by key, maybe two levels deep
    var two = ks.every(function (k) { var c = Object.keys(v[k]); return c.length === 0 || c.every(function (j) { return isObj(v[k][j]); }); }) && ks.some(function (k) { return Object.keys(v[k]).length; });
    var first = two ? (ks.every(function (k) { return /^\d+$/.test(k); }) ? 'Account' : 'Group') : (ks.every(isDate) ? 'Date' : 'Key');
    var list = [];
    ks.forEach(function (k) {
      if (two) Object.keys(v[k]).forEach(function (j) { list.push({ key: k + '|' + j, keys: [k, j], v: v[k][j] }); });
      else list.push({ key: k, keys: [k], v: v[k] });
    });
    var second = two ? (list.every(function (x) { return isDate(x.keys[1]); }) ? 'Date' : 'Key') : null;
    return fromList(list, two ? [first, second] : [first]);
  }
  return null;
}
function axisTable(days, st) {
  var rate = Number(st && st.feeRate != null ? st.feeRate : 0.65);
  return { head: ['Date', 'Day', 'Amount (EGP)', 'Fee (EGP)', 'Fee rate %', 'Entered by', 'Entered at', 'Sheets downloaded', 'Last download', 'Downloaded by'], money: ['Amount (EGP)', 'Fee (EGP)'],
    rows: Object.keys(days || {}).sort().map(function (d) {
      var x = days[d] || {}, dl = x.downloads || [], last = dl[dl.length - 1] || {};
      return { key: d, cells: [d, DAY[new Date(d + 'T12:00:00Z').getUTCDay()], x.cents ? x.cents / 100 : '', x.cents ? Math.round(x.cents * rate / 100) / 100 : '', rate, x.by || '', x.setAt || '', dl.length, last.at || '', last.by || ''] };
    }) };
}
function reconTable(ov) {
  var rows = [];
  Object.keys(ov || {}).sort().forEach(function (a) {
    Object.keys(ov[a] || {}).sort().forEach(function (d) {
      var x = ov[a][d] || {}, m = typeof x.m === 'number' ? x.m : null, b = typeof x.b === 'number' ? x.b : null;
      rows.push({ key: a + '|' + d, cells: [a, d, m === null ? '' : m, b === null ? '' : b, m !== null && b !== null ? Math.round((m - b) * 100) / 100 : '', x.c || '', x.del ? 'Deleted' : '', x.u || '', x.t ? KFO.cairo(x.t) : ''] });
    });
  });
  return { head: ['Account', 'Date', 'Merchant (EGP)', 'Bank (EGP)', 'Difference (EGP)', 'Comment', 'Status', 'Initials', 'Saved at (Cairo)'], money: ['Merchant (EGP)', 'Bank (EGP)', 'Difference (EGP)'], rows: rows };
}
/** NBE Recon: one row per statement date and channel — merchant statement against the bank */
function nbeTable(runs, ch) {
  var c = function (v) { return typeof v === 'number' ? v / 100 : ''; };
  var LBL = { unpaid: 'Not paid', diff: 'Differs', bank: 'Bank only', nocover: 'Not covered' };
  return { head: ['Statement date', 'Bank value date', 'Merchant statement (EGP)', 'Bank credits (EGP)', 'Bank debits (EGP)', 'Difference (EGP)', 'MIDs', 'Matched', 'Not paid by bank', 'Amount differs', 'In bank only', 'Not matched in Kashier', 'Not matched (EGP)', 'Other bank lines', 'Exceptions', 'Reconciled by', 'Reconciled at (Cairo)'],
    money: ['Merchant statement (EGP)', 'Bank credits (EGP)', 'Bank debits (EGP)', 'Difference (EGP)', 'Not matched (EGP)'],
    rows: Object.keys(runs || {}).filter(function (k) { return ((runs[k] || {}).ch || 'online') === ch; }).sort().map(function (k) {
      var r = runs[k] || {}, cr = typeof r.bankCr === 'number' ? r.bankCr : r.bank, dr = typeof r.bankDr === 'number' ? r.bankDr : 0;
      var ex = (r.ex || []).map(function (x) { return (LBL[x.st] || x.st) + ' ' + x.mid + (x.name ? ' ' + x.name : '') + ': ' + (x.ms === null || x.ms === undefined ? '—' : KFO.money(x.ms / 100)) + ' vs ' + (x.bank === null || x.bank === undefined ? '—' : KFO.money(x.bank / 100)); }).join(' | ');
      return { key: r.sd || k, cells: [r.sd || k, r.vd || '', c(r.ms), c(cr), c(dr), typeof r.ms === 'number' && typeof r.bank === 'number' ? (r.ms - r.bank) / 100 : '', r.mids || 0, r.ok || 0, r.unpaid || 0, r.diff || 0, r.bankOnly || 0, r.nmN || 0, c(r.nmTot || 0), r.other || 0, ex, r.by || '', r.at ? KFO.cairo(r.at) : ''] };
    }) };
}
var NBE_CH = { online: 'Online', pos: 'POS' };
/** NBE follow-up: one row per day and MID the bank has to answer for */
function nbeCasesTable(cases) {
  var c = function (v) { return typeof v === 'number' ? v / 100 : ''; }, t = function (v) { return v ? KFO.cairo(v) : ''; };
  var ISSUE = { unpaid: 'Not paid by the bank', diff: 'Amount differs', bank: 'Missing from merchant statement' }, ST = { open: 'Not sent', sent: 'Sent to the bank', resolved: 'Resolved', void: 'Cleared before sending' };
  return { head: ['Channel', 'Statement date', 'Bank value date', 'MID', 'Merchant', 'Kashier merchant', 'Issue', 'Statement (EGP)', 'Bank (EGP)', 'Difference (EGP)', 'Status', 'Found (Cairo)', 'Sent to bank (Cairo)', 'Sent by', 'Resolved (Cairo)', 'Resolved by', 'What we found'],
    money: ['Statement (EGP)', 'Bank (EGP)', 'Difference (EGP)'],
    rows: Object.keys(cases || {}).sort().map(function (k) {
      var x = cases[k] || {};
      return { key: k, cells: [NBE_CH[x.ch] || x.ch || '', x.sd || '', x.vd || '', String(x.raw || x.mid || '').replace(/^MER/i, ''), x.name || '', x.kname || '', ISSUE[x.type] || x.type || '', c(x.ms), c(x.bank), c(x.diff), ST[x.state] || x.state || '', t(x.found), t(x.sentAt), x.sentBy || '', t(x.resolvedAt), x.resolvedBy || '', x.note || ''] };
    }) };
}
/** NBE not matched: Kashier's NOT_MATCHED transactions, until they are matched and sent to Finance */
function nbeNmTable(nm) {
  var c = function (v) { return typeof v === 'number' ? v / 100 : ''; }, t = function (v) { return v ? KFO.cairo(v) : ''; };
  var ST = { open: 'Searching', matched: 'Matched', finance: 'Sent to Finance' };
  return { head: ['Channel', 'Statement date', 'MID', 'Merchant', 'Card', 'Trans. date', 'Approval', 'Amount (EGP)', 'Net (EGP)', 'Status', 'Kashier transaction', 'Kashier row ID', 'Found (Cairo)', 'Matched (Cairo)', 'Sent to Finance (Cairo)', 'By'],
    money: ['Amount (EGP)', 'Net (EGP)'],
    rows: Object.keys(nm || {}).sort().map(function (k) {
      var x = nm[k] || {};
      return { key: k, cells: [NBE_CH[x.ch] || x.ch || '', x.sd || '', String(x.raw || x.mid || '').replace(/^MER/i, ''), x.name || '', x.card || '', x.td || '', x.appr || '', c(x.amt), c(x.net), ST[x.state] || x.state || '', x.ktx || '', x.id || '', t(x.found), t(x.matchedAt), t(x.financeAt), x.financeBy || x.matchedBy || x.by || ''] };
    }) };
}
window.PortalTables = { FIXED: FIXED, DAY: DAY, isDate: isDate, isObj: isObj, cellOut: cellOut, when: when, tabulate: tabulate, axisTable: axisTable, reconTable: reconTable, nbeTable: nbeTable, NBE_CH: NBE_CH, nbeCasesTable: nbeCasesTable, nbeNmTable: nbeNmTable };
})();
