(function () {
'use strict';
/* ============================================================
   NBE Recon — NBE Online (MPI + installments) and NBE POS
   1. Builds the merchant statement file for Kashier's recon tool,
      from the bank's files or the Merchant Statement Processor sheet.
   2. Reconciles Kashier's export against the NBE bank statement:
      statement date D ↔ bank value date D − 1, MID by MID (a MID's
      Debit Batch lines are netted against its credits).
   3. Keeps a record, day by day: bank follow-ups (sent / not sent,
      with how long they've been waiting) and Kashier's NOT_MATCHED
      transactions (searching / matched / sent to Finance).
   ============================================================ */
var $ = function (id) { return document.getElementById(id); };
var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
var RUNS = 'nbe.runs', CASES = 'nbe.cases', NM = 'nbe.nm', SETTINGS = 'nbe.settings';
var DEFAULT_PROC = '1U09YJ5emr86TJdH_YWisJwPPa-oX700DCG3_i1Ugog8';
var LATE_OPEN = 24 * 3600000, CHASE_SENT = 72 * 3600000;
var OUT_HDR = ['chant Name', 'chant Address1', 'chant Address2', 'Statement Date', 'chant Number', 'Currency', 'Card Holder No.', 'Tran. Date', 'Trans. Batch No.', 'Trans. Amount', 'Trans. Commission', 'Trans. Net Value'];
var MONS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
var MON = {}; MONS.forEach(function (m, i) { MON[m.toLowerCase()] = i; });
var isInst = function (m) { return /^IN[A-Z]/.test(m); };
var CH = {
  online: { id: 'online', name: 'Online', tab: 'ONLINE', ms: /^1116/, rec: function (m) { return /^1116/.test(m) || isInst(m); }, msHint: 'The NBE online file as it comes. Kept: EGP only, MIDs starting 1116.', tk: true, inst: isInst, out: 'xlsx' },
  pos: { id: 'pos', name: 'POS', tab: 'POS', ms: /^1555/, rec: function (m) { return /^1555/.test(m); }, msHint: 'The POS statement — load it from the sheet above, or add the file. Kept: EGP only, MIDs starting 1555.', tk: true, inst: function (m) { return /^1555/.test(m); }, out: 'xlsx' }   /* POS installments: TKST …_mer3, same layout as VST3 (Jimy 2026-12-23) */
};
var S = { ch: 'online', tab: 'build', f: { online: { ms: [], tk: [], rm: [], bk: [] }, pos: { ms: [], tk: [], rm: [], bk: [] } }, vd: { online: {}, pos: {} },
  open: {}, last: null, lastBuild: null, sel: { cases: {}, nm: {} }, cf: 'open', nf: 'open', delAsk: null, mail: null, loading: false };
var F = function () { return S.f[S.ch]; };

function lsGet(k, d) { try { var v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } }
function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { KFO.toast('Could not save in this browser: ' + e.message, 'bad'); return false; } }
var pad = function (n) { return String(n).padStart(2, '0'); };
var isoOf = function (y, m, d) { var x = new Date(Date.UTC(y, m, d)); return isNaN(x) || x.getUTCDate() !== d ? '' : x.toISOString().slice(0, 10); };
var addDays = function (iso, n) { var d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
var dd = function (iso) { if (!iso) return '—'; var p = iso.split('-'); return p[2] + ' ' + MONS[+p[1] - 1] + ' ' + p[0]; };
var dmy = function (iso) { if (!iso) return ''; var p = iso.split('-'); return p[2] + '-' + MONS[+p[1] - 1] + '-' + p[0]; };
var fm = function (c) { return c === null || c === undefined ? '—' : KFO.money(c / 100); };
var signed = function (c) { return c === 0 ? '0.00' : (c > 0 ? '+' : '−') + KFO.money(Math.abs(c) / 100); };
var who = function () { var s = KFO.session(); return s ? s.email : ''; };
var uniq = function (a) { var o = []; a.forEach(function (x) { if (o.indexOf(x) < 0) o.push(x); }); return o; };
function hash(u8) { var h = 2166136261 >>> 0; for (var i = 0; i < u8.length; i++) { h ^= u8[i]; h = Math.imul(h, 16777619) >>> 0; } return h.toString(36) + ':' + u8.length; }
function age(ms) { if (!(ms >= 0)) return ''; var m = Math.floor(ms / 60000); if (m < 60) return m + ' min'; var h = Math.floor(m / 60); if (h < 24) return h + ' h'; var d = Math.floor(h / 24); return d + ' d' + (h % 24 ? ' ' + (h % 24) + ' h' : ''); }
var bankMid = function (raw) { var s = String(raw || '').toUpperCase(); return s.indexOf('MER') === 0 ? s.slice(3) : s; };
var settings = function () { var s = lsGet(SETTINGS, {}) || {}; s.mail = s.mail || {}; s.acct = s.acct || {}; return s; };
/* MIDs left out of reconciliation (PSP MIDs, Jimy 2026-12-14): team list in the database (shared nbe-online/excluded-mids), copy in this browser */
var EXCL = 'nbe.excl', EXCL_SEED = ['MER001555758031'];
var exclList = function () { var v = lsGet(EXCL, null); return Array.isArray(v) ? v : EXCL_SEED.slice(); };
var exclSet = function () { var o = {}; exclList().forEach(function (m) { var k = nmid(m); if (k) o[k] = 1; }); return o; };
async function exclLoad() {
  if (!(window.KDB && KDB.session())) return;
  try { var r = await KDB.select('shared', { select: 'value', tool: 'eq.nbe-online', key: 'eq.excluded-mids' }); if (r && r[0] && Array.isArray(r[0].value)) { var was = JSON.stringify(exclList()); lsSet(EXCL, r[0].value); if (was !== JSON.stringify(r[0].value)) { S.memo = null; if (S.tab === 'rec') render(); if (window.NBDROP) NBDROP.clean(); } } } catch (e) {}
}

/* ---------------------------- reading ---------------------------- */
/** slot: the upload box that shows the rows and the % while it is read */
async function readFile(f, slot) {
  var r = await (slot || READER).read(f, { as: 'text' });
  return { sig: r.sig, csv: r.type === 'csv', sheets: r.sheets };
}

/* ---------------------------- columns ---------------------------- */
var nk = function (h) { return String(h == null ? '' : h).toLowerCase().replace(/[^a-z0-9]/g, ''); };
var ALIAS = {
  name: ['merchantname', 'chantname'], addr1: ['merchantaddress1', 'chantaddress1'], addr2: ['merchantaddress2', 'chantaddress2'],
  sdate: ['statementdate'], mid: ['merchantnumber', 'chantnumber'], cur: ['currency'],
  card: ['cardholderno', 'cardholdernumber', 'cardno'], tdate: ['transdate', 'trandate', 'transactiondate'],
  batch: ['transbatchno', 'transactionbatchno'], appr: ['transapprovalno', 'transactionapprovalno', 'approvalno', 'approvalcode'],
  amt: ['transamount', 'transactionamount'], comm: ['transcommission', 'transactioncommission'],
  net: ['transnetvalue', 'transactionnetvalue'], statNet: ['stattotalnetbalance'], arn: ['arn'],
  kid: ['id'], kmid: ['merchantid'], ktx: ['kashiertransactionid'], status: ['status'], cmt: ['comments', 'comment']
};
/* the installment (TKST) file as NBE sends it: MerName, Add1, StatDate, MerNo_Mer4, Curency, CardHolderNo, TransDate, BatchNo, ApprovalNo, Amount, Commission, NetValue, TotalBal.
   One total line per MID (name, address, TotalBal) above its transactions. Read only when the merchant statement headers are not there. */
var ALIAS_TK = {
  name: ['mername'], addr1: ['add1'], addr2: ['add2'], sdate: ['statdate'], mid: ['mernomer4', 'merno'], cur: ['curency', 'currency'],
  card: ['cardholderno'], tdate: ['transdate'], batch: ['batchno'], appr: ['approvalno'],
  amt: ['amount'], comm: ['commission'], net: ['netvalue'], statNet: ['totalbal']
};
function mapCols(row, alias) {
  var m = {}, A = alias || ALIAS;
  (row || []).forEach(function (h, i) { var k = nk(h); if (!k) return; Object.keys(A).forEach(function (a) { if (m[a] === undefined && A[a].indexOf(k) >= 0) m[a] = i; }); });
  return m;
}
function msTable(sheets) {
  for (var s = 0; s < sheets.length; s++) {
    var rows = sheets[s].rows || [];
    for (var r = 0; r < Math.min(rows.length, 40); r++) {
      var m = mapCols(rows[r]);
      if (m.mid !== undefined && m.net !== undefined) return { rows: rows, hi: r, m: m, sheet: sheets[s].name };
      m = mapCols(rows[r], ALIAS_TK);
      if (m.mid !== undefined && m.net !== undefined && m.statNet !== undefined && m.card !== undefined) return { rows: rows, hi: r, m: m, sheet: sheets[s].name, rawTk: true };
    }
  }
  return null;
}
function bankTable(sheets) {
  for (var s = 0; s < sheets.length; s++) {
    var rows = sheets[s].rows || [];
    for (var r = 0; r < Math.min(rows.length, 60); r++) {
      var ks = (rows[r] || []).map(nk);
      if (ks.indexOf('valuedate') >= 0 && ks.indexOf('description') >= 0 && (ks.indexOf('amount') >= 0 || ks.indexOf('credit') >= 0)) {
        var at = function (k) { return ks.indexOf(k); };
        return { rows: rows, hi: r, c: { td: at('transactiondate'), vd: at('valuedate'), ref: ks.findIndex(function (k) { return /^transactionreference/.test(k) || k === 'reference' || k === 'refno'; }), desc: at('description'), amt: at('amount'), dc: ks.findIndex(function (k) { return k === 'debitcredit' || k === 'drcr' || k === 'crdr'; }), cr: at('credit'), dr: at('debit'), cur: at('currency') } };
      }
    }
  }
  return null;
}
var cellAt = function (r, i) { return i === undefined || i < 0 || !r ? null : r[i]; };
var sv = function (v) { return v === null || v === undefined ? '' : v instanceof Date ? v : String(v).trim(); };
var filled = function (r) { return (r || []).some(function (v) { return v !== null && v !== undefined && String(v).trim() !== ''; }); };
/** MER001555026004 / 001555026004 → 1555026004 · MERINKASHRELC12 → INKASHRELC12 */
function nmid(v) { var s = String(v == null ? '' : v).trim().toUpperCase().replace(/\s+/g, ''); if (s.indexOf('MER') === 0) s = s.slice(3); return /^\d+$/.test(s) ? s.replace(/^0+/, '') : s; }
/** amounts in piasters; "300.00 CR", (300) and -300 are negative */
function cents(v) {
  if (v === null || v === undefined || v === '') return 0;
  if (typeof v === 'number') return Math.round(v * 100);
  var s = String(v).trim(); if (!s) return 0;
  var neg = /\bCR\b/i.test(s) || /^\(.*\)$/.test(s) || /^-/.test(s);
  var n = parseFloat(s.replace(/[^0-9.]/g, ''));
  return isFinite(n) ? Math.round(n * 100) * (neg ? -1 : 1) : 0;
}
function pdate(v, mdy) {
  if (v instanceof Date) return isNaN(v) ? '' : isoOf(v.getFullYear(), v.getMonth(), v.getDate());
  if (typeof v === 'number' && v > 20000 && v < 80000) { var d = new Date(Math.round((v - 25569) * 86400000)); return isoOf(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()); }
  var s = String(v == null ? '' : v).trim(), m;
  if (!s) return '';
  if ((m = /^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})/.exec(s))) return isoOf(+m[1], +m[2] - 1, +m[3]);
  if ((m = /^(\d{1,2})[\s\/.\-]+([A-Za-z]{3,})[\s\/.\-,]+(\d{2,4})/.exec(s)) && MON[m[2].slice(0, 3).toLowerCase()] !== undefined) return isoOf(y4(m[3]), MON[m[2].slice(0, 3).toLowerCase()], +m[1]);
  if ((m = /^(\d{1,2})[\s\/.\-]+(\d{1,2})[\s\/.\-]+(\d{2,4})/.exec(s))) return mdy ? isoOf(y4(m[3]), +m[1] - 1, +m[2]) : isoOf(y4(m[3]), +m[2] - 1, +m[1]);
  return '';
}
function y4(y) { y = +y; return y < 100 ? 2000 + y : y; }
function colIsMdy(rows, from, i) {
  if (i === undefined || i < 0) return false;
  var mdy = false, dmy_ = false;
  for (var r = from; r < rows.length; r++) {
    var v = cellAt(rows[r], i); if (typeof v !== 'string') continue;
    var m = /^(\d{1,2})[\/.\-](\d{1,2})[\/.\-]\d{2,4}/.exec(v.trim()); if (!m) continue;
    if (+m[1] > 12) dmy_ = true; if (+m[2] > 12) mdy = true;
  }
  return mdy && !dmy_;
}
function outText(v, kind) {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return kind === 'sdate' ? v.getDate() + ' ' + pad(v.getMonth() + 1) + ' ' + v.getFullYear() : pad(v.getDate()) + ' ' + pad(v.getMonth() + 1) + ' ' + v.getFullYear();
  return String(v).trim();
}
/* NBE writes refunds as "300.00 CR": Kashier's recon tool reads them only as -300.00 */
var isCR = function (v) { return typeof v === 'string' && /\bCR\b/i.test(v); };
function amtText(v) { return isCR(v) ? netText(v) : outText(v); }
function netText(v) {
  if (v === null || v === undefined || v === '') return '';
  var c = cents(v);
  return (c < 0 ? '-' : '') + KFO.money(Math.abs(c) / 100);
}
function csvCell(s) { s = String(s == null ? '' : s); return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }

/* ====================== Merchant Statement Processor ====================== */
function procId() { var v = settings().sheet || DEFAULT_PROC, m = /\/d\/([A-Za-z0-9_-]{20,})/.exec(v); return m ? m[1] : String(v).trim(); }
/** the portal's Google sign-in (same site, same tab) — opened from the portal it asks Google if needed */
async function googleToken(interactive) {
  try { var t = JSON.parse(sessionStorage.getItem('kfo.portal.tok') || 'null'); if (t && t.token && t.exp > Date.now() + 60000 && /spreadsheets/.test(t.scope || 'spreadsheets')) return t.token; } catch (e) {}
  var P = null; try { P = window.parent !== window ? window.parent.Portal : null; } catch (e) {}
  if (P && P.googleToken) return P.googleToken(interactive);
  throw new Error('Open NBE Reconciliation from the portal (signed in with Google) to load the sheet, or add the file below.');
}
/** the processor's latest run for one channel: { sd, meta, rows } (rows: header first) */
async function readProcessor(ch, interactive) {
    var tab = CH[ch].tab, tok = await googleToken(interactive);
    var ranges = ["'Merchant Statement Processor'!A1:B10", tab + '!A1:L'];
    var url = 'https://sheets.googleapis.com/v4/spreadsheets/' + encodeURIComponent(procId()) + '/values:batchGet?' + ranges.map(function (r) { return 'ranges=' + encodeURIComponent(r); }).join('&') + '&valueRenderOption=FORMATTED_VALUE';
    var r = await fetch(url, { headers: { Authorization: 'Bearer ' + tok } });
    if (!r.ok) throw new Error(r.status === 403 ? 'Your Google account can’t open the Merchant Statement Processor sheet. Ask its owner to share it with you.' : r.status === 404 ? 'The Merchant Statement Processor sheet was not found. Check its link in Settings.' : r.status === 401 ? 'Google sign-in expired. Sign in again from the portal.' : 'Google Sheets answered ' + r.status + '.');
    var j = await r.json(), vr = j.valueRanges || [];
    var meta = {}; ((vr[0] && vr[0].values) || []).forEach(function (x) { if (x[0]) meta[nk(x[0])] = x[1] || ''; });
    return { sd: pdate(meta.statementdate || ''), meta: meta, rows: (vr[1] && vr[1].values) || [] };
}
async function loadProcessor() {
  var pick = $('srcDate').value;
  if (pick) return loadSaved(pick);
  var ch = S.ch, tab = CH[ch].tab, btn = $('srcLoad'), saved = '';
  btn.disabled = true; S.loading = true; $('srcInfo').textContent = 'Loading…';
  try {
    var got = await readProcessor(ch, true), meta = got.meta, rows = got.rows;
    var data = rows.length > 1 ? rows.length - 1 : 0;
    if (!data) throw new Error('The ' + tab + ' tab is empty' + (meta.statementdate ? ' (processor date ' + meta.statementdate + ')' : '') + '.');
    var want = new RegExp(tab + ':\\s*([\\d,]+)\\s*rows', 'i').exec(meta.status || ''), told = want ? +want[1].replace(/,/g, '') : null;
    var u8 = new TextEncoder().encode(JSON.stringify(rows)), sig = hash(u8);
    var fz = S.f[ch];
    fz.ms = fz.ms.filter(function (x) { return !x.fromSheet; });
    if (fz.ms.some(function (x) { return x.data && x.data.sig === sig; })) { KFO.toast('That statement is already added', 'warn'); return; }
    var sd = got.sd;
    fz.ms.push({ id: uid(), name: 'Merchant Statement Processor · ' + tab + (sd ? ' · ' + dd(sd) : ''), size: u8.length, fromSheet: true, meta: { sd: sd, status: meta.status || '', type: meta.processtype || '', rows: data, told: told }, data: { sig: sig, csv: true, sheets: [{ name: tab, rows: rows }] } });
    KFO.log('Loaded from the sheet', 'Merchant Statement Processor · ' + tab + ' · ' + data + ' rows' + (sd ? ' · ' + dd(sd) : ''));
    saved = await saveStatement(ch, sd, rows, sig, 'Merchant Statement Processor · ' + tab);
  } catch (e) { KFO.toast(e.message || String(e), 'bad'); }
  finally { btn.disabled = false; S.loading = false; render(); if (saved) KFO.toast(saved, /^Saved/.test(saved) ? 'ok' : 'warn'); }
}

