/* =====================================================================
   tests/archive.js — the Drive archive (tools/archive.js), the team vault
   (vault.js) and NBE's flags + archived dates (nbe-online/js/vault-nbe.js)
   against an in-memory database, Drive and Sheets. No network.
   Run:  node tests/archive.js        Exit code 0 = every check passed.
   ===================================================================== */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.resolve(__dirname, '..');

let passed = 0; const failed = [];
function check(name, ok, info) {
  if (ok) { passed++; console.log('  ✓ ' + name); }
  else { failed.push(name); console.log('  ✗ ' + name + (info !== undefined ? '  → ' + JSON.stringify(info).slice(0, 500) : '')); }
}

/* ------------------------------ in-memory database (KDB) ------------------------------ */
const T = { statements: [], flags: [], shared: [] };
const KEYS = { statements: ['tool', 'channel', 'sdate'], flags: ['tool', 'channel', 'fkey'], shared: ['tool', 'key'] };
const clone = (x) => JSON.parse(JSON.stringify(x));
function match(r, q) {
  for (const k in q) {
    if (['select', 'order', 'limit', 'offset'].includes(k) || q[k] === undefined) continue;
    const v = String(q[k]);
    if (v === 'is.null') { if (r[k] != null) return false; }
    else if (v === 'not.is.null') { if (r[k] == null) return false; }
    else if (v.startsWith('eq.')) { if (String(r[k]) !== v.slice(3)) return false; }
    else throw new Error('filter not in the fake: ' + k + '=' + v);
  }
  return true;
}
/* the triggers of database/005, written plainly */
function stamp(table, old, row) {
  const now = new Date().toISOString();
  if (table === 'statements') {
    if (!old || row.sig !== old.sig || row.rows_n !== old.rows_n) { row.saved_at = now; if (old && row.archived_at === old.archived_at) row.archived_at = null; }
  }
  if (table === 'flags') {
    row.updated_at = now;
    if (old) { row.first_seen = old.first_seen; if (JSON.stringify([row.status, row.result, row.note, row.row]) !== JSON.stringify([old.status, old.result, old.note, old.row]) && row.archived_at === old.archived_at) row.archived_at = null; }
    else { row.first_seen = now; }
  }
  return row;
}
const DEF = { flags: { merchant: '', row: {}, status: 'open', result: {}, note: '', checked_at: null, archived_at: null, archive_id: '' }, statements: { archived_at: null, archive_id: '' }, shared: {} };
function put(table, rows, ignore) {
  const keys = KEYS[table];
  rows.forEach((r) => {
    const i = T[table].findIndex((x) => keys.every((k) => String(x[k]) === String(r[k])));
    if (i >= 0) { if (ignore) return; const old = T[table][i]; T[table][i] = stamp(table, old, Object.assign({}, old, clone(r))); }
    else T[table].push(stamp(table, null, Object.assign({}, clone(DEF[table]), clone(r))));
  });
}
const KDB = {
  session: () => ({ email: 'owner@example.com' }),
  select: async (table, q) => {
    let out = T[table].filter((r) => match(r, q));
    if (q.order) { const [f, d] = q.order.split('.'); out.sort((a, b) => (a[f] < b[f] ? -1 : a[f] > b[f] ? 1 : 0) * (d === 'desc' ? -1 : 1)); }
    const off = q.offset || 0; out = out.slice(off, off + Math.min(q.limit || 1000, 1000));   // the server never returns more than 1000
    return clone(out);
  },
  insert: async (table, rows, ignore) => { put(table, rows, ignore); return []; },
  upsert: async (table, rows) => { const k0 = Object.keys(rows[0] || {}).sort().join(); if (rows.some(r => Object.keys(r).sort().join() !== k0)) throw new Error('All object keys must match'); put(table, rows, false); return []; },
  update: async (table, q, patch) => { const hit = T[table].filter((r) => match(r, q)); hit.forEach((r) => { const i = T[table].indexOf(r); T[table][i] = stamp(table, r, Object.assign({}, r, patch)); }); return clone(hit); },
  remove: async (table, q) => { const hit = T[table].filter((r) => match(r, q)); T[table] = T[table].filter((r) => !hit.includes(r)); return clone(hit); }
};

