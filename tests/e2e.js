/* =====================================================================
   tests/e2e.js — the portal against a stand-in Google and database
   Run:  node tests/e2e.js          (Playwright + Chromium)
   Nothing here reaches the real Google, Supabase or team sheet: every
   request to them is answered by the fakes below. The site's own files are
   served from this folder. Exit code 0 = every check passed.
   ===================================================================== */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const SITE = 'https://portal.test';
const SB = 'https://mvgwmahckoajxzkveary.supabase.co';
const CLIENT = '70393119624-fcrkknbsubmp2td2o4memo81hp0hiu6r.apps.googleusercontent.com';
const OWNER = 'owner@example.com', EDITOR = 'editor@example.com', ADMIN = 'admin@example.com', STRANGER = 'stranger@example.com', GONE = 'gone@example.com';
const TOOL_IDS = ['recondesk', 'wallet-reconciliation', 'rrn-check', 'midlink', 'event-settlement', 'ipn-splitter', 'idh-settlement', 'axispay', 'nbe-online', 'bm-payout-recon'];

/* ------------------------------ results ------------------------------ */
let passed = 0; const failed = [];
function check(name, ok, info) {
  if (ok) { passed++; console.log('  ✓ ' + name); }
  else { failed.push(name); console.log('  ✗ ' + name + (info !== undefined ? '  → ' + JSON.stringify(info).slice(0, 400) : '')); }
}

/* ------------------------------ fake database ------------------------------ */
function freshDb() {
  return {
    members: [
      { email: OWNER, name: 'Owner', role: 'Owner', tools: [], updated_by: '', updated_at: new Date().toISOString() },
      { email: EDITOR, name: 'Ed', role: 'Editor', tools: ['axispay', 'midlink'], updated_by: '', updated_at: new Date().toISOString() },
      { email: ADMIN, name: 'Ad', role: 'Admin', tools: [], updated_by: '', updated_at: new Date().toISOString() },
      { email: GONE, name: 'Gone', role: 'Disabled', tools: ['axispay'], updated_by: '', updated_at: new Date().toISOString() }
    ],
    activity: [], records: [], statements: [], flags: [{ tool: 'rrn-check', channel: 'pos', fkey: 'tx:K-77', fdate: '2026-12-10', amount: 250, merchant: 'Shop Z', row: {}, status: 'missing', result: {} }], shared: [], sessions: {}, calls: []
  };
}
let DB = freshDb();
const GMAIL = [], GMAIL_SENT = [], GMAIL_RESUMABLE = [];
const roleOf = (email) => { const m = DB.members.find((x) => x.email === email); return m && m.role !== 'Disabled' ? m.role : null; };
const LV = { Owner: 4, Admin: 3, Editor: 2, Viewer: 1, Disabled: 0 };
/* database/003: the Owner, or an active Admin/Editor with can_add */
const canManageDb = (email) => { const m = DB.members.find((x) => x.email === email); return !!m && m.role !== 'Disabled' && (m.role === 'Owner' || (['Admin', 'Editor'].includes(m.role) && !!m.can_add)); };
const toolsOf = (email) => { const m = DB.members.find((x) => x.email === email); return m && m.role !== 'Disabled' ? m.tools : []; };
const b64url = (o) => Buffer.from(JSON.stringify(o)).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
const json = (status, body, headers) => ({ status, headers: Object.assign({ 'content-type': 'application/json', 'access-control-allow-origin': '*', 'access-control-expose-headers': 'Content-Range' }, headers || {}), body: body === undefined ? '' : JSON.stringify(body) });

function filterRows(rows, params) {
  let out = rows.slice();
  for (const [k, v] of params) {
    if (['select', 'order', 'limit', 'offset', 'on_conflict'].includes(k)) continue;
    let m;
    if ((m = /^eq\.(.*)$/.exec(v))) out = out.filter((r) => String(r[k]) === m[1]);
    else if ((m = /^in\.\((.*)\)$/.exec(v))) { const set = m[1].split(',').map((x) => x.replace(/^"|"$/g, '')); out = out.filter((r) => set.includes(String(r[k]))); }
  }
  const order = params.get('order');
  if (order) {
    const keys = order.split(',').map((x) => x.split('.'));
    out.sort((a, b) => { for (const [f, d] of keys) { if (a[f] < b[f]) return d === 'desc' ? 1 : -1; if (a[f] > b[f]) return d === 'desc' ? -1 : 1; } return 0; });
  }
  const off = Number(params.get('offset') || 0), lim = params.get('limit') ? Number(params.get('limit')) : 1000;
  return out.slice(off, off + Math.min(lim, 1000));
}
/* the same rules as the live Row Level Security, written plainly */
function canRead(table, me, r) {
  const role = roleOf(me);
  if (table === 'members') return r.email === me || canManageDb(me);     // a member always reads their own row, even when stopped
  if (!role) return false;
  if (table === 'activity') return r.user_email === me || role === 'Owner' || role === 'Admin' || toolsOf(me).includes(r.tool);
  if (table === 'records') return r.user_email === me || role === 'Owner';
  if (table === 'security_log') return role === 'Owner';
  if (table === 'statements' || table === 'flags') return role === 'Owner' || role === 'Admin' || toolsOf(me).includes(r.tool);
  if (table === 'shared') return role === 'Owner' || role === 'Admin' || toolsOf(me).includes(r.tool);
  return false;
}
function canWriteRecord(me, r) {
  const role = roleOf(me);
  return ['Owner', 'Admin', 'Editor'].includes(role) && (r.user_email === me || role === 'Owner') && (r.tool === 'portal' || role === 'Owner' || role === 'Admin' || toolsOf(me).includes(r.tool));
}
function fakeSupabase(req) {
  const u = new URL(req.url()), method = req.method();
  if (method === 'OPTIONS') return json(204, undefined, { 'access-control-allow-methods': '*', 'access-control-allow-headers': '*' });
  let body = null; try { body = req.postData() ? JSON.parse(req.postData()) : null; } catch (e) {}
  DB.calls.push(method + ' ' + u.pathname + u.search);
  if (u.pathname === '/auth/v1/token') {
    const grant = u.searchParams.get('grant_type');
    if (grant === 'id_token') {
      const p = JSON.parse(Buffer.from(body.id_token.split('.')[1], 'base64').toString());
      const want = crypto.createHash('sha256').update(body.nonce || '').digest('hex');
      if (p.aud !== CLIENT || p.nonce !== want) return json(400, { error_code: 'bad_nonce', msg: 'Nonces mismatch' });
      const at = 'at.' + p.email + '.' + crypto.randomBytes(4).toString('hex');
      DB.sessions[at] = p.email;
      return json(200, { access_token: at, refresh_token: 'rt.' + p.email, expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: 'u-' + p.email, email: p.email } });
    }
    if (grant === 'refresh_token') {
      const email = String(body.refresh_token).slice(3), at = 'at.' + email + '.' + crypto.randomBytes(4).toString('hex');
      DB.sessions[at] = email;
      return json(200, { access_token: at, refresh_token: 'rt.' + email, expires_in: 3600, user: { email } });
    }
  }
  if (u.pathname === '/auth/v1/logout') return json(204);
  const tok = (req.headers()['authorization'] || '').replace(/^Bearer /, ''), me = DB.sessions[tok];
  if (!me) return json(401, { message: 'JWT expired' });
  if (u.pathname === '/rest/v1/rpc/report_denied') {                       // database/006: the email comes from the session, not from the page
    if (!DB.security_log) return json(404, { code: 'PGRST202', message: 'no function' });
    if (!roleOf(me)) DB.security_log.push({ id: DB.security_log.length + 1, at: new Date().toISOString(), kind: 'denied_signin', actor: me, target: me, detail: 'not on the Access list' });
    return json(204);
  }
  const table = u.pathname.replace('/rest/v1/', ''), rows = DB[table];
  if (!Array.isArray(rows)) return json(404, { message: 'no table' });
  if (method === 'GET' || method === 'HEAD') {
    const vis = rows.filter((r) => canRead(table, me, r));
    if (method === 'HEAD') { const n = filterRows(vis, new URLSearchParams([...u.searchParams].filter(([k]) => k !== 'limit'))).length; return json(200, undefined, { 'content-range': '*/' + n }); }
    return json(200, filterRows(vis, u.searchParams));
  }
  const role = roleOf(me), list = Array.isArray(body) ? body : [body];
  if (method === 'POST' && table === 'activity') {
    if (!role) return json(403, { code: '42501', message: 'new row violates row-level security policy' });
    for (const r of list) {
      if (rows.some((x) => x.id === r.id)) continue;                      // ON CONFLICT DO NOTHING
      rows.push(Object.assign({}, r, { user_email: role === 'Owner' && r.user_email ? r.user_email.toLowerCase() : me, inserted_at: new Date().toISOString() }));
    }
    return json(201);
  }
  if (method === 'POST' && table === 'members') {
    if (!canManageDb(me)) return json(403, { code: '42501', message: 'new row violates row-level security policy' });
    const no = (m) => json(403, { code: '42501', message: m });
    for (const r of list) {
      const i0 = rows.findIndex((x) => x.email === r.email), old = i0 >= 0 ? rows[i0] : null;
      if (role !== 'Owner') {                                              // members_guard
        if ('can_add' in r && !!r.can_add !== !!(old && old.can_add)) return no('Only the Owner can give or remove "can add people"');
        if (old && (old.email === me || old.role === 'Owner' || LV[old.role] > LV[role])) return no('You cannot change someone above your level');
        if (r.role === 'Owner' || LV[r.role] > LV[role]) return no('You can give at most the ' + role + ' role');
        if (role !== 'Admin' && (r.tools || []).some((t) => !toolsOf(me).includes(t))) return no('You can only give tools you have yourself');
      }
    }
    for (const r of list) {
      const i = rows.findIndex((x) => x.email === r.email), row = Object.assign({}, i >= 0 ? rows[i] : {}, r, { updated_by: me, updated_at: new Date().toISOString() });
      if (i >= 0) rows[i] = row; else rows.push(row);
    }
    return json(201);
  }
  if (method === 'POST' && table === 'records') {
    for (const r0 of list) {
      const r = Object.assign({}, r0, { user_email: role === 'Owner' && r0.user_email ? r0.user_email : me, updated_at: new Date().toISOString() });
      if (!canWriteRecord(me, r)) return json(403, { code: '42501', message: 'new row violates row-level security policy' });
      const i = rows.findIndex((x) => x.user_email === r.user_email && x.key === r.key);
      if (i >= 0) rows[i] = r; else rows.push(r);
    }
    return json(201);
  }
  if (method === 'POST' && table === 'statements') {
    for (const r0 of list) {
      if (!(role === 'Owner' || role === 'Admin' || (role === 'Editor' && toolsOf(me).includes(r0.tool)))) return json(403, { code: '42501', message: 'new row violates row-level security policy' });
      const r = Object.assign({}, r0, { saved_by: me, saved_at: new Date().toISOString() });
      const i = rows.findIndex((x) => x.tool === r.tool && x.channel === r.channel && x.sdate === r.sdate);
      if (i >= 0) rows[i] = r; else rows.push(r);
    }
    return json(201);
  }
  if (method === 'POST' && table === 'shared') {
    for (const r0 of list) {
      if (!(role === 'Owner' || role === 'Admin')) return json(403, { code: '42501', message: 'new row violates row-level security policy' });
      const r = Object.assign({}, r0, { updated_by: me, updated_at: new Date().toISOString() });
      const i = rows.findIndex((x) => x.tool === r.tool && x.key === r.key);
      if (i >= 0) rows[i] = r; else rows.push(r);
    }
    return json(201);
  }
  if (method === 'POST' && table === 'flags') {
    const ignore = /ignore-duplicates/.test(req.headers()['prefer'] || '');
    for (const r0 of list) {
      if (!(role === 'Owner' || role === 'Admin' || (role === 'Editor' && toolsOf(me).includes(r0.tool)))) return json(403, { code: '42501', message: 'new row violates row-level security policy' });
      const i = rows.findIndex((x) => x.tool === r0.tool && x.channel === r0.channel && x.fkey === r0.fkey);
      if (i >= 0) { if (!ignore) rows[i] = Object.assign({}, rows[i], r0, { updated_by: me }); }
      else rows.push(Object.assign({ merchant: '', row: {}, status: 'open', result: {}, note: '', archived_at: null }, r0, { updated_by: me, first_seen: new Date().toISOString() }));
    }
    return json(201);
  }
  if (method === 'DELETE' && table === 'records') {
    const hit = filterRows(rows.filter((r) => r.user_email === me || role === 'Owner'), u.searchParams);
    DB.records = rows.filter((r) => !hit.includes(r));
    return json(200, hit);
  }
  return json(405, { message: 'not in the fake' });
}

/* ------------------------------ fake team sheet ------------------------------ */
let SHEET = null;
function freshSheet() {
  return { id: 'SHEET1', title: 'Team', tabs: {
    Access: [['Email', 'Name', 'Role', 'ReconDesk', 'Wallets', 'RRN Check', 'MIDLink', 'Event Settlement', 'Instant (IPN)', 'IDH Settlement', 'AxisPay', 'NBE Online', 'Updated by', 'Updated at (Cairo)'],
      [OWNER, 'Owner', 'Owner', true, true, true, true, true, true, true, true, true, '', ''],
      ['new.person@example.com', 'New Person', 'Editor', true, false, false, false, false, false, false, true, false, '', ''],
      ['old.owner@example.com', 'Old Owner', 'Owner', true, true, true, true, true, true, true, true, true, '', ''],
      ['viewer@example.com', 'Vi', 'viewer', false, false, false, false, false, false, false, true, true, '', '']],
    Activity: [['Time (Cairo)', 'User', 'Tool', 'Action', 'Detail', 'ID'],
      ['2026-12-01 09:15', 'new.person@example.com', 'AxisPay', 'Transfer sent', '1,250.00 EGP', 'old1'],
      ['2026-12-02 10:00', OWNER, 'ReconDesk', 'Recon done', 'POS 120', 'old2'],
      ['2026-12-02 10:01', OWNER, 'ReconDesk', 'Recon done', 'POS 120 again', 'old2'],
      ['2026-12-03 11:30', 'new.person@example.com', 'Portal', 'Signed in', '', ''],
      ['2026-12-04 12:45', 'viewer@example.com', 'NBE Recon', 'Viewed', '', 'old3']],
    Backups: [['Backup ID', 'Part', 'Parts', 'Time (Cairo)', 'User', 'Keys', 'Bytes', 'Data']],
    Overview: [] } };
}
const colN = (s) => s.split('').reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);
function parseRange(a1) {
  const i = a1.lastIndexOf('!'), tab = a1.slice(0, i).replace(/^'|'$/g, '').replace(/''/g, "'"), ref = a1.slice(i + 1);
  const m = /^([A-Z]*)(\d*)(?::([A-Z]*)(\d*))?$/.exec(ref);
  return { tab, c1: m[1] ? colN(m[1]) : 1, r1: m[2] ? Number(m[2]) : 1, c2: m[3] ? colN(m[3]) : (m[1] && m[3] === undefined && m[4] === undefined ? colN(m[1]) : 9999), r2: m[4] ? Number(m[4]) : (m[2] && m[3] === undefined ? Number(m[2]) : 99999) };
}
const BOOKS = {};
function fakeSheets(req) {
  const u = new URL(req.url()), method = req.method();
  let body = null; try { body = req.postData() ? JSON.parse(req.postData()) : null; } catch (e) {}
  const p = decodeURIComponent(u.pathname.replace('/v4/spreadsheets/', ''));
  /* spreadsheets the tools create (NBE Not Matched YYYY) */
  if (method === 'POST' && u.pathname === '/v4/spreadsheets') {
    const id = 'NEWBOOK' + (BOOKS.n = (BOOKS.n || 0) + 1);
    BOOKS[id] = { title: body.properties.title, tabs: {}, create: body };
    body.sheets.forEach((x) => { BOOKS[id].tabs[x.properties.title] = []; });
    return json(200, { spreadsheetId: id });
  }
  const bk = BOOKS[p.split(/[/:]/)[0]];
  if (bk) {
    const bput = (r, values) => { const g = parseRange(r), t = bk.tabs[g.tab]; values.forEach((row, i) => { t[g.r1 - 1 + i] = row.slice(); }); };
    let q;
    if (method === 'POST' && /\/values:batchUpdate$/.test(p)) { bk.inputs = (bk.inputs || []).concat(body.valueInputOption); body.data.forEach((d) => bput(d.range, d.values)); return json(200, {}); }
    if (method === 'GET' && p === p.split('/')[0]) return json(200, { sheets: Object.keys(bk.tabs).map((t, i) => ({ properties: { sheetId: i, title: t } })) });
    if (method === 'POST' && /:batchUpdate$/.test(p) && !/values/.test(p)) {
      body.requests.forEach((x) => { if (x.addSheet) bk.tabs[x.addSheet.properties.title] = []; if (x.deleteDimension) { const g = x.deleteDimension.range; bk.tabs[Object.keys(bk.tabs)[g.sheetId]].splice(g.startIndex, g.endIndex - g.startIndex); } });
      return json(200, {});
    }
    if (method === 'GET' && (q = /\/values\/(.+)$/.exec(p))) { const g = parseRange(q[1]), t = bk.tabs[g.tab] || []; const vals = t.slice(g.r1 - 1).map((row) => row.slice(g.c1 - 1, g.c2)); return json(200, vals.length ? { values: vals } : {}); }
    if (method === 'POST' && (q = /\/values\/(.+):append$/.exec(p))) { bk.inputs = (bk.inputs || []).concat(u.searchParams.get('valueInputOption')); const t = bk.tabs[parseRange(q[1]).tab]; body.values.forEach((row) => t.push(row.slice())); return json(200, {}); }
  }
  const tabs = SHEET.tabs, ensure = (t) => tabs[t] || (tabs[t] = []);
  const meta = () => ({ spreadsheetId: SHEET.id, properties: { title: SHEET.title }, sheets: Object.keys(tabs).map((t, i) => ({ properties: { sheetId: i + 1, title: t, index: i }, protectedRanges: [], bandedRanges: [] })) });
  const put = (r, values) => { const g = parseRange(r), t = ensure(g.tab); values.forEach((row, i) => { const y = g.r1 - 1 + i; t[y] = t[y] || []; row.forEach((v, j) => { if (v !== null) t[y][g.c1 - 1 + j] = v; }); }); };
  if (method === 'GET' && p === SHEET.id) return json(200, meta());
  if (method === 'GET' && p === SHEET.id + '/values:batchGet') {
    return json(200, { valueRanges: u.searchParams.getAll('ranges').map((r) => {
      const g = parseRange(r), t = tabs[g.tab]; if (!t) return { range: r };
      const vals = t.slice(g.r1 - 1, Math.min(g.r2, t.length)).map((row) => (row || []).slice(g.c1 - 1, Math.min(g.c2, (row || []).length)));
      while (vals.length && !vals[vals.length - 1].some((x) => x !== '' && x != null)) vals.pop();
      return vals.length ? { range: r, values: vals } : { range: r };
    }) });
  }
  if (method === 'POST' && p === SHEET.id + '/values:batchUpdate') { body.data.forEach((d) => put(d.range, d.values)); return json(200, {}); }
  if (method === 'POST' && p === SHEET.id + '/values:batchClear') { body.ranges.forEach((r) => { const g = parseRange(r), t = ensure(g.tab); for (let y = g.r1 - 1; y < Math.min(g.r2, t.length); y++) if (t[y]) for (let x = g.c1 - 1; x < Math.min(g.c2, t[y].length); x++) t[y][x] = ''; }); return json(200, {}); }
  let m;
  if (method === 'POST' && (m = /^SHEET1\/values\/(.+):append$/.exec(p))) {
    const g = parseRange(m[1]), t = ensure(g.tab);
    while (t.length && !(t[t.length - 1] || []).some((x) => x !== '' && x != null)) t.pop();
    body.values.forEach((row) => t.push(row.slice()));
    return json(200, { updates: { updatedRows: body.values.length } });
  }
  if (method === 'POST' && p === SHEET.id + ':batchUpdate') {
    return json(200, { replies: body.requests.map((q) => { if (q.addSheet) { ensure(q.addSheet.properties.title); return { addSheet: { properties: { sheetId: Object.keys(tabs).length, title: q.addSheet.properties.title } } }; } return {}; }) });
  }
  return json(404, { error: { message: 'not in the fake: ' + method + ' ' + p } });
}

/* ------------------------------ fake Google Identity Services ------------------------------ */
const FAKE_GSI = `
(function () {
  var cfg = {};
  function b64(o) { return btoa(unescape(encodeURIComponent(JSON.stringify(o)))).replace(/=+$/, '').replace(/\\+/g, '-').replace(/\\//g, '_'); }
  window.google = { accounts: {
    id: {
      initialize: function (c) { cfg = c; window.__gsiInit = (window.__gsiInit || 0) + 1; },
      renderButton: function (el) {
        var b = document.createElement('button'); b.type = 'button'; b.id = 'fakeGoogle'; b.textContent = 'Sign in with Google (test)';
        b.addEventListener('click', function () {
          var email = window.__as || 'owner@example.com';
          var jwt = b64({ alg: 'RS256' }) + '.' + b64({ iss: 'https://accounts.google.com', aud: cfg.client_id, email: email, email_verified: true, name: 'Test ' + email.split('@')[0], picture: '', nonce: window.__badNonce ? 'x' : cfg.nonce }) + '.sig';
          cfg.callback({ credential: jwt });
        });
        el.appendChild(b);
      },
      disableAutoSelect: function () {}
    },
    oauth2: {
      initTokenClient: function (o) { return { requestAccessToken: function (ov) { setTimeout(function () { o.callback({ access_token: 'gtok', expires_in: 3600, scope: (ov && ov.scope) || o.scope }); }, 10); } }; },
      revoke: function (t, cb) { cb && cb(); }
    }
  } };
})();`;