/* ---------- saved statements: the database keeps every date (database/004_statements.sql) ----------
   The sheet only holds the latest run, so each statement loaded from it is
   kept in the team database, gzip-compressed, one per channel and date. */
var ST = { list: { online: null, pos: null }, off: false, busy: false };
var dbOn = function () { return !ST.off && !!(window.KDB && KDB.session()); };
var stNet = function (rows) { var c = 0; for (var i = 1; i < rows.length; i++) c += cents(rows[i][11]); return c; };
async function gzB64(text) {
  var buf = await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
  var u8 = new Uint8Array(buf), out = '';
  for (var i = 0; i < u8.length; i += 0x8000) out += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(out);
}
async function unGzB64(b64) {
  var bin = atob(b64), u8 = new Uint8Array(bin.length);
  for (var i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return new Response(new Blob([u8]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
}
function stErr(e) {
  if (e && (e.status === 404 || e.code === '42P01' || e.code === 'PGRST205')) { ST.off = true; return ''; }
  return e && (e.status === 403 || e.code === '42501') ? 'Your role can read saved statements but not save them.' : 'The database did not answer' + (e && e.status ? ' (' + e.status + ')' : '') + '.';
}
async function listSaved(ch, force) {
  if (!dbOn()) { paintDates(); return; }
  if (ST.list[ch] && !force) { paintDates(); return; }
  try {
    ST.list[ch] = await KDB.select('statements', { select: 'channel,sdate,rows_n,net_cents,saved_by,saved_at', tool: 'eq.nbe-online', channel: 'eq.' + ch, order: 'sdate.desc', limit: 400 });
  } catch (e) { stErr(e); ST.list[ch] = []; }
  if (window.NV) { ST.arc = await NV.days(force); NV.sync(ch); }
  paintDates();
}
function paintDates() {
  var sel = $('srcDate'), keep = sel.value, arc = (ST.arc || {})[S.ch] || {};
  /* saved in the database, and older dates the portal moved to the Drive archive */
  var list = (ST.list[S.ch] || []).map(function (r) { return { sdate: r.sdate, n: r.rows_n, where: 'saved' }; });
  Object.keys(arc).forEach(function (d) { if (!list.some(function (r) { return r.sdate === d; })) list.push({ sdate: d, n: arc[d].n, where: 'Drive archive' }); });
  list.sort(function (a, b) { return a.sdate < b.sdate ? 1 : -1; });
  sel.hidden = !dbOn() || !list.length;
  sel.innerHTML = '<option value="">Latest in the sheet</option>' + list.map(function (r) {
    return '<option value="' + r.sdate + '">' + dd(r.sdate) + ' · ' + KFO.num(r.n) + ' rows · ' + r.where + '</option>';
  }).join('');
  if (list.some(function (r) { return r.sdate === keep; })) sel.value = keep;
  $('srcLoad').textContent = sel.value ? 'Load ' + dd(sel.value) : 'Load from the sheet';
  if (window.NBEMail && S.tab === 'build') NBEMail.paintMissing();
}
/** keep a statement loaded from the sheet; returns a line for the toast ('' when nothing to say) */
async function saveStatement(ch, sd, rows, sig, source) {
  if (!dbOn() || !sd || !rows || rows.length < 2) return '';
  var have = (ST.list[ch] || []).filter(function (r) { return r.sdate === sd; })[0];
  try {
    var body = await gzB64(JSON.stringify(rows));
    await KDB.upsert('statements', [{ tool: 'nbe-online', channel: ch, sdate: sd, rows_n: rows.length - 1, net_cents: stNet(rows), sig: sig, body: body, source: source }], 'tool,channel,sdate');
    await listSaved(ch, true);
    try { if (window.parent !== window && parent.Portal && parent.Portal.kick) parent.Portal.kick(); } catch (e) {}   // straight to the Drive sheet
    return 'Saved ' + dd(sd) + ' in the team database' + (have ? ' (replaced the earlier copy)' : '') + ', so it can be picked later.';
  } catch (e) { var m = stErr(e); return m ? 'Not saved in the database: ' + m : ''; }
}
/** one date kept by the team (database, or the Drive archive), tied out: { r, rows, sig }; null when that date was not kept */
async function readSaved(ch, sd) {
    var got = await KDB.select('statements', { select: 'sdate,rows_n,net_cents,sig,body,source,saved_by,saved_at', tool: 'eq.nbe-online', channel: 'eq.' + ch, sdate: 'eq.' + sd });
    var r = got[0], rows;
    if (r) rows = JSON.parse(await unGzB64(r.body));
    else if (window.NV && ((ST.arc || {})[ch] || {})[sd]) {                     // moved to the Drive archive: read it back from that month's sheet
      var a = await NV.loadArchived(ch, sd); rows = a.rows;
      r = { rows_n: a.n, net_cents: a.net, sig: '', source: 'Drive archive · ' + CH[ch].tab, saved_by: '' };
    }
    if (!r) return null;
    var u8 = new TextEncoder().encode(JSON.stringify(rows)), sig = hash(u8);
    /* tie-out: the copy must match what was saved */
    if (rows.length - 1 !== r.rows_n || (r.sig && sig !== r.sig) || (r.net_cents !== null && r.net_cents !== undefined && stNet(rows) !== Number(r.net_cents)))
      throw new Error('The saved copy of ' + dd(sd) + ' does not tie out (' + (rows.length - 1) + ' rows vs ' + r.rows_n + ' saved). Load it from the sheet again.');
    return { r: r, rows: rows, sig: sig, size: u8.length };
}
async function loadSaved(sd) {
  var ch = S.ch, btn = $('srcLoad');
  if (!dbOn()) { KFO.toast('Open NBE Reconciliation from the portal to use saved statements.', 'bad'); return; }
  btn.disabled = true; S.loading = true; $('srcInfo').textContent = 'Loading ' + dd(sd) + '…';
  try {
    var got = await readSaved(ch, sd);
    if (!got) throw new Error('No saved statement for ' + dd(sd) + '.');
    var r = got.r, rows = got.rows, sig = got.sig;
    var fz = S.f[ch];
    fz.ms = fz.ms.filter(function (x) { return !x.fromSheet; });
    if (fz.ms.some(function (x) { return x.data && x.data.sig === sig; })) { KFO.toast('That statement is already added', 'warn'); return; }
    var by = String(r.saved_by || '').split('@')[0];
    fz.ms.push({ id: uid(), name: (r.source || 'Merchant Statement Processor · ' + CH[ch].tab) + ' · ' + dd(sd) + ' (saved)', size: got.size, fromSheet: true,
                 meta: { sd: sd, status: 'Saved copy' + (by ? ' by ' + by : '') + ' · net ' + KFO.money(Number(r.net_cents || 0) / 100), type: '', rows: rows.length - 1, told: r.rows_n },
                 data: { sig: sig, csv: true, sheets: [{ name: CH[ch].tab, rows: rows }] } });
    KFO.log('Loaded a saved statement', CH[ch].tab + ' · ' + dd(sd) + ' · ' + (rows.length - 1) + ' rows');
  } catch (e) { KFO.toast(e.message || String(e), 'bad'); }
  finally { btn.disabled = false; S.loading = false; render(); }
}

/* =========================== 1 · build =========================== */
function kindOf(t) {
  var any = false, inst = true;
  for (var r = t.hi + 1; r < t.rows.length; r++) {
    var mid = nmid(cellAt(t.rows[r], t.m.mid)); if (!mid) continue;
    any = true; if (!isInst(mid)) { inst = false; break; }
  }
  return any && inst ? 'tkst' : 'ms';
}
/** a statement line, however its source writes it (the bank's csv or the sheet) */
function lineKey(sd, mid, card, td, appr, net) { return [sd, mid, String(card || '').replace(/\s+/g, ''), td, String(appr || '').trim().replace(/^0+(?=.)/, ''), net].join('~'); }
/** ch0, fz0: another channel / other files than the boxes (js/recv-nbe.js reads the received statements with it) */
function build(ch0, fz0) {
  var ch = ch0 || S.ch, C = CH[ch], fz = fz0 || F();
  var res = { ch: ch, rows: [], mids: [], by: {}, sdates: {}, drop: { cur: {}, other: 0, totals: 0, notInst: 0, psp: {} }, checks: [], dup: 0, twice: [], ask: [], items: [], files: [] };
  var ties = {}, seen = {}, dups = [], ex = exclSet();
  var take = function (it) {
    ties[it.tieKey].got += it.net;
    if (it.sd) res.sdates[it.sd] = (res.sdates[it.sd] || 0) + 1;
    var b = res.by[it.bk];
    if (!b) { b = res.by[it.bk] = { mid: it.mid, name: it.out[0], kind: it.kind, cur: it.out[5], n: 0, amt: 0, comm: 0, net: 0 }; res.mids.push(b); }
    b.n++; b.amt += it.amt; b.comm += it.comm; b.net += it.net;
  };
  fz.ms.concat(C.tk ? fz.tk : []).forEach(function (fe) {
    if (!fe.data) return;
    var t = msTable(fe.data.sheets);
    if (!t) { fe.kind = null; res.checks.push(['bad', esc(fe.name) + ': no merchant statement columns in it (Merchant Number, Trans. Net Value).']); return; }
    fe.kind = !C.tk ? 'ms' : ch === 'pos' ? (fz.tk.indexOf(fe) >= 0 ? 'tkst' : 'ms') : kindOf(t);
    if (t.rawTk) res.rawTk = (res.rawTk || 0) + 1;
    var m = t.m, n = 0, tkHead = {};
    for (var r = t.hi + 1; r < t.rows.length; r++) {
      var row = t.rows[r]; if (!filled(row)) continue;
      var g = function (k) { return cellAt(row, m[k]); };
      var midRaw = sv(g('mid')); if (!midRaw) continue;
      var mid = nmid(midRaw), sdRaw = g('sdate'), sd = pdate(sdRaw);
      var tieKey = fe.id + '|' + sd + '|' + mid;
      if (t.rawTk) {   /* raw TKST: name and address sit on the MID's total line only; the rows have no currency */
        var hd = tkHead[mid] || (tkHead[mid] = {});
        ['name', 'addr1', 'addr2'].forEach(function (k) { if (sv(g(k)) !== '') hd[k] = g(k); });
        g = (function (g0, hd) { return function (k) { var v = g0(k); if ((v === null || v === undefined || String(v).trim() === '') && hd[k] !== undefined) return hd[k]; if (k === 'cur' && (v === null || v === undefined || String(v).trim() === '')) return 'EGP'; return v; }; })(g, hd);
      }
      if (!sv(g('card')) && !sv(g('tdate'))) {
        res.drop.totals++;
        if (m.statNet !== undefined && sv(g('statNet')) !== '') (ties[tieKey] = ties[tieKey] || { want: null, got: 0, kept: false, mid: midRaw, name: sv(g('name')) }).want = cents(g('statNet'));
        continue;
      }
      var cur = String(sv(g('cur'))).toUpperCase();
      if (fe.kind === 'ms') {
        if (cur !== 'EGP') { res.drop.cur[cur || '(blank)'] = (res.drop.cur[cur || '(blank)'] || 0) + 1; continue; }
        if (!C.ms.test(mid)) { res.drop.other++; continue; }
      } else if (!C.inst(mid)) { res.drop.notInst++; continue; }
      if (ex[mid]) { var px = res.drop.psp[mid] || (res.drop.psp[mid] = { raw: midRaw, n: 0, net: 0 }); px.n++; px.net += cents(g('net')); continue; }   /* PSP MIDs (Settings) never go to Kashier's recon tool (Jimy 2026-12-23) */
      var appr = sv(g('appr')) !== '' ? g('appr') : g('batch');
      if (/^\d(\.\d+)?E\+?\d+$/i.test(String(sv(appr)))) res.sciAppr = (res.sciAppr || 0) + 1;
      var out = [outText(g('name')), outText(g('addr1')), outText(g('addr2')), outText(sdRaw, 'sdate'), outText(midRaw), outText(g('cur')), outText(g('card')), outText(g('tdate')), outText(appr), amtText(g('amt')), outText(g('comm')), netText(g('net'))];
      /* same statement date, MID, card, date, approval, amount, commission and net = the same transaction twice: held back (Jimy 2026-12-17) */
      var key = out.slice(3, 12).join('|'), it = { out: out, amt: cents(g('amt')), comm: cents(g('comm')), net: cents(g('net')), sd: sd, bk: mid + '|' + fe.kind, mid: midRaw, kind: fe.kind, tieKey: tieKey };
      var tie = ties[tieKey] || (ties[tieKey] = { want: null, got: 0, kept: false, mid: midRaw, name: sv(g('name')) });
      tie.kept = true;
      /* …unless the bank's file gives each its own ARN: two transactions that look alike, both real (Jimy 2026-12-30).
         The Google Sheet has no ARN column: S.twice is what the bank's file in Drive said about that line (js/recv-nbe.js) */
      var arn = String(sv(g('arn'))).replace(/\D/g, ''), sn = seen[key]; if (arn.length < 15) arn = '';
      it.nm = mid; it.arn = arn; it.ck = lineKey(sd, mid, sv(g('card')), pdate(g('tdate')), sv(appr), it.net); res.items.push(it);
      if (sn) {
        if ((arn && !sn.blank && !sn.arns[arn]) || sn.n < ((S.twice || {})[it.ck] || 1)) { sn.n++; res.twice.push(it); }
        else { it.dup = true; dups.push(it); res.rows.push(it); if (!arn || sn.blank) res.ask.push(it); continue; }
      } else sn = seen[key] = { n: 1, arns: {}, blank: false };
      if (arn) sn.arns[arn] = 1; else sn.blank = true;
      res.rows.push(it); n++;
      if (isCR(g('amt')) || isCR(g('net'))) { res.crN = (res.crN || 0) + 1; res.crT = (res.crT || 0) + it.net; }
      take(it);
    }
    res.files.push({ name: fe.name, kind: fe.kind, kept: n });
    if (fe.fromSheet && fe.meta) {
      var mt = fe.meta;
      if (mt.told !== null && mt.told !== undefined) res.checks.push([mt.told === mt.rows ? 'ok' : 'bad', mt.told === mt.rows ? 'All ' + KFO.num(mt.rows) + ' rows the processor reported are here (' + esc(mt.status) + ').' : 'The processor reported ' + KFO.num(mt.told) + ' rows but the tab has ' + KFO.num(mt.rows) + '.']);
      if (mt.sd && Object.keys(res.sdates).length && !res.sdates[mt.sd]) res.checks.push(['warn', 'The processor says ' + dd(mt.sd) + ' but the rows carry ' + Object.keys(res.sdates).map(dd).join(', ') + '.']);
    }
  });
  /* a repeat never goes to the Tool file, even when the bank's own total line counts it twice (Jimy 2026-12-23: delete it);
     that MID's total then differs by the repeat only, which is said instead of a mismatch */
  var dupBy = {}; dups.forEach(function (d) { (dupBy[d.tieKey] = dupBy[d.tieKey] || []).push(d); });
  Object.keys(dupBy).forEach(function (k) {
    var x = ties[k], extra = dupBy[k].reduce(function (a, d) { return a + d.net; }, 0);
    if (x.want !== null && x.got !== x.want && x.got + extra === x.want) { x.byDup = true; dupBy[k].forEach(function (d) { d.real = true; }); }
  });
  var cut = dups.filter(function (d) { return d.dup; }), real = dups.filter(function (d) { return d.real; });
  res.rows = res.rows.filter(function (it) { return !it.dup; }).map(function (it) { return it.out; });
  res.dup = cut.length; res.dupRows = cut.map(function (d) { return d.out; });
  var dupLine = function (d) { return esc(d.out[0]) + ' · ' + esc(d.out[4]) + ' · card ' + esc(d.out[6]) + ' · approval ' + esc(d.out[8]) + ' · ' + KFO.money(d.amt / 100); };
  var tied = 0, off = [];
  Object.keys(ties).forEach(function (k) { var x = ties[k]; if (!x.kept || x.want === null) return; if (x.want === x.got || x.byDup) tied++; else off.push(x); });
  off.forEach(function (x) { res.checks.push(['bad', 'MID ' + esc(x.mid) + ' (' + esc(x.name) + '): its rows add up to ' + fm(x.got) + ' but the bank’s total line says ' + fm(x.want) + '.']); });
  if (tied && !off.length) res.checks.push(['ok', 'Every MID adds up to the bank’s own total line in the file (' + tied + ' MID' + (tied > 1 ? 's' : '') + ').']);
  var sds = Object.keys(res.sdates).sort();
  if (sds.length > 1) { var run = sds.every(function (d, i) { return !i || addDays(sds[i - 1], 1) === d; });
    res.checks.push([run ? 'info' : 'warn', (run ? sds.length + ' days together (weekend), one file for Kashier: ' : 'More than one statement date, with a gap: ') + sds.map(function (d) { return dd(d) + ' (' + res.sdates[d] + ' rows)'; }).join(' · ') + '.']); }
  if (res.crN) res.checks.push(['ok', res.crN + ' refund line' + (res.crN > 1 ? 's' : '') + ' marked CR ' + (res.crN > 1 ? 'were' : 'was') + ' written as minus (' + KFO.money(res.crT / 100) + '), so Kashier’s recon tool reads ' + (res.crN > 1 ? 'them' : 'it') + ' as refunds.']);
  if (res.sciAppr) res.checks.push(['bad', res.sciAppr + ' approval code' + (res.sciAppr > 1 ? 's are' : ' is') + ' written like 9.38E+04 in the file: Excel cut the digits when the file was saved, so the real code can’t be read back. Use the merchant statement as it came from the bank (not opened and saved in Excel).']);
  if (res.rawTk) res.checks.push(['ok', res.rawTk + ' installment file' + (res.rawTk > 1 ? 's' : '') + ' in the bank’s TKST layout ' + (res.rawTk > 1 ? 'were' : 'was') + ' turned into merchant statement rows (name and address from the MID’s total line, currency EGP).']);
  if (cut.length) res.checks.push(['warn', cut.length + ' repeated row' + (cut.length > 1 ? 's were' : ' was') + ' left out of the file (same MID, card, date, approval, amount and commission as a row above it), ' + KFO.money(cut.reduce(function (a, d) { return a + d.amt; }, 0) / 100) + ':<br>' + cut.slice(0, 20).map(dupLine).join('<br>') + (cut.length > 20 ? '<br>+ ' + (cut.length - 20) + ' more' : '')]);
  if (real.length) res.checks.push(['warn', real.length + ' of them ' + (real.length > 1 ? 'are' : 'is') + ' counted twice in the bank’s own total line too, so the bank may have paid ' + (real.length > 1 ? 'them' : 'it') + ' twice — left out all the same; step 2 compares with the bank statement and gives the row back if both were paid:<br>' + real.slice(0, 20).map(dupLine).join('<br>')]);
  if (res.twice.length) res.checks.push(['ok', res.twice.length + ' row' + (res.twice.length > 1 ? 's look' : ' looks') + ' repeated but the bank’s file gives ' + (res.twice.length > 1 ? 'each its' : 'it its') + ' own reference (ARN), so ' + (res.twice.length > 1 ? 'they are separate transactions' : 'it is a separate transaction') + ' and kept in the file:<br>' + res.twice.slice(0, 20).map(dupLine).join('<br>')]);
  var psp = Object.keys(res.drop.psp);
  if (psp.length) res.checks.push(['info', 'PSP MIDs left out of the file (MIDs list in Settings): ' + psp.map(function (k) { var x = res.drop.psp[k]; return esc(x.raw) + ' · ' + x.n + ' row' + (x.n > 1 ? 's' : '') + ' · ' + fm(x.net); }).join(' — ') + '.']);
  if (res.drop.notInst) res.checks.push(['warn', res.drop.notInst + ' row(s) in the installment files are not installment MIDs and were left out.']);
  var cur = Object.keys(res.drop.cur).map(function (c) { return c + ' ' + res.drop.cur[c]; }).join(' · '), gone = [];
  if (cur) gone.push('other currencies (' + cur + ')');
  if (res.drop.other) gone.push(res.drop.other + ' rows of MIDs that don’t start with ' + C.ms.source.replace(/[\^\\]/g, ''));
  if (res.drop.totals) gone.push(res.drop.totals + ' bank total lines');
  if (gone.length) res.checks.push(['info', 'Left out: ' + gone.join(', ') + '.']);
  if (C.tk && !fz.tk.length) res.checks.push(['info', 'No installment files added.']);
  return res;
}
function csvText(rows) { return [OUT_HDR].concat(rows).map(function (r) { return r.map(csvCell).join(','); }).join('\r\n') + '\r\n'; }
/** the POS upload workbook: numbers as numbers, approval codes with letters or a leading zero as text */
function xlsxRows(rows) {
  var num = function (s) { s = String(s == null ? '' : s).trim(); if (!s) return null; if (/CR/i.test(s)) return cents(s) / 100; var n = Number(s.replace(/,/g, '')); return isFinite(n) ? n : s; };
  return rows.map(function (o) { var a = String(o[8] == null ? '' : o[8]).trim(); return [o[0], o[1] || null, o[2] || null, o[3], o[4], o[5], o[6], o[7], /^\d{1,15}$/.test(a) ? Number(a) : (a || null), num(o[9]), num(o[10]), num(o[11])]; });
}
function renderBuild() {
  var C = CH[S.ch], fz = F(), box = $('bOut');
  $('srcTab').textContent = C.tab;
  if (ST.list[S.ch] === null) { ST.list[S.ch] = []; listSaved(S.ch, true); } else paintDates();
  $('dTk').hidden = !C.tk; 
  var src = fz.ms.filter(function (x) { return x.fromSheet; })[0];
  if (!S.loading) $('srcInfo').textContent = src && src.meta ? 'Loaded ' + KFO.num(src.meta.rows) + ' rows' + (src.meta.sd ? ' for ' + dd(src.meta.sd) : '') + (src.meta.status ? ' · ' + src.meta.status : '') : 'Loads the statement the automation prepared, with no copy and paste.';
  if (!fz.ms.length && !(C.tk && fz.tk.length)) {
    box.innerHTML = '<div class="k-card"><div class="k-card-b"><ol class="nb-steps">' +
      (S.ch === 'pos' ? '<li>Load the POS tab from the Merchant Statement Processor sheet, or add its file, then the installment files (TKST …_mer3).</li>' : '<li>Add the merchant statement from the bank, then the installment files.</li>') +
      '<li>Download the file and upload it to Kashier’s recon tool, as you do today.</li>' +
      '<li>Bring the tool’s export and the NBE bank statement to step 2.</li></ol></div></div>';
    S.lastBuild = null; return;
  }
  var b = build(); S.lastBuild = b;
  if (window.NBRECV && b.ask.length) NBRECV.repeats(b);   /* a repeat with no ARN to tell: ask the bank's file in Drive */
  if (window.NBEMail) NBEMail.paintMissing();   /* a statement file added by hand closes its "didn’t arrive" day */
  var tot = b.mids.reduce(function (a, x) { a.n += x.n; a.amt += x.amt; a.comm += x.comm; a.net += x.net; return a; }, { n: 0, amt: 0, comm: 0, net: 0 });
  var nMs = b.mids.filter(function (x) { return x.kind === 'ms'; }), nTk = b.mids.filter(function (x) { return x.kind === 'tkst'; });
  var sds = Object.keys(b.sdates).sort(), h = window.NBDONE ? NBDONE.html(b.ch, sds, 'b|' + b.ch + '|' + F().ms.map(function (x) { return x.id; }).join()) : '';   /* done before? next day (js/done-nbe.js) */
  h += '<div class="k-stats">' +
    stat('Rows for upload', KFO.num(b.rows.length), C.tk ? nMs.reduce(function (a, x) { return a + x.n; }, 0) + ' merchant statement · ' + nTk.reduce(function (a, x) { return a + x.n; }, 0) + ' installments' : 'NBE POS') +
    stat('Net value', fm(tot.net), 'Amount ' + fm(tot.amt) + ' · commission ' + fm(tot.comm)) +
    stat('MIDs', KFO.num(b.mids.length), C.tk ? nMs.length + (S.ch === 'pos' ? ' POS · ' : ' online · ') + nTk.length + ' installment' : 'starting 1555') +
    stat('Statement date', sds.length ? sds.map(dd).join(', ') : '—', sds.length ? 'bank value date ' + sds.map(function (d) { return dd(addDays(d, -1)); }).join(', ') : '') + '</div>';
  h += notesHtml(b.checks);
  h += '<div class="k-card"><div class="k-card-h"><div><div class="k-eyebrow">For Kashier’s recon tool</div><h2 style="margin-top:2px;font-size:15px">Merchant statement file</h2></div><span class="k-spacer"></span>' +
    '<div class="nb-actions"><button class="k-btn k-btn-primary" type="button" id="bDl"' + (b.rows.length ? '' : ' disabled') + '>Download ' + (C.out === 'xlsx' ? 'Excel' : 'CSV') + '</button></div></div>';
  var show = b.mids.length > 400 ? b.mids.slice(0, 400) : b.mids, fold = b.mids.length > 40;
  h += (fold ? '<details class="nb-more"><summary>Per MID (' + KFO.num(b.mids.length) + ')</summary>' : '') + '<div class="k-tablewrap"><table class="k-table"><thead><tr><th>Merchant</th><th>MID</th><th>Currency</th><th class="k-n">Rows</th><th class="k-n">Amount</th><th class="k-n">Commission</th><th class="k-n">Net value</th></tr></thead><tbody>';
  show.forEach(function (x) {
    h += '<tr><td>' + esc(x.name) + (x.kind === 'tkst' ? ' <span class="k-badge k-badge-info">Installment</span>' : '') + '</td><td class="k-num">' + esc(x.mid) + '</td><td>' + esc(x.cur) + '</td><td class="k-n">' + KFO.num(x.n) + '</td><td class="k-n">' + fm(x.amt) + '</td><td class="k-n">' + fm(x.comm) + '</td><td class="k-n">' + fm(x.net) + '</td></tr>';
  });
  if (show.length < b.mids.length) h += '<tr><td colspan="7" class="k-sm k-faint">+ ' + (b.mids.length - show.length) + ' more MIDs in the file</td></tr>';
  h += '</tbody><tfoot><tr><td>Total</td><td></td><td></td><td class="k-n">' + KFO.num(tot.n) + '</td><td class="k-n">' + fm(tot.amt) + '</td><td class="k-n">' + fm(tot.comm) + '</td><td class="k-n">' + fm(tot.net) + '</td></tr></tfoot></table></div>' + (fold ? '</details>' : '') + '</div>';
  box.innerHTML = h;
  if (window.NBDONE) NBDONE.wire(box);
  if ($('bDl')) $('bDl').onclick = downloadBuild;
}
function stat(k, v, m) { return '<div class="k-stat"><div class="k-k">' + esc(k) + '</div><div class="k-v">' + esc(v) + '</div><div class="k-m">' + esc(m || '') + '</div></div>'; }
function notesHtml(list) { return list.length ? '<div class="nb-checks">' + list.map(function (c) { return '<div class="k-note ' + (c[0] === 'info' ? '' : c[0]) + '">' + c[1] + '</div>'; }).join('') + '</div>' : ''; }
/** 17 Dec 2026 → 17_Dec_2026 · weekend 17, 18, 19 Dec → 17_18_19_Dec_2026 (month and year written once when they are the same) */
function toolDays(sds) {
  var p = sds.map(function (d) { return dmy(d).split('-'); }), out = [];
  p.forEach(function (x, i) { var n = p[i + 1]; out.push(n && n[1] === x[1] && n[2] === x[2] ? x[0] : x.join('_')); });
  return out.join('_');
}
async function downloadBuild() {
  var b = S.lastBuild; if (!b || !b.rows.length) return;
  /* a page opened before the latest fix would write the file with old rules (js/fresh-nbe.js) */
  if (window.NBFRESH && await NBFRESH.stale()) { KFO.toast('This page is older than the site. Press Reload at the top, then download again.', 'warn'); return; }
  var C = CH[b.ch], sds = Object.keys(b.sdates).sort(), net = b.mids.reduce(function (a, x) { return a + x.net; }, 0);
  if (C.out === 'xlsx') {
    var name = 'Tool_' + (b.ch === 'pos' ? 'POS' : 'Online') + '_NBE_' + (sds.length ? toolDays(sds) : 'statement') + '.xlsx';
    $('bDl').disabled = true;
    try { await SHEET.writeZ([{ name: 'Sheet1', head: OUT_HDR, rows: xlsxRows(b.rows), plain: true }], name); }
    finally { $('bDl').disabled = false; }
  } else {
    var tag = sds.length ? (sds.length > 1 ? sds[0] + '_to_' + sds[sds.length - 1] : sds[0]) : 'statement';
    SHEET.save(new Blob([csvText(b.rows)], { type: 'text/csv' }), 'NBE_Online_Merchant_Statement_' + tag + '.csv');
  }
  KFO.log('Merchant statement file', C.name + ' · ' + (sds.map(dd).join(', ') || 'no date') + ' · ' + b.rows.length + ' rows · ' + b.mids.length + ' MIDs · net ' + fm(net));
  KFO.toast('Downloaded. Upload it to Kashier’s recon tool.');
}

/* ======================= 2 · reconciliation ======================= */
/* files: the month card (js/auto-nbe.js) reads them one by one; otherwise what is in step 2's box */
function msTx(ch, files) {
  var C = CH[ch], out = { tx: [], notes: [], kashier: false, outside: 0, nodate: 0, dupTx: 0, excl: {}, drop: [], dups: [] }, ex = exclSet();
  var ids = {};
  (files || S.f[ch].rm).forEach(function (fe) {
    if (!fe.data) return;
    var t = msTable(fe.data.sheets);
    if (!t) { out.notes.push(['bad', esc(fe.name) + ': no merchant statement columns in it.' + (bankTable(fe.data.sheets) ? ' It looks like a bank statement — add it on the right.' : '')]); return; }
    var m = t.m, isK = m.ktx !== undefined || m.kmid !== undefined, raw = m.statNet !== undefined;
    if (isK) out.kashier = true;
    var sdMdy = colIsMdy(t.rows, t.hi + 1, m.sdate), tdMdy = colIsMdy(t.rows, t.hi + 1, m.tdate);
    for (var r = t.hi + 1; r < t.rows.length; r++) {
      var row = t.rows[r]; if (!filled(row)) continue;
      var g = function (k) { return cellAt(row, m[k]); };
      var midRaw = sv(g('mid')); if (!midRaw) continue;
      if (raw && !sv(g('card')) && !sv(g('tdate'))) continue;
      var mid = nmid(midRaw);
      if (ex[mid]) { var e = out.excl[mid] || (out.excl[mid] = { raw: midRaw, n: 0, net: 0 }); e.n++; e.net += cents(g('net')); continue; }
      if (!C.rec(mid) || (!isInst(mid) && String(sv(g('cur'))).toUpperCase() !== 'EGP' && sv(g('cur')) !== '')) { out.outside++; continue; }
      var sd = pdate(g('sdate'), sdMdy); if (!sd) { out.nodate++; continue; }
      var kt = String(sv(g('ktx'))), kid = String(sv(g('kid')));
      var idk = isK ? (kid || kt) : '';
      var st = String(sv(g('status'))).toUpperCase().replace(/[\s-]+/g, '_');
      var kmid = String(sv(g('kmid'))), nm = isK && (st === 'NOT_MATCHED' || !kmid || !kt);
      var nmName = String(sv(g('name')));
      /* duplicates and PSP rows Kashier marked (Comments) or the team already knows (js/drop-nbe.js) */
      var cmt = String(sv(g('cmt'))), dw = nm && window.NBDROP ? NBDROP.why(kid, cmt) : '';
      if (dw) { out.drop.push({ why: dw, kid: kid, mid: midRaw, sd: sd, net: cents(g('net')), cmt: !!NBDROP.fromComment(cmt) }); continue; }
      var dupAt = idk && ids[idk] !== undefined ? ids[idk] : -1;
      if (dupAt >= 0) { out.dupTx++; if (!(out.tx[dupAt].nm && !nm)) continue; }   /* the same Kashier row twice: keep the matched copy */
      var tx = { sd: sd, mid: mid, midRaw: midRaw, bname: isK ? (nm ? nmName : '') : nmName, kname: isK && !nm ? nmName : '', kmid: kmid, ktx: kt, kid: kid, status: st, nm: nm,
        card: String(sv(g('card'))), td: pdate(g('tdate'), tdMdy), appr: String(sv(g('appr')) !== '' ? sv(g('appr')) : sv(g('batch'))), amt: cents(g('amt')), net: cents(g('net')), cur: String(sv(g('cur'))),
        row: row, head: t.rows[t.hi], m: m, src: raw && !isK ? t.rows : null };   /* the statement row as it came, for the bank email (src: the bank's own file, whole) */
      if (dupAt >= 0) out.tx[dupAt] = tx; else { if (idk) ids[idk] = out.tx.length; out.tx.push(tx); }
    }
  });
  if (window.NBDROP) {
    var fd = NBDROP.fileDups(out.tx); out.tx = fd.keep; out.dups = fd.dropped;
    fd.dropped.forEach(function (t) { out.drop.push({ why: 'dup', kid: t.kid, mid: t.midRaw, sd: t.sd, net: t.net }); });
    NBDROP.learn(out.drop.filter(function (d) { return d.cmt; }));
    var dn = { dup: [0, 0], psp: [0, 0] }; out.drop.forEach(function (d) { dn[d.why][0]++; dn[d.why][1] += d.net; });
    if (out.drop.length) out.notes.push(['info', 'Left out of Kashier’s not matched: ' + [['dup', 'duplicate'], ['psp', 'PSP']].filter(function (w) { return dn[w[0]][0]; }).map(function (w) { var v = dn[w[0]]; return v[0] + ' ' + w[1] + ' row' + (v[0] > 1 ? 's' : '') + ' · ' + fm(v[1]); }).join(' — ') + '.']);
  }
  var sci = out.tx.filter(function (t) { return /^\d(\.\d+)?E\+?\d+$/i.test(t.appr); }).length;
  if (sci) out.notes.push(['warn', sci + ' approval code' + (sci > 1 ? 's look' : ' looks') + ' like 9.38E+04: the file was opened and saved in Excel, which cut the digits. Ask for Kashier’s export as it came.']);
  if (out.dupTx) out.notes.push(['warn', out.dupTx + ' transaction(s) appeared twice (same Kashier row ID) and were counted once' + (out.tx.length ? ' — the matched copy is kept' : '') + '.']);
  if (out.outside) out.notes.push([out.tx.length ? 'info' : 'warn', out.outside + ' row(s) outside NBE ' + C.name + ' (other MIDs or currencies) were left out.' + (!out.tx.length ? ' Is this the ' + (ch === 'pos' ? 'Online' : 'POS') + ' file?' : '')]);
  if (out.nodate) out.notes.push(['warn', out.nodate + ' row(s) have no readable statement date and were left out.']);
  var xs = Object.keys(out.excl);
  if (xs.length) out.notes.push(['info', 'Left out (MIDs list in Settings): ' + xs.map(function (k) { var e = out.excl[k]; return esc(e.raw) + ' · ' + e.n + ' row' + (e.n > 1 ? 's' : '') + ' · ' + fm(e.net); }).join(' — ') + '.']);
  return out;
}
var SETTLE = /^(Credit|Debit)\s+Batch\s+EOD\s+File\s*-\s*(.+)$/i, MIDTOK = /^(\d{8,}|IN[A-Z0-9]{4,})$/i;
function bankData(ch, files) {
  var C = CH[ch], out = { lines: [], other: [], meta: [], notes: [], dup: 0, exN: 0, exT: 0 }, ex = exclSet();
  var refs = {};
  (files || S.f[ch].bk).forEach(function (fe) {
    if (!fe.data) return;
    var t = bankTable(fe.data.sheets);
    if (!t) { out.notes.push(['bad', esc(fe.name) + ': no bank statement columns in it (Value Date, Description, Amount).' + (msTable(fe.data.sheets) ? ' It looks like a merchant statement — add it on the left.' : '')]); return; }
    var meta = {};
    t.rows.slice(0, t.hi).forEach(function (r) { var k = sv(cellAt(r, 0)), v = sv(cellAt(r, 1)); if (k && v !== '') meta[nk(k)] = v; });
    var acct = String(meta.accountnumber || '').replace(/\D/g, '');
    out.meta.push({ file: fe.name, acct: acct, from: pdate(meta.fromdate || ''), to: pdate(meta.todate || '') });
    var c = t.c;
    for (var r = t.hi + 1; r < t.rows.length; r++) {
      var row = t.rows[r]; if (!filled(row)) continue;
      var desc = String(sv(cellAt(row, c.desc))), vd = pdate(cellAt(row, c.vd)), td = pdate(cellAt(row, c.td));
      var credit, amt;
      if (c.dc >= 0) { credit = /^c/i.test(String(sv(cellAt(row, c.dc)))); amt = Math.abs(cents(cellAt(row, c.amt))); }
      else if (c.cr >= 0) { var cc = cents(cellAt(row, c.cr)), dc_ = cents(cellAt(row, c.dr)); credit = cc > 0; amt = credit ? cc : Math.abs(dc_); }
      else { var a = cents(cellAt(row, c.amt)); credit = a > 0; amt = Math.abs(a); }
      if (!vd && !td) continue;
      var ref = String(sv(cellAt(row, c.ref)));
      var rk = ref ? ref + '|' + vd + '|' + amt + '|' + credit : '';
      if (rk) { if (refs[rk]) { out.dup++; continue; } refs[rk] = 1; }
      var mt = SETTLE.exec(desc), tok = null, name = '';
      if (mt) { var body = mt[2].trim(), toks = body.split(/\s+/); tok = toks[toks.length - 1]; if (MIDTOK.test(tok)) name = body.slice(0, body.length - tok.length).trim(); else tok = null; }
      var line = { vd: vd || td, td: td || vd, ref: ref, desc: desc, amt: credit ? amt : -amt, dc: credit ? 'Cr' : 'Dr', file: fe.name, cur: c.cur >= 0 ? String(sv(cellAt(row, c.cur))) : '' };
      if (tok) { var mid = nmid(tok); line.mid = mid; line.midRaw = tok; line.name = name; line.inScope = C.rec(mid); if (ex[mid]) { out.exN++; out.exT += line.amt; continue; } out.lines.push(line); }
      else out.other.push(line);
    }
  });
  if (out.dup) out.notes.push(['info', out.dup + ' bank line(s) were in two statements and are counted once.']);
  if (out.exN) out.notes.push(['info', out.exN + ' bank line' + (out.exN > 1 ? 's' : '') + ' of MIDs on the Settings list left out (' + fm(out.exT) + ').']);
  var a4 = (out.meta.filter(function (x) { return x.acct; })[0] || {}).acct;
  if (a4 && !files) { var st = settings(); if (st.acct[ch] !== a4.slice(-4)) { st.acct[ch] = a4.slice(-4); lsSet(SETTINGS, st); } }
  return out;
}
var ORDER = { ours: -1, unpaid: 0, diff: 1, bank: 2, nocover: 3, ok: 4 };
var LABEL = { ours: ['warn', 'Received, not in Kashier’s export'], ok: ['ok', 'Matched'], unpaid: ['bad', 'Not paid by the bank'], bank: ['warn', 'Missing from merchant statement'], diff: ['bad', 'Amount differs'], nocover: ['mute', 'Not in bank statement'] };
function reconcile(ch, ms, bk) {
  var sds = uniq(ms.tx.map(function (t) { return t.sd; })).sort();
  return sds.map(function (sd) {
    var vd = S.vd[ch][sd] || addDays(sd, -1);
    var msBy = {}, bkBy = {}, nm = [], kst = {};
    ms.tx.forEach(function (t) {
      if (t.sd !== sd) return;
      var g = msBy[t.mid] || (msBy[t.mid] = { raw: t.midRaw, net: 0, cr: 0, n: 0, tx: [], bn: {}, kn: {}, km: {} });
      g.net += t.net; if (t.net < 0) g.cr += t.net; g.n++; g.tx.push(t);
      if (t.bname) g.bn[t.bname] = 1; if (t.kname) g.kn[t.kname] = 1; if (t.kmid) g.km[t.kmid] = 1;
      if (t.nm) nm.push(t);
      if (t.status) kst[t.status] = (kst[t.status] || 0) + 1;
    });
    var off = [];
    bk.lines.forEach(function (l) {
      if (l.vd !== vd) return;
      if (!l.inScope) { off.push(l); return; }
      var g = bkBy[l.mid] || (bkBy[l.mid] = { raw: l.midRaw, name: l.name, amt: 0, list: [] });
      g.amt += l.amt; g.list.push(l);
    });
    bk.other.forEach(function (l) { if (l.vd === vd) off.push(l); });
    off.sort(function (a, b) { return a.td < b.td ? -1 : a.td > b.td ? 1 : 0; });
    var covered = Object.keys(bkBy).length > 0;
    var mids = Object.keys(msBy).concat(Object.keys(bkBy).filter(function (k) { return !msBy[k]; }));
    var lines = mids.map(function (mid) {
      var m = msBy[mid], b = bkBy[mid], st;
      if (!covered) st = 'nocover';
      else if (m && b) st = m.net === b.amt ? 'ok' : 'diff';
      else st = m ? 'unpaid' : 'bank';
      var L = { mid: mid, raw: (b && b.raw) || (m && m.raw) || mid, bname: (b && b.name) || (m ? Object.keys(m.bn)[0] || '' : ''),
        knames: m ? Object.keys(m.kn) : [], kmids: m ? Object.keys(m.km) : [], ms: m ? m.net : null, bank: b ? b.amt : null,
        diff: (m ? m.net : 0) - (b ? b.amt : 0), n: m ? m.n : 0, cr: m ? m.cr : 0, st: st, tx: m ? m.tx : [], credits: b ? b.list : [] };
      L.hint = hint(L, sd, vd, ms, bk);
      return L;
    });
    lines.sort(function (a, b) { return ORDER[a.st] - ORDER[b.st] || (a.raw < b.raw ? -1 : a.raw > b.raw ? 1 : 0); });
    var count = { ok: 0, unpaid: 0, bank: 0, diff: 0, nocover: 0, ours: 0 };
    lines.forEach(function (l) { count[l.st]++; });
    var msNet = lines.reduce(function (a, l) { return a + (l.ms || 0); }, 0), bankNet = lines.reduce(function (a, l) { return a + (l.bank || 0); }, 0);
    var nmTot = nm.reduce(function (a, t) { return a + t.net; }, 0), bankCr = 0, bankDr = 0;
    Object.keys(bkBy).forEach(function (k) { bkBy[k].list.forEach(function (l) { if (l.amt > 0) bankCr += l.amt; else bankDr -= l.amt; }); });
    return { ch: ch, sd: sd, vd: vd, auto: !S.vd[ch][sd], covered: covered, lines: lines, count: count, msNet: msNet, bankNet: bankNet, bankCr: bankCr, bankDr: bankDr, off: off, nm: nm, nmTot: nmTot, kst: kst };
  });
}
/** POS chargebacks: bank debits read as chargebacks (NBR.isCb, the same rule as the Risk email). They get
    their own part of the reconciliation; they are not in the statement − bank difference (Jimy, 2026-12-23) */
function isCbLine(R, o) { return R.ch === 'pos' && o.amt < 0 && !!window.NBR && NBR.isCb(o); }
function cbOf(R) { return R.off.filter(function (o) { return isCbLine(R, o); }); }
function restOf(R) { return R.off.filter(function (o) { return !isCbLine(R, o); }); }
function cbSum(list) { return list.reduce(function (a, o) { return a - o.amt; }, 0); }
/** "…-CB VISA 01112030 - AUTH (111111) - 1111" → approval 111111, card ending 1111 */
function cbKeys(o) { var d = String(o.desc || ''); return { appr: (/AUTH\s*\(\s*(\w+)\s*\)/i.exec(d) || [])[1] || '', card: (/-\s*(\d{4})\s*$/.exec(d) || [])[1] || '' }; }
function cbTable(list) {
  return '<div class="k-tablewrap"><table class="k-table"><thead><tr><th>Bank value date</th><th>Posted</th><th>Description</th><th>Approval</th><th>Card ending</th><th>Reference</th><th class="k-n">Debit</th></tr></thead><tbody>' +
    list.map(function (o) { var k = cbKeys(o); return '<tr><td>' + dd(o.vd) + '</td><td>' + dd(o.td) + '</td><td class="nb-hint">' + esc(o.desc) + '</td><td class="k-num">' + esc(k.appr || '—') + '</td><td class="k-num">' + esc(k.card || '—') + '</td><td class="k-num">' + esc(o.ref) + '</td><td class="k-n">' + fm(-o.amt) + '</td></tr>'; }).join('') + '</tbody></table></div>';
}
function cbHtml(list) {
  return list.length ? '<div class="k-card-h" style="border-top:1px solid var(--k-line)"><b style="font-size:13.5px">Chargebacks</b><span class="k-badge k-badge-warn">' + list.length + ' · ' + fm(cbSum(list)) + '</span><span class="k-sm k-faint">Debited by the bank, not part of the difference.</span></div>' + cbTable(list) : '';
}
/** the Chargebacks tab of the Excel files (plain cells) */
function cbTab(res) {
  var dt = function (iso) { return iso ? new Date(iso + 'T00:00:00') : ''; }, t = { name: 'Chargebacks', head: ['Statement date', 'Bank value date', 'Posted', 'Description', 'Approval', 'Card ending', 'Reference', 'Debit (EGP)'], colStyle: [2, 2, 2, 0, 0, 0, 0, 3], rows: [], plain: true };
  res.forEach(function (R) { cbOf(R).forEach(function (o) { var k = cbKeys(o); t.rows.push([dt(R.sd), dt(R.vd), dt(o.td), o.desc, k.appr, k.card, o.ref, -o.amt / 100]); }); });
  return t;
}
function hint(L, sd, vd, ms, bk) {
  var others = bk.lines.filter(function (c) { return c.inScope && c.mid === L.mid && c.vd !== vd; });
  var otherTxt = function (list) { return list.slice(0, 4).map(function (c) { return dd(c.vd) + ' (' + fm(c.amt) + ')'; }).join(', '); };
  if (L.st === 'nocover') return 'The bank statement has no settlements with value date ' + dd(vd) + '.';
  if (L.st === 'unpaid') {
    var same = others.filter(function (c) { return c.amt === L.ms; })[0];
    if (same) return 'Paid with value date ' + dd(same.vd) + ' (posted ' + dd(same.td) + '), same amount — check the value date.';
    if (others.length) return 'No settlement on ' + dd(vd) + '. Other settlements for this MID: ' + otherTxt(others) + '.';
    return 'No settlement for this MID anywhere in the bank statement.';
  }
  if (L.st === 'bank') {
    var elsewhere = ms.tx.filter(function (t) { return t.mid === L.mid && t.sd !== sd; }).map(function (t) { return t.sd; });
    var s = isInst(L.mid) ? 'Installment MID — its TKST file is not in this merchant statement.' : 'The bank settled it, but it is not in the merchant statement of ' + dd(sd) + '.';
    if (elsewhere.length) s += ' It is in the statement of ' + dd(elsewhere.sort()[0]) + '.';
    return s;
  }
  if (L.st === 'diff') {
    var d = L.diff;
    if (L.cr && Math.abs(d) === Math.abs(L.cr)) return 'The difference equals the refunds (negative lines) in the statement: ' + fm(Math.abs(L.cr)) + '.';
    var cover = others.filter(function (c) { return c.amt === d; })[0];
    if (cover) return 'A settlement of ' + fm(cover.amt) + ' with value date ' + dd(cover.vd) + ' equals the difference.';
    var dr = L.credits.filter(function (c) { return c.amt < 0; });
    if (dr.length) return 'The bank also debited this MID on ' + dd(vd) + ': ' + dr.map(function (c) { return fm(-c.amt); }).join(', ') + '.';
    return d > 0 ? 'The bank paid ' + fm(d) + ' less than the statement.' : 'The bank paid ' + fm(-d) + ' more than the statement.';
  }
  return '';
}
function renderRec() {
  var ch = S.ch, C = CH[ch], fz = F(), box = $('rOut');
  var sig = ch + '|' + fz.rm.map(function (x) { return x.id; }).join() + '|' + fz.bk.map(function (x) { return x.id; }).join() + '|' + JSON.stringify(S.vd[ch]) + '|' + exclList().join();
  var memo = S.memo && S.memo.sig === sig ? S.memo : null;
  var ms = memo ? memo.ms : fz.rm.length ? msTx(ch) : null;
  if (ms && !memo) saveNm(ch, ms);
  var done = ms && window.NBDONE ? NBDONE.html(ch, uniq(ms.tx.map(function (t) { return t.sd; })).sort(), 'r|' + ch + '|' + fz.rm.map(function (x) { return x.id; }).join()) : '';
  if (!fz.rm.length || !fz.bk.length) {
    S.memo = { sig: sig, ms: ms }; S.last = null;
    box.innerHTML = done + (ms ? notesHtml(ms.notes) + nmNotice(ms) : '') + '<div class="k-card"><div class="k-card-b"><ol class="nb-steps">' +
      '<li>Add the ' + C.name + ' merchant statement after Kashier’s recon (its export has the Kashier MID and transaction IDs).</li>' +
      '<li>Add the NBE ' + C.name + ' bank statement that covers the next day.</li>' +
      '<li>Statement date D is matched with bank value date D − 1, MID by MID.</li></ol></div>' +
      (fz.rm.length || fz.bk.length ? '<div class="k-card-b" style="padding-top:0"><div class="k-note">Waiting for the ' + (fz.rm.length ? 'bank statement' : 'merchant statement') + '.</div></div>' : '') + '</div>';
    box.querySelectorAll('[data-gofollow]').forEach(function (b) { b.addEventListener('click', function () { S.nf = 'open'; setTab('follow'); }); });
    if (window.NBDONE) NBDONE.wire(box);
    return;
  }
  var bk = memo && memo.bk ? memo.bk : bankData(ch);
  if (!(memo && memo.res) && window.NBDROP && NBDROP.paidTwice(ms, bk, function (sd) { return S.vd[ch][sd] || addDays(sd, -1); })) saveNm(ch, ms);   /* a "duplicate" the bank paid as well is a real row */
  var res = memo && memo.res ? memo.res : reconcile(ch, ms, bk);
  S.last = { ch: ch, ms: ms, bk: bk, res: res };
  var notes = ms.notes.concat(bk.notes);
  bk.meta.forEach(function (x) { if (x.from || x.to) notes.unshift(['info', 'Bank statement' + (x.acct ? ' for the account ending ' + esc(x.acct.slice(-4)) : '') + ': transactions from ' + dd(x.from) + ' to ' + dd(x.to) + '.']); });
  if (!ms.tx.length) notes.push(['bad', 'No NBE ' + C.name + ' rows found in the merchant statement.']);
  var vds = uniq(bk.lines.filter(function (c) { return c.inScope; }).map(function (c) { return c.vd; })).sort();
  if (!memo || !memo.res) { saveRuns(ch, res); if (window.NBRECV) NBRECV.check(S.last); }
  var h = done + notesHtml(notes);
  if (window.NBRECV) h += NBRECV.html(S.last);   /* differences checked against the statements already received (js/recv-nbe.js) */
  if (window.NBWK) h += NBWK.html(S.last);   /* weekend: the days together (js/weekend-nbe.js) */
  res.forEach(function (R, ri) { h += dayCard(R, ri, vds); });
  if (res.length) h += '<div class="nb-actions"><button class="k-btn" type="button" id="rXl">Download results (Excel)</button><span class="k-sm k-faint">Summary, follow-up, all MIDs, not matched, ' + (ch === 'pos' ? 'chargebacks, ' : '') + 'other bank lines and the bank settlements.</span></div>';
  if (res.length) h += '<div id="nbRtn"></div><div id="nbRep"></div>';
  box.innerHTML = h;
  wireRec();
  if (window.NBWK) NBWK.wire();
  if (window.NBDONE) NBDONE.wire(box);
  if (window.NBR) NBR.paint(S.last);
  if (window.NBRTN) NBRTN.paint(S.last);
  if (window.NBRECV) NBRECV.wire(box);
  S.memo = { sig: sig, ms: ms, bk: bk, res: res };
}
/** Kashier's export alone already says which transactions are NOT_MATCHED */
function nmNotice(ms) {
  var by = {}; ms.tx.forEach(function (t) { if (!t.nm) return; var d = by[t.sd] || (by[t.sd] = { n: 0, t: 0 }); d.n++; d.t += t.net; });
  var days = Object.keys(by).sort(); if (!days.length) return '';
  return '<div class="k-note warn" style="margin-bottom:16px;display:flex;gap:10px;align-items:center;flex-wrap:wrap"><span>NOT_MATCHED in Kashier’s export: ' + days.map(function (d) { return dd(d) + ' — ' + by[d].n + ' transaction' + (by[d].n > 1 ? 's' : '') + ' (' + fm(by[d].t) + ')'; }).join(' · ') + '. Recorded in Follow-up.</span><span class="k-spacer"></span><button class="k-btn k-btn-sm" type="button" data-gofollow="nm">Open the list</button></div>';
}
function dayCard(R, ri, vds) {
  var c = R.count, exc = c.unpaid + c.bank + c.diff, all = R.lines.length;
  var badge = !R.covered ? '<span class="k-badge k-badge-mute">Bank statement doesn’t cover this day</span>'
    : exc ? '<span class="k-badge k-badge-bad">' + exc + ' to follow up</span>' : c.ours ? '' : '<span class="k-badge k-badge-ok">All matched</span>';
  if (c.ours) badge += '<span class="k-badge k-badge-warn">' + c.ours + ' received, not in Kashier’s export</span>';
  var h = '<div class="k-card"><div class="k-card-h"><div><div class="k-eyebrow">' + esc(CH[R.ch].name) + ' statement</div><h2 style="margin-top:2px;font-size:15px">' + dd(R.sd) + '</h2></div>' + badge + (R.nm.length ? '<span class="k-badge k-badge-warn">' + R.nm.length + ' not matched in Kashier</span>' : '') + '<span class="k-spacer"></span>' +
    '<label class="nb-vd">Bank value date ' + vdSelect(R, vds) + (R.auto ? '' : '<button type="button" class="nb-link" data-vdreset="' + R.sd + '">Reset</button>') + '</label></div>';
  h += '<div class="k-card-b"><div class="k-stats">' +
    stat('Merchant statement', fm(R.msNet), R.lines.filter(function (l) { return l.ms !== null; }).length + ' MIDs') +
    stat('Bank settlements', fm(R.bankNet), 'value date ' + dd(R.vd) + (R.bankDr ? ' · credits ' + fm(R.bankCr) + ' − debits ' + fm(R.bankDr) : '')) +
    stat('Difference', signed(R.msNet - R.bankNet), 'statement − bank') +
    stat('MIDs matched', c.ok + ' / ' + all, exc ? c.unpaid + ' not paid · ' + c.diff + ' differ · ' + c.bank + ' missing from statement' : (R.covered ? 'nothing to follow up' : '')) + '</div>';
  var kk = Object.keys(R.kst), cb = cbOf(R), rest = restOf(R);
  if (kk.length) h += '<div class="k-sm k-faint" style="margin-top:12px">Kashier status: ' + kk.sort().map(function (k) { return esc(k) + ' ' + KFO.num(R.kst[k]); }).join(' · ') + '</div>';
  h += '</div>';
  var ex = R.lines.filter(function (l) { return l.st !== 'ok' && l.st !== 'ours'; });   /* 'ours' is not the bank's to answer: it has its own card on top */
  if (ex.length) {
    var canMail = ex.some(function (l) { return l.st !== 'nocover'; });
    h += '<div class="k-card-h" style="border-top:1px solid var(--k-line)"><b style="font-size:13.5px">Follow up with the bank</b><span class="k-sm k-faint">Click a MID to see its transactions.</span><span class="k-spacer"></span>' + (canMail ? '<button class="k-btn k-btn-sm" type="button" data-dlday="' + R.sd + '">Download the sheet</button><button class="k-btn k-btn-sm k-btn-primary" type="button" data-mailday="' + R.sd + '">Email the bank</button>' : '') + '</div>' + table(ex, ri, 'ex', true);
  }
  h += cbHtml(cb);
  if (R.nm.length) h += '<details class="nb-more"><summary>Not matched in Kashier · ' + R.nm.length + ' · ' + fm(R.nmTot) + '</summary>' + nmMini(R.nm) + '</details>';
  h += '<details class="nb-more"' + (ex.length || all > 40 ? '' : ' open') + '><summary>All MIDs (' + all + ')</summary>' + table(R.lines, ri, 'all', false) + '</details>';
  if (rest.length) {
    var cr = rest.filter(function (o) { return o.amt > 0; }).reduce(function (a, o) { return a + o.amt; }, 0), dr = rest.filter(function (o) { return o.amt < 0; }).reduce(function (a, o) { return a - o.amt; }, 0);
    h += '<details class="nb-more"><summary>Other bank lines on value date ' + dd(R.vd) + ' · ' + rest.length + ' · credits ' + fm(cr) + ' · debits ' + fm(dr) + '</summary><div class="k-tablewrap"><table class="k-table"><thead><tr><th>Posted</th><th>Description</th><th>Reference</th><th class="k-n">Debit</th><th class="k-n">Credit</th></tr></thead><tbody>' +
      rest.map(function (o) { return '<tr><td>' + dd(o.td) + '</td><td class="nb-hint">' + esc(o.desc) + '</td><td class="k-num">' + esc(o.ref) + '</td><td class="k-n">' + (o.amt < 0 ? fm(-o.amt) : '') + '</td><td class="k-n">' + (o.amt > 0 ? fm(o.amt) : '') + '</td></tr>'; }).join('') + '</tbody></table></div></details>';
  }
  return h + '</div>';
}
function nmMini(list) {
  return '<div class="k-tablewrap"><table class="k-table"><thead><tr><th>MID</th><th>Merchant</th><th>Card</th><th>Trans. date</th><th>Approval</th><th class="k-n">Amount</th><th class="k-n">Net</th></tr></thead><tbody>' +
    list.map(function (t) { return '<tr><td class="k-num">' + esc(t.midRaw) + '</td><td>' + esc(t.bname || t.kname || '—') + '</td><td class="k-num">' + esc(t.card) + '</td><td>' + dd(t.td) + '</td><td class="k-num">' + esc(t.appr) + '</td><td class="k-n">' + fm(t.amt) + '</td><td class="k-n">' + fm(t.net) + '</td></tr>'; }).join('') +
    '</tbody></table></div><div class="k-card-b" style="padding-top:10px"><button class="k-btn k-btn-sm" type="button" data-gofollow="nm">Track them in Follow-up</button></div>';
}
function vdSelect(R, vds) {
  var def = addDays(R.sd, -1), opts = vds.slice();
  [def, R.vd].forEach(function (v) { if (opts.indexOf(v) < 0) opts.push(v); }); opts.sort();
  return '<select data-vd="' + R.sd + '" aria-label="Bank value date for ' + dd(R.sd) + '">' + opts.map(function (v) {
    return '<option value="' + v + '"' + (v === R.vd ? ' selected' : '') + '>' + dd(v) + (v === def ? ' · statement date − 1' : '') + (vds.indexOf(v) < 0 ? ' · not in the bank statement' : '') + '</option>';
  }).join('') + '</select>';
}
function table(lines, ri, kind, hints) {
  var kcols = S.last && S.last.ms.kashier;
  var h = '<div class="k-tablewrap"><table class="k-table"><thead><tr><th>MID</th><th>Merchant</th>' + (kcols ? '<th>Kashier merchant</th>' : '') + '<th>Status</th><th class="k-n">Statement</th><th class="k-n">Bank</th><th class="k-n">Difference</th>' + (hints ? '<th>What we found</th>' : '') + '</tr></thead><tbody>';
  lines.forEach(function (l) {
    var id = ri + '|' + kind + '|' + l.mid, open = !!S.open[id], lab = LABEL[l.st];
    h += '<tr class="nb-x' + (open ? ' open' : '') + '" data-open="' + esc(id) + '" tabindex="0"><td class="k-num">' + esc(l.raw) + '</td><td>' + esc(l.bname || '—') + '</td>' +
      (kcols ? '<td>' + esc(l.knames.join(' · ') || '—') + (l.kmids.length ? '<div class="k-sm k-faint">' + esc(l.kmids.join(' · ')) + '</div>' : '') + '</td>' : '') +
      '<td><span class="k-badge k-badge-' + lab[0] + '">' + lab[1] + '</span></td><td class="k-n">' + fm(l.ms) + '</td><td class="k-n">' + fm(l.bank) + '</td><td class="k-n ' + (l.diff && l.ms !== null && l.bank !== null ? 'nb-neg' : '') + '">' + (l.ms === null || l.bank === null ? '—' : signed(l.diff)) + '</td>' +
      (hints ? '<td class="nb-hint">' + esc(l.hint) + '</td>' : '') + '</tr>';
    if (open) h += '<tr class="nb-sub"><td colspan="' + (6 + (kcols ? 1 : 0) + (hints ? 1 : 0)) + '">' + txTable(l) + '</td></tr>';
  });
  return h + '</tbody></table></div>';
}
function txTable(l) {
  var h = '', k = S.last && S.last.ms.kashier, list = l.tx.length > 300 ? l.tx.slice(0, 300) : l.tx;
  if (list.length) {
    h += '<div class="k-tablewrap"><table class="k-table"><thead><tr>' + (k ? '<th>Kashier transaction</th><th>Kashier MID</th><th>Kashier merchant</th>' : '') + '<th>Card</th><th>Trans. date</th><th>Approval</th><th class="k-n">Amount</th><th class="k-n">Net</th>' + (k ? '<th>Kashier status</th>' : '') + '</tr></thead><tbody>' +
      list.map(function (t) { return '<tr>' + (k ? '<td class="k-num">' + esc(t.ktx || '—') + '</td><td class="k-num">' + esc(t.kmid || '—') + '</td><td>' + esc(t.kname || t.bname || '—') + '</td>' : '') + '<td class="k-num">' + esc(t.card) + '</td><td>' + dd(t.td) + '</td><td class="k-num">' + esc(t.appr) + '</td><td class="k-n">' + fm(t.amt) + '</td><td class="k-n">' + fm(t.net) + '</td>' + (k ? '<td>' + esc(t.status) + '</td>' : '') + '</tr>'; }).join('') +
      (list.length < l.tx.length ? '<tr><td colspan="9" class="k-sm k-faint">+ ' + (l.tx.length - list.length) + ' more — they are all in the Excel download.</td></tr>' : '') + '</tbody></table></div>';
  }
  if (l.credits.length) h += '<div class="k-tablewrap"><table class="k-table"><thead><tr><th>Bank line</th><th>Value date</th><th>Posted</th><th>Reference</th><th class="k-n">Amount</th></tr></thead><tbody>' +
    l.credits.map(function (c) { return '<tr><td>' + esc(c.desc) + '</td><td>' + dd(c.vd) + '</td><td>' + dd(c.td) + '</td><td class="k-num">' + esc(c.ref) + '</td><td class="k-n">' + (c.amt < 0 ? '−' + fm(-c.amt) : fm(c.amt)) + '</td></tr>'; }).join('') + '</tbody></table></div>';
  return h || '<div class="k-empty" style="padding:16px">No transactions.</div>';
}
function wireRec() {
  var box = $('rOut');
  box.querySelectorAll('[data-vd]').forEach(function (inp) {
    inp.addEventListener('change', function () { var sd = inp.getAttribute('data-vd'), V = S.vd[S.ch]; if (inp.value) V[sd] = inp.value; else delete V[sd]; if (V[sd] === addDays(sd, -1)) delete V[sd]; renderRec(); });
  });
  box.querySelectorAll('[data-vdreset]').forEach(function (b) { b.addEventListener('click', function () { delete S.vd[S.ch][b.getAttribute('data-vdreset')]; renderRec(); }); });
  box.querySelectorAll('tr[data-open]').forEach(function (tr) {
    var go = function () { var id = tr.getAttribute('data-open'); S.open[id] = !S.open[id]; renderRec(); };
    tr.addEventListener('click', go);
    tr.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
  });
  box.querySelectorAll('[data-dlday]').forEach(function (b) {
    b.addEventListener('click', function () {
      var sd = b.getAttribute('data-dlday'), cs = lsGet(CASES, {}) || {};
      var list = Object.keys(cs).map(function (k) { var c = cs[k]; c.key = k; return c; }).filter(function (c) { return c.ch === S.ch && c.sd === sd && (c.state === 'open' || c.state === 'sent'); });
      if (!list.length) { KFO.toast('Nothing open for the bank on ' + dd(sd), 'warn'); return; }
      if (window.NBEMail) NBEMail.download(list);
    });
  });
  box.querySelectorAll('[data-mailday]').forEach(function (b) {
    b.addEventListener('click', function () {
      var sd = b.getAttribute('data-mailday'), cs = lsGet(CASES, {}) || {};
      var list = Object.keys(cs).map(function (k) { var c = cs[k]; c.key = k; return c; }).filter(function (c) { return c.ch === S.ch && c.sd === sd && (c.state === 'open' || c.state === 'sent'); });
      if (!list.length) { KFO.toast('Nothing open to email for ' + dd(sd), 'warn'); return; }
      openMail(list);
    });
  });
  box.querySelectorAll('[data-gofollow]').forEach(function (b) { b.addEventListener('click', function () { S.nf = 'open'; setTab('follow'); }); });
  if ($('rXl')) $('rXl').onclick = exportRec;
}
async function exportRec() {
  var L = S.last; if (!L) return;
  var M = 3, D = 2, K = L.ms.kashier, C = CH[L.ch];
  var dt = function (iso) { return iso ? new Date(iso + 'T00:00:00') : ''; };
  var v = function (c) { return c === null || c === undefined ? '' : c / 100; };
  var sum = { name: 'Summary', head: ['Channel', 'Statement date', 'Bank value date', 'Merchant statement (EGP)', 'Bank settlements (EGP)', 'Difference (EGP)', 'MIDs', 'Matched', 'Not paid by bank', 'Amount differs', 'Missing from merchant statement', 'Not matched in Kashier', 'Not matched total (EGP)', 'Other bank lines', 'Bank covers the day'], colStyle: [0, D, D, M, M, M, 4, 4, 4, 4, 4, 4, M, 4, 0], rows: [] };
  var exc = { name: 'Follow-up', head: ['Statement date', 'Bank value date', 'Status', 'MID', 'Merchant (bank)', 'Kashier merchant', 'Kashier MID', 'Statement (EGP)', 'Bank (EGP)', 'Difference (EGP)', 'What we found'], colStyle: [D, D, 0, 0, 0, 0, 0, M, M, M, 0], rows: [] };
  var all = { name: 'All MIDs', head: exc.head.slice(0, 10).concat(['Transactions']), colStyle: [D, D, 0, 0, 0, 0, 0, M, M, M, 4], rows: [] };
  var nmt = { name: 'Not matched', head: ['Statement date', 'MID', 'Merchant', 'Card', 'Trans. date', 'Approval', 'Amount (EGP)', 'Net (EGP)', 'Kashier row ID'], colStyle: [D, 0, 0, 0, D, 0, M, M, 0], rows: [] };
  var oth = { name: 'Other bank lines', head: ['Bank value date', 'Posted', 'Description', 'Reference', 'Debit (EGP)', 'Credit (EGP)', 'Ours?'], colStyle: [D, D, 0, 0, M, M, 0], rows: [] };
  var tx = { name: 'Follow-up transactions', head: ['Statement date', 'MID', 'Status', 'Kashier transaction', 'Kashier MID', 'Kashier merchant', 'Card', 'Trans. date', 'Approval', 'Amount (EGP)', 'Net (EGP)', 'Kashier status'], colStyle: [D, 0, 0, 0, 0, 0, 0, D, 0, M, M, 0], rows: [] };
  var bkt = { name: 'Bank settlements', head: ['Value date', 'Posted', 'Reference', 'Description', 'Number', 'NBE ' + C.name, 'Amount (EGP)', 'File'], colStyle: [D, D, 0, 0, 0, 0, M, 0], rows: [] };
  var nmSum = 0;
  L.res.forEach(function (R) {
    sum.rows.push([C.name, dt(R.sd), dt(R.vd), v(R.msNet), v(R.bankNet), v(R.msNet - R.bankNet), R.lines.length, R.count.ok, R.count.unpaid, R.count.diff, R.count.bank, R.nm.length, v(R.nmTot), restOf(R).length, R.covered ? 'Yes' : 'No']);
    R.lines.forEach(function (l) {
      var base = [dt(R.sd), dt(R.vd), LABEL[l.st][1], l.raw, l.bname, l.knames.join(' · '), l.kmids.join(' · '), v(l.ms), v(l.bank), l.ms === null || l.bank === null ? '' : v(l.diff)];
      all.rows.push(base.concat([l.n]));
      if (l.st !== 'ok') {
        exc.rows.push(base.concat([l.hint]));
        l.tx.forEach(function (t) { tx.rows.push([dt(R.sd), l.raw, LABEL[l.st][1], t.ktx, t.kmid, t.kname || t.bname, t.card, dt(t.td), t.appr, v(t.amt), v(t.net), t.status]); });
      }
    });
    R.nm.forEach(function (t) { nmt.rows.push([dt(R.sd), t.midRaw, t.bname || t.kname, t.card, dt(t.td), t.appr, v(t.amt), v(t.net), t.kid]); nmSum += t.net; });
    restOf(R).forEach(function (o) { oth.rows.push([dt(R.vd), dt(o.td), o.desc, o.ref, o.amt < 0 ? -o.amt / 100 : '', o.amt > 0 ? o.amt / 100 : '', '']); });
  });
  L.bk.lines.slice().sort(function (a, b) { return a.vd < b.vd ? -1 : a.vd > b.vd ? 1 : 0; }).forEach(function (c) { bkt.rows.push([dt(c.vd), dt(c.td), c.ref, c.desc, c.midRaw, c.inScope ? 'Yes' : 'No', v(c.amt), c.file]); });
  var tabs = [sum, exc, all]; if (nmt.rows.length) tabs.push(nmt);
  if (L.ch === 'pos') {   /* chargebacks: two Summary columns before "Other bank lines" and their own tab */
    var at = sum.head.indexOf('Other bank lines'), cbt = cbTab(L.res);
    sum.head.splice(at, 0, 'Chargebacks', 'Chargebacks total (EGP)'); sum.colStyle.splice(at, 0, 4, M);
    sum.rows.forEach(function (r, i) { var c = cbOf(L.res[i]); r.splice(at, 0, c.length, cbSum(c) / 100); });
    if (cbt.rows.length) tabs.push(cbt);
  }
  tabs.push(oth); if (tx.rows.length) tabs.push(tx); tabs.push(bkt);
  tabs.forEach(function (t) { t.plain = true; delete t.totalRow; });   /* plain cells: copy and paste anywhere (Jimy, 2026-12-13) */
  if (!K) { [exc, all].forEach(function (t) { t.head.splice(5, 2); t.colStyle.splice(5, 2); t.rows.forEach(function (r) { r.splice(5, 2); }); }); }
  var tag = L.res.length ? L.res[0].sd + (L.res.length > 1 ? '_to_' + L.res[L.res.length - 1].sd : '') : 'recon';
  await SHEET.writeZ(tabs, 'NBE_' + C.name + '_Recon_' + tag + '.xlsx');
}

/* ---------------------------- the record ---------------------------- */
/** runs per channel and day, bank follow-ups per MID, Kashier's NOT_MATCHED transactions */
function migrate() {
  var runs = lsGet(RUNS, null);
  if (runs && Object.keys(runs).some(function (k) { return k.indexOf('|') < 0; })) {
    var out = {}; Object.keys(runs).forEach(function (k) { var r = runs[k]; if (k.indexOf('|') < 0) { r.ch = r.ch || 'online'; out['online|' + k] = r; } else out[k] = r; });
    lsSet(RUNS, out);
  }
}
function saveNm(ch, ms) {
  var now = Date.now(), me = who(), reg = lsGet(NM, {}) || {}, logs = [], dirty = false, fresh = {}, closed = 0;
  ms.tx.forEach(function (t) {
    if (!t.nm) return;
    var k = ch + '|' + (t.kid || [t.sd, t.mid, t.card, t.td, t.appr, t.amt].join('~'));
    if (reg[k]) return;
    reg[k] = { ch: ch, id: t.kid, sd: t.sd, mid: t.mid, raw: t.midRaw, name: t.bname || t.kname, card: t.card, td: t.td, appr: t.appr, amt: t.amt, net: t.net, found: now, state: 'open', by: me };
    if (t.twice) reg[k].twice = 1;
    var f = fresh[t.sd] || (fresh[t.sd] = { n: 0, t: 0 }); f.n++; f.t += t.net; dirty = true;
  });
  Object.keys(fresh).sort().forEach(function (d) { logs.push(['Not matched found', CH[ch].name + ' ' + dd(d) + ': ' + fresh[d].n + ' transaction' + (fresh[d].n > 1 ? 's' : '') + ' · ' + fm(fresh[d].t)]); });
  /* a NOT_MATCHED row that comes back matched (same Kashier row ID) is marked matched by itself */
  ms.tx.forEach(function (t) {
    if (t.nm || !t.kid) return;
    var r = reg[ch + '|' + t.kid];
    if (r && r.state === 'open') { r.state = 'matched'; r.matchedAt = now; r.matchedBy = 'Kashier export'; r.ktx = t.ktx; r.kmid = t.kmid; dirty = true; closed++; logs.push(['Not matched → matched', CH[ch].name + ' · ' + bankMid(r.raw) + ' · ' + fm(r.net) + ' → ' + t.ktx]); }
  });
  /* …and so is one that comes back matched under a new Kashier row ID: the same statement line (js/auto-nbe.js) */
  if (window.NBAUTO) NBAUTO.sameLine(ch, ms.tx, reg).forEach(function (x) {
    var r = reg[x.key]; r.state = 'matched'; r.matchedAt = now; r.matchedBy = 'Kashier export, same line'; r.ktx = x.tx.ktx; r.kmid = x.tx.kmid; dirty = true; closed++;
    logs.push(['Not matched → matched', CH[ch].name + ' · ' + bankMid(r.raw) + ' · ' + fm(r.net) + ' → ' + r.ktx + ' (same line, new Kashier row)']);
  });
  if (dirty) { lsSet(NM, reg); renderBadges(); if (window.NV) NV.sync(ch); }
  logs.forEach(function (x) { KFO.log(x[0], x[1]); });
  if (window.NBDROP) NBDROP.clean();
  if ((closed || Object.keys(fresh).length) && window.NMS) NMS.sync(ch, false);
  return closed;
}
/* a MID's lines in the bank's own merchant statement file, exactly as they came: every column, the MID's
   total line included, in the file's order (only when step 2 was given the bank's file, not Kashier's export) */
function asCame(l) {
  var t0 = (l.tx || []).filter(function (t) { return t.src; })[0]; if (!t0) return null;
  var srcs = []; l.tx.forEach(function (t) { if (t.src && srcs.indexOf(t.src) < 0) srcs.push(t.src); });
  var rows = [];
  srcs.forEach(function (src) { var hi = src.indexOf(t0.head); for (var r = (hi < 0 ? 0 : hi + 1); r < src.length; r++) { var v = cellAt(src[r], t0.m.mid); if (v != null && sv(v) !== '' && nmid(sv(v)) === l.mid) rows.push(src[r].map(function (x) { return x instanceof Date ? KFO.dmy(x) : x; })); } });
  return rows.length ? { head: t0.head.slice(), rows: rows } : null;
}
/* what the bank email needs later: the bank lines, or the statement rows as they came (JSON text) */
function caseDetail(l) {
  var d = {};
  if (l.st === 'bank' || l.st === 'diff') d.credits = l.credits.map(function (c) { return { td: c.td, vd: c.vd, ref: c.ref, desc: c.desc, amt: c.amt, dc: c.dc, cur: c.cur }; });
  var t0 = l.tx.filter(function (t) { return t.row && t.head; })[0], W = l.st === 'unpaid' ? asCame(l) : null;
  if (W) { d.whole = W; }
  else if (l.st === 'unpaid' && t0) { d.head = t0.head; d.m = t0.m; d.rows = l.tx.filter(function (t) { return t.row; }).map(function (t) { return t.row.map(function (v) { return v instanceof Date ? KFO.dmy(v) : v; }); }); }
  return JSON.stringify(d);
}
/** what is kept of one reconciled day */
function runOf(ch, R) {
  var ex = R.lines.filter(function (l) { return l.st !== 'ok'; }).map(function (l) { return { st: l.st, mid: l.raw, name: l.bname, kname: l.knames.join(' · '), ms: l.ms, bank: l.bank, diff: l.ms === null || l.bank === null ? null : l.diff, note: l.hint }; });
  var rest = restOf(R), cb = cbOf(R);
  var oc = rest.filter(function (o) { return o.amt > 0; }).reduce(function (a, o) { return a + o.amt; }, 0), od = rest.filter(function (o) { return o.amt < 0; }).reduce(function (a, o) { return a - o.amt; }, 0);
  return { ch: ch, sd: R.sd, vd: R.vd, ms: R.msNet, bank: R.bankNet, bankCr: R.bankCr, bankDr: R.bankDr, mids: R.lines.length, ok: R.count.ok, unpaid: R.count.unpaid, diff: R.count.diff + (R.count.ours || 0), bankOnly: R.count.bank, nmN: R.nm.length, nmTot: R.nmTot, other: rest.length, otherCr: oc, otherDr: od, cb: cb.length, cbTot: cbSum(cb), ex: ex };
}
function saveRuns(ch, res) {
  var now = Date.now(), me = who();
  var runs = lsGet(RUNS, {}) || {}, cases = lsGet(CASES, {}) || {};
  var logs = [], dirty = { runs: false, cases: false };
  res.forEach(function (R) {
    if (!R.covered) return;
    var run = runOf(ch, R);
    var key = ch + '|' + R.sd, old = runs[key];
    if (!(old && JSON.stringify(Object.assign({}, old, { by: 0, at: 0 })) === JSON.stringify(Object.assign({}, run, { by: 0, at: 0 })))) {
      run.by = me; run.at = now; runs[key] = run; dirty.runs = true;
      var e = run.unpaid + run.diff + run.bankOnly;
      logs.push(['Reconciled', CH[ch].name + ' ' + dd(run.sd) + ' (value ' + dd(run.vd) + '): ' + run.ok + '/' + run.mids + ' MIDs matched' + (e ? ' · ' + run.unpaid + ' not paid · ' + run.diff + ' differ · ' + run.bankOnly + ' missing from statement' : '') + (run.nmN ? ' · ' + run.nmN + ' not matched in Kashier (' + fm(run.nmTot) + ')' : '') + ' · statement ' + fm(run.ms) + ' · bank ' + fm(run.bank)]);
    }
    /* bank follow-ups: one per day and MID; the latest reconciliation of a day is the one that counts */
    var cur = {}; R.lines.forEach(function (l) { cur[l.mid] = l; });
    Object.keys(cases).forEach(function (k) {
      var c = cases[k]; if (c.ch !== ch || c.sd !== R.sd || cur[c.mid]) return;
      if (c.state === 'open') { c.state = 'void'; dirty.cases = true; }            /* never sent: it simply drops off */
      else if (c.state === 'sent') { c.state = 'resolved'; c.resolvedAt = now; c.resolvedBy = 'reconciliation'; dirty.cases = true; logs.push(['Follow-up resolved', CH[ch].name + ' ' + dd(R.sd) + ' · MID ' + bankMid(c.raw) + ' is no longer an exception']); }
      if (c.pair) { delete c.pair; delete c.how; dirty.cases = true; }
    });
    R.lines.forEach(function (l) {
      var k = ch + '|' + R.sd + '|' + l.mid, c = cases[k];
      var good = l.st === 'ok' || l.st === 'ours';   /* 'ours': the statement was received, nothing to ask the bank */
      if (good || l.st === 'nocover') {
        if (c && good && c.state === 'open') { c.state = 'void'; dirty.cases = true; }
        else if (c && good && c.state === 'sent') { c.state = 'resolved'; c.resolvedAt = now; c.resolvedBy = 'reconciliation'; dirty.cases = true; logs.push(['Follow-up resolved', CH[ch].name + ' ' + dd(R.sd) + ' · MID ' + bankMid(c.raw) + (l.st === 'ours' ? ' was in the statement already received' : ' now matches')]); }
        if (c && l.st === 'ok' && c.pair) { delete c.pair; delete c.how; dirty.cases = true; }   /* it matches by itself: its pair is looked at again */
        return;
      }
      if (!c) { c = cases[k] = { ch: ch, sd: R.sd, mid: l.mid, found: now, state: 'open', by: me }; dirty.cases = true; }
      var upd = { vd: R.vd, raw: l.raw, type: l.st, name: l.bname, kname: l.knames.join(' · '), ms: l.ms, bank: l.bank, diff: l.ms === null || l.bank === null ? null : l.diff, note: l.hint, det: caseDetail(l) };
      Object.keys(upd).forEach(function (f) { if (c[f] !== upd[f]) { c[f] = upd[f]; dirty.cases = true; } });
      if (c.state === 'void' || (c.state === 'resolved' && c.resolvedBy === 'reconciliation')) { c.state = c.sentAt ? 'sent' : 'open'; delete c.resolvedAt; delete c.resolvedBy; delete c.how; dirty.cases = true; }
    });
  });
  /* a difference on one day settled by the opposite one on another day closes both (js/auto-nbe.js) */
  if (window.NBAUTO) { var pr = NBAUTO.pairCases(ch, cases, now); if (pr.dirty) dirty.cases = true; logs = logs.concat(pr.logs); }
  if (dirty.runs) lsSet(RUNS, runs);
  if (dirty.cases) lsSet(CASES, cases);
  logs.forEach(function (x) { KFO.log(x[0], x[1]); });
  if (dirty.runs || dirty.cases) renderBadges();
  if (dirty.runs && window.NBDAYS) NBDAYS.paint();
}
var caseList = function (ch) { var cs = lsGet(CASES, {}) || {}; return Object.keys(cs).map(function (k) { var c = cs[k]; c.key = k; return c; }).filter(function (c) { return (!ch || c.ch === ch) && c.state !== 'void'; }); };
var nmList = function (ch) { var r = lsGet(NM, {}) || {}; return Object.keys(r).map(function (k) { var x = r[k]; x.key = k; return x; }).filter(function (x) { return (!ch || x.ch === ch) && x.state !== 'dropped'; }); };   /* duplicates / PSP left out (js/drop-nbe.js) */
function lateCount(ch) {
  var now = Date.now();
  return { cases: caseList(ch).filter(function (c) { return c.state === 'open' && now - c.found > LATE_OPEN; }).length, open: caseList(ch).filter(function (c) { return c.state === 'open'; }).length, chase: caseList(ch).filter(function (c) { return c.state === 'sent' && now - c.sentAt > CHASE_SENT; }).length, nm: nmList(ch).filter(function (x) { return x.state === 'open'; }).length };
}
function renderBadges() {
  var l = lateCount(S.ch), n = l.open + l.nm;
  $('followCnt').textContent = n ? String(n) : '';
  var all = lateCount(null), msg = [];
  if (all.cases) msg.push(all.cases + ' bank follow-up' + (all.cases > 1 ? 's' : '') + ' not sent for more than a day');
  if (all.chase) msg.push(all.chase + ' sent to the bank more than 3 days ago without an answer');
  if (all.nm) msg.push(all.nm + ' not-matched transaction' + (all.nm > 1 ? 's' : '') + ' still open');
  $('remind').innerHTML = msg.length && S.tab !== 'follow' ? '<div class="k-note ' + (all.cases || all.chase ? 'warn' : '') + '" style="margin-bottom:16px;display:flex;gap:10px;align-items:center;flex-wrap:wrap"><span>' + esc(msg.join(' · ')) + '.</span><span class="k-spacer"></span><button class="k-btn k-btn-sm" type="button" id="remindGo">Open Follow-up</button></div>' : '';
  if ($('remindGo')) $('remindGo').onclick = function () { setTab('follow'); };
}

/* ---------------------------- follow-up ---------------------------- */
var CSTATE = { open: ['bad', 'Not sent'], sent: ['info', 'Sent to the bank'], resolved: ['ok', 'Resolved'] };
function renderFollow() {
  var ch = S.ch, now = Date.now(), h = '';
  var cs = caseList(ch).sort(function (a, b) { return a.sd < b.sd ? 1 : a.sd > b.sd ? -1 : a.raw < b.raw ? -1 : 1; });
  var cnt = { open: 0, sent: 0, resolved: 0 }; cs.forEach(function (c) { cnt[c.state] = (cnt[c.state] || 0) + 1; });
  var active = cs.filter(function (c) { return c.state !== 'resolved'; });   /* resolved ones leave the list; the Resolved chip still shows them (Jimy, 2026-12-14) */
  var shown = S.cf === 'all' ? active : cs.filter(function (c) { return c.state === S.cf; });
  h += '<div class="k-card"><div class="k-card-h"><div><div class="k-eyebrow">NBE ' + esc(CH[ch].name) + '</div><h2 style="margin-top:2px;font-size:15px">Bank follow-up</h2></div><span class="k-spacer"></span>' +
    chips('cf', [['open', 'Not sent', cnt.open], ['sent', 'Sent', cnt.sent], ['all', 'All open', active.length], ['resolved', 'Resolved', cnt.resolved]]) + '</div>';
  if (!shown.length) h += '<div class="k-empty">' + (cs.length ? (S.cf === 'resolved' ? 'Nothing resolved yet.' : 'Nothing open. Resolved ones are under Resolved.') : 'No follow-ups yet. They appear after a reconciliation finds a MID to chase.') + '</div>';
  else {
    h += '<div class="k-tablewrap"><table class="k-table"><thead><tr><th class="nb-cb"><input type="checkbox" class="nb-ck" data-allc aria-label="Select all"></th><th>Statement</th><th>Value date</th><th>MID</th><th>Merchant</th><th>Issue</th><th class="k-n">Amount</th><th>Status</th><th>Waiting</th></tr></thead><tbody>';
    shown.forEach(function (c) {
      var lab = LABEL[c.type] || ['mute', c.type], st = CSTATE[c.state] || ['mute', c.state];
      var amt = c.type === 'unpaid' ? c.ms : c.type === 'bank' ? c.bank : c.diff;
      var wait = c.state === 'open' ? now - c.found : c.state === 'sent' ? now - c.sentAt : null;
      var late = (c.state === 'open' && wait > LATE_OPEN) ? 'k-badge-bad' : (c.state === 'sent' && wait > CHASE_SENT) ? 'k-badge-warn' : '';
      h += '<tr><td class="nb-cb"><input type="checkbox" class="nb-ck" data-c="' + esc(c.key) + '"' + (S.sel.cases[c.key] ? ' checked' : '') + ' aria-label="Select ' + esc(bankMid(c.raw)) + '"></td><td>' + dd(c.sd) + '</td><td>' + dd(c.vd) + '</td><td class="k-num">' + esc(bankMid(c.raw)) + '</td><td>' + esc(c.name || c.kname || '—') + (c.kname && c.name ? '<div class="k-sm k-faint">' + esc(c.kname) + '</div>' : '') + '</td>' +
        '<td><span class="k-badge k-badge-' + lab[0] + '">' + lab[1] + '</span></td><td class="k-n">' + (c.type === 'diff' ? signed(c.diff || 0) : fm(amt)) + '</td><td><span class="k-badge k-badge-' + st[0] + '">' + st[1] + '</span>' + (c.sentAt ? '<div class="k-sm k-faint">' + esc(KFO.cairo(c.sentAt)) + (c.sentVia ? ' · ' + esc(c.sentVia) : '') + '</div>' : '') + '</td>' +
        '<td>' + (wait !== null ? '<span class="nb-age' + (late ? ' k-badge ' + late : '') + '">' + (c.state === 'open' ? 'open ' : 'sent ') + age(wait) + '</span>' : '<span class="k-sm k-faint">' + esc(c.resolvedAt ? KFO.cairo(c.resolvedAt) : '') + '</span>' + (c.how ? '<div class="k-sm k-faint">' + esc(c.how) + '</div>' : '')) + '</td></tr>';
    });
    h += '</tbody></table></div>';
  }
  var nsel = Object.keys(S.sel.cases).filter(function (k) { return S.sel.cases[k]; }).length;
  h += '<div class="nb-bulk"' + (cs.length ? '' : ' hidden') + '><span class="k-sm k-faint">' + (nsel ? nsel + ' selected' : 'Select rows, or') + '</span>' +
    '<button class="k-btn k-btn-sm k-btn-primary" type="button" id="cMail">' + (nsel ? 'Email the bank' : 'Email the bank about all not sent') + '</button>' +
    '<button class="k-btn k-btn-sm" type="button" id="cXl">' + (nsel ? 'Download for the bank' : 'Download all not sent') + '</button>' +
    '<button class="k-btn k-btn-sm" type="button" id="cXlBoth">Online + POS in one sheet</button>' +
    '<button class="k-btn k-btn-sm" type="button" id="cSent"' + (nsel ? '' : ' disabled') + '>Mark sent</button>' +
    '<button class="k-btn k-btn-sm" type="button" id="cRes"' + (nsel ? '' : ' disabled') + '>Mark resolved</button>' +
    '<button class="k-btn k-btn-sm" type="button" id="cOpen"' + (nsel ? '' : ' disabled') + '>Back to not sent</button></div></div>';

  /* not matched: the rows live in the team's Google Sheet (js/nm-sheet-nbe.js); here only the totals */
  if (window.NMS) h += NMS.card(ch);
  $('fOut').innerHTML = (window.NBAUTO ? NBAUTO.html(ch) : '') + h;
  wireFollow(shown);
  if (window.NBAUTO) NBAUTO.wire(ch);
  if (window.NMS) NMS.wire(ch);
}
function chips(name, list) { return '<div class="nb-chips" role="group">' + list.map(function (x) { return '<button type="button" data-' + name + '="' + x[0] + '" aria-pressed="' + (S[name] === x[0]) + '">' + esc(x[1]) + ' · ' + x[2] + '</button>'; }).join('') + '</div>'; }
function wireFollow(shown) {
  var box = $('fOut');
  box.querySelectorAll('[data-cf]').forEach(function (b) { b.onclick = function () { S.cf = b.getAttribute('data-cf'); S.sel.cases = {}; renderFollow(); }; });
  box.querySelectorAll('[data-c]').forEach(function (cb) { cb.onchange = function () { S.sel.cases[cb.getAttribute('data-c')] = cb.checked; renderFollow(); }; });
  var ac = box.querySelector('[data-allc]'); if (ac) { ac.checked = shown.length > 0 && shown.every(function (c) { return S.sel.cases[c.key]; }); ac.onchange = function () { shown.forEach(function (c) { S.sel.cases[c.key] = ac.checked; }); renderFollow(); }; }
  var selC = function () { var cs = lsGet(CASES, {}) || {}; return Object.keys(S.sel.cases).filter(function (k) { return S.sel.cases[k] && cs[k]; }).map(function (k) { var c = cs[k]; c.key = k; return c; }); };
  if ($('cXl')) $('cXl').onclick = function () {
    var list = selC(); if (!list.length) list = caseList(S.ch).filter(function (c) { return c.state === 'open'; });
    if (!list.length) { KFO.toast('Nothing open to download', 'warn'); return; }
    if (window.NBEMail) NBEMail.download(list);
  };
  if ($('cXlBoth')) $('cXlBoth').onclick = function () {
    var list = selC(); if (list.length) list = list.concat(caseList(S.ch === 'pos' ? 'online' : 'pos').filter(function (c) { return c.state === 'open'; }));
    else list = caseList().filter(function (c) { return c.state === 'open' && c.type === 'bank'; });
    if (!list.filter(function (c) { return c.type === 'bank'; }).length) { KFO.toast('Nothing missing from the merchant statements to download', 'warn'); return; }
    if (window.NBEMail) NBEMail.downloadBoth(list);
  };
  if ($('cMail')) $('cMail').onclick = function () {
    var list = selC(); if (!list.length) list = caseList(S.ch).filter(function (c) { return c.state === 'open'; });
    if (!list.length) { KFO.toast('Nothing open to email', 'warn'); return; }
    openMail(list);
  };
  var setCase = function (state) {
    var cs = lsGet(CASES, {}) || {}, now = Date.now(), n = 0;
    Object.keys(S.sel.cases).forEach(function (k) {
      var c = cs[k]; if (!S.sel.cases[k] || !c) return;
      if (state === 'sent') { c.state = 'sent'; c.sentAt = c.sentAt || now; c.sentBy = c.sentBy || who(); }
      else if (state === 'resolved') { c.state = 'resolved'; c.resolvedAt = now; c.resolvedBy = who(); }
      else { c.state = 'open'; delete c.sentAt; delete c.sentBy; delete c.resolvedAt; delete c.resolvedBy; if (c.pair) { delete c.pair; c.noPair = 1; } delete c.how; delete c.sentVia; c.found = c.found || now; }
      n++;
    });
    if (!n) return;
    lsSet(CASES, cs); S.sel.cases = {};
    KFO.log('Bank follow-up', CH[S.ch].name + ' · ' + n + ' marked ' + (state === 'sent' ? 'sent to the bank' : state === 'resolved' ? 'resolved' : 'not sent'));
    renderBadges(); renderFollow();
  };
  if ($('cSent')) $('cSent').onclick = function () { setCase('sent'); };
  if ($('cRes')) $('cRes').onclick = function () { setCase('resolved'); };
  if ($('cOpen')) $('cOpen').onclick = function () { setCase('open'); };
}

/* ---------------------------- email ---------------------------- */
function openMail(list) {
  /* the emails themselves (subject, wording, sheet) are the team's own, from js/mail-nbe.js */
  var ch = S.ch;
  S.mail = { ch: ch, keys: list.map(function (c) { return c.key || (c.ch + '|' + c.sd + '|' + c.mid); }) };
  $('mailCount').textContent = list.length + ' MID' + (list.length > 1 ? 's' : '');
  $('mailDlg').showModal();
  if (window.NBEMail) NBEMail.plan(list);
}
/* follow-up cases → "Sent to the bank" (the button below, or an email sent from the tool) */
function markSent(keys) {
  var cs = lsGet(CASES, {}) || {}, now = Date.now(), n = 0;
  (keys || []).forEach(function (k) { var c = cs[k]; if (!c || (c.state !== 'open' && c.state !== 'sent')) return; c.state = 'sent'; c.sentAt = now; c.sentBy = who(); n++; });
  lsSet(CASES, cs);
  return n;
}
$('mailSent').onclick = function () {
  if (!S.mail) return;
  var n = markSent(S.mail.keys), subs = window.NBEMail ? NBEMail._m.plan.map(function (g) { return g.subject; }).join(' · ') : '';
  KFO.log('Bank email sent', CH[S.mail.ch].name + ' · ' + n + ' MID' + (n > 1 ? 's' : '') + (subs ? ' · ' + subs : ''));
  $('mailDlg').close(); S.sel.cases = {};
  KFO.toast(n + ' marked as sent to the bank');
  renderBadges(); render();
};

/* ---------------------------- history ---------------------------- */
function renderHist() {
  var ch = S.ch, runs = lsGet(RUNS, {}) || {}, keys = Object.keys(runs).filter(function (k) { return (runs[k].ch || 'online') === ch; }).sort(function (a, b) { return runs[a].sd < runs[b].sd ? 1 : -1; });
  if (!keys.length) { $('hOut').innerHTML = '<div class="k-card"><div class="k-empty">No ' + esc(CH[ch].name) + ' reconciliations yet. They are saved here after step 2.</div></div>'; return; }
  var h = '<div class="k-card"><div class="k-card-h"><div><div class="k-eyebrow">Saved in this browser and on the team sheet</div><h2 style="margin-top:2px;font-size:15px">' + esc(CH[ch].name) + ' reconciliations</h2></div></div><div class="k-tablewrap"><table class="k-table"><thead><tr><th>Statement</th><th>Bank value date</th><th class="k-n">Statement</th><th class="k-n">Bank</th><th class="k-n">Difference</th><th>Result</th><th>Not matched</th><th>By</th><th>Saved</th><th></th></tr></thead><tbody>';
  keys.forEach(function (k) {
    var r = runs[k], e = (r.unpaid || 0) + (r.diff || 0) + (r.bankOnly || 0), id = 'h|' + k, open = !!S.open[id];
    h += '<tr class="nb-x' + (open ? ' open' : '') + '" data-hopen="' + esc(id) + '" tabindex="0"><td>' + dd(r.sd) + '</td><td>' + dd(r.vd) + '</td><td class="k-n">' + fm(r.ms) + '</td><td class="k-n">' + fm(r.bank) + '</td><td class="k-n">' + signed((r.ms || 0) - (r.bank || 0)) + '</td><td>' +
      (e ? '<span class="k-badge k-badge-bad">' + e + ' to follow up</span>' : '<span class="k-badge k-badge-ok">All ' + r.mids + ' matched</span>') + '</td><td class="k-sm">' + (r.nmN ? r.nmN + ' · ' + fm(r.nmTot) : '—') + '</td><td class="k-sm">' + esc(r.by || '') + '</td><td class="k-sm">' + esc(r.at ? KFO.cairo(r.at) : '') + '</td>' +
      '<td style="text-align:end"><button type="button" class="k-btn k-btn-sm' + (S.delAsk === k ? ' k-btn-danger' : '') + '" data-hdel="' + esc(k) + '">' + (S.delAsk === k ? 'Delete?' : 'Remove') + '</button></td></tr>';
    if (open) h += '<tr class="nb-sub"><td colspan="10">' + ((r.ex || []).length ? '<div class="k-tablewrap"><table class="k-table"><thead><tr><th>Status</th><th>MID</th><th>Merchant</th><th>Kashier merchant</th><th class="k-n">Statement</th><th class="k-n">Bank</th><th>What we found</th></tr></thead><tbody>' +
      r.ex.map(function (x) { var lab = LABEL[x.st] || ['mute', x.st]; return '<tr><td><span class="k-badge k-badge-' + lab[0] + '">' + lab[1] + '</span></td><td class="k-num">' + esc(x.mid) + '</td><td>' + esc(x.name || '—') + '</td><td>' + esc(x.kname || '—') + '</td><td class="k-n">' + fm(x.ms) + '</td><td class="k-n">' + fm(x.bank) + '</td><td class="nb-hint">' + esc(x.note || '') + '</td></tr>'; }).join('') +
      '</tbody></table></div>' : '<div class="k-empty" style="padding:16px">Everything matched.</div>') + (r.cb ? '<div class="k-card-b k-sm k-faint">Chargebacks that day: ' + r.cb + ' · ' + fm(r.cbTot) + '</div>' : '') + (r.other ? '<div class="k-card-b k-sm k-faint">Other bank lines that day: ' + r.other + ' · credits ' + fm(r.otherCr) + ' · debits ' + fm(r.otherDr) + '</div>' : '') + '</td></tr>';
  });
  $('hOut').innerHTML = h + '</tbody></table></div></div>';
  $('hOut').querySelectorAll('tr[data-hopen]').forEach(function (tr) {
    var go = function (e) { if (e.target.closest('[data-hdel]')) return; var id = tr.getAttribute('data-hopen'); S.open[id] = !S.open[id]; renderHist(); };
    tr.addEventListener('click', go);
    tr.addEventListener('keydown', function (e) { if (e.key === 'Enter') go(e); });
  });
  $('hOut').querySelectorAll('[data-hdel]').forEach(function (b) {
    b.addEventListener('click', function () {
      var k = b.getAttribute('data-hdel');
      if (S.delAsk !== k) { S.delAsk = k; renderHist(); return; }
      var runs = lsGet(RUNS, {}) || {}, r = runs[k]; delete runs[k]; lsSet(RUNS, runs); S.delAsk = null; if (window.NBDAYS) NBDAYS.paint();
      KFO.log('Reconciliation removed', CH[(r && r.ch) || 'online'].name + ' ' + dd(r ? r.sd : k)); renderHist();
    });
  });
}

/* ---------------------------- settings ---------------------------- */
$('openSettings').onclick = function () { var st = settings(); $('sSheet').value = st.sheet || DEFAULT_PROC; $('sMailOnline').value = st.mail.online || ''; $('sMailPos').value = st.mail.pos || ''; $('sExcl').value = exclList().join('\n'); $('setDlg').showModal(); };
$('setSave').onclick = function () {
  var st = settings(), v = $('sSheet').value.trim(), m = /\/d\/([A-Za-z0-9_-]{20,})/.exec(v);
  st.sheet = m ? m[1] : v; st.mail.online = $('sMailOnline').value.trim(); st.mail.pos = $('sMailPos').value.trim();
  if (st.sheet === DEFAULT_PROC) delete st.sheet;
  lsSet(SETTINGS, st);
  var xl = uniq($('sExcl').value.split(/[\s,;]+/).map(function (x) { return x.trim().toUpperCase(); }).filter(Boolean)), xChanged = JSON.stringify(xl) !== JSON.stringify(exclList());
  if (xChanged) {
    lsSet(EXCL, xl); S.memo = null; KFO.log('MIDs left out of reconciliation', xl.join(', ') || '(none)'); if (window.NBDROP) NBDROP.clean();
    var ses = KFO.session(), team = ses && (ses.role === 'Owner' || ses.role === 'Admin') && window.KDB && KDB.session();
    if (team) KDB.upsert('shared', [{ tool: 'nbe-online', key: 'excluded-mids', value: xl }], 'tool,key').then(function () { KFO.toast('Saved for the team'); }, function (e) { KFO.toast('Saved in this browser only: ' + e.message, 'warn'); });
  }
  $('setDlg').close(); KFO.toast('Saved'); render();
};
exclLoad();

/* ---------------------------- files ---------------------------- */
var ZONES = { ms: ['dMs', 'fMs'], tk: ['dTk', 'fTk'], rm: ['dRm', 'fRm'], bk: ['dBk', 'fBk'] };
var uid = function () { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); };
var SLOT = {};
[['ms', 'From the bank', 'Merchant statement', function () { return CH[S.ch].msHint; }],
 ['tk', 'From the bank', 'Installment files (TKST)', 'One file or many. Their rows go under the merchant statement.'],
 ['rm', 'After Kashier recon', 'Merchant statement', "The export from Kashier's recon tool (MID, Transaction ID, merchant). The file from step 1 works too."],
 ['bk', 'NBE', 'Bank statement', function () { return 'The ' + CH[S.ch].name + ' account statement export. Settlements are matched by value date.'; }]
].forEach(function (x) {
  SLOT[x[0]] = UP.slot($(ZONES[x[0]][0]), { eyebrow: x[1], title: x[2], sub: x[3], input: $(ZONES[x[0]][1]),
    onFiles: function (l) { return addFiles(x[0], l); },
    onRemove: function (id) { var fz = F(); fz[x[0]] = fz[x[0]].filter(function (y) { return y.id !== id; }); S.memo = null; render(); } });
});
/** the first rows say which box a file belongs to */
async function whichBox(f) {
  var d = await READER.read(f, { as: 'text', max: 400 }), t = msTable(d.sheets);
  if (S.tab === 'build') return t && CH[S.ch].tk && (t.rawTk || kindOf(t) === 'tkst') ? 'tk' : 'ms';
  return t ? 'rm' : bankTable(d.sheets) ? 'bk' : null;
}
UP.sorter({ button: $('upBuild'), slots: SLOT, detect: whichBox });
UP.sorter({ button: $('upRec'), slots: SLOT, detect: whichBox });
async function addFiles(zone, list) {
  var files = [].slice.call(list || []); if (!files.length) return;
  var fz = F(), slot = SLOT[zone]; slot.queue(files);
  for (var i = 0; i < files.length; i++) {
    var f = files[i], fe = { id: uid(), name: f.name, size: f.size, file: f };   /* kept: the Finance email attaches the REC as uploaded */
    if (!slot.waiting(f)) continue;                                             /* taken out while it waited */
    try { fe.data = await readFile(f, slot); }
    catch (e) { if (e.code === 'cancelled') continue; fe.err = UP.why(e); }
    var group = zone === 'ms' || zone === 'tk' ? fz.ms.concat(fz.tk) : fz.rm.concat(fz.bk);
    if (fe.data && group.some(function (x) { return x.data && x.data.sig === fe.data.sig; })) { KFO.toast(f.name + ' is already added', 'warn'); slot.drop(f); continue; }
    fz[zone].push(fe);
  }
  S.memo = null; await READER.breathe(); render();
}
function renderFiles() {
  var fz = F();
  Object.keys(ZONES).forEach(function (z) {
    SLOT[z].paint(fz[z].map(function (fe) {
      return { id: fe.id, name: fe.name, size: fe.fromSheet ? 0 : fe.size, file: fe.file, err: fe.err,
        rows: fe.data ? fe.data.sheets.reduce(function (n, s) { return n + (s.rows || []).length; }, 0) : null,
        tag: fe.err ? '' : fe.fromSheet ? 'SHEET' : (z === 'ms' || z === 'tk') && fe.kind ? (fe.kind === 'tkst' ? 'TKST' : 'MS') : '' };
    }));
  });
}
function render() {
  document.querySelectorAll('.nb-seg [data-ch]').forEach(function (b) { b.setAttribute('aria-checked', b.getAttribute('data-ch') === S.ch ? 'true' : 'false'); });
  if (S.tab === 'build') renderBuild(); else if (S.tab === 'rec') renderRec(); else if (S.tab === 'follow') renderFollow(); else if (S.tab === 'flags') { if (window.NF) NF.paint(); } else renderHist();
  renderFiles(); renderBadges(); if (window.NBDAYS) NBDAYS.paint();
}
function setTab(t) {
  S.tab = t;
  [['build', 'tBuild', 'pBuild'], ['rec', 'tRec', 'pRec'], ['follow', 'tFollow', 'pFollow'], ['flags', 'tFlags', 'pFlags'], ['hist', 'tHist', 'pHist']].forEach(function (x) {
    var on = x[0] === t; $(x[1]).setAttribute('aria-selected', on ? 'true' : 'false'); $(x[2]).hidden = !on;
  });
  try { sessionStorage.setItem('nbe.tab', t); } catch (e) {}
  render();
}
function setCh(c) { if (!CH[c]) return; S.ch = c; S.open = {}; S.memo = null; S.sel = { cases: {}, nm: {} }; S.delAsk = null; try { sessionStorage.setItem('nbe.ch', c); } catch (e) {} render(); }
document.querySelectorAll('.nb-tabs [data-tab]').forEach(function (b) { b.addEventListener('click', function () { setTab(b.getAttribute('data-tab')); }); });
document.querySelectorAll('.nb-seg [data-ch]').forEach(function (b) { b.addEventListener('click', function () { setCh(b.getAttribute('data-ch')); }); });
$('srcLoad').addEventListener('click', loadProcessor);
$('srcDate').addEventListener('change', paintDates);
(function whoAmI() { var s = KFO.session(); $('who').textContent = s ? s.email : ''; })();
KFO.mountToggles('#toggles', { lang: false });
migrate();
window.NBE = { readProcessor: readProcessor, readSaved: function (ch, sd) { return dbOn() ? readSaved(ch, sd) : Promise.resolve(null); }, saveRuns: saveRuns, renderRec: renderRec, OUT_HDR: OUT_HDR, cbOf: cbOf, cbHtml: cbHtml, cbTab: cbTab, toolDays: toolDays, addFiles: addFiles, files: F, lsGet: lsGet, lsSet: lsSet, NM: NM, dd: dd, CH: CH, googleToken: googleToken, readFile: readFile, msTable: msTable, colIsMdy: colIsMdy, refresh: function () { renderBadges(); if (S.tab === 'follow') renderFollow(); }, state: S, saveStatement: saveStatement, listSaved: listSaved, hash: hash, render: render, build: build, reconcile: function () { return S.last; }, csv: function () { return S.lastBuild ? csvText(S.lastBuild.rows) : ''; }, xlsxRows: xlsxRows, openMail: openMail, markSent: markSent, asCame: asCame, saved: function (c) { return (ST.list[c] || []).concat(Object.keys((ST.arc || {})[c] || {}).map(function (d) { return { sdate: d }; })); }, cases: function () { return lsGet(CASES, {}); }, nm: function () { return lsGet(NM, {}); }, nmRows: function (c) { return nmList(c); }, nmResolve: function (keys) { var reg = lsGet(NM, {}) || {}, t = Date.now(), n = 0; keys.forEach(function (k) { if (reg[k] && reg[k].state === 'open') { reg[k].state = 'resolved'; reg[k].resolvedAt = t; reg[k].resolvedBy = who(); n++; } }); if (n) { lsSet(NM, reg); if (window.NV) NV.sync(S.ch); if (window.NMS) NMS.sync(S.ch, false); KFO.log('Not matched → resolved', n + ' transaction' + (n > 1 ? 's' : '')); } renderBadges(); if (S.tab === 'follow') renderFollow(); return n; }, nmMark: function (keys, y) { var reg = lsGet(NM, {}) || {}, t = Date.now(); keys.forEach(function (k) { if (reg[k]) { reg[k].sheetAt = t; reg[k].sheetY = y; delete reg[k].offSheet; } }); lsSet(NM, reg); }, nmOff: function (keys) { var reg = lsGet(NM, {}) || {}, t = Date.now(); keys.forEach(function (k) { if (reg[k]) reg[k].offSheet = t; }); lsSet(NM, reg); }, msTx: msTx, bankData: bankData, bankTable: bankTable, match: reconcile, runOf: runOf, saveNm: saveNm, bankMid: bankMid, setCh: setCh, setTab: setTab, nmid: nmid, exclSet: exclSet, pdate: pdate, cents: cents };
var t0 = 'build', c0 = 'online';
try { t0 = sessionStorage.getItem('nbe.tab') || 'build'; c0 = sessionStorage.getItem('nbe.ch') || (location.hash === '#pos' ? 'pos' : 'online'); } catch (e) {}
S.ch = CH[c0] ? c0 : 'online';
setTab(['build', 'rec', 'follow', 'flags', 'hist'].indexOf(t0) >= 0 ? t0 : 'build');
})();