/* ------------------------------ in-memory Drive + Sheets ------------------------------ */
const FILES = {};          // id → { name, mimeType, parents, tabs: [{ sheetId, title, rows }] }
let seq = 0, CALLS = [], DENY = new Set(), FAIL_PUT = 0, FAIL_IF = null;
const colN = (s) => s.split('').reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);
function range(a1) {
  const i = a1.lastIndexOf('!'), tab = a1.slice(0, i).replace(/^'|'$/g, '').replace(/''/g, "'"), ref = a1.slice(i + 1);
  let m = /^(\d+):(\d+)$/.exec(ref); if (m) return { tab, c1: 1, c2: 9999, r1: +m[1], r2: +m[2] };
  m = /^([A-Z]+)(\d*)(?::([A-Z]+)(\d*))?$/.exec(ref);
  return { tab, c1: colN(m[1]), r1: m[2] ? +m[2] : 1, c2: m[3] ? colN(m[3]) : (m[2] ? 9999 : colN(m[1])), r2: m[4] ? +m[4] : (m[3] === undefined && m[2] ? +m[2] : 1e9) };
}
const cell = (v) => (v === '' || v == null ? undefined : v);
function read(f, a1) {
  const g = range(a1), t = f.tabs.find((x) => x.title === g.tab); if (!t) throw new Error('no tab ' + g.tab);
  const vals = t.rows.slice(g.r1 - 1, Math.min(g.r2, t.rows.length)).map((row) => {
    const r = (row || []).slice(g.c1 - 1, Math.min(g.c2, (row || []).length)).map((x) => (x === undefined ? '' : x));
    while (r.length && (r[r.length - 1] === '' || r[r.length - 1] == null)) r.pop(); return r;
  });
  while (vals.length && !vals[vals.length - 1].length) vals.pop();
  return vals;
}
function write(f, a1, values) { const g = range(a1), t = f.tabs.find((x) => x.title === g.tab); if (values.some((r) => g.c1 - 1 + r.length > t.cols)) throw new Error('beyond the grid width ' + t.cols); values.forEach((row, i) => { const y = g.r1 - 1 + i; t.rows[y] = t.rows[y] || []; row.forEach((v, j) => { t.rows[y][g.c1 - 1 + j] = cell(v); }); }); }
const ok = (b) => ({ ok: true, status: 200, json: async () => b, text: async () => JSON.stringify(b) });
const bad = (s, m) => ({ ok: false, status: s, json: async () => ({ error: { message: m } }), text: async () => JSON.stringify({ error: { message: m } }) });
async function fetchFake(url, opt) {
  opt = opt || {}; const u = new URL(url), method = opt.method || 'GET', body = opt.body ? JSON.parse(opt.body) : null;
  CALLS.push(method + ' ' + u.pathname);
  if (FAIL_IF && FAIL_IF(method, u, body)) { FAIL_IF = null; throw new TypeError('Failed to fetch'); }   // the line drops
  if (u.pathname === '/drive/v3/files' && method === 'POST') {
    const id = 'F' + (++seq); FILES[id] = { name: body.name, mimeType: body.mimeType, parents: body.parents || [], tabs: body.mimeType.endsWith('spreadsheet') ? [{ sheetId: 0, title: 'Sheet1', rows: [], cols: 26 }] : null };
    return ok({ id });
  }
  const m = /^\/v4\/spreadsheets\/([^/:]+)(.*)$/.exec(decodeURIComponent(u.pathname)); if (!m) return bad(404, 'not in the fake ' + url);
  const f = FILES[m[1]], rest = m[2]; if (!f || !f.tabs) return bad(404, 'no spreadsheet');
  if (DENY.has(m[1])) return bad(403, 'no access');
  if (method === 'GET' && rest === '') return ok({ sheets: f.tabs.map((t) => ({ properties: { sheetId: t.sheetId, title: t.title, gridProperties: { columnCount: t.cols } } })) });
  if (method === 'POST' && rest === ':batchUpdate') {
    body.requests.forEach((q) => {
      if (q.updateSheetProperties) { const p = q.updateSheetProperties.properties, t = f.tabs.find((x) => x.sheetId === p.sheetId); t.title = p.title; if (p.gridProperties && p.gridProperties.columnCount) t.cols = p.gridProperties.columnCount; }
      else if (q.addSheet) f.tabs.push({ sheetId: f.tabs.length + 100, title: q.addSheet.properties.title, rows: [], cols: (q.addSheet.properties.gridProperties || {}).columnCount || 26 });
      else if (q.appendDimension) { f.tabs.find((x) => x.sheetId === q.appendDimension.sheetId).cols += q.appendDimension.length; }
      else if (q.insertDimension) { const r = q.insertDimension.range, t = f.tabs.find((x) => x.sheetId === r.sheetId); t.rows.splice(r.startIndex, 0, ...Array.from({ length: r.endIndex - r.startIndex }, () => [])); }
      else if (q.deleteDimension) { const r = q.deleteDimension.range, t = f.tabs.find((x) => x.sheetId === r.sheetId); t.rows.splice(r.startIndex, r.endIndex - r.startIndex); }
      else if (q.sortRange) { const r = q.sortRange.range, t = f.tabs.find((x) => x.sheetId === r.sheetId), head = t.rows.slice(0, r.startRowIndex), body2 = t.rows.slice(r.startRowIndex).filter((x) => x && x.length);
        body2.sort((a, b) => (String(a[0]) < String(b[0]) ? -1 : String(a[0]) > String(b[0]) ? 1 : 0)); t.rows = head.concat(body2); }
      else throw new Error('request not in the fake ' + JSON.stringify(q));
    });
    return ok({});
  }
  if (method === 'GET' && rest === '/values:batchGet') return ok({ valueRanges: u.searchParams.getAll('ranges').map((r) => ({ range: r, values: read(f, r) })) });
  if (method === 'POST' && rest === '/values:batchUpdate') { body.data.forEach((d) => write(f, d.range, d.values)); return ok({}); }
  let v;
  if ((v = /^\/values\/(.+):append$/.exec(rest))) { const t = f.tabs.find((x) => x.title === range(v[1]).tab); if (body.values.some((r) => r.length > t.cols)) return bad(400, 'beyond the grid width'); while (t.rows.length && !(t.rows[t.rows.length - 1] || []).length) t.rows.pop(); body.values.forEach((r) => t.rows.push(r.map(cell))); return ok({}); }
  if ((v = /^\/values\/(.+)$/.exec(rest))) { if (method === 'PUT' && FAIL_PUT) { FAIL_PUT--; return bad(400, 'This action would increase the number of cells in the workbook above the limit'); } if (method === 'PUT') { write(f, v[1], body.values); return ok({}); } return ok({ values: read(f, v[1]) }); }
  return bad(404, 'not in the fake ' + method + ' ' + rest);
}