/* ------------------------------ harness ------------------------------ */
const TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const MAIL = [];
const mimeText = (raw) => {        // the text/plain part of a base64url MIME message
  const m = Buffer.from(raw.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
  const part = /Content-Type: text\/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n([\s\S]*?)\r\n--/.exec(m);
  return { head: m.split('\r\n\r\n')[0], text: part ? Buffer.from(part[1].replace(/\s+/g, ''), 'base64').toString('utf8') : '' };
};
async function route(r) {
  const req = r.request(), u = new URL(req.url());
  if (u.origin === SITE) {
    let f = path.join(ROOT, decodeURIComponent(u.pathname)); if (u.pathname.endsWith('/')) f = path.join(f, 'index.html');
    if (!f.startsWith(ROOT) || !fs.existsSync(f)) return r.fulfill({ status: 404, body: 'nf' });
    return r.fulfill({ status: 200, headers: { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }, body: fs.readFileSync(f) });
  }
  if (u.href.startsWith('https://accounts.google.com/gsi/client')) return r.fulfill({ status: 200, headers: { 'content-type': 'application/javascript' }, body: FAKE_GSI });
  if (u.origin === SB) return r.fulfill(fakeSupabase(req));
  if (u.origin === 'https://sheets.googleapis.com') return r.fulfill(fakeSheets(req));
  if (u.origin === 'https://gmail.googleapis.com') { MAIL.push({ url: u.pathname, auth: req.headers().authorization, body: JSON.parse(req.postData() || '{}') }); return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'm' + MAIL.length }) }); }
  if (u.origin === 'https://fonts.googleapis.com' || u.origin === 'https://fonts.gstatic.com') return r.fulfill({ status: 200, body: '' });
  if (/^https:\/\/www\.googleapis\.com\/gmail\/v1\/users\/me\/(drafts|messages\/send|profile)$/.test(u.origin + u.pathname)) {   // Gmail's JSON endpoints (errors readable by the page)
    const auth = req.headers()['authorization'] || '', kind = u.pathname.split('/me/')[1];
    if (/gmail-off/.test(auth)) return r.fulfill(json(403, { error: { code: 403, message: 'Gmail API has not been used in project 1 before or it is disabled.', status: 'PERMISSION_DENIED' } }));
    if (!/gmail-ok/.test(auth)) return r.fulfill(json(403, { error: { message: 'Request had insufficient authentication scopes.' } }));
    if (kind === 'profile') return r.fulfill(json(200, { emailAddress: OWNER }));
    const b = JSON.parse(req.postData() || '{}'), rawB64 = (b.message || b).raw || '';
    const mimeText = Buffer.from(rawB64.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
    if (kind === 'drafts') { GMAIL.push({ type: 'json', raw: mimeText }); return r.fulfill(json(200, { id: 'r-' + GMAIL.length, message: { id: 'm-' + GMAIL.length } })); }
    GMAIL_SENT.push({ url: u.href, type: 'json', raw: mimeText });
    return r.fulfill(json(200, { id: 's-' + GMAIL_SENT.length, threadId: 't-' + GMAIL_SENT.length, labelIds: ['SENT'] }));
  }
  if (u.href.startsWith('https://www.googleapis.com/upload/gmail/v1/users/me/drafts?uploadType=resumable')) {   // big drafts: start, then PUT the message
    if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, PUT' } });
    if (req.method() === 'POST') { const auth = req.headers()['authorization'] || ''; if (!/gmail-ok/.test(auth)) return r.fulfill(json(403, { error: { message: 'Request had insufficient authentication scopes.' } })); GMAIL_RESUMABLE.push(+req.headers()['x-upload-content-length']); return r.fulfill(json(200, {}, { location: 'https://www.googleapis.com/upload/gmail/v1/users/me/drafts?uploadType=resumable&upload_id=U' + GMAIL_RESUMABLE.length, 'access-control-expose-headers': 'Location' })); }
    GMAIL.push({ type: req.headers()['content-type'], raw: req.postData() || '', resumable: true });
    return r.fulfill(json(200, { id: 'r-' + GMAIL.length, message: { id: 'm-' + GMAIL.length } }));
  }
  if (u.href.startsWith('https://www.googleapis.com/upload/gmail/v1/users/me/drafts')) {          // Gmail drafts: kept, never sent
    const auth = req.headers()['authorization'] || '';
    if (!/gmail-ok/.test(auth)) return r.fulfill(json(403, { error: { message: 'Request had insufficient authentication scopes.' } }));
    GMAIL.push({ type: req.headers()['content-type'], raw: req.postData() || '' });
    return r.fulfill(json(200, { id: 'r-' + GMAIL.length, message: { id: 'm-' + GMAIL.length } }));
  }
  if (/gmail\/v1\/users\/me\/(messages\/send|drafts\/send)/.test(u.href)) {   // sent only after Send → Confirm send
    const auth = req.headers()['authorization'] || '';
    GMAIL_SENT.push({ url: u.href, type: req.headers()['content-type'], raw: req.postData() || '' });
    if (!/gmail-ok/.test(auth)) return r.fulfill(json(403, { error: { message: 'Request had insufficient authentication scopes.' } }));
    return r.fulfill(json(200, { id: 's-' + GMAIL_SENT.length, threadId: 't-' + GMAIL_SENT.length, labelIds: ['SENT'] }));
  }
  return r.fulfill({ status: 599, body: 'blocked in tests: ' + u.href });
}
async function newPage(browser, opts) {
  /* the app's service worker (tools/sw.js) has its own check below; here it would bypass the fakes */
  const ctx = await browser.newContext(Object.assign({ viewport: { width: 1280, height: 860 }, serviceWorkers: 'block' }, opts || {}));
  await ctx.route('**/*', route);
  /* the archive's cross-portal lease waits 1.5 s to settle; no other portal here, so no wait */
  await ctx.addInitScript(() => { let ka; Object.defineProperty(window, 'KArchive', { configurable: true, get: () => ka, set: (v) => { ka = v; if (v) v.lockWait = 0; } }); });
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|599|Failed to load resource/.test(m.text())) page.errors.push(m.text()); });
  return { ctx, page };
}
async function signIn(page, email) {
  await page.goto(SITE + '/tools/');
  await page.waitForSelector('#fakeGoogle', { timeout: 10000 });
  await page.evaluate((e) => { window.__as = e; }, email);
  await page.click('#fakeGoogle');
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = async (pg, name) => { if (process.env.SHOTS) await pg.screenshot({ path: require('path').join(process.env.SHOTS, name + '.png'), fullPage: false }); };
async function until(fn, ms) { const end = Date.now() + (ms || 8000); while (Date.now() < end) { if (await fn()) return true; await wait(100); } return false; }

(async () => {
  const browser = await chromium.launch();
  try {
    /* ---------- files ---------- */
    console.log('Files');
    for (const f of ['tools/index.html', 'tools/home.js', 'tools/portal.js', 'db.js', 'kit.js', 'kit.css', 'sheet.js']) {
      const n = fs.statSync(path.join(ROOT, f)).size; check(f + ' under 135 KB (' + Math.round(n / 1024) + ' KB)', n < 135 * 1024);
    }
    const html = fs.readFileSync(path.join(ROOT, 'tools/index.html'), 'utf8');
    check('portal page has no inline script', !/<script(?![^>]*\bsrc=)[^>]*>/i.test(html));
    check('portal page has no inline on…= handler', !/\son[a-z]+\s*=\s*["']/i.test(html));
    check("portal CSP has no 'unsafe-inline' for scripts", /script-src 'self' https:\/\/accounts\.google\.com\/gsi\/client;/.test(html));
    const all = ['db.js', 'tools/portal.js'].map((f) => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n');
    check('no service-role key or secret in the code', !/service_role|sb_secret_|GOCSPX-/.test(all));

    /* ---------- sign-in ---------- */
    console.log('Sign-in');
    let { ctx, page } = await newPage(browser);
    await signIn(page, STRANGER);
    check('someone not in members is refused', await until(async () => /لسه ما اتضافش|has not been added/.test(await page.textContent('#gErr'))));
    check('…and no database session is kept', !(await page.evaluate(() => localStorage.getItem('kfo.auth'))));
    await signIn(page, GONE);
    check('a Disabled member is refused', await until(async () => /متوقفة|paused/.test(await page.textContent('#gErr'))));
    await page.evaluate(() => { window.__badNonce = true; });
    await page.evaluate((e) => { window.__as = e; }, OWNER); await page.click('#fakeGoogle');
    check('a token with the wrong nonce is refused', await until(async () => (await page.textContent('#gErr')).length > 0 && await page.isVisible('#gate')));
    await page.evaluate(() => { window.__badNonce = false; });
    await ctx.close();

    ({ ctx, page } = await newPage(browser));
    await signIn(page, OWNER);
    check('the owner gets in', await until(() => page.isVisible('#app')));
    const sess = await page.evaluate(() => JSON.parse(localStorage.getItem('kfo.session')));
    check('owner session: role Owner, every tool', sess && sess.role === 'Owner' && TOOL_IDS.every((t) => sess.tools.includes(t)), sess);
    check('"Signed in" reaches the activity table', await until(() => DB.activity.some((a) => a.user_email === OWNER && /Signed in|تسجيل دخول/.test(a.action))), DB.activity);
    check('sync chip says saved to the database', await until(async () => /الداتابيز|database/i.test(await page.textContent('#syncTxt'))));

    /* ---------- access (owner) ---------- */
    console.log('Access');
    await page.evaluate(() => { location.hash = 'access'; });
    check('access list comes from the members table', await until(async () => (await page.textContent('#xTable')).includes(EDITOR)));
    await page.fill('#xEmail', 'new.hire@example.com'); await page.fill('#xName', 'New Hire');
    await page.selectOption('#xRole', 'Editor');
    await page.check('#xTools input[value="rrn-check"]');
    await page.click('#xSave');
    check('owner adds a person', await until(() => DB.members.some((m) => m.email === 'new.hire@example.com' && m.role === 'Editor' && m.tools.join() === 'rrn-check')), DB.members);
    check('invite email sent once, from the owner\'s Google token', await until(() => MAIL.length === 1) && MAIL[0].url === '/gmail/v1/users/me/messages/send' && MAIL[0].auth === 'Bearer gtok', MAIL);
    {
      const m = MAIL[0] ? mimeText(MAIL[0].body.raw) : { head: '', text: '' };
      check('invite goes to the new person', /^To: new\.hire@example\.com$/m.test(m.head), m.head);
      check('invite has the role, the tool and the portal link', /محرر \(Editor\)/.test(m.text) && /Flags Check/i.test(m.text) && m.text.includes('/tools/'), m.text);
      check('save message says the email went', await until(async () => /اتبعتله إيميل|email with the role/.test(await page.textContent('#xMsg'))));
      check('the invite is in the activity log', await until(() => DB.activity.some((a) => /new\.hire@example\.com/.test(a.detail || '') && /إيميل دعوة|Invite email/.test(a.detail || ''))), DB.activity.slice(-3));
    }
    await page.click('[data-xedit="new.hire@example.com"]');
    check('editing a person leaves the email box unticked', !(await page.isChecked('#xInvite')));
    await page.click('#xSave'); await page.waitForTimeout(400);
    check('saving without the box sends nothing', MAIL.length === 1, MAIL.length);
    page.once('dialog', (d) => d.accept());
    await page.click('[data-xoff="new.hire@example.com"]');
    check('owner stops a person (Disabled)', await until(() => DB.members.some((m) => m.email === 'new.hire@example.com' && m.role === 'Disabled')));
    check('stopping a person sends no email', MAIL.length === 1, MAIL.length);

    /* ---------- "can add people" (database/003) ---------- */
    console.log('Can add people');
    await page.click('[data-xedit="' + EDITOR + '"]');
    check('only the Owner sees the "can add people" box', await page.isVisible('#xCanAdd'));
    await page.check('#xCanAdd'); await page.click('#xSave');
    check('owner gives an editor "can add people"', await until(() => !!(DB.members.find((m) => m.email === EDITOR) || {}).can_add), DB.members.find((m) => m.email === EDITOR));
    check('the list shows who can add people', await until(async () => /يضيف أشخاص|Adds people/.test(await page.textContent('#xTable'))));

    /* ---------- home: reconciliation summary ---------- */
    console.log('Home');
    await page.evaluate(() => { localStorage.setItem('nbe.cases', JSON.stringify({ k1: { state: 'open', found: Date.now() - 2 * 86400000, ch: 'pos' } })); location.hash = 'overview'; });
    await until(async () => (await page.textContent('#reconSum')).length > 0);
    const rs = await page.textContent('#reconSum');
    check('summary lists BM Reconciliation and NBE Reconciliation', /BM Reconciliation/.test(rs) && /NBE Reconciliation/.test(rs), rs);
    check('a late NBE follow-up shows as late', /متأخر|Late/.test(rs), rs);
    const need = await page.textContent('#need');
    check('the late NBE follow-up is first in "needs work now"', /NBE Reconciliation/.test(await page.textContent('#need .p-n:first-of-type')) && /متأخر|Late/.test(need), need);
    const boards = await page.evaluate(() => [].map.call(document.querySelectorAll('.p-board .p-r'), (r) => [r.getAttribute('data-open'), r.querySelectorAll('.p-strip i').length]));
    check('home lists every tool exactly once, with its last 14 days', boards.map((b) => b[0]).sort().join() === TOOL_IDS.slice().sort().join() && boards.every((b) => b[1] === 14), boards);
    const days = await page.evaluate(() => {
      const on = (id) => document.querySelectorAll('.p-r[data-open="' + id + '"] .p-strip i.on').length, was = on('midlink');
      KFO.log('Tool opened', '', 'midlink'); return was;
    });
    await page.waitForTimeout(300);
    check('opening a tool does not count as a day of work', days === 0 && (await page.$$('.p-r[data-open="midlink"] .p-strip i.on')).length === 0, days);
    await page.evaluate(() => KFO.log('MIDs linked', '3 rows', 'midlink'));
    check('work logged today fills today\'s cell only', await until(async () => await page.evaluate(() => { const c = [].map.call(document.querySelectorAll('.p-r[data-open="midlink"] .p-strip i'), (i) => i.classList.contains('on')); return c[13] && c.filter(Boolean).length === 1; })));
    await page.click('[data-pin="nbe-online"]');
    check('the star moves a tool to the top of its list', await until(async () => await page.getAttribute('#reconSum .p-r:first-of-type', 'data-open').catch(() => '') === 'nbe-online' || (await page.evaluate(() => document.querySelector('#reconSum .p-r').getAttribute('data-open'))) === 'nbe-online'));
    await page.click('[data-pin="nbe-online"]');
    await shot(page, 'home');

    /* ---------- the look: ready colours and the person's own ---------- */
    console.log('Look');
    {
      const token = (pg, n) => pg.evaluate((x) => getComputedStyle(document.documentElement).getPropertyValue(x).trim().toLowerCase(), n);
      const green = await token(page, '--k-primary');
      await page.click('#toggles [data-lookbtn]');
      await page.click('.lk [data-look="navy"]');
      const navy = await token(page, '--k-primary');
      check('a ready theme changes the main colour', navy !== green && await page.getAttribute('.lk [data-look="navy"]', 'aria-pressed') === 'true', [green, navy]);
      check('…and leaves the late colour alone', (await token(page, '--k-bad')) === '#a82f28');
      const ratios = await page.evaluate(() => {
        const lum = (h) => [1, 3, 5].map((i) => parseInt(h.substr(i, 2), 16) / 255).map((x) => x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4)).reduce((t, x, i) => t + x * [0.2126, 0.7152, 0.0722][i], 0);
        const cr = (a, b) => { const x = [lum(a), lum(b)].sort((p, q) => q - p); return (x[0] + 0.05) / (x[1] + 0.05); };
        const out = [], v = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
        ['light', 'dark'].forEach((m) => { KFO.setTheme(m); Object.keys(KFO.looks).concat(['#ffff00', '#ff0000', '#0000ff', '#ffffff', '#000000']).forEach((l) => {
          KFO.setLook(l);
          [['--k-on-primary', '--k-primary'], ['--k-accent-ink', '--k-surface'], ['--k-accent-ink', '--k-accent-soft'], ['--k-ink-faint', '--k-surface-3'], ['--k-rail-faint', '--k-rail'], ['--k-rail-on-ink', '--k-rail-on']].forEach((p) => { const r = cr(v(p[0]), v(p[1])); if (!(r >= 4.5)) out.push([m, l, p, r]); });
        }); });
        KFO.setTheme('auto'); return out;
      });
      check('every theme, and any chosen colour, keeps text at 4.5:1 in light and dark', ratios.length === 0, ratios);
      await page.fill('#lkOwn', '#7a1fa2');
      check('a person can choose their own colour', await until(async () => (await page.evaluate(() => KFO.look)) === '#7a1fa2'));
      const own = await token(page, '--k-primary');
      await page.click('.lk [data-done]');
      const other = await ctx.newPage(); await other.goto(SITE + '/recondesk/');
      check('a tool opens in the same colour', (await token(other, '--brand')) === own, [own, await token(other, '--brand')]);
      await page.evaluate(() => KFO.setLook('copper'));
      check('an open tool follows a change at once', await until(async () => (await token(other, '--brand')) !== own));
      await other.evaluate(() => { localStorage.setItem('kfo.look', JSON.stringify('red;}body{display:none')); });
      await other.reload();
      check('a damaged saved colour falls back to green', (await other.evaluate(() => KFO.look)) === 'green' && (await token(other, '--brand')) === green);
      await other.close();
      await page.evaluate(() => KFO.setLook('green'));
    }
    await page.evaluate(() => localStorage.removeItem('nbe.cases'));

    /* ---------- NBE: saved statements by date (database/004) ---------- */
    console.log('NBE saved statements');
    const nb = await ctx.newPage(); nb.errors = []; nb.on('pageerror', (e) => nb.errors.push(String(e)));
    await nb.goto(SITE + '/nbe-online/');
    await until(() => nb.evaluate(() => !!(window.NBE && NBE.saveStatement)));
    await nb.evaluate(() => { NBE.state.ch = 'pos'; NBE.render(); });
    const head = ['Merchant Name', 'Merchant Address1', 'Merchant Address2', 'Statement Date', 'Merchant Number', 'Currency', 'Card Holder No.', 'Tran. Date', 'Trans. Approval No.', 'Trans. Amount', 'Trans. Commission', 'Trans. Net Value'];
    const mk = (d, n) => [head].concat(Array.from({ length: n }, (_, i) => ['TEST SHOP', '', '', d, 'MER0015550000' + (i % 3), 'EGP', '400000******0000', d, String(100000 + i), '100', '0.75', '99.25']));
    const r8 = await nb.evaluate((rows) => NBE.saveStatement('pos', '2026-12-08', rows, NBE.hash(new TextEncoder().encode(JSON.stringify(rows))), 'Merchant Statement Processor · POS'), mk('8 12 2026', 250));
    await nb.evaluate((rows) => NBE.saveStatement('pos', '2026-12-09', rows, NBE.hash(new TextEncoder().encode(JSON.stringify(rows))), 'Merchant Statement Processor · POS'), mk('9 12 2026', 40));
    const st8 = DB.statements.find((x) => x.sdate === '2026-12-08');
    check('a statement loaded from the sheet is kept in the database', /Saved/.test(r8) && st8 && st8.rows_n === 250 && st8.net_cents === 250 * 9925 && st8.saved_by === OWNER, { r8, st8: st8 && Object.assign({}, st8, { body: st8.body.length }) });
    check('it is stored compressed', st8 && st8.body.length < JSON.stringify(mk('8 12 2026', 250)).length / 3, st8 && st8.body.length);
    const opts = await nb.evaluate(() => [...document.querySelectorAll('#srcDate option')].map((o) => o.value));
    check('the date list shows saved dates, newest first', opts.join() === ',2026-12-09,2026-12-08', opts);
    await nb.selectOption('#srcDate', '2026-12-08');
    await shot(nb, 'nbe-pick');
    check('the button names the picked date', /08 Dec 2026/.test(await nb.textContent('#srcLoad')), await nb.textContent('#srcLoad'));
    await nb.click('#srcLoad');
    check('picking 8 Dec loads its 250 rows', await until(() => nb.evaluate(() => NBE.state.f.pos.ms.length === 1 && NBE.state.f.pos.ms[0].meta.sd === '2026-12-08' && NBE.state.f.pos.ms[0].meta.rows === 250 && NBE.state.f.pos.ms[0].data.sheets[0].rows.length === 251)));
    st8.rows_n = 249;                                                     // a copy that no longer ties out is refused
    await nb.evaluate(() => { NBE.state.f.pos.ms = []; NBE.render(); });
    await nb.selectOption('#srcDate', '2026-12-08'); await nb.click('#srcLoad');
    check('a saved copy that does not tie out is refused', await until(async () => /does not tie out/.test(await nb.textContent('body'))) && await nb.evaluate(() => NBE.state.f.pos.ms.length === 0));
    st8.rows_n = 250;
    /* NBE flags: card + auth + amount + date, checked with the tool's own column reader */
    await nb.click('#tFlags');
    check('NBE has a Flags tab', await until(async () => /Add Kashier flags file/.test(await nb.textContent('#flOut'))));
    const csvf = 'Transaction ID,Date,Amount,Card Number,Authorization Code,Channel,Store Name\nNF-1,2026-12-09,100,400000XXXXXX0000,100005,POS,Test Shop\nNF-2,2026-12-09,100,400000XXXXXX0000,999,POS,Test Shop\n';
    await nb.setInputFiles('#flFile', { name: 'nbe-flags.csv', mimeType: 'text/csv', buffer: Buffer.from(csvf) });
    const nf1 = () => DB.flags.find((f) => f.tool === 'nbe-online' && f.fkey === 'tx:NF-1');
    check('the flag whose card, auth, amount and date are in the 9 Dec statement is settled', await until(() => nf1() && nf1().status === 'found', 10000) && nf1().result.sdate === '2026-12-09', nf1());
    const nf2 = DB.flags.find((f) => f.tool === 'nbe-online' && f.fkey === 'tx:NF-2');
    check('a different auth code stays open', nf2 && nf2.status === 'open', nf2);
    check('the Flags tab shows both', await until(async () => /POS flags · 2/.test(await nb.textContent('#flOut'))), await nb.textContent('#flOut'));
    /* NBE: search the saved merchant statements by card, auth, MID and amount */
    /* NBE: clean bank statement — NBE's raw download → Dr/Cr layout, references kept as text, tie-out shown */
    console.log('NBE clean bank statement');
    await nb.click('#tRec');
    const rawBs = '\uFEFFCustomer Id,1000\nAccount Number,9990001112223334013,\nCustomer Name :,Test Co\nOpening Balance,EGP 1000.00\nClosing Balance,EGP 1350.50\nFrom Date,13 Dec 2026\nTo Date,14 Dec 2026\n\n' +
      'Transaction Date,Value Date,Transaction Reference No.,Description,Currency,Amount,Debit/Credit,Balance\n' +
      '14 Dec 2026,14 Dec 2026,0007829390263510010,"Outgoing transfer, test",EGP,200.00,Dr,1350.50\n' +
      '14 Dec 2026,13 Dec 2026,782927826351E0BW,Credit Batch EOD File-TEST SHOP  001555000001,EGP,550.50,Cr,1550.50\n';
    await nb.setInputFiles('#bsFile', { name: '1797514417905.csv', mimeType: 'text/csv', buffer: Buffer.from(rawBs) });
    check('the raw NBE statement is named by account and To Date', await until(async () => /BS 013 Online 14 Dec 2026\.xlsx/.test(await nb.textContent('#bsOut'))), await nb.textContent('#bsOut'));
    check('…and ties out: Opening + Cr − Dr = Closing, and row balances follow', /= Closing ✓/.test(await nb.textContent('#bsOut')) && /every row balance follows ✓/.test(await nb.textContent('#bsOut')), await nb.textContent('#bsOut'));
    await shot(nb, 'nbe-clean-bs');
    const bsDl = []; const onBs = (d) => bsDl.push(d); nb.on('download', onBs);
    await nb.click('[data-bs="0"]'); await until(() => bsDl.length === 1); nb.off('download', onBs);
    const bsRows = await nb.evaluate(async (b64) => { const u = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)); return (await SHEET.read(new File([u], 'x.xlsx'))).sheets[0].rows; }, bsDl[0] ? fs.readFileSync(await bsDl[0].path()).toString('base64') : '');
    check('the download has the team layout, Dr and Cr split, the reference as text', bsDl[0] && bsDl[0].suggestedFilename() === 'BS 013 Online 14 Dec 2026.xlsx' && bsRows.length === 3 &&
      bsRows[0].join('|') === 'Transaction Date|Value Date|Transaction Reference No.|Description|Currency|Dr|Cr|Amount|Debit/Credit|Balance' &&
      bsRows[1][2] === '0007829390263510010' && bsRows[1][3] === 'Outgoing transfer, test' && bsRows[1][5] === 200 && bsRows[1][6] == null && bsRows[1][8] === 'Dr' &&
      bsRows[2][5] == null && bsRows[2][6] === 550.5 && bsRows[2][7] === 550.5 && bsRows[2][9] === 1550.5, bsRows);
    const bsXml = bsDl[0] ? fs.readFileSync(await bsDl[0].path()).toString('latin1') : '';
    check('…plain: no column widths or header style', !/<cols>/.test(bsXml) && !/ s="1"/.test(bsXml));
    await nb.click('#tFlags');
    check('the Flags tab has the statement search', await nb.isVisible('#mssGo'));
    await until(async () => (await nb.inputValue('#mssTo')) === '2026-12-09');
    check('the search dates default to the newest saved statement', (await nb.inputValue('#mssTo')) === '2026-12-09' && (await nb.inputValue('#mssFrom')) === '2026-11-26', [await nb.inputValue('#mssFrom'), await nb.inputValue('#mssTo')]);
    await nb.fill('#mssCard', '400000XXXXXX0000'); await nb.fill('#mssAuth', '100005'); await nb.click('#mssGo');
    check('card + auth finds the row in both saved dates', await until(async () => /Found 2 rows/.test(await nb.textContent('#mssMsg'))), await nb.textContent('#mssMsg'));
    check('…and lists them with their statement dates', /09 Dec 2026[\s\S]*08 Dec 2026/.test(await nb.textContent('#mssOut')), await nb.textContent('#mssOut'));
    await nb.fill('#mssFrom', '2026-12-09'); await nb.click('#mssGo');
    await shot(nb, 'nbe-ms-search');
    check('the date range narrows it to 9 Dec', await until(async () => /Found 1 row /.test(await nb.textContent('#mssMsg'))), await nb.textContent('#mssMsg'));
    await nb.fill('#mssAuth', '999'); await nb.click('#mssGo');
    check('a wrong auth code is not in the statements', await until(async () => /Not in the merchant statements/.test(await nb.textContent('#mssMsg'))), await nb.textContent('#mssMsg'));
    await nb.click('#mssClr'); await nb.fill('#mssMid', 'MER00155500002'); await nb.fill('#mssFrom', '2026-12-01'); await nb.click('#mssGo');
    check('MID alone finds that merchant\'s rows (MER prefix and zeros ignored)', await until(async () => /Found 96 rows/.test(await nb.textContent('#mssMsg'))), await nb.textContent('#mssMsg'));
    await nb.click('#mssClr'); await nb.fill('#mssAmt', '100'); await nb.click('#mssGo');
    check('an amount alone is refused', await until(async () => /amount alone/.test(await nb.textContent('#mssMsg'))));
    await nb.click('#mssClr'); await nb.fill('#mssCard', '12345'); await nb.click('#mssGo');
    check('a card of 5 digits asks for first 6 or last 4', await until(async () => /first 6 digits/.test(await nb.textContent('#mssMsg'))));

    /* NBE → Gmail drafts as the team sends them (never sent) */
    console.log('NBE bank drafts');
    DB.shared.push({ tool: 'nbe-online', key: 'bank-contacts', value: { pos: { bank: { to: ['pos.ms@bank.test'], cc: ['acq@bank.test'] }, unpaid: { to: ['pos.funds@bank.test'], cc: [] } }, online: { bank: { to: ['online.ms@bank.test'], cc: [] } }, kashierCc: ['team@kashier.test'], signatures: { [OWNER]: 'Test Owner\nFinancial Operations Officer' } }, updated_by: OWNER, updated_at: new Date().toISOString() });
    await nb.evaluate(() => {
      const L = (o) => Object.assign({ knames: [], kmids: [], n: 0, cr: 0, diff: 0, hint: '', tx: [], credits: [] }, o);
      NBE.setCh('pos');
      NBE.state.memo = { sig: 'x', res: [{ ch: 'pos', sd: '2026-12-09', vd: '2026-12-08', lines: [
        L({ mid: '001555080017', raw: '001555080017', bname: 'SHOP A', ms: null, bank: 676600, st: 'bank', credits: [{ td: '2026-12-09', vd: '2026-12-08', ref: '7829275263430153', desc: 'Credit Batch EOD File-SHOP A 001555080017', amt: 676600, dc: 'Cr', cur: 'EGP' }] }),
        L({ mid: '001555022017', raw: '001555022017', bname: 'SHOP B', ms: null, bank: 213470, st: 'bank' }),
        L({ mid: '001555758031', raw: 'MER001555758031', bname: 'SHOP C', ms: 98, bank: null, st: 'unpaid', tx: [{ sd: '2026-12-09', midRaw: 'MER001555758031', bname: 'SHOP C', cur: 'EGP', card: '540725******9496', td: '2026-12-08', appr: '209115', amt: 100, net: 98,
          head: ['Merchant Name', 'Statement Date', 'Merchant Number', 'Currency', 'Trans. Amount', 'Trans. Net Value', 'ID', 'Status'], row: ['SHOP C', '9 12 2026', 'MER001555758031', 'EGP', '1.00', '0.98', 'K-1', 'MATCHED'],
          m: { name: 0, sdate: 1, mid: 2, cur: 3, amt: 4, net: 5, kid: 6, status: 7 } }] }),
        L({ mid: '001555000001', raw: '001555000001', bname: 'SHOP D', ms: 1000, bank: 900, st: 'diff' })] }] };
      const cs = ['001555080017|bank|676600', '001555022017|bank|213470', '001555758031|unpaid|98', '001555000001|diff|0'].map((x) => { const p = x.split('|'); return { ch: 'pos', sd: '2026-12-09', vd: '2026-12-08', mid: p[0], raw: p[0], type: p[1], bank: +p[2], ms: +p[2], name: '' }; });
      NBE.openMail(cs);
    });
    check('the bank email shows one Gmail draft per case type', await until(async () => (await nb.$$('#mailGm .nb-gm')).length === 2), await nb.textContent('#mailGm'));
    const gmText = await nb.textContent('#mailGm');
    check('subjects are worded as the team sends them', /POS Missing Merchant statement - 09 Dec 2026/.test(gmText) && /Urgent: Unreceived Funds - Request for Settlement 09 Dec 2026/.test(gmText), gmText);
    check('recipients come from the team database, with the Kashier copy list', (await nb.inputValue('#gmTo0')) === 'pos.ms@bank.test' && (await nb.inputValue('#gmCc0')) === 'acq@bank.test, team@kashier.test', [await nb.inputValue('#gmTo0'), await nb.inputValue('#gmCc0')]);
    check('amount differences are left out (the team has no email for them)', /1 MID with an amount difference is not in these emails/.test(gmText), gmText);
    check('no made-up email: only the team’s own subject and wording, each with its message, copy buttons and the sheet download', !/Dear NBE team|Settled without a merchant statement line|Please check the following/.test(await nb.textContent('#mailDlg')) &&
      /We have not yet received the merchant statements for the attached transactions/.test(await nb.inputValue('#gmBody0')) && !!(await nb.$('[data-gmcopy="b"][data-i="0"]')) && /Download Missing NBE POS 09 Dec-26\.xlsx/.test(gmText), await nb.textContent('#mailDlg'));
    const [bdl] = await Promise.all([nb.waitForEvent('download'), nb.click('[data-gmdl="0"]')]);
    const bdlRows = await nb.evaluate(async (b64) => { const u8 = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)); const r = await SHEET.read(new File([u8], 'x.xlsx')); return r.sheets[0].rows.map((row) => row.map((v) => v instanceof Date ? v.toISOString().slice(0, 10) : v)); }, fs.readFileSync(await bdl.path()).toString('base64'));
    check('Download gives the bank statement lines for the bank, named as the attachment', bdl.suggestedFilename() === 'Missing NBE POS 09 Dec-26.xlsx' && String(bdlRows[0]) === 'Transaction Date,Value Date,Transaction Reference No.,Description,Currency,Amount,Debit/Credit' && JSON.stringify(bdlRows[1]) === JSON.stringify(['2026-12-09', '2026-12-08', '7829275263430153', 'Credit Batch EOD File-SHOP A 001555080017', 'EGP', 6766, 'Cr']), bdlRows);
    check('the message ends with the sender’s own signature from the team list', /Thank you for your support and cooperation\. We look forward to your prompt response\.\n\nTest Owner\nFinancial Operations Officer$/.test(await nb.inputValue('#gmBody0')), await nb.inputValue('#gmBody0'));
    await shot(nb, 'nbe-gmail-plan');
    await nb.evaluate(() => sessionStorage.setItem('kfo.portal.tok', JSON.stringify({ token: 'tok-no-gmail', exp: Date.now() + 3600e3, scope: 'https://www.googleapis.com/auth/spreadsheets' })));
    await nb.click('#gmGo');
    check('without Gmail permission nothing is saved and it says why', await until(async () => /from the portal|insufficient/i.test(await nb.textContent('body'))) && GMAIL.length === 0);
    await nb.evaluate(() => sessionStorage.setItem('kfo.portal.tok', JSON.stringify({ token: 'gmail-ok', exp: Date.now() + 3600e3, scope: 'https://www.googleapis.com/auth/spreadsheets https://www.googleapis.com/auth/gmail.compose' })));
    await nb.click('#gmGo');
    check('two Gmail drafts are saved', await until(() => GMAIL.length === 2), GMAIL.length);
    check('nothing is ever sent', GMAIL_SENT.length === 0, GMAIL_SENT);
    const mail = (i) => {
      const raw = GMAIL[i].raw, part = (re) => (re.exec(raw) || [])[1] || '';
      const b64of = (re) => Buffer.from(part(re).replace(/\s/g, ''), 'base64');
      return { raw, to: part(/\r\nTo: ([^\r\n]*)/), cc: part(/\r\nCc: ([^\r\n]*)/), subject: part(/\r\nSubject: ([^\r\n]*)/), file: part(/filename="([^"]+)"/),
        body: b64of(/charset="UTF-8"\r\nContent-Transfer-Encoding: base64\r\n\r\n([A-Za-z0-9+/=\r\n]+?)\r\n--/).toString('utf8'),
        att: b64of(/filename="[^"]+"\r\nContent-Transfer-Encoding: base64\r\n\r\n([A-Za-z0-9+/=\r\n]+?)\r\n--/) };
    };
    const m0 = mail(0), m1 = mail(1);
    check('missing-statement draft: subject, To, Cc and sheet name', m0.subject === 'POS Missing Merchant statement - 09 Dec 2026' && m0.to === 'pos.ms@bank.test' && m0.cc === 'acq@bank.test, team@kashier.test' && m0.file === 'Missing NBE POS 09 Dec-26.xlsx' && GMAIL[0].type === 'json', { s: m0.subject, to: m0.to, cc: m0.cc, f: m0.file });
    check('its message asks for the statements and names the parent MID', /We have not yet received the merchant statements/.test(m0.body) && /"001555017"/.test(m0.body), m0.body);
    const xl = await nb.evaluate(async (b64) => { const u8 = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)); const r = await SHEET.read(new File([u8], 'x.xlsx')); return r.sheets.map((s) => ({ name: s.name, rows: s.rows.map((row) => row.map((v) => v instanceof Date ? v.toISOString().slice(0, 10) : v)) })); }, m0.att.toString('base64'));
    check('bank-only lines go in the bank statement layout', xl.length === 1 && String(xl[0].rows[0]) === 'Transaction Date,Value Date,Transaction Reference No.,Description,Currency,Amount,Debit/Credit' && xl[0].rows.length === 3 &&
      JSON.stringify(xl[0].rows[1]) === JSON.stringify(['2026-12-09', '2026-12-08', '7829275263430153', 'Credit Batch EOD File-SHOP A 001555080017', 'EGP', 6766, 'Cr']), xl);
    const sheetXml = (() => { const i = m0.att.indexOf('<worksheet'); return i >= 0 ? m0.att.slice(i, i + 6000).toString('latin1') : ''; })();
    check('the attached sheet has no header colors or bold', sheetXml && !/ s="1"| s="6"| s="8"/.test(sheetXml), sheetXml.slice(0, 300));
    check('unreceived-funds draft goes to its own contacts with the statement lines', m1.subject === 'Urgent: Unreceived Funds - Request for Settlement 09 Dec 2026' && m1.to === 'pos.funds@bank.test' && m1.cc === 'team@kashier.test' && m1.file === 'Unsettled NBE POS 09 Dec-26.xlsx' && /has been received in the merchant statement/.test(m1.body), { s: m1.subject, to: m1.to, cc: m1.cc, f: m1.file });
    const lk = await until(async () => (await nb.$$('#mailGm a[href*="mail.google.com"]')).length === 2); const lg = (await nb.evaluate(() => (JSON.parse(localStorage.getItem('kfo.log.inbox') || '[]')).filter((e) => e.action === 'Bank draft created').length));
    const xl1 = await nb.evaluate(async (b64) => { const u8 = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)); const r = await SHEET.read(new File([u8], 'x.xlsx')); return r.sheets.map((s) => s.rows); }, m1.att.toString('base64'));
    check('unpaid lines go as the merchant statement rows, as they came, without Kashier columns', JSON.stringify(xl1) === JSON.stringify([[['Merchant Name', 'Statement Date', 'Merchant Number', 'Currency', 'Trans. Amount', 'Trans. Net Value'], ['SHOP C', '9 12 2026', 'MER001555758031', 'EGP', '1.00', '0.98']]]), xl1);
    check('each draft links to Gmail', lk, await nb.innerHTML('#mailGm'));
    check('each draft is in the log', lg === 2 || await until(() => DB.activity.filter((a) => a.action === 'Bank draft created').length === 2, 10000), DB.activity.map((a) => a.action));
    await shot(nb, 'nbe-gmail-done');
    /* Send: asks first, then sends the saved drafts themselves (no copy left in Drafts) and marks the MIDs as sent */
    await nb.evaluate(() => { const cs = NBE.lsGet('nbe.cases', {}) || {}; cs['pos|2026-12-09|001555080017'] = { ch: 'pos', sd: '2026-12-09', vd: '2026-12-08', mid: '001555080017', raw: '001555080017', type: 'bank', bank: 676600, state: 'open', found: Date.now() }; NBE.lsSet('nbe.cases', cs); });
    await nb.click('#gmSend');
    check('Send asks first, showing To and Cc, and sends nothing yet', await until(async () => /Send these 2 emails now from owner@example\.com\?/.test(await nb.textContent('#mailGm')) && /To: pos\.ms@bank\.test/.test(await nb.textContent('#mailGm'))) && GMAIL_SENT.length === 0, await nb.textContent('#mailGm'));
    await nb.click('#gmSendNo');
    check('Cancel sends nothing', await until(async () => !!(await nb.$('#gmSend'))) && GMAIL_SENT.length === 0);
    await nb.click('#gmSend'); await nb.click('#gmSendYes');
    check('Confirm send sends both drafts from Gmail', await until(() => GMAIL_SENT.length === 2) && GMAIL_SENT.every((x) => /\/gmail\/v1\/users\/me\/drafts\/send$/.test(x.url)) && JSON.parse(GMAIL_SENT[0].raw).id === 'r-1' && JSON.parse(GMAIL_SENT[1].raw).id === 'r-2', GMAIL_SENT);
    check('both show Sent with a Gmail link, and no Send button is left', await until(async () => (await nb.$$('#mailGm .k-badge-ok')).length === 2 && !(await nb.$('#gmSend')) && (await nb.$$('#mailGm a[href*="#sent/t-"]')).length === 2), await nb.innerHTML('#mailGm'));
    check('the MID is marked as sent to the bank in the follow-up', await nb.evaluate(() => (NBE.lsGet('nbe.cases', {})['pos|2026-12-09|001555080017'] || {}).state === 'sent'));
    check('each sent email is in the log', await until(async () => (await nb.evaluate(() => (JSON.parse(localStorage.getItem('kfo.log.inbox') || '[]')).filter((e) => e.action === 'Bank email sent').length)) === 2 || DB.activity.filter((a) => a.action === 'Bank email sent').length === 2, 10000));
    await shot(nb, 'nbe-gmail-sent');
    await nb.evaluate(() => { const cs = NBE.lsGet('nbe.cases', {}) || {}; delete cs['pos|2026-12-09|001555080017']; NBE.lsSet('nbe.cases', cs); });
    GMAIL_SENT.length = 0;
    await nb.evaluate(() => document.getElementById('mailDlg').close());

    /* NBE → Finance and Risk drafts, read from a real reconciliation (never sent) */
    console.log('NBE Finance and Risk drafts');
    const ct = DB.shared.find((x) => x.key === 'bank-contacts').value;
    const ccWas = ct.kashierCc; ct.finance = { to: ['finance@kashier.test'], cc: [] }; ct.risk = { to: ['risk@kashier.test'], cc: ['ops@kashier.test'], own: true }; ct.kashierCc = ['team@kashier.test', OWNER];
    const recHead = ['ID', 'Transaction Settlement Type', 'Merchant Name', 'Merchant Address 1', 'Merchant Address 2', 'Statement Date', 'Merchant Number', 'Currency', 'Card Holder No', 'Transaction Date', 'Transaction Batch No', 'Transaction Amount', 'Transaction Commission', 'Transaction Net Value', 'Merchant ID', 'Store Name', 'Kashier Transaction ID', 'Transaction Type', 'Bank', 'Status', 'Upload Date'];
    const recRows = [recHead,
      ['R-1', 'pf', 'SHOP A', '', '', '9 12 2026', 'MER001555000001', 'EGP', '400000******0001', '8 12 2026', '111111', '100', '0.75', '99.25', 'MID-1-1', '', 'TX-1', 'pos', 'nbe', 'MATCHED', ''],
      ['R-2', 'pf', 'SHOP B', '', '', '9 12 2026', 'MER001555000002', 'EGP', '400000******0002', '8 12 2026', '222222', '50', '0.50', '49.50', '', '', '', 'pos', 'nbe', 'NOT_MATCHED', ''],
      ['R-3', 'pf', 'SHOP B', '', '', '9 12 2026', 'MER001555000002', 'EGP', '400000******0003', '8 12 2026', '333333', '10', '0', '10', '', '', '', 'pos', 'nbe', 'NOT_MATCHED', ''],
      ['R-4', 'pf', 'SHOP C', '', '', '9 12 2026', 'MER001555000003', 'EGP', '400000******0004', '8 12 2026', '444444', '20', '0', '20', '', '', '', 'pos', 'nbe', 'NOT_MATCHED', '']];
    const bankCsv = 'Transaction Date,Value Date,Transaction Reference No.,Description,Currency,Amount,Debit/Credit\n' +
      '2026-12-08,2026-12-08,REF1,Credit Batch EOD File-SHOP A 001555000001,EGP,99.25,Cr\n' +
      '2026-12-08,2026-12-08,TESTREF0000CB01,Debit Batch EOD File-CB Master 01112026 - AUTH (111111) - 1111,EGP,605.00,Dr\n' +
      '2026-12-08,2026-12-08,TESTREF0000CB02,Misc Customer Debit-CB Master 02112026 - AUTH (222222) - 2222,EGP,"18,110.00",Dr\n' +
      '2026-12-08,2026-12-08,REFX,Misc Customer Debit-CBE fees,EGP,5.00,Dr\n' +
      '2026-12-08,2026-12-08,TESTREF0000RQ01,Misc Customer Debit-Refund request 1000000001,EGP,805.00,Dr\n' +
      '2026-12-08,2026-12-08,TESTRTN0001,Reversal of outgoing domestic transfer through the corporate payments app Corpay-TEST-0001,EGP,"106,971.59",Cr\n' +
      '2026-12-08,2026-12-08,TESTRTN0002,Returned transfer - test beneficiary,EGP,250.00,Dr\n' +
      '2026-12-08,2026-12-08,TESTRTN0004,Refusal of outgoing domestic transfer through the corporate payments app Corpay-TEST-0004,EGP,109.95,Cr\n' +
      '2026-12-07,2026-12-07,TESTRTN0003,Reversal of outgoing domestic transfer - other day,EGP,9.00,Cr\n' +
      '2026-12-07,2026-12-07,REFOLD,Debit Batch EOD File-CB Master 01112026 - AUTH (1) - 0001,EGP,1.00,Dr\n';
    const recB64 = await nb.evaluate(async (rows) => { const u8 = new Uint8Array(await SHEET.write([{ name: 'Bank Transactions', head: [], rows, plain: true }]).arrayBuffer()); let s = ''; u8.forEach((b) => { s += String.fromCharCode(b); }); return btoa(s); }, recRows);
    await nb.evaluate(() => { window._nmSync = NMS.sync; NMS.sync = async () => 0; NBE.setCh('pos'); NBE.setTab('rec'); NBE.state.f.pos.rm = []; NBE.state.f.pos.bk = []; NBE.render(); });
    await nb.setInputFiles('#fRm', { name: 'bank_transactions_1.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from(recB64, 'base64') });
    await nb.setInputFiles('#fBk', { name: 'NBE POS bank.csv', mimeType: 'text/csv', buffer: Buffer.from(bankCsv) });
    check('the reconciliation shows a Finance and Risk card', await until(async () => /Emails to Finance and Risk/.test(await nb.textContent('#rOut'))), await nb.textContent('#rOut'));
    check('it counts 2 Not Matched MIDs (3 transactions) and 3 chargebacks incl. a refund request (CBE fee and other value dates left out)', await until(async () => /Not Matched MIDs\s*2\s*3 transactions · EGP 79\.50/.test(await nb.textContent('#nbRep')) && /Chargebacks missing MIDs\s*3\s*EGP 19,520\.00/.test(await nb.textContent('#nbRep'))), await nb.textContent('#nbRep'));
    check('two drafts planned with the team recipients, the sender not copied', await until(async () => (await nb.$$('#nbRep .nb-gm')).length === 2) && (await nb.inputValue('#rpTo0')) === 'finance@kashier.test' && (await nb.inputValue('#rpCc0')) === 'team@kashier.test' && (await nb.inputValue('#rpTo1')) === 'risk@kashier.test' && (await nb.inputValue('#rpCc1')) === 'ops@kashier.test', await nb.textContent('#nbRep'));
    /* RTN: reversal / returned bank lines on the value date → an RTN tab added to the uploaded REC, its own tabs untouched */
    check('the RTN card lists the 3 reversal/returned/refusal lines of the value date (the other day left out)', await until(async () => /RTN · 3 lines · Cr 107,081\.54 · Dr 250\.00/.test(await nb.textContent('#nbRtn'))), await nb.textContent('#nbRtn'));
    await nb.evaluate(() => document.getElementById('nbRtn').scrollIntoView()); await shot(nb, 'nbe-rtn');
    const rtnDl = []; const onRtn = (d) => rtnDl.push(d); nb.on('download', onRtn);
    await nb.click('#nbRtn [data-rtn="0"]'); await until(() => rtnDl.length === 1); nb.off('download', onRtn);
    const rtnBook = await nb.evaluate(async (b64) => { const u = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)); return (await SHEET.read(new File([u], 'x.xlsx'))).sheets.map((t) => ({ name: t.name, rows: t.rows })); }, rtnDl[0] ? fs.readFileSync(await rtnDl[0].path()).toString('base64') : '');
    const recOrig = await nb.evaluate(async () => (await SHEET.read(NBE.state.f.pos.rm[0].file)).sheets[0].rows);
    check('REC + RTN keeps the REC name and tab as uploaded and adds RTN after it', rtnDl[0] && rtnDl[0].suggestedFilename() === 'bank_transactions_1.xlsx' && rtnBook.length === 2 && rtnBook[0].name === 'Bank Transactions' && rtnBook[1].name === 'RTN' && JSON.stringify(rtnBook[0].rows) === JSON.stringify(recOrig), rtnBook.map((t) => t.name));
    const rt = rtnBook[1] ? rtnBook[1].rows : [];
    check('RTN: bank columns, Dr/Cr split, empty MID at the end', rt.length === 4 && rt[0].join('|') === 'Transaction Date|Value Date|Transaction Reference No.|Description|Currency|Dr|Cr|MID' &&
      rt[1][0] instanceof Date && rt[1][0].getDate() === 8 && rt[1][2] === 'TESTRTN0001' && /^Reversal of outgoing/.test(rt[1][3]) && rt[1][5] == null && rt[1][6] === 106971.59 && (rt[1][7] == null || rt[1][7] === '') &&
      rt[2][2] === 'TESTRTN0002' && rt[2][5] === 250 && rt[2][6] == null && rt[3][2] === 'TESTRTN0004' && rt[3][6] === 109.95, rt);
    check('a "Visa Credit USD-…" bank line is a chargeback; other Visa / batch lines are not', await nb.evaluate(() => NBR.isCb({ desc: 'Visa Credit USD-161.98' }) && NBR.isCb({ desc: 'visa credit usd-80.99' }) && !NBR.isCb({ desc: 'Visa Credit EGP-100' }) && !NBR.isCb({ desc: 'Credit Batch EOD File-KASHIER COSMETICS STORES  INKASHRCOS06' })));
    check('date wording: 06 & 07 Dec 2026 · 30 Nov 2026 & 01 Dec 2026 · 09 Dec-26', await nb.evaluate(() => NBR.days(['2026-12-06', '2026-12-07'], false) === '06 & 07 Dec 2026' && NBR.days(['2026-11-30', '2026-12-01'], false) === '30 Nov 2026 & 01 Dec 2026' && NBR.days(['2026-12-09'], true) === '09 Dec-26'));
    await nb.evaluate(() => document.getElementById('nbRep').scrollIntoView()); await shot(nb, 'nbe-finance-risk');
    const g0 = GMAIL.length;
    await nb.evaluate(() => { NBEMail.big = 3000; });   /* the REC draft is 'big': it must go as a resumable upload */
    await nb.click('#rpGo');
    check('two Gmail drafts are saved (Finance and Risk)', await until(() => GMAIL.length === g0 + 2), GMAIL.length - g0);
    check('still nothing is sent', GMAIL_SENT.length === 0, GMAIL_SENT);
    const fin = mail(g0), risk = mail(g0 + 1);
    check('a draft over the simple-upload size goes as a resumable upload, with its size declared', GMAIL[g0].resumable && GMAIL_RESUMABLE.length >= 1 && GMAIL_RESUMABLE[0] === Buffer.byteLength(GMAIL[g0].raw), { r: GMAIL[g0].resumable, n: GMAIL_RESUMABLE, len: Buffer.byteLength(GMAIL[g0].raw) });
    await nb.evaluate(() => { delete NBEMail.big; });
    check('Finance draft: subject, To, Cc and the REC file name', fin.subject === 'NBE POS Reconciliation - 09 Dec 2026' && fin.to === 'finance@kashier.test' && fin.cc === 'team@kashier.test' && fin.file === 'REC NBE POS MS 09 Dec 2026.xlsx', { s: fin.subject, to: fin.to, cc: fin.cc, f: fin.file });
    check('Finance message: Not Matched MIDs and chargebacks missing MIDs', /Please find attached the merchant statement for the POS transactions\./.test(fin.body) && /there are 2 Not Matched MIDs \(3 transactions, EGP 79\.50\) on the merchant statement\. We are working on them and will provide them once available\./.test(fin.body) && /Additionally, 3 chargeback transactions on the bank statement \(EGP 19,520\.00\) are missing MIDs\./.test(fin.body) && /Kindly note that there is a difference of EGP 79\.50 that has not been settled in the bank statement \(bank value date 08 Dec 2026\)\. We are following up with the bank/.test(fin.body) && !/MER001555/.test(fin.body), fin.body);
    check('the REC file is attached byte for byte as uploaded', fin.att.equals(Buffer.from(recB64, 'base64')), fin.att.length);
    check('Risk draft: subject, To and sheet name as Jimy sends it', risk.subject === 'Request for MIDs - POS Chargeback Transactions 09 Dec-26' && risk.to === 'risk@kashier.test' && risk.file === 'Request CB 09 Dec 2026 POS NBE.xlsx' && /We kindly request your assistance in providing the MIDs for the attached chargeback transactions\./.test(risk.body), { s: risk.subject, to: risk.to, f: risk.file });
    const cbx = await nb.evaluate(async (b64) => { const u8 = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)); const r = await SHEET.read(new File([u8], 'x.xlsx')); return r.sheets.map((s) => s.rows.map((row) => row.map((v) => v instanceof Date ? v.toISOString().slice(0, 10) : v))); }, risk.att.toString('base64'));
    check('CB sheet: the bank lines in the Request CB layout, MID N/A', JSON.stringify(cbx) === JSON.stringify([[['Transaction Date', 'Value Date', 'Transaction Reference No.', 'Description', 'Currency', 'Amount', 'MID'],
      ['2026-12-08', '2026-12-08', 'TESTREF0000CB01', 'Debit Batch EOD File-CB Master 01112026 - AUTH (111111) - 1111', 'EGP', 605, 'N/A'],
      ['2026-12-08', '2026-12-08', 'TESTREF0000CB02', 'Misc Customer Debit-CB Master 02112026 - AUTH (222222) - 2222', 'EGP', 18110, 'N/A'],
      ['2026-12-08', '2026-12-08', 'TESTREF0000RQ01', 'Misc Customer Debit-Refund request 1000000001', 'EGP', 805, 'N/A']]]), cbx);
    const cbXml = (() => { const i = risk.att.indexOf('<worksheet'); return i >= 0 ? risk.att.slice(i, i + 6000).toString('latin1') : ''; })();
    check('the CB sheet has no header colors, bold, frozen row or filter', cbXml && !/ s="1"| s="6"| s="8"|<pane|<autoFilter/.test(cbXml), cbXml.slice(0, 300));
    check('both drafts link to Gmail', await until(async () => (await nb.$$('#nbRep a[href*="mail.google.com"]')).length === 2));
    await nb.click('#rpGo'); await new Promise((r) => setTimeout(r, 400));
    check('pressing again makes no second copy', GMAIL.length === g0 + 2, GMAIL.length - g0);
    /* a chargeback whose MID was found and added to the reconciliation sheet is not asked for again */
    const recRows2 = recRows.concat([['R-5', 'pf', 'TEST SHOP E', '', '', '9 12 2026', 'MER001555000009', 'EGP', '400000******2222', '1 10 2026', '', '-18110', '0', '-18110', 'MID-1-9', '', 'TX-9', 'pos', 'nbe', 'MATCHED', '']]);
    const rec2 = await nb.evaluate(async (rows) => { const u8 = new Uint8Array(await SHEET.write([{ name: 'Bank Transactions', head: [], rows, plain: true }]).arrayBuffer()); let s = ''; u8.forEach((b) => { s += String.fromCharCode(b); }); return btoa(s); }, recRows2);
    await nb.evaluate(() => { NBE.state.f.pos.rm = []; NBE.render(); });
    await nb.setInputFiles('#fRm', { name: 'bank_transactions_2.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from(rec2, 'base64') });
    check('a CB already in the sheet (MID, amount, card ending 2222) is left out: 2 still missing', await until(async () => /Chargebacks missing MIDs\s*2\s*EGP 1,410\.00 · 1 already found/.test(await nb.textContent('#nbRep')) && /1 chargeback \(EGP 18,110\.00\) already has its MID in the reconciliation sheet/.test(await nb.textContent('#nbRep'))), await nb.textContent('#nbRep'));
    /* Send only Finance: untick Risk, Send, Confirm: one email, the REC file attached as uploaded */
    check('the new plan has Send and per-email Include boxes', await until(async () => !!(await nb.$('#rpSend')) && (await nb.$$('#nbRep [data-rpinc]')).length === 2), await nb.textContent('#nbRep'));
    await nb.uncheck('#nbRep [data-rpinc="1"]');
    await nb.click('#rpSend');
    check('the confirm lists Finance only', await until(async () => /Send this email now/.test(await nb.textContent('#nbRep')) && /NBE POS Reconciliation - 09 Dec 2026/.test(await nb.textContent('.nb-confirm')) && !/Chargeback/.test(await nb.textContent('.nb-confirm'))) && GMAIL_SENT.length === 0, await nb.textContent('#nbRep'));
    await nb.click('#rpSendYes');
    check('one email is sent: Finance, with the REC file', await until(() => GMAIL_SENT.length === 1) && /www\.googleapis\.com\/gmail\/v1\/users\/me\/messages\/send$/.test(GMAIL_SENT[0].url) && GMAIL_SENT[0].type === 'json' && /\r\nSubject: NBE POS Reconciliation - 09 Dec 2026\r\n/.test(GMAIL_SENT[0].raw) && /filename="REC NBE POS MS 09 Dec 2026\.xlsx"/.test(GMAIL_SENT[0].raw) && /\r\nTo: finance@kashier\.test\r\n/.test(GMAIL_SENT[0].raw), GMAIL_SENT.map((x) => x.url));
    check('Finance shows Sent; Risk is left to send', await until(async () => (await nb.$$('#nbRep .k-badge-ok')).length === 1 && /Tick an email to send it/.test(await nb.textContent('#nbRep'))), await nb.textContent('#nbRep'));
    await shot(nb, 'nbe-finance-sent');
    GMAIL_SENT.length = 0;
    check('the Finance message and the Risk sheet count only the missing one', await until(async () => /Additionally, 2 chargeback transactions on the bank statement \(EGP 1,410\.00\) are missing MIDs/.test(await nb.textContent('#nbRep')) && /2 chargebacks · EGP 1,410\.00/.test(await nb.textContent('#nbRep'))), await nb.textContent('#nbRep'));
    const recRows3 = recRows2.concat([['R-6', 'pf', 'TEST SHOP F', '', '', '9 12 2026', 'MER001555000010', 'EGP', '400000******1111', '1 11 2026', '111111', '-605', '0', '-605', 'MID-1-10', '', 'TX-10', 'pos', 'nbe', 'MATCHED', ''],
      ['R-7', 'pf', 'TEST SHOP G', '', '', '9 12 2026', 'MER001555000011', 'EGP', '400000******3333', '1 11 2026', '1000000001', '-805', '0', '-805', 'MID-1-11', '', 'TX-11', 'pos', 'nbe', 'MATCHED', '']]);
    const rec3 = await nb.evaluate(async (rows) => { const u8 = new Uint8Array(await SHEET.write([{ name: 'Bank Transactions', head: [], rows, plain: true }]).arrayBuffer()); let s = ''; u8.forEach((b) => { s += String.fromCharCode(b); }); return btoa(s); }, recRows3);
    await nb.evaluate(() => { NBE.state.f.pos.rm = []; NBE.render(); });
    await nb.setInputFiles('#fRm', { name: 'bank_transactions_3.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from(rec3, 'base64') });
    check('when every CB is in the sheet: no Risk draft and no missing-MIDs line for Finance', await until(async () => /Chargebacks missing MIDs\s*0\s*all 3 already in the sheet/.test(await nb.textContent('#nbRep')) && (await nb.$$('#nbRep .nb-gm')).length === 1 && !/chargeback transaction/.test(await nb.textContent('#nbRep'))), await nb.textContent('#nbRep'));
    /* MIDs left out of reconciliation (PSP MIDs, Settings list saved for the team) */
    console.log('NBE MIDs left out');
    check('the list starts with the PSP MID MER001555758031', await nb.evaluate(() => { document.getElementById('openSettings').click(); const v = document.getElementById('sExcl').value; document.getElementById('setDlg').close(); return v; }) === 'MER001555758031');
    const midsIn = () => nb.evaluate(() => { const L = NBE.reconcile(); return L ? L.res.reduce((a, r) => a.concat(r.lines.map((l) => l.mid)), []) : null; });
    check('before: SHOP A (1555000001) is reconciled', (await midsIn() || []).includes('1555000001'));
    await nb.click('#openSettings');
    await nb.fill('#sExcl', 'MER001555758031\nMER001555000001');
    await nb.click('#setSave');
    check('after adding it in Settings its statement rows and bank line are left out', await until(async () => { const m = await midsIn(); return m && !m.includes('1555000001'); }), await midsIn());
    check('the page says what was left out', await until(async () => /Left out \(MIDs list in Settings\): MER001555000001 · 1 row · 99\.25/.test(await nb.textContent('#rOut')) && /1 bank line of MIDs on the Settings list left out \(99\.25\)/.test(await nb.textContent('#rOut'))), await nb.textContent('#rOut'));
    check('the list is saved for the team in the database', await until(() => DB.shared.some((x) => x.tool === 'nbe-online' && x.key === 'excluded-mids' && JSON.stringify(x.value) === '["MER001555758031","MER001555000001"]')));
    await nb.click('#openSettings'); await nb.fill('#sExcl', 'MER001555758031'); await nb.click('#setSave');
    check('taking it off the list brings it back', await until(async () => (await midsIn() || []).includes('1555000001')));
    ct.kashierCc = ccWas; delete ct.finance; delete ct.risk;
    await nb.evaluate(() => { NMS.sync = window._nmSync; NBE.state.f.pos.rm = []; NBE.state.f.pos.bk = []; localStorage.setItem('nbe.nm', '{}'); localStorage.setItem('nbe.cases', '{}'); NBE.setTab('build'); });


    /* Follow-up: download the selected rows for the bank, in the email-attachment layouts */
    console.log('NBE follow-up download');
    await nb.evaluate(() => {
      const det1 = JSON.stringify({ credits: [{ td: '2026-12-09', vd: '2026-12-08', ref: '7829275263430153', desc: 'Credit Batch EOD File-SHOP A 001555000088', amt: 15805058, dc: 'Cr', cur: 'EGP' }] });
      const det2 = JSON.stringify({ head: ['Merchant Name', 'Statement Date', 'Merchant Number', 'Trans. Net Value', 'ID'], m: { name: 0, sdate: 1, mid: 2, net: 3, kid: 4 }, rows: [['SHOP C', '9 12 2026', 'MER001555758031', '23,724.00', 'K-9']] });
      localStorage.setItem('nbe.cases', JSON.stringify({
        'pos|2026-12-09|001555000088': { ch: 'pos', sd: '2026-12-09', vd: '2026-12-08', mid: '001555000088', raw: '001555000088', type: 'bank', name: 'SHOP A', bank: 15805058, ms: null, state: 'open', found: Date.now(), det: det1 },
        'pos|2026-12-09|001555758031': { ch: 'pos', sd: '2026-12-09', vd: '2026-12-08', mid: '001555758031', raw: 'MER001555758031', type: 'unpaid', name: 'SHOP C', ms: 2372400, bank: null, state: 'open', found: Date.now(), det: det2 } }));
      NBE.setCh('pos'); NBE.setTab('follow');
    });
    check('Follow-up has a download button next to Email the bank', await until(async () => !!(await nb.$('#cXl'))));
    const dls = [];
    nb.on('download', (d) => dls.push(d));
    await nb.click('#cXl');
    await until(() => dls.length === 2, 8000);
    const names = dls.map((d) => d.suggestedFilename()).sort();
    check('one file per kind, named as in the emails', JSON.stringify(names) === JSON.stringify(['Missing NBE POS 09 Dec-26.xlsx', 'Unsettled NBE POS 09 Dec-26.xlsx']), names);
    const readDl = async (d) => { const buf = fs.readFileSync(await d.path()); return nb.evaluate(async (b64) => { const u8 = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)); const r = await SHEET.read(new File([u8], 'x.xlsx')); return r.sheets.map((s) => s.rows.map((row) => row.map((v) => v instanceof Date ? v.toISOString().slice(0, 10) : v))); }, buf.toString('base64')); };
    const byName = {}; for (const d of dls) byName[d.suggestedFilename()] = await readDl(d);
    const bk = byName['Missing NBE POS 09 Dec-26.xlsx'], un = byName['Unsettled NBE POS 09 Dec-26.xlsx'];
    check('missing-from-statement file: the bank line with its reference', bk && JSON.stringify(bk[0][1]) === JSON.stringify(['2026-12-09', '2026-12-08', '7829275263430153', 'Credit Batch EOD File-SHOP A 001555000088', 'EGP', 158050.58, 'Cr']), bk);
    check('not-paid file: the statement row as it came, no Kashier columns', un && JSON.stringify(un[0]) === JSON.stringify([['Merchant Name', 'Statement Date', 'Merchant Number', 'Trans. Net Value'], ['SHOP C', '9 12 2026', 'MER001555758031', '23,724.00']]), un);
    /* the bank's own statement file in step 2: the MID's lines go exactly as they came (every column, the total line too) */
    const whole = await nb.evaluate(() => {
      const head = ['Merchant Name', 'Merchant Address1', 'Merchant Address2', 'Statement Date', 'Merchant Number', 'Currency', 'Card Holder No.', 'Trans. Date', 'Trans. Batch No.', 'Trans. Approval No.', 'Terminal ID', ' RRN', ' ARN', ' Trans. Amount', 'Trans. Commission', 'Trans. Net Value', 'Stat. Total Value', 'Stat. Total Commission', 'Stat. Total Net Balance'];
      const tot = ['SHOP C', '10 TEST ST', 'CAIRO', '9 12 2026', 'MER001555758031', 'EGP', '', '', '', '', '', '', '', '', '', '', '100', '2', '98'];
      const tr = ['SHOP C', '', '', '9 12 2026', 'MER001555758031', 'EGP', '540725******9496', '8 12 2026', '27504', '209115', '30314681', '632611000336', '55450756326818500000000', '100', '2', '98', '', '', ''];
      const other = ['SHOP Z', '', '', '9 12 2026', 'MER001555000003', 'EGP', '400000******0004', '8 12 2026', '1', '2', '3', '4', '5', '20', '0', '20', '', '', ''];
      const src = [['NBE merchant statement'], head, tot, tr, other];
      const m = { name: 0, sdate: 3, mid: 4, cur: 5, card: 6, tdate: 7, net: 15, statNet: 18 };
      const L = { mid: '1555758031', raw: 'MER001555758031', tx: [{ row: tr, head: head, m: m, src: src }] };
      const W = NBE.asCame(L);
      return { W: W, rows: NBEMail.kinds['pos|unpaid'].tabs('2026-12-09', '2026-12-08', [L])[0].rows, saved: NBEMail.kinds['pos|unpaid'].tabs('2026-12-09', '2026-12-08', [NBEMail.fromCase({ mid: '1555758031', raw: 'MER001555758031', det: JSON.stringify({ whole: W }) })])[0].rows };
    });
    check('not-paid sheet from the bank’s own file: header + the MID’s total line + its transaction, all 19 columns, nothing else', whole.rows.length === 3 && whole.rows[0].length === 19 && whole.rows[1][16] === '100' && whole.rows[2][6] === '540725******9496' && !JSON.stringify(whole.rows).includes('SHOP Z'), whole.rows);
    check('…and the same from a saved follow-up', JSON.stringify(whole.saved) === JSON.stringify(whole.rows), whole.saved);
    /* weekend: several days missing → one email per channel and kind, one sheet with every day's lines under each other; Online + POS in one sheet */
    console.log('NBE weekend: one sheet');
    await nb.evaluate(() => {
      const cr = (td, vd, ref, desc, amt) => JSON.stringify({ credits: [{ td: td, vd: vd, ref: ref, desc: desc, amt: amt, dc: 'Cr', cur: 'EGP' }] });
      const mk = (ch, sd, vd, mid, desc, amt) => ({ ch: ch, sd: sd, vd: vd, mid: mid, raw: mid, type: 'bank', name: 'X', bank: amt, ms: null, state: 'open', found: Date.now(), det: cr(sd, vd, 'R' + sd.slice(8) + mid.slice(-2), desc, amt) });
      localStorage.setItem('nbe.cases', JSON.stringify({
        'pos|2026-12-19|001555000077': mk('pos', '2026-12-19', '2026-12-18', '001555000077', 'Credit Batch EOD File-SHOP S 001555000077', 30000),
        'pos|2026-12-17|001555000088': mk('pos', '2026-12-17', '2026-12-16', '001555000088', 'Credit Batch EOD File-SHOP A 001555000088', 10000),
        'pos|2026-12-18|001555000088': mk('pos', '2026-12-18', '2026-12-17', '001555000088', 'Credit Batch EOD File-SHOP A 001555000088', 20000),
        'online|2026-12-18|001116000667': mk('online', '2026-12-18', '2026-12-17', '001116000667', 'Credit Batch EOD File-SHOP O 001116000667', 40000) }));
      NBE.setCh('pos'); NBE.setTab('follow');
    });
    const wk = await nb.evaluate(() => { const p = NBEMail.planFor(Object.values(JSON.parse(localStorage.getItem('nbe.cases'))).filter((c) => c.ch === 'pos')); return p.map((g) => ({ s: g.subject, f: g.file, n: g.lines.length, rows: g.kind.tabs(g.sd, g.vd, g.lines)[0].rows.map((r) => r[3]) })); });
    check('weekend: one POS email for the three days, subject as the team writes several days', wk.length === 1 && wk[0].s === 'POS Missing Merchant statement - 17,18,19 Dec 2026' && wk[0].f === 'Missing NBE POS 17,18,19 Dec-26.xlsx', wk);
    check('…its sheet: one header, every day’s bank lines under each other, oldest first', wk[0] && JSON.stringify(wk[0].rows) === JSON.stringify(['Description', 'Credit Batch EOD File-SHOP A 001555000088', 'Credit Batch EOD File-SHOP A 001555000088', 'Credit Batch EOD File-SHOP S 001555000077']), wk[0] && wk[0].rows);
    dls.length = 0;
    await until(async () => !!(await nb.$('#cXl')));
    await nb.click('#cXl');
    await until(() => dls.length >= 1, 8000); await new Promise((r) => setTimeout(r, 400));
    check('Download all not sent gives one file for the weekend', dls.length === 1 && dls[0].suggestedFilename() === 'Missing NBE POS 17,18,19 Dec-26.xlsx', dls.map((d) => d.suggestedFilename()));
    dls.length = 0;
    await nb.click('#cXlBoth');
    await until(() => dls.length >= 1, 8000); await new Promise((r) => setTimeout(r, 400));
    const bothX = dls.length === 1 ? await readDl(dls[0]) : null;
    check('Online + POS in one sheet: one file, one header, Online then POS lines', dls.length === 1 && dls[0].suggestedFilename() === 'Missing NBE Online & POS 17,18,19 Dec-26.xlsx' && bothX && bothX.length === 1 &&
      JSON.stringify(bothX[0].map((r) => r[3])) === JSON.stringify(['Description', 'Credit Batch EOD File-SHOP O 001116000667', 'Credit Batch EOD File-SHOP A 001555000088', 'Credit Batch EOD File-SHOP A 001555000088', 'Credit Batch EOD File-SHOP S 001555000077']), [dls.map((d) => d.suggestedFilename()), bothX]);
    await nb.evaluate(() => { localStorage.removeItem('nbe.cases'); NBE.setTab('build'); });
    /* NBE Online refunds: "300.00 CR" goes to Kashier's tool as -300.00 */
    console.log('NBE refunds (CR)');
    await nb.evaluate(() => { const o = JSON.parse(localStorage.getItem('nbe.nostmt') || '{}'); o['online|2026-12-09'] = { ch: 'online', sd: '2026-12-09', at: Date.now(), by: 'owner@example.com', state: 'missing' }; localStorage.setItem('nbe.nostmt', JSON.stringify(o)); });
    await nb.evaluate(() => { NBE.setTab('build'); NBE.setCh('online'); NBE.state.f.online.ms = []; NBE.render(); });
    const crCsv = 'Merchant Name,Merchant Address1,Merchant Address2,Statement Date,Merchant Number,Currency,Card Holder No.,Tran. Date,Trans. Batch No.,Trans. Amount,Trans. Commission,Trans. Net Value\n' +
      'SHOP X,,,9 12 2026,MER001116105928,EGP,409091******3873,08 12 2026,4255,300.00 CR,,300.00 CR\n' +
      'SHOP Y,,,9 12 2026,MER001116107928,EGP,518433******8754,07 12 2026,T06745,"4,500.00 CR",,"4,500.00 CR"\n' +
      'SHOP Z,,,9 12 2026,MER001116000329,EGP,438877******7923,08 12 2026,318793,5340,123.97,"5,216.03"\n';
    await nb.setInputFiles('#fMs', { name: 'MS NBE 09 Dec.csv', mimeType: 'text/csv', buffer: Buffer.from(crCsv) });
    await until(() => nb.evaluate(() => NBE.state.f.online.ms.length === 1 && !!NBE.state.f.online.ms[0].data));
    const crRows = await nb.evaluate(() => NBE.build().rows.map((r) => [r[9], r[10], r[11]]));
    check('CR amounts become minus in the file for Kashier’s tool', JSON.stringify(crRows) === JSON.stringify([['-300.00', '', '-300.00'], ['-4,500.00', '', '-4,500.00'], ['5340', '123.97', '5,216.03']]), crRows);
    check('a statement file added by hand closes its "didn’t arrive" day', await until(() => nb.evaluate(() => { const x = JSON.parse(localStorage.getItem('nbe.nostmt') || '{}')['online|2026-12-09'] || {}; return x.state === 'arrived' && x.how === 'loaded'; })));
    check('the build says how many refunds were turned to minus', await until(async () => /2 refund lines marked CR were written as minus \(-4,800\.00\)/.test(await nb.textContent('#bOut'))), await nb.textContent('#bOut'));

    /* the same transaction twice (Jimy 2026-12-17): left out of the file; since 2026-12-23 also when the bank's own total line counts it twice */
    console.log('NBE repeated rows');
    await nb.evaluate(() => { NBE.state.f.online.ms = []; NBE.render(); });
    const dupHead = 'Merchant Name,Merchant Address1,Merchant Address2,Statement Date,Merchant Number,Currency,Card Holder No.,Tran. Date,Trans. Batch No.,Trans. Amount,Trans. Commission,Trans. Net Value,Stat Total Net Balance\n';
    const dupCsv = dupHead +
      'SHOP M,,,16 12 2026,MER001116900001,EGP,400000******0011,15 12 2026,900111,30000,465,29535,\n' +
      'SHOP S,,,16 12 2026,MER001116900002,EGP,400000******0012,15 12 2026,900222,18700,187,18513,\n' +
      'SHOP M,,,16 12 2026,MER001116900001,EGP,400000******0011,15 12 2026,900111,30000,465,29535,\n';
    await nb.setInputFiles('#fMs', { name: 'MS NBE 16 Dec.csv', mimeType: 'text/csv', buffer: Buffer.from(dupCsv) });
    await until(() => nb.evaluate(() => NBE.state.f.online.ms.length === 1 && !!NBE.state.f.online.ms[0].data));
    const dup1 = await nb.evaluate(() => { const b = NBE.build(); return { rows: b.rows.map((r) => r[4] + '|' + r[9]), net: b.mids.reduce((a, x) => a + x.net, 0), dup: b.dup, checks: b.checks.map((c) => c[0] + ':' + c[1]) }; });
    check('a repeated row is left out of the file and the totals', JSON.stringify(dup1.rows) === JSON.stringify(['MER001116900001|30000', 'MER001116900002|18700']) && dup1.net === 4804800 && dup1.dup === 1, dup1);
    check('the build lists the repeated row it left out', dup1.checks.some((c) => /^warn:1 repeated row was left out of the file.*30,000\.00:<br>SHOP M · MER001116900001 · card 400000\*\*\*\*\*\*0011 · approval 900111/.test(c)), dup1.checks);
    await nb.evaluate(() => { NBE.state.f.online.ms = []; NBE.render(); });
    const dupReal = dupHead + 'SHOP M,,,16 12 2026,MER001116900001,EGP,,,,,,,59070\n' + dupCsv.split('\n').slice(1).join('\n');
    await nb.setInputFiles('#fMs', { name: 'MS NBE 16 Dec b.csv', mimeType: 'text/csv', buffer: Buffer.from(dupReal) });
    await until(() => nb.evaluate(() => NBE.state.f.online.ms.length === 1 && !!NBE.state.f.online.ms[0].data));
    const dup2 = await nb.evaluate(() => { const b = NBE.build(); return { n: b.rows.length, dup: b.dup, checks: b.checks.map((c) => c[0] + ':' + c[1]) }; });
    check('a repeat the bank’s total line counts is left out too (Jimy 2026-12-23), said as such, with no mismatch', dup2.n === 2 && dup2.dup === 1 && dup2.checks.some((c) => /^warn:1 of them is counted twice in the bank’s own total line too/.test(c)) && dup2.checks.some((c) => /^ok:Every MID adds up/.test(c)) && !dup2.checks.some((c) => /^bad:/.test(c)), dup2);
    await nb.evaluate(() => { NBE.state.f.online.ms = []; NBE.render(); });

    /* NBE installments in the bank's own TKST layout become merchant statement rows */
    console.log('NBE raw TKST');
    await nb.evaluate(() => { NBE.state.f.online.ms = []; NBE.state.f.online.tk = []; NBE.render(); });
    const tkCsv = 'Serial,MerName,Add1,Add2,StatDate,MerNo_Mer4,Curency,CardHolderNo,TransDate,BatchNo,ApprovalNo,TerminalID,RRN,ARN,Amount,Commission,NetValue,TotalVal,TotalCom,TotalBal,Project,MerInternalNo,TotalTransNo\n' +
      ',TEST SHOP A,1 TEST ST,CAIRO,9 12 2026,MERINKASHRTST01,INK,,,,,,,,,,,1500.00,100.00,1400.00,mdc_tkst,1,2\n' +
      '1,,,,9 12 2026,MERINKASHRTST01,,400000******0001,08 12 2026,111111,111111,T0001,,,1000.00,60.00,940.00,,,,,,\n' +
      '2,,,,9 12 2026,MERINKASHRTST01,,400000******0002,08 12 2026,222222,222222,T0001,,,500.00,40.00,460.00,,,,,,\n';
    await nb.setInputFiles('#fTk', { name: 'TKST 09 Dec.csv', mimeType: 'text/csv', buffer: Buffer.from(tkCsv) });
    await until(() => nb.evaluate(() => NBE.state.f.online.tk.length === 1 && !!NBE.state.f.online.tk[0].data));
    const tk = await nb.evaluate(() => { const b = NBE.build(); return { rows: b.rows, mids: b.mids.map((x) => [x.mid, x.kind, x.n, x.net]), checks: b.checks.map((c) => c[0] + ':' + c[1]) }; });
    check('raw TKST rows come out in the merchant statement columns', JSON.stringify(tk.rows) === JSON.stringify([
      ['TEST SHOP A', '1 TEST ST', 'CAIRO', '9 12 2026', 'MERINKASHRTST01', 'EGP', '400000******0001', '08 12 2026', '111111', '1000.00', '60.00', '940.00'],
      ['TEST SHOP A', '1 TEST ST', 'CAIRO', '9 12 2026', 'MERINKASHRTST01', 'EGP', '400000******0002', '08 12 2026', '222222', '500.00', '40.00', '460.00']]), tk.rows);
    check('the TKST MID counts as installment and ties to its TotalBal line', JSON.stringify(tk.mids) === JSON.stringify([['MERINKASHRTST01', 'tkst', 2, 140000]]) && tk.checks.some((c) => /^ok:Every MID adds up/.test(c)) && tk.checks.some((c) => /TKST layout/.test(c)), tk);
    const tkDl = []; const onDl = (d) => tkDl.push(d); nb.on('download', onDl);
    await until(async () => !!(await nb.$('#bDl:not([disabled])')));
    check('the Online button says Excel, not CSV', /Download Excel/.test(await nb.textContent('#bDl')), await nb.textContent('#bDl'));
    await nb.click('#bDl');
    await until(() => tkDl.length === 1); nb.off('download', onDl);
    const tkName = tkDl[0].suggestedFilename(), tkBuf = fs.readFileSync(await tkDl[0].path());
    const tkX = await nb.evaluate(async (b64) => { const u8 = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)); const r = await SHEET.read(new File([u8], 'x.xlsx')); return r.sheets[0].rows; }, tkBuf.toString('base64'));
    check('the Online file for Kashier is an Excel file (zip) named Tool_Online_NBE_09_Dec_2026.xlsx', tkName === 'Tool_Online_NBE_09_Dec_2026.xlsx' && tkBuf[0] === 0x50 && tkBuf[1] === 0x4B, tkName);
    const zipText = (buf, want) => { for (let i = 0; i < buf.length - 30; i++) { if (buf.readUInt32LE(i) !== 0x04034b50) continue; const meth = buf.readUInt16LE(i + 8), csz = buf.readUInt32LE(i + 18), nl = buf.readUInt16LE(i + 26), xl = buf.readUInt16LE(i + 28); const nm = buf.slice(i + 30, i + 30 + nl).toString(); const d = buf.slice(i + 30 + nl + xl, i + 30 + nl + xl + csz); if (nm === want) return (meth === 8 ? require('zlib').inflateRawSync(d) : d).toString(); } return ''; };
    const tkXml = zipText(tkBuf, 'xl/worksheets/sheet1.xml');
    check('the Tool file has no formatting: no column widths, no styles, no frozen row, no filter', tkXml.includes('<sheetData>') && !/<cols>|<pane|<autoFilter|customHeight| s="[1-9]/.test(tkXml), tkXml.slice(0, 400));
    check('…with the header and the two TKST rows, amounts as numbers', tkX.length === 3 && tkX[0][4] === 'chant Number' && tkX[1][4] === 'MERINKASHRTST01' && tkX[1][9] === 1000 && tkX[1][11] === 940 && tkX[2][11] === 460, tkX);
    await nb.evaluate(() => { NBE.state.f.online.tk = []; NBE.render(); });

    /* a merchant statement that did not arrive: recorded, draft to NBE, closed when it comes */
    console.log('NBE statement did not arrive');
    DB.shared.find((x) => x.key === 'bank-contacts').value.pos.nostmt = { to: ['print@bank.test'], cc: ['acq@bank.test'] };
    await nb.evaluate(() => { NBE.setCh('pos'); });
    check('the Build tab has a "didn’t arrive" card', await until(async () => /Merchant statement didn’t arrive/.test(await nb.textContent('#noStmt'))));
    await nb.fill('#nsDate', '2026-12-10');
    const gBefore = GMAIL.length;
    await nb.click('#nsGo');
    check('a draft to NBE is saved for the missing POS statement', await until(() => GMAIL.length === gBefore + 1));
    const nm = GMAIL[GMAIL.length - 1].raw, nmBody = Buffer.from(((/charset="UTF-8"\r\nContent-Transfer-Encoding: base64\r\n\r\n([A-Za-z0-9+/=\r\n]+?)\r\n--/.exec(nm) || [])[1] || '').replace(/\s/g, ''), 'base64').toString('utf8');
    check('it is worded as the team sends it, with no attachment', /\r\nSubject: Urgent: Missing VST3 Statements 10 Dec-26\r\n/.test(nm) && /\r\nTo: print@bank\.test\r\n/.test(nm) && /\r\nCc: acq@bank\.test, team@kashier\.test\r\n/.test(nm) && !/filename=/.test(nm) && /VST3 statement dated 10-12-2026, as we have not yet received the statement/.test(nmBody), nm.slice(0, 400));
    const rec = await nb.evaluate(() => JSON.parse(localStorage.getItem('nbe.nostmt') || '{}')['pos|2026-12-10']);
    check('the day is recorded as not arrived, with who and the draft', rec && rec.state === 'missing' && rec.by === "owner@example.com" && /mail\.google\.com/.test(rec.link), rec);
    check('it shows in the list', /10 Dec 2026\s*Not arrived/.test(await nb.textContent('#noStmt')), await nb.textContent('#noStmt'));
    await nb.click('#nsGo');
    check('recording the same day again makes no second draft', await until(async () => /Already recorded/.test(await nb.textContent('body'))) && GMAIL.length === gBefore + 1);
    /* send straight to NBE: asks first; Gmail permission missing → the row keeps the reason */
    await nb.evaluate(() => sessionStorage.setItem('kfo.portal.tok', JSON.stringify({ token: 'tok-no-gmail', exp: Date.now() + 3600e3, scope: 'https://www.googleapis.com/auth/spreadsheets' })));
    await nb.fill('#nsDate', '2026-12-11');
    await nb.click('#nsSend');
    check('Send asks first with the NBE recipients', await until(async () => /Send this email now/.test(await nb.textContent('#noStmt')) && /Urgent: Missing VST3 Statements 11 Dec-26/.test(await nb.textContent('#noStmt')) && /To: print@bank\.test/.test(await nb.textContent('#noStmt'))) && GMAIL_SENT.length === 0, await nb.textContent('#noStmt'));
    await nb.click('#nsCYes');
    check('without Gmail permission it is recorded and the row says why', await until(async () => /11 Dec 2026\s*Not arrived/.test(await nb.textContent('#noStmt')) && /Not saved: .*(portal|insufficient)/i.test(await nb.textContent('#noStmt'))) && GMAIL_SENT.length === 0, await nb.textContent('#noStmt'));
    /* Gmail API off in the Cloud project: the row says so in plain words (not "could not be reached") */
    await nb.evaluate(() => sessionStorage.setItem('kfo.portal.tok', JSON.stringify({ token: 'gmail-off', exp: Date.now() + 3600e3, scope: 'https://www.googleapis.com/auth/spreadsheets https://www.googleapis.com/auth/gmail.compose' })));
    await nb.click('[data-nsdraft="2026-12-11"]');
    check('a Gmail refusal is shown as its reason, with what to do', await until(async () => /Gmail API is switched off .*Enable/.test(await nb.textContent('#noStmt'))) && GMAIL_SENT.length === 0, await nb.textContent('#noStmt'));
    await nb.evaluate(() => sessionStorage.setItem('kfo.portal.tok', JSON.stringify({ token: 'gmail-ok', exp: Date.now() + 3600e3, scope: 'https://www.googleapis.com/auth/spreadsheets https://www.googleapis.com/auth/gmail.compose' })));
    await nb.click('[data-nssend="2026-12-11"]'); await nb.click('#nsCYes');
    const s11 = await until(() => GMAIL_SENT.length === 1);
    check('Retry from the row sends it from Gmail, worded as the team sends it', s11 && /messages\/send/.test(GMAIL_SENT[0].url) && /\r\nSubject: Urgent: Missing VST3 Statements 11 Dec-26\r\n/.test(GMAIL_SENT[0].raw) && /\r\nTo: print@bank\.test\r\n/.test(GMAIL_SENT[0].raw), GMAIL_SENT.map((x) => x.url));
    await until(() => nb.evaluate(() => !!(JSON.parse(localStorage.getItem('nbe.nostmt') || '{}')['pos|2026-12-11'] || {}).sentAt));
    const r11 = await nb.evaluate(() => JSON.parse(localStorage.getItem('nbe.nostmt') || '{}')['pos|2026-12-11']);
    check('the day keeps when it was sent, the error is cleared', r11 && r11.sentAt && !r11.err && /#sent\/t-1/.test(r11.link) && await until(async () => /11 Dec 2026\s*Not arrived.*Sent/.test(await nb.textContent('#noStmt'))), r11);
    await nb.click('#nsSend');
    check('a day already sent is not sent twice', await until(async () => /Already sent to NBE/.test(await nb.textContent('body'))) && GMAIL_SENT.length === 1);
    /* the 10 Dec draft is sent as is (no second message) */
    await nb.click('[data-nssend="2026-12-10"]'); await nb.click('#nsCYes');
    check('Send draft sends the saved Gmail draft itself', await until(() => GMAIL_SENT.length === 2) && /drafts\/send$/.test(GMAIL_SENT[1].url), GMAIL_SENT.map((x) => x.url));
    /* by hand: the statement came by email */
    await nb.click('[data-nsok="2026-12-11"]');
    check('Mark arrived closes the day by hand, with who', await until(() => nb.evaluate(() => { const x = JSON.parse(localStorage.getItem('nbe.nostmt') || '{}')['pos|2026-12-11'] || {}; return x.state === 'arrived' && x.how === 'manual' && x.arrivedBy === 'owner@example.com'; })));
    check('arrived days are hidden, behind Show arrived (1)', await until(async () => !/11 Dec 2026/.test(await nb.textContent('#noStmt table')) && /Show arrived \(1\)/.test(await nb.textContent('#noStmt'))), await nb.textContent('#noStmt'));
    await nb.click('#nsAll');
    check('Show arrived lists it, marked by hand', await until(async () => /11 Dec 2026\s*Arrived\s*marked by owner@example\.com/.test(await nb.textContent('#noStmt'))), await nb.textContent('#noStmt'));
    await nb.click('[data-nsback="2026-12-11"]');
    check('Undo opens it again', await until(() => nb.evaluate(() => (JSON.parse(localStorage.getItem('nbe.nostmt') || '{}')['pos|2026-12-11'] || {}).state === 'missing')));
    await nb.click('[data-nsok="2026-12-11"]');
    await shot(nb, 'nbe-nostmt-arrived');
    GMAIL_SENT.length = 0;
    await nb.evaluate(() => { NBE.state.f.pos.ms = [{ id: 'x', name: 'late.xlsx', meta: { sd: '2026-12-10' }, data: null }]; NBE.render(); });
    check('once the statement is loaded the day is closed as arrived', await until(() => nb.evaluate(() => { const x = JSON.parse(localStorage.getItem('nbe.nostmt') || '{}')['pos|2026-12-10'] || {}; return x.state === 'arrived' && x.how === 'loaded'; })) && /10 Dec 2026\s*Arrived\s*statement loaded/.test(await nb.textContent('#noStmt')), await nb.textContent('#noStmt'));
    await shot(nb, 'nbe-nostmt');
    /* not matched → the team's Google Sheet; the tool keeps only totals */
    console.log('NBE not matched sheet');
    await nb.evaluate(() => {
      NBE.state.f.pos.ms = []; NBE.state.f.online.ms = []; NBE.render();
      const t = Date.now();
      localStorage.setItem('nbe.nm', JSON.stringify({
        'pos|K-1': { ch: 'pos', id: 'K-1', sd: '2026-12-09', mid: '001555080017', raw: 'MER001555080017', name: 'SHOP N', card: '409091******3873', td: '2026-12-08', appr: '093800', amt: 150000, net: 148500, found: t, state: 'open', by: 'owner@example.com' },
        'pos|K-2': { ch: 'pos', id: 'K-2', sd: '2026-12-09', mid: '001555080017', raw: 'MER001555080017', name: 'SHOP N', card: '518433******8754', td: '2026-12-08', appr: '8.00E+05', amt: 20000, net: 19800, found: t, state: 'matched', by: 'owner@example.com' },
        'online|K-3': { ch: 'online', id: 'K-3', sd: '2026-12-10', mid: '001116105928', raw: 'MER001116105928', name: 'SHOP O', card: '438877******7923', td: '2026-12-09', appr: '001234', amt: 5000, net: 4950, found: t, state: 'open', by: 'owner@example.com' } }));
      NBE.setCh('pos'); NBE.setTab('follow');
    });
    check('Follow-up shows not-matched totals', await until(async () => /Not in the sheet yet\s*1/.test(await nb.textContent('#fOut'))) && !(await nb.$('#nXl')) && /1,485\.00|1485\.00/.test(await nb.textContent('#fOut')), await nb.textContent('#fOut'));
    check('…and lists the ones still searching, not the matched one', (await nb.$$('#nmOpen [data-nm]')).length === 1 && /093800/.test(await nb.textContent('#nmOpen')) && !/8\.00E\+05/.test(await nb.textContent('#nmOpen')), await nb.textContent('#fOut'));
    await nb.click('#nmSync');
    await until(() => !!BOOKS.NEWBOOK1);
    const book = BOOKS.NEWBOOK1;
    check('a new sheet "NBE Not Matched 2026" with tabs POS and Online', book && book.title === 'NBE Not Matched 2026' && JSON.stringify(Object.keys(book.tabs)) === '["POS","Online"]', book && book.title);
    await until(() => book && book.tabs.POS.length === 2);
    check('POS tab: header + the open row only (the matched one is not added), approval code kept as text', book.tabs.POS.length === 2 && book.tabs.POS[0][0] === 'Statement date' && book.tabs.POS[1][5] === '093800' && book.tabs.POS[1][6] === 1500 && book.tabs.POS[1][8] === 'K-1', book.tabs.POS);
    check('written RAW, no formatting requests', book.inputs.every((x) => x === 'RAW') && !JSON.stringify(book.create).match(/format|bold|color/i), book.inputs);
    check('Online rows are not sent from the POS page', book.tabs.Online.length === 1);
    check('the sheet ID is kept for the team', await until(() => DB.shared.some((x) => x.tool === 'nbe-online' && x.key === 'nm-sheet' && x.value['2026'] === Object.keys(BOOKS).find((k) => BOOKS[k] === book))));
    check('the page links to the sheet', await until(async () => !!(await nb.$('a[href*="docs.google.com/spreadsheets/d/NEWBOOK"]'))));
    /* the same rows again (another browser, or marks lost) → nothing doubled */
    await nb.evaluate(() => { const r = JSON.parse(localStorage.getItem('nbe.nm')); Object.values(r).forEach((x) => { delete x.sheetAt; }); localStorage.setItem('nbe.nm', JSON.stringify(r)); NBE.refresh(); });
    await nb.click('#nmSync');
    check('sending again adds no duplicate rows', await until(async () => /already had them/.test(await nb.textContent('#fOut'))) && book.tabs.POS.length === 2, book.tabs.POS.length);
    await nb.evaluate(() => { NBE.setCh('online'); });
    await nb.click('#nmSync');
    check('Online rows go to the Online tab of the same sheet', await until(() => book.tabs.Online.length === 2) && Object.keys(BOOKS).length === 2, Object.keys(BOOKS));
    check('the transfer is in the activity log', await until(() => DB.activity.some((a) => a.action === 'Not matched → sheet')));
    await nb.evaluate(() => document.querySelector('#nmSync').scrollIntoView()); await shot(nb, 'nbe-nm-sheet');
    await nb.check('#nmOpen [data-nm]');
    await until(async () => !(await nb.$eval('#nmRes', (b) => b.disabled)));
    await nb.click('#nmRes');
    check('Mark resolved takes a not-matched row off the list and keeps it saved as resolved', await until(async () => !(await nb.$('#nmOpen'))) && await nb.evaluate(() => JSON.parse(localStorage.getItem('nbe.nm'))['online|K-3'].state === 'resolved'));
    check('…its row leaves the Online tab by itself and is kept in the Done tab', await until(() => book.tabs.Online.length === 1 && book.tabs.Done && book.tabs.Done.length === 2) && book.tabs.Done[1][8] === 'K-3' && book.tabs.Done[1][12] === 'Online' && book.tabs.Done[1][13] === 'Resolved by hand', book.tabs);
    check('…and the team database has it as found, so it closes for everyone', await until(() => DB.flags.some((f) => f.tool === 'nbe-online' && f.fkey === 'K-3' && f.status === 'found' && f.result.resolvedBy)), DB.flags.filter((f) => f.fkey === 'K-3'));
    /* a row someone worked on in the sheet: its note goes along; the rows around it stay */
    book.tabs.POS[1][12] = 'asked the branch'; book.tabs.POS.push(['09 Dec 2026', 'MER1', 'X', '', '', '', 1, 1, 'OTHER', '', '', 'pos|OTHER']); book.tabs.POS.splice(1, 0, ['', '', 'a line typed by hand']);
    await nb.evaluate(() => { const r = JSON.parse(localStorage.getItem('nbe.nm')); r['pos|K-1'].state = 'matched'; r['pos|K-1'].ktx = 'TX-77'; localStorage.setItem('nbe.nm', JSON.stringify(r)); NBE.setCh('pos'); });
    await nb.click('#nmSync');
    check('a matched row leaves the POS tab, with its note, and no other row is touched', await until(() => book.tabs.Done.length === 3) && await until(() => book.tabs.POS.length === 3) && book.tabs.POS[1][2] === 'a line typed by hand' && book.tabs.POS[2][8] === 'OTHER' && book.tabs.Done[2][14] === 'TX-77' && book.tabs.Done[2][17] === 'asked the branch', book.tabs);
    check('the Done tab is written RAW too', book.inputs.every((x) => x === 'RAW'));
    /* bank follow-up: resolved cases leave the list */
    await nb.evaluate(() => { const t = Date.now(); localStorage.setItem('nbe.cases', JSON.stringify({ 'pos|2026-12-09|1555000111': { ch: 'pos', sd: '2026-12-09', vd: '2026-12-08', mid: '1555000111', raw: '1555000111', type: 'bank', bank: 10000, found: t, state: 'open' }, 'pos|2026-12-09|1555000222': { ch: 'pos', sd: '2026-12-09', vd: '2026-12-08', mid: '1555000222', raw: '1555000222', type: 'bank', bank: 20000, found: t, state: 'resolved', resolvedAt: t } })); NBE.setCh('pos'); NBE.state.cf = 'all'; NBE.refresh(); });
    const fu = await nb.textContent('#fOut');
    check('All open hides resolved follow-ups; Resolved still lists them', /All open · 1/.test(fu) && /Resolved · 1/.test(fu) && /1555000111/.test(fu) && !/1555000222/.test(fu), fu);
    await nb.click('[data-cf="resolved"]');
    check('…the Resolved chip shows the resolved one', await until(async () => /1555000222/.test(await nb.textContent('#fOut'))));
    await nb.evaluate(() => { localStorage.setItem('nbe.cases', '{}'); NBE.state.cf = 'open'; });
    await nb.evaluate(() => { localStorage.removeItem('nbe.nm'); NBE.setTab('build'); });
    await nb.evaluate(() => { NBE.state.f.pos.ms = []; NBE.state.f.online.ms = []; NBE.render(); });
    const plainX = await nb.evaluate(async () => await SHEET.write([{ name: 'Not matched', head: ['Approval', 'Net (EGP)'], colStyle: [0, 3], rows: [['093800', 1.5]], plain: true, totalRow: true }]).text());
    check('plain export: no frozen row, no filter, no navy header — pastes as plain cells', !/<pane|<autoFilter|ht="30"| s="1"| s="5"| s="8"/.test(plainX) && /093800/.test(plainX), plainX.slice(0, 200));
    check('the recon export asks for plain tabs', /tabs\.forEach\(function \(t\) \{ t\.plain = true/.test(fs.readFileSync(require('path').join(__dirname, '../nbe-online/js/app-nbe.js'), 'utf8')));
    check('no script errors in NBE Reconciliation', nb.errors.length === 0, nb.errors);
    await nb.close();

    /* ---------- tool data → records ---------- */
    console.log('Tool data');
    await page.evaluate(() => { localStorage.setItem('axispay.days.v1', JSON.stringify({ '2026-12-10': { amount: 1250.5 } })); localStorage.setItem('midlink.history', '[1,2,3]'); });
    await page.evaluate(() => Portal.pushRecords());
    check('changed keys are copied to records', DB.records.some((r) => r.key === 'axispay.days.v1' && r.tool === 'axispay' && r.user_email === OWNER) && DB.records.some((r) => r.key === 'midlink.history'), DB.records);
    const posts = DB.calls.filter((c) => c.startsWith('POST /rest/v1/records')).length;
    await page.evaluate(() => Portal.pushRecords());
    check('nothing is sent again when nothing changed', DB.calls.filter((c) => c.startsWith('POST /rest/v1/records')).length === posts);
    await page.evaluate(() => { localStorage.removeItem('midlink.history'); });
    await page.evaluate(() => Portal.pushRecords());
    check('a removed key is removed from records', !DB.records.some((r) => r.key === 'midlink.history'));
    check('no session or token key is ever copied', !DB.records.some((r) => /auth|session|tok/.test(r.key)));

    /* ---------- one-time move from the sheet ---------- */
    console.log('Move from the sheet');
    SHEET = freshSheet();
    await page.evaluate(() => { localStorage.setItem('kfo.portal.cfg', JSON.stringify({ sheetId: 'SHEET1' })); });
    await page.reload(); await until(() => page.isVisible('#app'));
    await page.waitForLoadState('networkidle'); await page.waitForTimeout(1500);   // the portal's own first copy to the sheet is done
    { const f = freshSheet(); SHEET.tabs.Access = f.tabs.Access; SHEET.tabs.Activity = f.tabs.Activity; }   // the old sheet's lines, as before the move
    await page.evaluate(() => { location.hash = 'settings'; });
    await until(() => page.isVisible('#sImport'));
    page.once('dialog', (d) => d.accept());
    await page.click('#sImport');
    check('move reports a full tie-out', await until(async () => /3 منهم موجودين|3 of them are in the database/.test(await page.textContent('#sImportMsg')), 10000), await page.textContent('#sImportMsg'));
    const np = DB.members.find((m) => m.email === 'new.person@example.com');
    check('people moved with their tools', np && np.role === 'Editor' && np.tools.sort().join() === 'axispay,recondesk', np);
    check('a second Owner in the sheet becomes Admin', (DB.members.find((m) => m.email === 'old.owner@example.com') || {}).role === 'Admin');
    check('role text is read case-blind (viewer → Viewer)', (DB.members.find((m) => m.email === 'viewer@example.com') || {}).role === 'Viewer');
    check('the owner row is not touched', DB.members.find((m) => m.email === OWNER).role === 'Owner');
    const moved = DB.activity.filter((a) => /^old/.test(a.id));
    check('activity moved once each, rows without ID skipped', moved.length === 3 && moved.filter((a) => a.id === 'old2').length === 1, moved);
    check('moved lines keep who did them and the time', moved.some((a) => a.id === 'old1' && a.user_email === 'new.person@example.com' && a.tool === 'axispay' && a.at === '2026-12-01T07:15:00.000Z'), moved.find((a) => a.id === 'old1'));
    page.once('dialog', (d) => d.accept());
    await page.click('#sImport');
    await until(async () => /3 منهم|3 of them/.test(await page.textContent('#sImportMsg')));
    check('running the move again doubles nothing', DB.activity.filter((a) => /^old/.test(a.id)).length === 3);

    /* ---------- team sheet backup ---------- */
    console.log('Team sheet copy');
    await page.evaluate(() => Portal.googleToken(true));
    const before = SHEET.tabs.Activity.length;
    const r1 = await page.evaluate(() => Portal.syncData('test'));
    const ids = SHEET.tabs.Activity.slice(1).map((r) => r[5]).filter(Boolean);
    check('every database line is in the Activity tab once', DB.activity.every((a) => ids.includes(a.id)) && new Set(ids).size === ids.length - 1 /* old2 was twice in the sheet already */, { r1, n: ids.length, before });
    check('Access tab rewritten from members', SHEET.tabs.Access.slice(1).filter((r) => r[0]).map((r) => r[0]).sort().join() === DB.members.map((m) => m.email).sort().join(), SHEET.tabs.Access);
    check('records copied as JSON to Backups', SHEET.tabs.Backups.some((r) => r[4] === OWNER && /axispay\.days\.v1/.test(r[7])));
    const n1 = SHEET.tabs.Activity.length, b1 = SHEET.tabs.Backups.length;
    await page.evaluate(() => Portal.syncData('again'));
    const added2 = SHEET.tabs.Activity.length - n1;
    check('a second copy adds only the new lines', added2 <= 2, added2);
    check('records unchanged → no second JSON copy', SHEET.tabs.Backups.length === b1);
    await ctx.close();

    /* ---------- editor ---------- */
    console.log('Editor');
    DB.members.find((m) => m.email === EDITOR).can_add = false;           // a plain editor first
    ({ ctx, page } = await newPage(browser));
    await signIn(page, EDITOR);
    await until(() => page.isVisible('#app'));
    const es = await page.evaluate(() => JSON.parse(localStorage.getItem('kfo.session')));
    check('editor session holds only their tools', es.role === 'Editor' && es.tools.sort().join() === 'axispay,midlink', es);
    const nav = await page.textContent('#nav');
    check('editor menu shows their tools and no Access page', /AxisPay/.test(nav) && /MIDLink/.test(nav) && !/BM Reconciliation/.test(nav) && !(await page.$('#nav a[href="#access"]')), nav);
    await page.evaluate(() => { localStorage.setItem('rd.cases', '[{"a":1}]'); localStorage.setItem('axispay.settings.v1', '{"x":1}'); });
    await page.evaluate(() => Portal.pushRecords());
    check('editor data for their tools is saved', DB.records.some((r) => r.user_email === EDITOR && r.key === 'axispay.settings.v1'));
    check('data of a tool they do not have is not sent', !DB.records.some((r) => r.user_email === EDITOR && r.key === 'rd.cases'));
    await page.evaluate(() => { location.hash = 'backups'; });
    check('an Editor does not get the Drive archive button', !(await page.isVisible('#bArc')));
    check('an Editor without RRN Check or NBE has no Flags page', !(await page.$('#nav a[href="#flags"]')));
    const p2 = await ctx.newPage(); await p2.goto(SITE + '/recondesk/');
    check('opening a tool they do not have sends them back to the portal', await until(async () => /\/tools\/(\?denied=recondesk|#overview)/.test(p2.url()) && await p2.isVisible('#deniedNote')), p2.url());
    await p2.close();
    /* owner switches the editor off: the next check signs them out */
    DB.members.find((m) => m.email === EDITOR).role = 'Disabled';
    await page.evaluate(() => { location.hash = 'overview'; }); await page.reload();
    check('a member switched off is signed out on the next visit', await until(async () => await page.isVisible('#gate') && /متوقفة|اتغيرت|paused|changed/.test(await page.textContent('#gErr'))), await page.textContent('#gErr'));
    DB.members.find((m) => m.email === EDITOR).role = 'Editor';
    await ctx.close();

    /* ---------- an editor the owner allowed to add people ---------- */
    console.log('Editor who can add people');
    DB.members.find((m) => m.email === EDITOR).can_add = true;            // as the Owner set it above
    ({ ctx, page } = await newPage(browser));
    await signIn(page, EDITOR);
    await until(() => page.isVisible('#app'));
    check('their menu has the Access page', await until(async () => !!(await page.$('#nav a[href="#access"]'))), await page.evaluate(() => localStorage.getItem('kfo.session')));
    await page.evaluate(() => { location.hash = 'access'; });
    await until(async () => (await page.textContent('#xTable')).includes(OWNER));
    const roles = await page.evaluate(() => [...document.querySelectorAll('#xRole option')].map((o) => o.value));
    check('they can give Editor or Viewer, not Admin', roles.sort().join() === 'Editor,Viewer', roles);
    const boxes = await page.evaluate(() => [...document.querySelectorAll('#xTools input')].map((i) => i.value));
    check('they see only their own tools to give', boxes.sort().join() === 'axispay,midlink', boxes);
    await shot(page, 'access-delegated');
    check('they do not see the "can add people" box', !(await page.isVisible('#xCanAdd')));
    check('the Owner row cannot be edited by them', !(await page.$('[data-xedit="' + OWNER + '"]')) && !(await page.$('[data-xedit="' + ADMIN + '"]')));
    check('someone with a tool they do not have cannot be edited by them', !(await page.$('[data-xedit="new.person@example.com"]')));
    await page.fill('#xEmail', 'helper@example.com'); await page.fill('#xName', 'Helper');
    await page.selectOption('#xRole', 'Viewer'); await page.check('#xTools input[value="axispay"]');
    await page.click('#xSave');
    check('they add a viewer with their own tool', await until(() => DB.members.some((m) => m.email === 'helper@example.com' && m.role === 'Viewer' && m.tools.join() === 'axispay')));
    const forced = await page.evaluate(() => KDB.upsert('members', [{ email: 'boss@example.com', role: 'Admin', tools: [] }], 'email').then(() => 'ok', (e) => e.code));
    check('the database refuses Admin from them', forced === '42501' && !DB.members.some((m) => m.email === 'boss@example.com'), forced);
    const forced2 = await page.evaluate(() => KDB.upsert('members', [{ email: 'x2@example.com', role: 'Editor', tools: ['recondesk'] }], 'email').then(() => 'ok', (e) => e.code));
    check('the database refuses a tool they do not have', forced2 === '42501', forced2);
    DB.members.find((m) => m.email === EDITOR).can_add = false;           // the Owner takes it back
    await page.reload();
    check('once the Owner takes it back, the Access page is gone', await until(async () => await page.isVisible('#app') && !(await page.$('#nav a[href="#access"]'))));
    await ctx.close();

    /* ---------- new device: restore from the database ---------- */
    console.log('New device');
    ({ ctx, page } = await newPage(browser));
    await signIn(page, OWNER);
    await until(() => page.isVisible('#app'));
    await page.evaluate(() => { location.hash = 'backups'; });
    await until(() => page.isVisible('#bDb'));
    page.once('dialog', (d) => d.accept());
    await page.click('#bDb');
    check('restore brings the saved values back', await until(() => page.evaluate(() => !!localStorage.getItem('axispay.days.v1'))));
    check('restored value is exact', await page.evaluate(() => localStorage.getItem('axispay.days.v1')) === JSON.stringify({ '2026-12-10': { amount: 1250.5 } }));
    check('the Owner sees “Archive statements and flags to Drive”', await page.isVisible('#bArc'));
    /* the Flags page */
    check('the menu has the Flags page', !!(await page.$('#nav a[href="#flags"]')));
    await page.evaluate(() => { location.hash = 'flags'; });
    check('Flags lists the owed Banque Misr flag', await until(async () => /Shop Z/.test(await page.textContent('#fTable'))), await page.textContent('#fCount'));
    await page.selectOption('#fBank', 'rrn-check');
    check('filtering to Banque Misr shows just it', await until(async () => /^1 flag$/.test(await page.textContent('#fCount'))), await page.textContent('#fCount'));
    await page.selectOption('#fBank', 'nbe-online'); await page.selectOption('#fStat', 'missing');
    check('NBE owed: none', await until(async () => /No flags/.test(await page.textContent('#fTable'))));
    /* Flags Check: the newest flags file is the full list; a saved flag missing from it was paid → closed */
    const rc = await ctx.newPage(); rc.errors = []; rc.on('pageerror', (e) => rc.errors.push(String(e)));
    await rc.goto(SITE + '/rrn-check/');
    await until(() => rc.evaluate(() => !!(window.RV && RV.on())));
    const csvb = 'Transaction ID,Date,Amount,Card Number,Store Name,Channel\nK-78,2026-12-11,300,512345XXXXXX1111,Shop Y,POS\n';
    await rc.setInputFiles('#iB', { name: 'flags-latest.csv', mimeType: 'text/csv', buffer: Buffer.from(csvb) });
    const k77 = () => DB.flags.find((f) => f.tool === 'rrn-check' && f.fkey === 'tx:K-77'), k78 = () => DB.flags.find((f) => f.tool === 'rrn-check' && f.fkey === 'tx:K-78');
    check('a new BM flags file adds its new flag', await until(() => !!k78(), 10000), DB.flags.map((f) => f.fkey));
    check('…and closes the saved flag it no longer has (paid), saying why', await until(() => k77() && k77().status === 'closed' && /newest flags file/.test((k77().result || {}).gone || '')), k77());
    check('Flags Check says how many were closed', await until(async () => /1 no longer in the file, closed/.test(await rc.textContent('#splitmsg'))), await rc.textContent('#splitmsg'));
    /* Flags Check: search the Banque Misr statements by card, auth, RRN and MID */
    const msh = 'MERCHANT NUMBER,MERCHANT NAME,CARD NUMBER,TRANSACTION_AMOUNT,NET_AMOUNT,TRANSACTION_DATE,BATCH_DATE,AUTHORIZATION_CODE,REFERENCE_NUMBER,BATCH NUMBER,TERMINAL_ID\n' +
      '1550000001,KASHIER*Shop Y,512345******1111,300,297,11/12/2026,12/12/2026,004321,634500000001,77,KA01\n' +
      '1550000002,KASHIER*Shop Q,422222******2222,120,118,11/12/2026,12/12/2026,555555,634500000002,77,KA02\n';
    await rc.setInputFiles('#iA', { name: 'Tool BM POS 12-12-2026.csv', mimeType: 'text/csv', buffer: Buffer.from(msh) });
    await rc.click('#bSearch');
    check('Flags Check has the statement search', await until(async () => await rc.isVisible('#sqGo') && Object.keys(await rc.evaluate(() => DB.pos.files)).length === 1));
    await rc.fill('#sqRrn', '634500000001'); await rc.click('#sqGo');
    check('RRN finds the statement row', await until(async () => /Found 1 row/.test(await rc.textContent('#sqMsg'))), await rc.textContent('#sqMsg'));
    check('…showing merchant no., auth and settled date', /1550000001[\s\S]*004321[\s\S]*/.test(await rc.textContent('#sqOut')) && /12 Dec 2026/.test(await rc.textContent('#sqOut')), await rc.textContent('#sqOut'));
    await shot(rc, 'flags-ms-search');
    await rc.click('#sqClr'); await rc.fill('#sqCard', '512345XXXXXX1111'); await rc.fill('#sqAuth', '4321'); await rc.fill('#sqMid', '1550000001'); await rc.click('#sqGo');
    check('card + auth (zeros ignored) + MID finds it', await until(async () => /Found 1 row/.test(await rc.textContent('#sqMsg'))), await rc.textContent('#sqMsg'));
    await rc.fill('#sqMid', '1550000002'); await rc.click('#sqGo');
    check('the same card under another MID is not there', await until(async () => /Not in the merchant statements/.test(await rc.textContent('#sqMsg'))), await rc.textContent('#sqMsg'));
    await rc.click('#sqClr'); await rc.fill('#sqCard', '2222'); await rc.selectOption('#sqCh', 'ecom'); await rc.click('#sqGo');
    check('E-Commerce only, with no E-Commerce statements, says so', await until(async () => /No merchant statements are loaded for E-Commerce/.test(await rc.textContent('#sqMsg'))), await rc.textContent('#sqMsg'));
    await rc.selectOption('#sqCh', 'both'); await rc.click('#sqGo');
    check('last 4 alone finds the POS row', await until(async () => /Found 1 row/.test(await rc.textContent('#sqMsg'))), await rc.textContent('#sqMsg'));
    /* Flags Check: POS and Online apart; a re-upload shows every row of the sheet, new ones marked New */
    const mso = 'MERCHANT NUMBER,MERCHANT NAME,CARD NUMBER,TRANSACTION_AMOUNT,NET_AMOUNT,TRANSACTION_DATE,BATCH_DATE,AUTHORIZATION_CODE,REFERENCE_NUMBER,BATCH NUMBER,TERMINAL_ID\n' +
      '4773000001,KASHIER*Web A,433333******3333,500,495,11/12/2026,12/12/2026,000111,634500000009,5,KW01\n';
    await rc.click('.tab[data-ch="ecom"]');
    await rc.setInputFiles('#iA', { name: 'Tool BM Online 12-12-2026.csv', mimeType: 'text/csv', buffer: Buffer.from(mso) });
    await until(async () => Object.keys(await rc.evaluate(() => DB.ecom.files)).length === 1);
    await rc.click('.tab[data-ch="pos"]');
    const both = 'Transaction ID,Date,Amount,Card Number,Store Name,Merchant Number,Channel\n' +
      'K-78,2026-12-11,300,512345XXXXXX1111,Shop Y,1550000001,POS\n' +
      'K-79,2026-12-11,999,512345XXXXXX9999,Shop Y,1550000001,POS\n' +
      'W-1,2026-12-11,500,433333XXXXXX3333,Web A,4773000001,ECOMMERCE\n' +
      'W-2,2026-12-11,700,433333XXXXXX4444,Web A,4773000001,ECOMMERCE\n';
    await rc.setInputFiles('#iB', { name: 'flags-both.csv', mimeType: 'text/csv', buffer: Buffer.from(both) });
    const strip = () => rc.textContent('#chsum');
    check('both channels show apart after one upload', await until(async () => /POS · acc 120[\s\S]*Online · acc 73/.test(await strip()) && /New this upload/.test(await strip()), 10000), await strip());
    check('POS card: 2 rows, 1 settled, 1 new', await until(async () => /POS · acc 120.*?Rows in file2.*?New this upload1.*?Already settled1/.test((await strip()))), await strip());
    check('Online card: checked against Online statements only (1 settled)', /Online · acc 73.*?Rows in file2.*?New this upload2.*?Already settled1/.test((await strip())), await strip());
    await rc.evaluate(() => window.scrollTo(0, 0)); await shot(rc, 'flags-pos-online');
    check('Flags Check opens by merchant: one line, its MID and the total', await until(async () => (await rc.$$('#groups tr.g')).length === 1 && /Shop Y[^]*MID 1550000001/.test(await rc.textContent('#groups')) && /1,299[.]00/.test(await rc.textContent('#hero'))), await rc.textContent('#groups'));
    await rc.click('#views [data-v="all"]'); await rc.click('#bFilters');
    check('the table shows every POS row, the seen one and the new one', await until(async () => (await rc.$$('#tb tr')).length === 2 && /New/.test(await rc.textContent('#tb')) && /Seen /.test(await rc.textContent('#tb'))), await rc.textContent('#tb'));
    check('the new Online flags are saved under online', await until(() => ['tx:W-1', 'tx:W-2'].every((k) => DB.flags.some((f) => f.tool === 'rrn-check' && f.channel === 'online' && f.fkey === k))), DB.flags.map((f) => f.channel + ':' + f.fkey));
    check('…with their result (W-1 settled, W-2 can’t judge yet)', await until(() => { const g = (k) => DB.flags.find((f) => f.channel === 'online' && f.fkey === k) || {}; return g('tx:W-1').status === 'found' && g('tx:W-2').status === 'open'; }), DB.flags.filter((f) => f.channel === 'online'));
    /* the same file again: nothing new, but every row still shows with its result */
    await rc.setInputFiles('#iB', { name: 'flags-both.csv', mimeType: 'text/csv', buffer: Buffer.from(both) });
    check('re-upload: still every row, none new', await until(async () => /POS · acc 120.*?Rows in file2.*?New this upload0.*?Already settled1/.test((await strip())) && (await rc.$$('#tb tr')).length === 2), await strip());
    await rc.selectOption('#seenf', 'new');
    check('“New this upload only” then hides them all', await until(async () => /No flag matches/.test(await rc.textContent('#tb'))));
    await rc.selectOption('#seenf', 'all');
    /* the filters: tiles, chips, amounts, dates, age, sorting, and a download of just the rows shown */
    const rowsN = () => rc.$$eval('#tb tr:not(.none)', (x) => x.length), tb = () => rc.textContent('#tb');
    await rc.click('#bands [data-st="ok"]');
    check('the Already settled button shows only settled rows', (await rowsN()) === 1 && /K-78/.test(await tb()), await tb());
    check('…the other buttons still count what they would show', /All flags2/.test(await rc.textContent('#bands')), await rc.textContent('#bands'));
    {
      const [dl] = await Promise.all([rc.waitForEvent('download'), rc.click('#dlShown')]);
      const X = require('../rrn-check/vendor/xlsx.full.min.js'), wb = X.read(fs.readFileSync(await dl.path()), { type: 'buffer' }), aoa = X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1 });
      check('Download shown rows: one tab, the file\u2019s own columns, only that row', wb.SheetNames.length === 1 && aoa.length === 2 && aoa[0].join() === 'Transaction ID,Date,Amount,Card Number,Store Name,Merchant Number,Channel' && aoa[1][0] === 'K-78', aoa);
    }
    await rc.click('#bands [data-st="all"]');
    check('All flags shows everything again', (await rowsN()) === 2);
    await rc.fill('#minAmt', '300'); await rc.fill('#maxAmt', '500');
    check('min and max amount narrow it, the edges included', (await rowsN()) === 1 && /K-78/.test(await tb()), await tb());
    await rc.click('#active [data-k="maxAmt"]');
    check('a chip removes just its own filter', (await rowsN()) === 2 && (await rc.inputValue('#minAmt')) === '300' && (await rc.inputValue('#maxAmt')) === '');
    await rc.click('#bClear');
    await rc.selectOption('#mfilt', 'custom'); await rc.fill('#dFrom', '2026-12-12');
    check('dates: from the day after shows nothing', (await rowsN()) === 0);
    await rc.fill('#dFrom', '2026-12-11'); await rc.fill('#dTo', '2026-12-11');
    check('…and the day itself shows both', (await rowsN()) === 2);
    await rc.evaluate(() => { window.__was = RES; return run(); });
    check('a re-check of the same flags keeps the filters in use', (await rc.inputValue('#dFrom')) === '2026-12-11' && (await rc.inputValue('#mfilt')) === 'custom' && (await rc.evaluate(() => RES !== window.__was)));
    await rc.click('#bClear');
    check('Clear all empties every filter', await rc.evaluate(() => chips().length === 0 && document.getElementById('dates').hidden));
    await rc.click('th[data-s="a"] button');
    check('Amount sorts largest first', /^[\s\S]*K-79[\s\S]*K-78/.test(await tb()) && (await rc.getAttribute('th[data-s="a"]', 'aria-sort')) === 'descending');
    await rc.click('th[data-s="a"] button');
    check('…then smallest first', /K-78[\s\S]*K-79/.test(await tb()));
    await rc.click('th[data-s="a"] button');
    check('…then the file\u2019s own order', (await rc.getAttribute('th[data-s="a"]', 'aria-sort')) === 'none');
    await rc.fill('#q', '999.00'); await rc.fill('#q', 'k-79');
    check('search finds a transaction ID', await until(async () => (await rowsN()) === 1 && /K-79/.test(await tb())), await tb());
    await rc.click('#bClear');
    /* the same flags by merchant and by day add up to the same total, and the page is the only scroller */
    await rc.evaluate(() => {
      window.__keep = RES;
      RES = [['A', '1', 100.1, 'bad', '2026-12-01'], ['B', '2', 900.25, 'bad', '2026-12-02'], ['A', '1', 50.05, 'bad', '2026-12-03'], ['A', '9', 7, 'bad', '2026-12-03'], ['C', '3', 5000, 'ok', '2026-12-03']]
        .map((x, i) => ({ i: i % 2, store: x[0], mid: x[1], a: x[2], st: x[3], date: x[4], how: [], seen: null, tx: 'T' + i, rrn: '', card: '', auth: '' }));
      FST = { bad: true, ok: false, unk: false }; OPEN.clear(); draw();
    });
    await rc.click('#views [data-v="merchant"]');
    const lines = () => rc.$$eval('#groups tr.g', (x) => x.map((t) => [t.querySelector('.gname b').textContent, t.querySelector('.gc').textContent, t.querySelector('.ga b').textContent].join('|')));
    check('merchants: most owed first, one line per MID, settled left out', (await lines()).join() === 'B|1|900.25,A|2|150.15,A|1|7.00', await lines());
    check('…and the total is the sum of the lines', /Total, 3 merchant accounts4.*1,057[.]40/.test(await rc.textContent('#groups tfoot')) && /1,057[.]40/.test(await rc.textContent('#hero')), await rc.textContent('#groups tfoot'));
    await rc.click('#groups tr.g[data-i="1"]');
    check('opening a merchant shows its own flags', (await rc.$$('#groups tr.gd tbody tr')).length === 2 && /T0[^]*T2/.test(await rc.textContent('#groups tr.gd')), await rc.textContent('#groups'));
    check('nothing inside the results scrolls down on its own', await rc.evaluate(() => [...document.querySelectorAll('#res *')].every((e) => !(/auto|scroll/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 1))));
    {
      const [dl] = await Promise.all([rc.waitForEvent('download'), rc.click('#dlMer')]);
      const X = require('../rrn-check/vendor/xlsx.full.min.js'), wb = X.read(fs.readFileSync(await dl.path()), { type: 'buffer' }), aoa = X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1 });
      check('Merchant totals: a line per merchant and the total', aoa.length === 5 && aoa[1][0] === 'B' && aoa[1][3] === 900.25 && aoa[4][0] === 'Total' && aoa[4][2] === 4 && aoa[4][3] === 1057.4, aoa);
    }
    await rc.click('#views [data-v="day"]');
    check('by day: newest first, same money', (await lines()).map((l) => l.split('|')[2]).join() === '57.05,900.25,100.10', await lines());
    /* the calendar: loaded, too few, missing, and what just came in */
    const cal = await rc.evaluate(() => {
      const k = IX.pos, D = {};
      for (let i = 1; i <= 9; i++) if (i !== 4) D['2026-12-0' + i] = i === 6 ? 12 : 900;
      IX.pos = { dates: D, meta: {} }; MONTH = '2026-12'; paintDays();
      const c = [...document.querySelectorAll('#dayGrid .dc')].map((e) => e.classList[1]).slice(0, 9).join(), t = document.getElementById('gap').textContent;
      IX.pos = k; MONTH = ''; paintDays();
      return { c, t };
    });
    check('the calendar tells loaded, incomplete and missing days apart', cal.c === 'has,has,has,miss,has,thin,has,has,has' && /up to 09 Dec 2026/.test(cal.t) && /Missing or incomplete: 6 Dec, 4 Dec/.test(cal.t), cal);
    check('…and says which days just came in', /Added in the last 24 hours: 11 Dec/.test(await rc.textContent('#gap')), await rc.textContent('#gap'));
    await rc.evaluate(() => { RES = window.__keep; FST = { bad: true, ok: true, unk: true }; draw(); });
    await rc.click('#views [data-v="all"]');
    check('the buttons add up to the whole file', await rc.evaluate(() => { const t = tally(RES); return t.bad[0] + t.ok[0] + t.unk[0] === FL[ch].rows.length && Math.abs(t.bad[1] + t.ok[1] + t.unk[1] - t.a) < 0.005; }));
    await rc.click('#chsum .chc[data-ch="ecom"]');
    check('the Online card opens the Online tab with its 2 rows', await until(async () => (await rc.getAttribute('.tab[data-ch="ecom"]', 'class')).includes('on') && (await rc.$$('#tb tr')).length === 2 && /Web A/.test(await rc.textContent('#tb'))), await rc.textContent('#tb'));
    check('no script errors in Flags Check', rc.errors.length === 0, rc.errors);
    await rc.close();
    await page.evaluate(() => { location.hash = 'backups'; });
    /* sidebar toggle (wide screen): hides the tool list, then brings it back, and remembers */
    await page.click('#burger');
    check('the menu button hides the tool list', await until(async () => !(await page.isVisible('#rail'))));
    await page.reload(); await until(() => page.isVisible('#app'));
    check('…and it stays hidden after a reload', !(await page.isVisible('#rail')));
    await page.click('#burger');
    check('pressing it again shows the list', await until(() => page.isVisible('#rail')));

    /* ---------- tools stay open when you switch (keep-alive frames) ---------- */
    console.log('Tools stay open');
    {
      const k = await newPage(browser); const pg = k.page;
      await signIn(pg, OWNER); await until(() => pg.isVisible('#app'));
      const fr = (id) => pg.frame({ url: (u) => String(u).includes('/' + id + '/') });
      await pg.evaluate(() => { location.hash = 'ipn-splitter'; });
      check('Instant opens in the portal', await until(async () => { const f = fr('ipn-splitter'); return !!f && !!(await f.$('#tr-edit')); }));
      await fr('ipn-splitter').evaluate(() => { window.__work = 'in progress'; });
      await fr('ipn-splitter').click('#tr-edit');
      await fr('ipn-splitter').fill('#tr-url', 'https://docs.google.com/spreadsheets/d/TRACKERxxxxxxxxxxxxxxxxxxxxx1/edit');
      await fr('ipn-splitter').click('#tr-save');
      check('the Instant tracker link is saved once for the team', await until(() => DB.shared.some((x) => x.tool === 'ipn-splitter' && x.key === 'tracker-sheet' && x.value.sheetId === 'TRACKERxxxxxxxxxxxxxxxxxxxxx1')), DB.shared.filter((x) => x.tool === 'ipn-splitter'));
      check('…and Instant says so', await until(async () => /database|الداتابيز/.test(await fr('ipn-splitter').textContent('#tr-status'))));
      await pg.evaluate(() => { location.hash = 'axispay'; });
      check('a second tool opens in its own frame', await until(async () => !!fr('axispay') && (await pg.$$('#vTool iframe')).length === 2));
      check('only the tool in use is shown', await pg.evaluate(() => [...document.querySelectorAll('#vTool iframe')].filter((f) => !f.hidden).map((f) => f.dataset.tool).join() === 'axispay'));
      await pg.evaluate(() => { location.hash = 'overview'; }); await wait(200);
      await pg.evaluate(() => { location.hash = 'ipn-splitter'; });
      check('coming back to Instant keeps the work as it was (no reload)', await until(async () => (await fr('ipn-splitter').evaluate(() => window.__work)) === 'in progress'));
      check('…and the loading cover is not left on', await until(async () => !(await pg.isVisible('#load'))));
      /* another browser: the link comes from the database, nothing to paste */
      const k2 = await newPage(browser); const p2 = k2.page;
      await signIn(p2, OWNER); await until(() => p2.isVisible('#app'));
      await p2.evaluate(() => { localStorage.removeItem('ipn.tracker.v1'); location.hash = 'ipn-splitter'; });
      const f2 = () => p2.frame({ url: (u) => String(u).includes('/ipn-splitter/') });
      check('a new browser gets the Instant tracker link from the database', await until(async () => !!f2() && (await f2().evaluate(() => (JSON.parse(localStorage.getItem('ipn.tracker.v1') || '{}').sheetId))) === 'TRACKERxxxxxxxxxxxxxxxxxxxxx1'));
      /* a tab opened while the database session was missing finds the link once it is back */
      {
        const auth = await p2.evaluate(() => localStorage.getItem('kfo.auth'));
        await p2.evaluate(() => { localStorage.removeItem('ipn.tracker.v1'); localStorage.removeItem('kfo.auth'); });
        const solo = await k2.ctx.newPage(); solo.errors = []; solo.on('pageerror', (e) => solo.errors.push(e.message));
        await solo.goto(SITE + '/ipn-splitter/'); await solo.waitForSelector('#tr-send');
        check('without the database session the tracker shows no sheet', /No sheet|مفيش شيت/.test(await solo.textContent('#tr-sheet')));
        await solo.evaluate(() => Tracker.send());
        check('…and Send says to sign in, not to paste the link', /portal|البوابة/.test(await solo.textContent('#tr-status')) && (await solo.isHidden('#tr-cfg')), await solo.textContent('#tr-status'));
        await p2.evaluate((a) => localStorage.setItem('kfo.auth', a), auth);
        check('once signed in again (another tab), the link comes from the database by itself', await until(async () => /Instant SettlementTracker/.test(await solo.textContent('#tr-sheet'))), await solo.textContent('#tr-sheet'));
        check('no script errors in the lone Instant tab', solo.errors.length === 0, solo.errors);
        await solo.close();
      }
      /* opening more than the limit closes the one used longest ago */
      const many = ['axispay', 'midlink', 'recondesk', 'rrn-check', 'wallet-reconciliation', 'nbe-online', 'idh-settlement'];
      for (const id of many) { await pg.evaluate((h) => { location.hash = h; }, id); await wait(150); }
      const open = await pg.evaluate(() => PFrames.open());
      check('at most 6 tools stay open; the oldest is closed first', open.length <= 6 && !open.includes('ipn-splitter'), open);
      await pg.click('#signOut');
      check('sign-out closes every open tool', await until(() => pg.evaluate(() => PFrames.open().length === 0 && document.querySelectorAll('#vTool iframe:not([hidden])').length === 0)));
      check('no script errors while switching tools', pg.errors.length === 0 && p2.errors.length === 0, pg.errors.concat(p2.errors));
      await k.ctx.close(); await k2.ctx.close();
    }

    /* ---------- session renewal and sign-out ---------- */
    console.log('Session');
    await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('kfo.auth')); s.expires_at = Date.now() - 1000; localStorage.setItem('kfo.auth', JSON.stringify(s)); });
    const okRenew = await page.evaluate(() => KDB.select('members', { select: 'email', email: 'eq.owner@example.com' }).then((r) => r.length === 1, () => false));
    check('an expired session is renewed on its own', okRenew);
    await page.evaluate(() => { localStorage.setItem('kfo.auth', JSON.stringify(Object.assign(JSON.parse(localStorage.getItem('kfo.auth')), { access_token: 'stale' }))); });
    const ok401 = await page.evaluate(() => KDB.select('members', { select: 'email' }).then(() => true, () => false));
    check('a refused token is renewed and the call retried', ok401);
    await page.click('#signOut');
    check('sign-out clears both sessions', await until(() => page.evaluate(() => !localStorage.getItem('kfo.auth') && !localStorage.getItem('kfo.session'))));

    /* ---------- phone width ---------- */
    console.log('Phone');
    await ctx.close();
    ({ ctx, page } = await newPage(browser, { viewport: { width: 390, height: 844 }, isMobile: true }));
    await signIn(page, OWNER); await until(() => page.isVisible('#app'));
    for (const v of ['overview', 'activity', 'backups', 'access', 'settings']) {
      await page.evaluate((h) => { location.hash = h; }, v); await wait(300);
      const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      check('no sideways overflow on ' + v + ' (Android width)', over <= 1, over);
    }
    check('no script errors on any page', page.errors.length === 0, page.errors);
    await ctx.close();

    /* ---------- the app (PWA: manifest + service worker) ---------- */
    console.log('App');
    const man = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools/app/manifest.webmanifest'), 'utf8'));
    check('manifest: standalone, starts at /tools/', man.display === 'standalone' && man.start_url === '/tools/' && man.scope === '/');
    check('manifest: 192 and 512 icons and a maskable one exist', ['192x192', '512x512'].every((z) => man.icons.some((i) => i.sizes === z)) && man.icons.some((i) => i.purpose === 'maskable') && man.icons.every((i) => fs.existsSync(path.join(ROOT, 'tools/app', i.src))));
    check('portal page links the manifest and the iPhone icon', /rel="manifest" href="app\/manifest\.webmanifest"/.test(html) && /rel="apple-touch-icon"/.test(html));
    const swSrc = fs.readFileSync(path.join(ROOT, 'tools/sw.js'), 'utf8');
    check('service worker never handles other sites (Google, database)', /url\.origin !== self\.location\.origin\) return/.test(swSrc));
    const http = require('http');
    const srv = http.createServer((q, s) => {
      let f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0])); if (f.endsWith(path.sep) || q.url.split('?')[0].endsWith('/')) f = path.join(f, 'index.html');
      if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { s.writeHead(404); return s.end('nf'); }
      s.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); s.end(fs.readFileSync(f));
    });
    await new Promise((r) => srv.listen(0, '127.0.0.1', r));
    const LOCAL = 'http://127.0.0.1:' + srv.address().port;
    const actx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true });
    await actx.route(/^https:\/\//, (r) => r.request().url().startsWith('https://accounts.google.com/gsi/client')
      ? r.fulfill({ status: 200, headers: { 'content-type': 'application/javascript' }, body: FAKE_GSI }) : r.fulfill({ status: 599, body: 'blocked' }));
    const ap = await actx.newPage(); const apErr = [];
    ap.on('pageerror', (e) => apErr.push(e.message));
    await ap.goto(LOCAL + '/tools/');
    const scope = await ap.evaluate(() => navigator.serviceWorker.ready.then((r) => r.scope));
    check('service worker installs for /tools/', scope === LOCAL + '/tools/', scope);
    await ap.reload();
    check('…and controls the portal after a reload', await until(() => ap.evaluate(() => !!navigator.serviceWorker.controller)));
    const inFrame = await ap.evaluate(() => { const f = document.createElement('iframe'); f.src = '../axispay/'; document.body.appendChild(f); return new Promise((r) => f.onload = () => r(!f.contentWindow.navigator.serviceWorker.controller)); });
    check('tools in frames are not handled by it', inFrame);
    await actx.setOffline(true);
    await ap.reload();
    check('offline: the portal shell still opens from the saved copy', await until(() => ap.evaluate(() => !!document.querySelector('link[rel="manifest"]'))));
    await ap.goto(LOCAL + '/tools/not-saved.html').catch(() => {});
    check('offline: a page not saved shows the Arabic "no internet" note', /مفيش إنترنت/.test(await ap.textContent('body')));
    await actx.setOffline(false);
    srv.close(); await actx.close();
    check('no script errors in the app', apErr.length === 0, apErr);

    /* ---------- the Android app's bridge (app-android/…/assets/native.js) ---------- */
    console.log('Android app');
    const shim = fs.readFileSync(path.join(ROOT, 'app-android/app/src/main/assets/native.js'), 'utf8');
    ({ ctx, page } = await newPage(browser, { viewport: { width: 412, height: 892 }, isMobile: true, hasTouch: true }));
    await ctx.addInitScript(() => {
      /* stands in for the app's KFONative (WebMessageListener): answers like MainActivity.java */
      const b64 = (o) => btoa(JSON.stringify(o)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
      window.__calls = [];
      window.KFONative = { onmessage: null, postMessage(str) {
        const m = JSON.parse(str); window.__calls.push(m);
        const reply = (ok, data) => setTimeout(() => this.onmessage({ data: JSON.stringify({ id: m.id, ok, data, error: ok ? undefined : data }) }), 5);
        if (m.op === 'signin') reply(true, { idToken: b64({ alg: 'RS256' }) + '.' + b64({ iss: 'https://accounts.google.com', aud: '70393119624-fcrkknbsubmp2td2o4memo81hp0hiu6r.apps.googleusercontent.com', email: window.__as || 'owner@example.com', email_verified: true, name: 'App user', nonce: m.nonce }) + '.sig', email: 'x' });
        else if (m.op === 'token') reply(true, { token: 'app-token', scope: m.scopes.join(' '), expiresIn: 3300 });
        else reply(true, {});
      } };
    });
    await ctx.addInitScript({ content: shim });
    await page.goto(SITE + '/tools/');
    check('app: Google\'s web script cannot replace the app sign-in', await until(() => page.isVisible('.kfo-gbtn')) && !(await page.$('#fakeGoogle')));
    await page.click('.kfo-gbtn');
    check('app: signs in with the phone account (nonce passed through)', await until(() => page.isVisible('#app')) && await page.evaluate(() => window.__calls.some((c) => c.op === 'signin' && c.nonce)));
    check('app: phone layout with the tab bar', await page.evaluate(() => document.documentElement.classList.contains('m-phone') && getComputedStyle(document.querySelector('.m-tabs')).display === 'flex'));
    const tok = await page.evaluate(() => new Promise((r) => google.accounts.oauth2.initTokenClient({ scope: 'https://www.googleapis.com/auth/spreadsheets openid', callback: r }).requestAccessToken({})));
    check('app: Google access token comes from the phone', tok.access_token === 'app-token' && /spreadsheets/.test(tok.scope));
    await page.evaluate(() => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['a,b\n1,2'], { type: 'text/csv' })); a.download = 'x.csv'; document.body.appendChild(a); a.click(); a.remove(); });
    const sv = await until(() => page.evaluate(() => window.__calls.some((c) => c.op === 'save'))) && await page.evaluate(() => window.__calls.find((c) => c.op === 'save'));
    check('app: a saved file goes to the phone (name, type, bytes)', sv && sv.name === 'x.csv' && sv.mime === 'text/csv' && Buffer.from(sv.b64, 'base64').toString() === 'a,b\n1,2', sv);
    await page.evaluate(() => window.open('https://docs.google.com/x'));
    check('app: other sites open in the phone browser', await page.evaluate(() => window.__calls.some((c) => c.op === 'open' && /docs\.google/.test(c.url))));
    check('no script errors in the app bridge', page.errors.length === 0, page.errors);
    await ctx.close();

    /* ---------- attacks (tools/security.js, database/006) ---------- */
    console.log('Security');
    DB = freshDb(); DB.security_log = [];
    ({ ctx, page } = await newPage(browser));
    for (let i = 1; i <= 3; i++) {
      await signIn(page, STRANGER);
      await until(async () => DB.security_log.length === i && /لسه ما اتضافش|has not been added/.test(await page.textContent('#gErr')));
    }
    check('each refused sign-in is one line in the security log', DB.security_log.length === 3 && DB.security_log.every((r) => r.actor === STRANGER), DB.security_log);
    check('…and the refused account keeps no session', !(await page.evaluate(() => localStorage.getItem('kfo.auth'))));
    await ctx.close();
    DB.security_log.push({ id: 4, at: new Date().toISOString(), kind: 'member_changed', actor: ADMIN, target: EDITOR, detail: 'Viewer → <img src=x id=pwn>' });

    /* a link that points the backups at someone else's sheet */
    const EVIL = 'EVILSHEET_0123456789abcdefghijklmnop';
    ({ ctx, page } = await newPage(browser));
    let asked = [];
    page.on('dialog', (d) => { asked.push(d.message()); d.dismiss(); });
    await page.goto(SITE + '/tools/#s=' + EVIL);
    await page.waitForSelector('#fakeGoogle'); await page.evaluate((e) => { window.__as = e; }, OWNER); await page.click('#fakeGoogle');
    check('a link cannot change the team sheet by itself: it asks, naming the sheet', await until(() => asked.length === 1) && asked[0].includes(EVIL), asked);
    check('…and "no" keeps the team sheet', await page.evaluate((x) => Portal.cfg().sheetId !== x && !Object.keys(localStorage).some((k) => (localStorage.getItem(k) || '').includes(x)), EVIL));
    check('the owner sees an alert: the same account refused 3 times', await until(async () => (await page.isVisible('#secAlert')) && (await page.textContent('#secAlert')).includes(STRANGER)));
    check('…and a permission change someone else made', (await page.textContent('#secAlert')).includes(ADMIN));
    await shot(page, 'security-alert');
    await page.click('#secOpen');
    check('the Access page shows the security log', await until(async () => (await page.isVisible('#secCard')) && (await page.$$('#secTable tbody tr')).length === 4));
    check('log text is shown as text, not HTML', !(await page.$('#pwn')) && (await page.textContent('#secTable')).includes('<img src=x id=pwn>'));
    if (process.env.SHOTS) await page.locator('#secCard').scrollIntoViewIfNeeded();
    await shot(page, 'security-log');
    await page.evaluate(() => { location.hash = 'overview'; }); await page.click('#secSeen');
    check('"seen" clears the alert', await until(async () => !(await page.isVisible('#secAlert'))));
    check('no script errors', page.errors.length === 0, page.errors);

    /* the 12-hour session is over: the database session goes with it */
    await page.evaluate(() => { const x = JSON.parse(localStorage.getItem('kfo.session')); x.exp = Date.now() - 1000; localStorage.setItem('kfo.session', JSON.stringify(x)); });
    await page.reload();
    check('an expired session leaves no database key in the browser', await until(async () => (await page.isVisible('#gate')) && !(await page.evaluate(() => localStorage.getItem('kfo.auth')))));
    await ctx.close();
    ({ ctx, page } = await newPage(browser));
    asked = []; page.on('dialog', (d) => { asked.push(d.message()); d.accept(); });
    await page.goto(SITE + '/tools/#s=' + EVIL);
    await page.waitForSelector('#fakeGoogle'); await page.evaluate((e) => { window.__as = e; }, EDITOR); await page.click('#fakeGoogle');
    await until(() => page.isVisible('#app')); await wait(800);
    check('an editor is not asked and the sheet stays', asked.length === 0 && await page.evaluate((x) => Portal.cfg().sheetId !== x, EVIL), asked);
    check('an editor sees no security log', await page.evaluate(() => document.getElementById('secCard').hidden && document.getElementById('secAlert').hidden));
    await ctx.close();
    ({ ctx, page } = await newPage(browser));
    await page.goto(SITE + '/rrn-check/').catch(() => {});
    check('a tool opened without signing in goes to the portal', await until(() => /\/tools\//.test(page.url())), page.url());
    await ctx.close();

    /* IDH: a link cannot swap a working setup by itself */
    ({ ctx, page } = await newPage(browser));
    await signIn(page, OWNER); await until(() => page.isVisible('#app'));
    await page.evaluate(() => localStorage.setItem('idh.cfg', JSON.stringify({ clientId: 'good.apps.googleusercontent.com', sheetId: 'GOODSHEET_0123456789abcdef' })));
    asked = []; page.on('dialog', (d) => { asked.push(d.message()); d.dismiss(); });
    await page.goto(SITE + '/idh-settlement/#c=evil.apps.googleusercontent.com&s=' + EVIL);
    check('IDH asks before a link changes its records sheet, and "no" keeps it', await until(() => asked.length === 1) && await page.evaluate(() => JSON.parse(localStorage.getItem('idh.cfg')).sheetId === 'GOODSHEET_0123456789abcdef'), asked);
    await page.goto(SITE + '/tools/');
    await page.evaluate(() => localStorage.removeItem('idh.cfg'));
    await page.goto(SITE + '/idh-settlement/#c=good.apps.googleusercontent.com&s=GOODSHEET_0123456789abcdef');
    check('IDH: a team link on a new browser works as before', await until(() => page.evaluate(() => (JSON.parse(localStorage.getItem('idh.cfg')) || {}).sheetId === 'GOODSHEET_0123456789abcdef')) && asked.length === 1, asked);

    /* file names and cells with HTML in them */
    const BAD = '<img src=x id=pwn onerror="window.__pwn=1">';
    await page.goto(SITE + '/rrn-check/'); await page.waitForFunction(() => typeof drawFiles === 'function');
    await page.evaluate((bad) => {
      ch = 'pos';
      FL.pos = { name: bad, rows: [{}], parsed: [{ rrn: bad, store: bad, date: '2026-12-10', a: 5 }] };
      TX.pos = { name: bad, rows: [{}], parsed: [{ rrn: bad, mid: bad, tx: bad, store: bad }] };
      DB.pos.files[bad + '.xlsx'] = { rows: [], hdr: [] }; paintB(); paintC(); drawFiles();
      CORR = [{ rrn: bad, st: 'diff', ftx: bad, fmid: bad, fstore: bad, ctx: bad, cmid: bad, cstore: bad, ca: 1, cdate: '2026-12-10' }]; drawFix();
      RES = [{ st: 'ok', how: [bad], rrn: bad, store: bad, mid: bad, tx: bad, card: bad, auth: bad, sauth: bad, batch: bad, term: bad, date: '2026-12-10', a: 5, seen: { first: '2026-12-10', prev: bad } }];
      FST = { bad: true, ok: true, unk: true }; VIEW = 'merchant'; draw(); window.__groups = document.getElementById('groups').textContent; VIEW = 'all'; draw();
    }, BAD);
    check('Flags Check shows HTML in files as text', !(await page.$('#pwn')) && !(await page.evaluate(() => window.__pwn)) && (await page.textContent('#tb')).includes(BAD) && (await page.evaluate(() => window.__groups)).includes(BAD) && (await page.textContent('#ftb')).includes(BAD) && (await page.textContent('#lA')).includes(BAD));
    await page.goto(SITE + '/midlink/'); await page.waitForFunction(() => typeof paintTable === 'function');
    await page.evaluate((bad) => {
      const res = { mid: bad, store: bad, txid: bad, key: bad, conf: bad };
      RESULT = { sheets: [{ name: bad, head: [bad], headRow: 0, all: [], counts: [0, 0, 0, 1, 0], rows: [{ row: [bad], res }] }] }; activeTab = 0; buildFilters(); paintTable();
      loadHist = () => [{ at: bad, date: bad, target: [bad], portal: [bad], mode: bad, total: 1, exact: 0, merchant: 0, guess: 0, portalRows: 1, portalFrom: bad, portalTo: bad, missing: [{ sheet: bad, file: bad, cells: { [bad]: bad } }] }]; paintHist();
    }, '<b id=pwn>x</b>');
    check('MIDLink shows HTML in files and in its log as text', !(await page.$('#pwn')) && (await page.textContent('#tbody')).includes('<b id=pwn>') && (await page.textContent('#histList')).includes('<b id=pwn>'));
    check('no script errors in the tools', page.errors.length === 0, page.errors);
    await ctx.close();
  } catch (e) {
    failed.push('crashed: ' + e.message); console.log(e);
  } finally { await browser.close(); }
  console.log('\n' + passed + ' passed · ' + failed.length + ' failed');
  process.exit(failed.length ? 1 : 0);
})();