/* ------------------------------ load the site's own files ------------------------------ */
const LS = {};
const win = { KDB, fetch: fetchFake, console, setTimeout, Response, Blob, CompressionStream, DecompressionStream, TextEncoder, btoa, atob, URL, encodeURIComponent, Set, Promise, JSON, Date, Math, Object, Array, String, Number, RegExp, Error, isFinite,
  KFO: { num: (n) => String(n), money: (n) => Number(n).toFixed(2), toast: () => {}, log: () => {}, cairo: (t) => new Date(t == null ? Date.now() : t).toISOString().replace('T', ' ').slice(0, 16) } };
win.window = win;
/* what NBE's page gives vault-nbe.js */
const centsOf = (v) => Math.round(Number(String(v == null ? '' : v).replace(/,/g, '')) * 100) || 0;
win.cents = centsOf;
/* what NBE's page exports on window.NBE (its own script runs inside a closure) */
win.NBE = { NM: 'nbe.nm', lsGet: (k, d) => (k in LS ? clone(LS[k]) : d), lsSet: (k, v) => { LS[k] = clone(v); return true; }, dd: (s) => s, cents: centsOf, googleToken: async () => 'gtok',
  state: { ch: 'pos' }, CH: { pos: { name: 'POS' }, online: { name: 'Online' } }, pdate: (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? String(v) : ''), colIsMdy: () => false,
  readFile: async (f) => ({ sheets: [{ name: 'S', rows: f.rows }] }),
  msTable: (sheets) => { const rows = sheets[0].rows, h = rows[0].map((x) => String(x).toLowerCase()); return h.includes('card') ? { rows, hi: 0, m: { card: h.indexOf('card'), tdate: h.indexOf('trans date'), appr: h.indexOf('approval'), amt: h.indexOf('amount'), net: h.indexOf('net') } } : null; } };
win.document = { getElementById: () => null };
const ctx = vm.createContext(win);
['vault.js', 'tools/archive.js', 'nbe-online/js/vault-nbe.js', 'nbe-online/js/flags-nbe.js'].forEach((f) => vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f }));
const { KVault, KArchive, NV, NF } = win;
KArchive.lockWait = 0;
const SCOPE = 'https://www.googleapis.com/auth/spreadsheets https://www.googleapis.com/auth/drive.file openid email profile';
const fileBy = (name) => Object.keys(FILES).find((id) => FILES[id].name === name);
const tab = (name, t) => { const id = fileBy(name); return id ? FILES[id].tabs.find((x) => x.title === t).rows.map((r) => (r || []).map((x) => (x === undefined ? '' : x))) : null; };

/* NBE statement rows as the Merchant Statement Processor gives them (12 columns, net in the last) */
const NBE_H = ['MID', 'Name', 'Type', 'Card', 'Tx date', 'Auth', 'Amount', 'Fee', 'Batch', 'Status', 'VAT', 'Net'];
const nbe = (sd, n, base) => [NBE_H].concat(Array.from({ length: n }, (_, i) => ['10000' + (base + i), 'Shop ' + i, 'POS', '512345******' + (1000 + i), sd, '00' + (1234 + i), '100.00', '2.00', String(7 + i), 'OK', '0.28', String(97.72 + i) + '0']));
const BM_H = ['Statement date', 'Merchant Number', 'Merchant Name', 'Terminal ID', 'Batch', 'Transaction date', 'Card Number', 'Amount', 'Net Amount', 'Auth Code', 'RRN', 'Source file'];
const bm = (sd, rrn, file) => [sd, '4001', 'BM Shop', 'T1', '5', sd, '400000******0001', 250, 245.5, '001234', rrn, file];
const netOf = (rows) => rows.slice(1).reduce((c, r) => c + win.cents(r[11]), 0);

(async () => {
  console.log('Archive: first run');
  await KVault.saveStatement({ tool: 'nbe-online', channel: 'pos', sdate: '2026-12-09', rows: nbe('2026-12-09', 3, 0), mode: 'replace', netCents: netOf });
  await KVault.saveStatement({ tool: 'nbe-online', channel: 'pos', sdate: '2026-12-08', rows: nbe('2026-12-08', 2, 10), mode: 'replace', netCents: netOf });
  await KVault.saveStatement({ tool: 'rrn-check', channel: 'pos', sdate: '2026-12-09', rows: [BM_H, bm('2026-12-09', '111', 'a.xlsx'), bm('2026-12-09', '222', 'a.xlsx')], mode: 'merge', keyCols: 11 });
  await KVault.saveStatement({ tool: 'nbe-online', channel: 'online', sdate: '2027-01-02', rows: nbe('2027-01-02', 1, 50), mode: 'replace', netCents: netOf });
  await KVault.addFlags('rrn-check', 'pos', [{ fkey: 'tx:1', fdate: '2026-12-09', amount: 250, merchant: 'BM Shop', row: { a: 1 } }, { fkey: 'tx:2', fdate: '2026-12-09', amount: 99, row: { a: 2 } }, { fkey: 'tx:3', fdate: '2026-12-08', amount: 10, row: { a: 3 } }]);
  await KVault.setFlags('rrn-check', 'pos', [{ fkey: 'tx:2', status: 'found', result: { sdate: '2026-12-10', how: 'RRN' } }, { fkey: 'tx:3', status: 'wrong_tx', result: { correct_tx: 'TX-9' } }]);
  check('a BM re-upload of the same transaction from another file adds nothing', (await KVault.saveStatement({ tool: 'rrn-check', channel: 'pos', sdate: '2026-12-09', rows: [BM_H, bm('2026-12-09', '111', 'copy.xlsx')], mode: 'merge', keyCols: 11 })).rows === 2);

  let r = await KArchive.run({ token: 'gtok', scope: 'openid email' }).catch((e) => e);
  check('without the Drive permission it stops and says so', r instanceof Error && /Drive/.test(r.message), String(r));
  console.log('Archive: one portal at a time');
  put('shared', [{ tool: 'portal', key: 'archive-lock', value: { me: 'other-tab', by: 'admin@example.com', until: Date.now() + 60000 } }]);
  r = await KArchive.run({ token: 'gtok', scope: SCOPE });
  check('another portal holds the archive: this one does nothing', r === null && T.statements.length === 4 && !fileBy('BM POS 2026'), r);
  put('shared', [{ tool: 'portal', key: 'archive-lock', value: { me: 'other-tab', until: Date.now() - 1 } }]);
  r = await KArchive.run({ token: 'gtok', scope: SCOPE });
  const lk = T.shared.find((x) => x.tool === 'portal' && x.key === 'archive-lock').value;
  check('4 statements archived, no errors', r.statements === 4 && !r.errors.length, r);
  check('rows tie out: 3 + 2 + 2 + 1 = 8', r.rows === 8, r.rows);
  check('a lapsed lease is taken over, and let go at the end', lk.until === 0 && !lk.me, lk);
  check('a year folder for 2026 and one for 2027', !!fileBy('Kashier FinOps · Archive 2026') && !!fileBy('Kashier FinOps · Archive 2027'));
  const m12 = fileBy('NBE POS 2026-12'), bmf = fileBy('BM POS 2026');
  check('one file per bank + channel (NBE POS per month), inside the 2026 folder, one tab each', m12 && bmf && FILES[m12].parents[0] === fileBy('Kashier FinOps · Archive 2026') && FILES[bmf].parents[0] === FILES[m12].parents[0] && FILES[m12].tabs.map((t) => t.title).join() === 'NBE POS' && FILES[bmf].tabs.map((t) => t.title).join() === 'BM POS', Object.values(FILES).map((f) => f.name));
  check('each tab is exactly as wide as its rows (Google counts every grid cell toward the 20M limit)', FILES[bmf].tabs[0].cols === 11 && FILES[m12].tabs[0].cols === tab('NBE POS 2026-12', 'NBE POS')[0].length, [FILES[bmf].tabs[0].cols, FILES[m12].tabs[0].cols]);
  let np = tab('NBE POS 2026-12', 'NBE POS');
  check('NBE POS: header + 5 rows, statement date first, in date order', np.length === 6 && np[0][0] === 'Statement date' && np.slice(1).map((x) => x[0]).join() === '2026-12-08,2026-12-08,2026-12-09,2026-12-09,2026-12-09', np.map((x) => x[0]));
  check('NBE rows are written as saved (text stays text)', np[3].slice(1).join('|') === nbe('2026-12-09', 3, 0)[1].join('|') && typeof np[3][6] === 'string', np[3]);
  check('BM POS: 2 rows, 11 columns (no file name), the header from the tool', tab('BM POS 2026', 'BM POS').length === 3 && tab('BM POS 2026', 'BM POS')[0][10] === 'RRN' && tab('BM POS 2026', 'BM POS').every((r) => r.length <= 11));
  check('2027 goes to its own year file', !!fileBy('NBE Online 2027') && FILES[fileBy('NBE Online 2027')].parents[0] === fileBy('Kashier FinOps · Archive 2027') && tab('NBE Online 2027', 'NBE Online').length === 2);
  check('every archived statement left the database', T.statements.length === 0, T.statements.map((x) => x.sdate));
  const reg = (await KArchive.registry());
  check('the registry knows the folders and files', reg.years['2026'].folder && reg.files['NBE POS 2026-12'] === m12 && reg.files['BM POS 2026'] === bmf && reg.files['NBE Online 2027'], reg);
  let idx = T.shared.find((x) => x.tool === 'nbe-online' && x.key === 'archive-days').value;
  check('NBE day index: 08 = rows 2–3, 09 = rows 4–6, with the net', idx.pos['2026-12-08'].from === 2 && idx.pos['2026-12-08'].to === 3 && idx.pos['2026-12-09'].from === 4 && idx.pos['2026-12-09'].n === 3 && idx.pos['2026-12-09'].net === netOf(nbe('2026-12-09', 3, 0)), idx.pos);
  check('BM day index kept under rrn-check', !!T.shared.find((x) => x.tool === 'rrn-check' && x.key === 'archive-days').value.pos['2026-12-09']);
  const fl = tab('Flags 2026', 'BM POS');
  check('Flags 2026 tabs are 12 columns wide', FILES[fileBy('Flags 2026')].tabs.every((t) => t.cols === 12), FILES[fileBy('Flags 2026')].tabs.map((t) => t.cols));
  check('Flags 2026 · BM POS: header + 3 flags in date order', fl && fl.length === 4 && fl[0][0] === 'Flag date' && fl.slice(1).map((x) => x[2]).join() === 'tx:3,tx:1,tx:2', fl && fl.map((x) => x[2]));
  check('the settled flag shows where it was found', fl[3][1] === 'Settled' && fl[3][7] === '2026-12-10' && fl[3][8] === 'RRN', fl[3]);
  check('the wrong-transaction flag keeps its status and the right ID', fl[1][1] === 'Settled · wrong transaction ID' && fl[1][9] === 'TX-9', fl[1]);
  const f2 = T.flags.find((x) => x.fkey === 'tx:2'), f1 = T.flags.find((x) => x.fkey === 'tx:1'), f3 = T.flags.find((x) => x.fkey === 'tx:3');
  check('settled flag → only its key stays in the database (closed, no row)', f2.status === 'closed' && JSON.stringify(f2.row) === '{}' && JSON.stringify(f2.result) === '{}' && f2.archived_at, f2);
  check('open and wrong-transaction flags stay whole', f1.status === 'open' && f1.row.a === 1 && f3.status === 'wrong_tx' && f3.result.correct_tx === 'TX-9' && f1.archived_at && f3.archived_at);
  check('a re-upload does not bring the closed flag back', (await KVault.addFlags('rrn-check', 'pos', [{ fkey: 'tx:2', row: { a: 2 } }, { fkey: 'tx:4', fdate: '2026-12-11', row: { a: 4 } }])) === 1 && T.flags.find((x) => x.fkey === 'tx:2').status === 'closed');

  console.log('Archive: second run (a day loaded again, a BM file with part of a day)');
  CALLS = [];
  r = await KArchive.run({ token: 'gtok', scope: SCOPE });
  check('nothing new → only the new flag is copied', r.statements === 0 && r.flags === 1, r);
  await KVault.saveStatement({ tool: 'nbe-online', channel: 'pos', sdate: '2026-12-09', rows: nbe('2026-12-09', 2, 20), mode: 'replace', netCents: netOf });
  await KVault.saveStatement({ tool: 'rrn-check', channel: 'pos', sdate: '2026-12-09', rows: [BM_H, bm('2026-12-09', '111', 'b.xlsx'), bm('2026-12-09', '333', 'b.xlsx')], mode: 'merge', keyCols: 11 });
  await KVault.setFlags('rrn-check', 'pos', [{ fkey: 'tx:1', status: 'found', result: { sdate: '2026-12-11', how: 'Card + amount' } }]);
  check('a changed flag is queued for the archive again', T.flags.find((x) => x.fkey === 'tx:1').archived_at === null);
  r = await KArchive.run({ token: 'gtok', scope: SCOPE });
  check('2 statements archived again', r.statements === 2 && !r.errors.length, r);
  np = tab('NBE POS 2026-12', 'NBE POS');
  check('NBE replaces the whole day: 08 ×2, 09 ×2 (not 5)', np.slice(1).map((x) => x[0]).join() === '2026-12-08,2026-12-08,2026-12-09,2026-12-09' && np.slice(3).every((x) => /^100002[01]$/.test(x[1])), np.map((x) => x[0] + ' ' + x[1]));
  const bp = tab('BM POS 2026', 'BM POS');
  check('BM keeps the day and adds only the new transaction (111 once, 222, 333)', bp.length === 4 && bp.slice(1).map((x) => x[10]).sort().join() === '111,222,333', bp.map((x) => x[10]));
  idx = T.shared.find((x) => x.tool === 'nbe-online' && x.key === 'archive-days').value;
  check('NBE day index follows the new rows (09 = rows 4–5)', idx.pos['2026-12-09'].from === 4 && idx.pos['2026-12-09'].to === 5 && idx.pos['2026-12-08'].to === 3, idx.pos);
  const fl2 = tab('Flags 2026', 'BM POS');
  check('the flag row is updated in place, not added twice', fl2.filter((x) => x[2] === 'tx:1').length === 1 && fl2.find((x) => x[2] === 'tx:1')[1] === 'Settled' && fl2.length === 5, fl2.map((x) => x[2] + ' ' + x[1]));
  check('…and then closed in the database', T.flags.find((x) => x.fkey === 'tx:1').status === 'closed');
  console.log('Archive: a flag missing from the newest file leaves the Flags sheet');
  const before3 = tab('Flags 2026', 'BM POS').map((x) => x[2]);
  await KVault.setFlags('rrn-check', 'pos', [{ fkey: 'tx:3', status: 'closed', result: { gone: 'Not in the newest flags file (f.xlsx, 2026-12-13)' } }]);
  r = await KArchive.run({ token: 'gtok', scope: SCOPE });
  const fl3 = tab('Flags 2026', 'BM POS').map((x) => x[2]);
  check('its row is taken off the sheet, the others stay in order', !r.errors.length && before3.includes('tx:3') && !fl3.includes('tx:3') && fl3.length === before3.length - 1 && fl3.slice(1).join() === before3.slice(1).filter((k) => k !== 'tx:3').join(), [before3, fl3]);
  check('…and only its key stays in the database, closed', T.flags.find((x) => x.fkey === 'tx:3').status === 'closed' && !Object.keys(T.flags.find((x) => x.fkey === 'tx:3').row).length && !!T.flags.find((x) => x.fkey === 'tx:3').archived_at);

  console.log('Archive: a late statement goes in its place');
  await KVault.saveStatement({ tool: 'rrn-check', channel: 'pos', sdate: '2026-02-05', rows: [BM_H, bm('2026-02-05', '555', 'feb.xlsx'), bm('2026-02-05', '556', 'feb.xlsx')], mode: 'merge', keyCols: 11 });
  await KVault.saveStatement({ tool: 'rrn-check', channel: 'pos', sdate: '2026-06-30', rows: [BM_H, bm('2026-06-30', '600', 'jun.xlsx')], mode: 'merge', keyCols: 11 });
  r = await KArchive.run({ token: 'gtok', scope: SCOPE });
  const bp2 = tab('BM POS 2026', 'BM POS');
  check('5 Feb and 30 Jun land before 9 Dec, in date order', r.statements === 2 && !r.errors.length && bp2.slice(1).map((x) => x[0]).join() === '2026-02-05,2026-02-05,2026-06-30,2026-12-09,2026-12-09,2026-12-09', [r, bp2.map((x) => x[0])]);
  const bix = T.shared.find((x) => x.tool === 'rrn-check' && x.key === 'archive-days').value.pos;
  check('the BM index moved with them (Feb 2–3, Jun 4, Dec 5–7)', bix['2026-02-05'].from === 2 && bix['2026-06-30'].from === 4 && bix['2026-12-09'].from === 5 && bix['2026-12-09'].to === 7, bix);
  const before5 = JSON.stringify(tab('BM POS 2026', 'BM POS'));
  await KVault.saveStatement({ tool: 'rrn-check', channel: 'pos', sdate: '2026-02-05', rows: [BM_H, bm('2026-02-05', '557', 'feb2.xlsx')], mode: 'merge', keyCols: 11 });
  FAIL_PUT = 1;
  r = await KArchive.run({ token: 'gtok', scope: SCOPE });
  check('a day added to fails half-way: the sheet keeps every old row, the statement stays', r.statements === 0 && r.errors.length === 1 && JSON.stringify(tab('BM POS 2026', 'BM POS')) === before5 && T.statements.some((x) => x.sdate === '2026-02-05'), [r, tab('BM POS 2026', 'BM POS').map((x) => x[10])]);
  r = await KArchive.run({ token: 'gtok', scope: SCOPE });
  const bp3 = tab('BM POS 2026', 'BM POS'), bix3 = T.shared.find((x) => x.tool === 'rrn-check' && x.key === 'archive-days').value.pos;
  check('…and the next run adds the new row to the same day, in place', r.statements === 1 && bp3.slice(1).map((x) => x[0] + ':' + x[10]).join() === '2026-02-05:555,2026-02-05:556,2026-02-05:557,2026-06-30:600,2026-12-09:111,2026-12-09:222,2026-12-09:333' && bix3['2026-02-05'].to === 4 && bix3['2026-06-30'].from === 5 && bix3['2026-12-09'].to === 8, [r, bp3.map((x) => x[0] + ':' + x[10]), bix3]);
  console.log('Archive: the line drops after the rows are written');
  let wrote = false;
  FAIL_IF = (m, u) => { if (m === 'PUT') wrote = true; return wrote && m === 'GET' && /\/values\//.test(u.pathname); };
  await KVault.saveStatement({ tool: 'rrn-check', channel: 'pos', sdate: '2026-04-01', rows: [BM_H, bm('2026-04-01', '401', 'apr.xlsx')], mode: 'merge', keyCols: 11 });
  r = await KArchive.run({ token: 'gtok', scope: SCOPE });
  let bix4 = T.shared.find((x) => x.tool === 'rrn-check' && x.key === 'archive-days').value.pos;
  check('a drop during the check after writing: the index already knows the new day', r.errors.length === 1 && bix4['2026-04-01'] && bix4['2026-04-01'].from === 5 && bix4['2026-06-30'].from === 6, [r, bix4]);
  r = await KArchive.run({ token: 'gtok', scope: SCOPE });
  check('…and the next run finds it there and adds nothing twice', !r.errors.length && tab('BM POS 2026', 'BM POS').filter((x) => x[0] === '2026-04-01').length === 1 && !T.statements.some((x) => x.sdate === '2026-04-01'), [r, tab('BM POS 2026', 'BM POS').map((x) => x[0])]);
  FAIL_IF = (m, u, b) => m === 'POST' && b && b.requests && b.requests[0].deleteDimension;
  await KVault.saveStatement({ tool: 'rrn-check', channel: 'pos', sdate: '2026-04-01', rows: [BM_H, bm('2026-04-01', '402', 'apr2.xlsx')], mode: 'merge', keyCols: 11 });
  r = await KArchive.run({ token: 'gtok', scope: SCOPE });
  const dupAt = T.shared.find((x) => x.tool === 'rrn-check' && x.key === 'archive-days').value['~dup'];
  check('a drop while taking out the old copy: the old copy is noted', r.errors.length === 1 && dupAt && dupAt.length === 1 && tab('BM POS 2026', 'BM POS').filter((x) => x[0] === '2026-04-01').length === 3, [r, dupAt]);
  await KVault.saveStatement({ tool: 'rrn-check', channel: 'pos', sdate: '2026-04-02', rows: [BM_H, bm('2026-04-02', '403', 'apr3.xlsx')], mode: 'merge', keyCols: 11 });
  r = await KArchive.run({ token: 'gtok', scope: SCOPE });
  const bp5 = tab('BM POS 2026', 'BM POS'), all5 = T.shared.find((x) => x.tool === 'rrn-check' && x.key === 'archive-days').value, ix5 = all5.pos;
  const okIx = Object.keys(ix5).every((d) => bp5.slice(ix5[d].from - 1, ix5[d].to).every((x) => x[0] === d) && ix5[d].to - ix5[d].from + 1 === ix5[d].n);
  check('…and the next run takes it out: each day once, in order, the index matches', !r.errors.length && !(all5['~dup'] || []).length && bp5.filter((x) => x[0] === '2026-04-01').map((x) => x[10]).sort().join() === '401,402' && okIx && bp5.slice(1).every((x, i, a) => !i || a[i - 1][0] <= x[0]), [r, bp5.map((x) => x[0] + ':' + x[10])]);
  FILES[bmf].tabs[0].rows.push(['2026-12-31', 'typed by hand']);
  await KVault.saveStatement({ tool: 'rrn-check', channel: 'pos', sdate: '2026-03-01', rows: [BM_H, bm('2026-03-01', '700', 'mar.xlsx')], mode: 'merge', keyCols: 11 });
  r = await KArchive.run({ token: 'gtok', scope: SCOPE });
  check('a sheet edited by hand is not touched, and the statement stays in the database', r.statements === 0 && /edited by hand/.test(r.errors.join()) && T.statements.some((x) => x.sdate === '2026-03-01'), r);
  FILES[bmf].tabs[0].rows.pop(); T.statements = T.statements.filter((x) => x.sdate !== '2026-03-01');

  console.log('Archive: a statement saved again while it was being copied');
  await KVault.saveStatement({ tool: 'nbe-online', channel: 'online', sdate: '2026-12-10', rows: nbe('2026-12-10', 2, 70), mode: 'replace', netCents: netOf });
  const realLoad = KVault.loadStatement;
  KVault.loadStatement = async function (a, b, c) { const s = await realLoad(a, b, c); await realLoad.call(null, a, b, c); await KDB.upsert('statements', [{ tool: a, channel: b, sdate: c, sig: 'changed', rows_n: 9, body: s && 'x' }]); return s; };
  r = await KArchive.run({ token: 'gtok', scope: SCOPE });
  KVault.loadStatement = realLoad;
  check('the newer copy is not deleted (it is copied on the next run)', T.statements.length === 1 && T.statements[0].sig === 'changed', T.statements.map((x) => x.sig));
  T.statements = [];

  console.log('NBE: archived dates and NOT_MATCHED flags');
  const a9 = await NV.loadArchived('pos', '2026-12-09');
  check('an archived NBE date reads back with the same rows and net', a9.rows.length === 3 && a9.rows[0].join() === NBE_H.join() && netOf(a9.rows) === netOf(nbe('2026-12-09', 2, 20)), a9.rows);
  const sid = idx.pos['2026-12-09'].id;
  DENY.add(sid);
  const e403 = await NV.loadArchived('pos', '2026-12-09').catch((e) => e);
  check('someone without access to the folder is told to ask the Owner', e403 instanceof Error && /share/.test(e403.message), String(e403));
  DENY.delete(sid);
  FILES[sid].tabs.find((t) => t.title === 'NBE POS').rows.splice(1, 1);        // the sheet changed by hand
  const moved = await NV.loadArchived('pos', '2026-12-09').catch((e) => e);
  check('if the sheet moved, it refuses instead of loading the wrong rows', moved instanceof Error && /moved|tie out/.test(moved.message), String(moved));

  LS['nbe.nm'] = {
    'pos|K1': { ch: 'pos', id: 'K1', sd: '2026-12-09', mid: '1', name: 'A', net: 50, state: 'open', found: 1 },
    'pos|K2': { ch: 'pos', id: 'K2', sd: '2026-12-09', mid: '2', name: 'B', net: 70, state: 'matched', matchedAt: 5, matchedBy: 'me', ktx: 'T2', found: 1 },
    'online|K9': { ch: 'online', id: 'K9', sd: '2026-12-09', state: 'open', found: 1 }
  };
  await NV.sync('pos');
  const n1 = T.flags.find((x) => x.tool === 'nbe-online' && x.fkey === 'K1'), n2 = T.flags.find((x) => x.tool === 'nbe-online' && x.fkey === 'K2');
  check('NOT_MATCHED → flags: open stays open, matched → found with who/when', n1 && n1.status === 'open' && n1.amount === 50 && n2 && n2.status === 'found' && n2.result.ktx === 'T2', [n1, n2]);
  check('only this channel was sent', !T.flags.some((x) => x.fkey === 'K9'));
  /* someone else marks K1 matched; a flag from another computer appears */
  await KVault.setFlags('nbe-online', 'pos', [{ fkey: 'K1', status: 'found', result: { matchedAt: 9, matchedBy: 'other', ktx: 'T1' } }]);
  await KVault.addFlags('nbe-online', 'pos', [{ fkey: 'K3', fdate: '2026-12-10', amount: 5, row: { id: 'K3', sd: '2026-12-10', mid: '3', net: 5 } }]);
  await NV.sync('pos');
  check('a status set by someone else reaches this browser', LS['nbe.nm']['pos|K1'].state === 'matched' && LS['nbe.nm']['pos|K1'].matchedBy === 'other', LS['nbe.nm']['pos|K1']);
  check('a flag from another computer is added here', LS['nbe.nm']['pos|K3'] && LS['nbe.nm']['pos|K3'].state === 'open');
  /* archive: K1, K2 are settled → closed; this browser's old copy must not revive them */
  r = await KArchive.run({ token: 'gtok', scope: SCOPE });
  check('NBE flags archived in Flags 2026 · NBE POS', tab('Flags 2026', 'NBE POS').length === 4, tab('Flags 2026', 'NBE POS'));
  check('matched NOT_MATCHED rows are closed in the database', T.flags.find((x) => x.fkey === 'K1').status === 'closed' && T.flags.find((x) => x.fkey === 'K2').status === 'closed');
  LS['nbe.nm']['pos|K2'].state = 'open';                                           // someone reopens it in an old browser
  await NV.sync('pos');
  check('a closed flag is never sent again from an old browser', T.flags.find((x) => x.fkey === 'K2').status === 'closed');
  LS['nbe.nm']['pos|K3'].state = 'finance';
  await NV.sync('pos');
  check('sent to Finance → settled', T.flags.find((x) => x.fkey === 'K3').status === 'settled');

  console.log('NBE flags: card + auth + amount + date');
  const MSH = ['MID', 'Card', 'Trans Date', 'Approval', 'Amount', 'Net'];
  await KVault.saveStatement({ tool: 'nbe-online', channel: 'pos', sdate: '2026-12-11', rows: [MSH, ['1555001', '512345******1234', '2026-12-10', '001234', '150.00', '147.00'], ['1555001', '400011******9999', '2026-12-10', '777777', '-80.00', '-80.00']], mode: 'replace' });
  await KVault.saveStatement({ tool: 'nbe-online', channel: 'pos', sdate: '2026-12-12', rows: [MSH, ['1555002', '512345******1234', '2026-12-10', '1234', '150.00', '147.00']], mode: 'replace' });
  const FH = ['Transaction ID', 'Date', 'Amount', 'Card Number', 'Authorization Code', 'Channel', 'Store Name', 'Type'];
  await NF.addFile({ name: 'flags.xlsx', rows: [FH,
    ['T-1', '2026-12-10', '150', '5123 45XX XXXX 1234', '1234', 'POS', 'Shop A', 'Payment'],     // statement has it (auth with leading zeros)
    ['T-2', '2026-12-10', '150', '512345******1234', '1234', 'POS', 'Shop A', 'Payment'],       // the same four again: matches the second statement row only
    ['T-3', '2026-12-10', '80', '400011******9999', '777777', 'POS', 'Shop B', 'Refund'],       // a refund
    ['T-4', '2026-12-10', '150', '512345******1234', '9999', 'POS', 'Shop A', 'Payment'],       // wrong auth: not settled
    ['T-5', '2026-12-10', '151', '512345******1234', '1234', 'Online', 'Shop C', 'Payment']]}); // online: no online statements
  const nf = (k, ch) => T.flags.find((x) => x.tool === 'nbe-online' && x.channel === (ch || 'pos') && x.fkey === k);
  check('a flag with all four matching is settled, with the statement date', nf('tx:T-1').status === 'found' && /^2026-12-1[12]$/.test(nf('tx:T-1').result.sdate), nf('tx:T-1'));
  check('two flags with the same four use two statement rows (no double counting)', nf('tx:T-2').status === 'found' && nf('tx:T-2').result.sdate !== nf('tx:T-1').result.sdate, [nf('tx:T-1').result, nf('tx:T-2').result]);
  check('a refund matches on the amount without its sign, and is kept as a refund', nf('tx:T-3').status === 'found' && nf('tx:T-3').row.refund === true && Number(nf('tx:T-3').amount) === -80, nf('tx:T-3'));
  check('a different auth code is not settled (open until the statements are in)', nf('tx:T-4').status === 'open', nf('tx:T-4'));
  check('online flags go to the online side', !!nf('tx:T-5', 'online') && !nf('tx:T-5'));
  const again = await KVault.addFlags('nbe-online', 'pos', [{ fkey: 'tx:T-1', row: {} }]);
  check('a re-upload adds nothing and keeps the status', again === 0 && nf('tx:T-1').status === 'found');
  check('NOT_MATCHED sync leaves these flags alone', (await NV.sync('pos'), !Object.keys(LS['nbe.nm']).some((k) => /T-/.test(k))));


  console.log('Archive: more flags than the server returns at once');
  await KVault.addFlags('rrn-check', 'online', Array.from({ length: 2500 }, (_, i) => ({ fkey: 'bulk:' + i, fdate: '2026-11-' + String(1 + (i % 28)).padStart(2, '0'), amount: i, row: { i } })));
  r = await KArchive.run({ token: 'gtok', scope: SCOPE });
  const bulkLeft = T.flags.filter((x) => /^bulk:/.test(x.fkey) && !x.archived_at).length, bulkTab = tab('Flags 2026', 'BM Online');
  check('all 2,500 copied in one run, 1000 at a time', !r.errors.some((e) => /^Flags/.test(e)) && bulkLeft === 0 && bulkTab.filter((x) => /^bulk:/.test(x[2])).length === 2500, [r, bulkLeft, bulkTab && bulkTab.length]);
  console.log('\n' + passed + ' passed, ' + failed.length + ' failed');
  if (failed.length) { console.log('Failed:\n - ' + failed.join('\n - ')); process.exit(1); }
})().catch((e) => { console.error(e); process.exit(1); });
