/* =====================================================================
   Kashier Financial Ops — the portal
   · Sign-in with Google (Sign in with Google button → ID token), swapped
     for a session in the team database (Supabase, see /db.js).
   · Who may use what: the database's members table, enforced there by
     Row Level Security. The portal only draws what the database allows.
   · Every action is recorded in the database's activity table; each
     person's tool data is copied to the records table.
   · The team Google Sheet stays as the backup copy: the owner's or an
     admin's portal writes the log, the access list and the data into it.
   Nothing here is stored on GitHub: no keys, no statements, no data.
   ===================================================================== */
(function () {
'use strict';
var $ = function (id) { return document.getElementById(id); };
var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
var lsGet = function (k, f) { try { var s = localStorage.getItem(k); return s === null ? f : JSON.parse(s); } catch (e) { return f; } };
var lsSet = function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } };
var ico = function (id) { return '<svg><use href="#i-' + id + '"/></svg>'; };

/* ------------------------------ text ------------------------------ */
KFO.addDict('ar', {
  g_h: 'كل أدوات العمليات المالية في لوحة واحدة', g_p: 'مطابقات بنك مصر والمحافظ، التسويات والتحويلات، وسجل لكل اللي اتعمل — للناس اللي صاحب البوابة ضافهم.',
  g_1: 'دخول بحساب Google للي صاحب البوابة ضافهم بس', g_2: 'كل عملية بتتسجل باسم اللي عملها', g_3: 'نسخ احتياطية تلقائية للداتا',
  g_eyebrow: 'تسجيل الدخول', g_title: 'ادخل بحساب Google', g_only: 'للناس اللي صاحب البوابة ضافهم بس', g_btn: 'الدخول بحساب Google',
  g_note: 'بيانات الأدوات بتتحفظ في متصفحك وفي داتابيز الفريق، وشيت الفريق نسخة احتياطية — مش على GitHub.', g_busy: 'بيدخل…',
  save: 'حفظ', newtab: 'تبويب جديد', quick: 'الأكثر استخدامًا', quick_hint: '— النجمة بتثبّت الأداة هنا',
  g_recon: 'المطابقات', g_pay: 'التسويات والتحويلات', g_rec: 'السجلات', recent: 'آخر النشاط', all: 'الكل', loading: 'جارٍ التحميل…',
  tool: 'الأداة', user: 'المستخدم', from: 'من', to: 'إلى', find: 'بحث', more: 'عرض المزيد',
  b_help: 'النسخة الاحتياطية بتشيل داتا أدوات البوابة بس المحفوظة في المتصفح ده (localStorage)، ومبتلمسش داتا أي أبلكيشن تاني على نفس الموقع. بتتعمل تلقائي أول مرة تدخل كل يوم. مكتبة كشوف Flags Check محفوظة جوه الأداة نفسها.',
  b_now: 'نسخة احتياطية دلوقتي', b_cloud: 'رفع نسخة لشيت الفريق', b_arc: 'أرشفة الكشوف والفلاجز في Drive', b_file: 'استرجاع من ملف', b_db: 'استرجاع من الداتابيز',
  s_team: 'شيت الفريق (نسخة احتياطية)', s_team_help: 'الداتابيز هي الأصل. الشيت نسخة احتياطية بيكتبها المالك أو الأدمن من الداتابيز: السجل والصلاحيات وداتا الأدوات. باقي الفريق مش محتاج يتشير معاه.', s_imp: 'نقل من الشيت للداتابيز (مرة واحدة)', s_imp_help: 'بينقل تاب Access وكل سطور Activity القديمة من شيت الفريق للداتابيز. ينفع يتعاد: اللي موجود بيتحدّث، ومفيش سطر بيتكرر.', s_imp_btn: 'انقل دلوقتي',
  s_sheet: 'لينك الشيت أو الـ ID', s_new: 'عمل شيت جديد في الـ Drive', s_link: 'نسخ لينك الفريق', s_google: 'الدخول', s_domain: 'الدومين المسموح', s_out: 'تسجيل الخروج',
  v_overview: 'الرئيسية', v_activity: 'سجل النشاط', v_backups: 'النسخ الاحتياطية', v_settings: 'الإعدادات', v_access: 'الصلاحيات', v_flags: 'الفلاجز',
  x_add: 'إضافة شخص', x_edit: 'تعديل', x_email: 'الإيميل', x_name: 'الاسم', x_role: 'الدور', x_tools: 'الأدوات اللي يفتحها', x_new: 'جديد', x_reload: 'تحديث', x_canadd: 'يقدر يضيف أشخاص (للأدمن والمحرر)', x_invite: 'ابعتله إيميل بالدور والأدوات ولينك البوابة'
});
KFO.addDict('en', {
  g_h: 'Every Financial Ops tool on one dashboard', g_p: 'Banque Misr and wallet reconciliations, settlements and transfers, and a record of everything done — for the people the owner added.',
  g_1: 'Google sign-in, for the people the owner added', g_2: 'Every change is recorded under who made it', g_3: 'Automatic daily backups',
  g_eyebrow: 'Sign in', g_title: 'Sign in with Google', g_only: 'For the people the portal owner added', g_btn: 'Sign in with Google',
  g_note: 'Tool data is kept in your browser and in the team database, with the team sheet as a backup copy — never on GitHub.', g_busy: 'Signing in…',
  save: 'Save', newtab: 'New tab', quick: 'Most used', quick_hint: '— the star pins a tool here',
  g_recon: 'Reconciliation', g_pay: 'Settlements & transfers', g_rec: 'Records', recent: 'Latest activity', all: 'All', loading: 'Loading…',
  tool: 'Tool', user: 'User', from: 'From', to: 'To', find: 'Search', more: 'Show more',
  b_help: 'A backup holds the suite tools’ data saved in this browser (localStorage) and never touches other apps on this site. One is taken automatically on your first visit each day. Flags Check keeps its statement library inside the tool itself.',
  b_now: 'Back up now', b_cloud: 'Upload a backup to the team sheet', b_arc: 'Archive statements and flags to Drive', b_file: 'Restore from file', b_db: 'Restore from the database',
  s_team: 'Team sheet (backup copy)', s_team_help: 'The database is the source. The sheet is a backup copy the owner or an admin writes from it: the log, the access list and the tools’ data. The rest of the team does not need it shared.', s_imp: 'Move from the sheet to the database (once)', s_imp_help: 'Moves the Access tab and every old Activity line from the team sheet into the database. Safe to run again: existing people are updated, no line is doubled.', s_imp_btn: 'Move now',
  s_sheet: 'Sheet link or ID', s_new: 'Create a new sheet in my Drive', s_link: 'Copy team link', s_google: 'Sign-in', s_domain: 'Allowed domain', s_out: 'Sign out',
  v_access: 'Access', x_add: 'Add a person', x_edit: 'Edit', x_email: 'Email', x_name: 'Name', x_role: 'Role', x_tools: 'Tools they can open', x_new: 'New', x_reload: 'Refresh', x_canadd: 'Can add people (Admin and Editor)', x_invite: 'Email them the role, tools and portal link',
  v_overview: 'Overview', v_activity: 'Activity log', v_backups: 'Backups', v_settings: 'Settings', v_flags: 'Flags'
});
var AR = function () { return KFO.lang === 'ar'; };
var L = function (ar, en) { return AR() ? ar : en; };

/* ------------------------------ tools ------------------------------ */
/* Morning Settlement is retired; its AxisPay part is its own tool now. */
var TOOLS = [
  { id: 'recondesk', g: 'recon', icon: 'bank', n: 'BM Reconciliation', was: ['ReconDesk'], ar: 'مطابقة بنك مصر', en: 'Banque Misr · POS 120 · Online 73 · PSP 074', keys: /^rd\./ },
  { id: 'wallet-reconciliation', g: 'recon', icon: 'wallet', n: 'Wallets', ar: 'مطابقة المحافظ', en: 'Orange · Etisalat wallets', keys: /^wallet-recon/ },
  { id: 'rrn-check', g: 'recon', icon: 'search', n: 'Flags Check', was: ['RRN Check'], ar: 'فحص الفلاجز', en: 'Flags against bank statements', keys: /^rrn/ },
  { id: 'midlink', g: 'recon', icon: 'link', n: 'MIDLink', ar: 'ربط الميدات', en: 'BNPL & wallet MIDs', keys: /^midlink\./ },
  { id: 'event-settlement', g: 'pay', icon: 'cal', n: 'Event Settlement', ar: 'تسوية الإيفنتات', en: 'Per-TID vendor payouts', keys: /^es\./ },
  { id: 'ipn-splitter', g: 'pay', icon: 'bolt', n: 'Instant (IPN)', ar: 'التحويلات اللحظية', en: 'Banque Misr instant bulk payments', keys: /^kashier_ipn/ },
  { id: 'idh-settlement', g: 'pay', icon: 'lab', n: 'IDH Settlement', ar: 'تسوية IDH', en: 'Almokhtabar & Alborg', keys: /^idh\./ },
  { id: 'axispay', g: 'pay', icon: 'axis', n: 'AxisPay', ar: 'تحويل AxisPay', en: 'Daily Banque Misr transfer', keys: /^axispay\./ },
  { id: 'bm-payout-recon', g: 'recon', icon: 'bank', n: 'BM Payout Recon', ar: 'مطابقة Payouts بنك مصر', en: 'ACC 026 · RTN & Credited Amounts', keys: /^bmpr\./ },
  { id: 'nbe-online', g: 'recon', icon: 'web', n: 'NBE Reconciliation', was: ['NBE Recon', 'NBE Online'], ar: 'مطابقة الأهلي', en: 'NBE · Online (MPI) & POS', keys: /^nbe\./ }
];
var VIEWS = { overview: { icon: 'grid', t: 'v_overview' }, activity: { icon: 'list', t: 'v_activity' }, backups: { icon: 'safe', t: 'v_backups' }, access: { icon: 'users', t: 'v_access' }, settings: { icon: 'gear', t: 'v_settings' }, flags: { icon: 'check', t: 'v_flags' } };
var RETIRED = { 'morning-settlement': 'axispay' };
var tool = function (id) { for (var i = 0; i < TOOLS.length; i++) if (TOOLS[i].id === id) return TOOLS[i]; return null; };
var sub = function (t) { return AR() ? t.ar : t.en; };
/* keys that are look-and-feel, not work */
var QUIET = /^(kfo\.|kfo-)|theme|\.lang$|^rd\.(ui|lang|acct|init)$|^wallet-recon-provider$|^midlink\.lang$|^rrntheme$/;
var toolOfKey = function (k) { for (var i = 0; i < TOOLS.length; i++) if (TOOLS[i].keys.test(k)) return TOOLS[i].id; return /^morningSettlement/.test(k) ? 'morning-settlement' : 'other'; };
/* Only the suite's own data. This site also hosts other apps (with their own
   data and sign-in tokens): those are never backed up, restored, recorded or
   sent to the team sheet. */
var SECRET_KEY = /tok(en)?|jwt|secret|session|passw|auth/i, PORTAL_KEEP = /^kfo\.(ui|portal\.prefs|portal\.cfg)$/;
var isSuiteKey = function (k) { return !!k && !SECRET_KEY.test(k) && (toolOfKey(k) !== 'other' || PORTAL_KEEP.test(k)); };

/* ------------------------------ config ------------------------------ */
var CFG_KEY = 'kfo.portal.cfg', PREF_KEY = 'kfo.portal.prefs';
/* The portal's own Google sign-in app ("Kashier Financial Ops"). It takes any
   Google account; the Access tab of the team sheet decides who gets in. Tools
   with their own Google app (Event Settlement, IDH) keep theirs. A client ID
   is public by design: Google only accepts it from this site's address. */
var PORTAL_CLIENT = '70393119624-fcrkknbsubmp2td2o4memo81hp0hiu6r.apps.googleusercontent.com';
var DEFAULT_SHEET = '1tiE3IZQcA_hUkLUFw1t8I6kvWZN0p4ZNe8hmTJoVqB4';
function loadCfg() {
  var c = lsGet(CFG_KEY, {}) || {};
  return { clientId: PORTAL_CLIENT, sheetId: c.sheetId || DEFAULT_SHEET };
}
var cfg = loadCfg();
var saveCfg = function () { lsSet(CFG_KEY, cfg); };
/* team link: /tools/#s=<sheet> (an old #c=<client> is ignored). A link never
   changes the sheet by itself: askSheet() asks an Owner/Admin after sign-in. */
var linkSheet = '';
(function teamLink() {
  var m = /[#&]c=([^&]+)/.exec(location.hash), s = /[#&]s=([^&]+)/.exec(location.hash);
  if (!m && !s) return;
  if (s && /^[A-Za-z0-9_-]{20,100}$/.test(s[1]) && s[1] !== cfg.sheetId) linkSheet = s[1];
  history.replaceState(null, '', location.pathname + location.search);
})();
var prefs = lsGet(PREF_KEY, { pins: [] }) || { pins: [] };
var savePrefs = function () { lsSet(PREF_KEY, prefs); };
var idFrom = function (v) { var m = /\/d\/([A-Za-z0-9_-]{20,})/.exec(v || ''); return m ? m[1] : String(v || '').trim(); };

/* ------------------------------ Google ------------------------------ */
var SHEETS_SCOPE = 'https://www.googleapis.com/auth/spreadsheets';
var DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';   // only files the portal makes: the yearly archive
var SCOPES = SHEETS_SCOPE + ' ' + DRIVE_SCOPE + ' openid email profile';
var TOK_KEY = 'kfo.portal.tok';
var auth = { token: null, exp: 0, scope: '', tc: null, pending: null };
(function restoreToken() {
  try { var t = JSON.parse(sessionStorage.getItem(TOK_KEY) || 'null'); if (t && t.exp > Date.now() + 60000) { auth.token = t.token; auth.exp = t.exp; auth.scope = t.scope || ''; } } catch (e) {}
})();
var gReady = function () { return !!(window.google && google.accounts && google.accounts.oauth2); };
var tokenValid = function () { return !!auth.token && Date.now() < auth.exp - 60000; };
/* Google's consent screen lets people untick a permission; without Sheets the portal cannot check the Access list */
var hasSheets = function () { return String(auth.scope || '').split(' ').indexOf(SHEETS_SCOPE) >= 0; };
function tokenClient() {
  if (auth.tc) return auth.tc;
  var opts = {
    client_id: PORTAL_CLIENT, scope: SCOPES,
    callback: function (r) {
      var p = auth.pending; auth.pending = null; if (!p) return;
      if (r.error) { p.reject(new Error(r.error_description || r.error)); return; }
      auth.token = r.access_token; auth.exp = Date.now() + (Number(r.expires_in) || 3600) * 1000; auth.scope = r.scope || SCOPES;
      try { sessionStorage.setItem(TOK_KEY, JSON.stringify({ token: auth.token, exp: auth.exp, scope: auth.scope })); } catch (e) {}
      p.resolve(auth.token);
    },
    error_callback: function (err) {
      var p = auth.pending; auth.pending = null; if (!p) return;
      p.reject(new Error(err && err.type === 'popup_closed' ? L('اتقفلت نافذة الدخول قبل ما تخلص.', 'The sign-in window was closed before finishing.')
        : err && err.type === 'popup_failed_to_open' ? L('المتصفح منع نافذة الدخول. اسمح بالـ pop-ups للموقع ده.', 'The browser blocked the sign-in window. Allow pop-ups for this site.')
        : (err && err.message) || L('الدخول ما نجحش.', 'Sign-in failed.')));
    }
  };
  return (auth.tc = google.accounts.oauth2.initTokenClient(opts));
}
/** Must run inside a click: it opens Google's window. */
function requestToken(choose, extra) {
  return new Promise(function (res, rej) {
    if (!gReady()) { rej(new Error(L('Google sign-in ما اتحملش. اتأكد من النت واعمل reload.', 'Google sign-in did not load. Check the connection and reload.'))); return; }
    auth.pending = { resolve: res, reject: rej };
    var o = { prompt: choose ? 'select_account' : '', login_hint: me() ? me().email : undefined }; if (extra) o.scope = SCOPES + ' ' + extra;
    tokenClient().requestAccessToken(o);
  });
}
function userInfo() {
  return fetch('https://www.googleapis.com/oauth2/v3/userinfo', { headers: { Authorization: 'Bearer ' + auth.token } })
    .then(function (r) { if (!r.ok) throw new Error('userinfo ' + r.status); return r.json(); });
}
function dropToken() {
  try { if (auth.token && gReady()) google.accounts.oauth2.revoke(auth.token, function () {}); } catch (e) {}
  auth.token = null; auth.exp = 0; auth.scope = '';
  try { sessionStorage.removeItem(TOK_KEY); } catch (e) {}
}

/* ------------------------------ Sheets ------------------------------ */
/* Same calls and the same friendly errors as IDH Settlement's client. */
var TABS = { Activity: ['Time (Cairo)', 'User', 'Tool', 'Action', 'Detail', 'ID'], Backups: ['Backup ID', 'Part', 'Parts', 'Time (Cairo)', 'User', 'Keys', 'Bytes', 'Data'] };
var wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
function sheetsErr(status, msg) {
  var e = new Error(status === 401 ? L('الدخول على Google انتهى. اضغط إعادة الاتصال.', 'Your Google sign-in expired. Reconnect.')
    : status === 403 ? L('حسابك مش قادر يفتح أو يعدّل شيت الفريق. اطلب من صاحبه يشيره معاك Editor.', 'Your account cannot open or edit the team sheet. Ask its owner to share it with you as Editor.')
    : status === 404 ? L('شيت الفريق مش موجود. راجع اللينك في الإعدادات.', 'Team sheet not found. Check the link in Settings.')
    : status === 429 ? L('Google بيحد الطلبات دلوقتي. استنى دقيقة.', 'Google is limiting requests right now. Wait a minute.')
    : 'Google Sheets (' + status + '): ' + msg);
  e.status = status; return e;
}
function sheets(method, path, query, body, attempt) {
  attempt = attempt || 0;
  var qs = Object.keys(query || {}).map(function (k) { return [].concat(query[k]).map(function (x) { return encodeURIComponent(k) + '=' + encodeURIComponent(x); }).join('&'); }).join('&');
  var url = 'https://sheets.googleapis.com/v4/spreadsheets' + (path ? '/' + path : '') + (qs ? '?' + qs : '');
  var h = { Authorization: 'Bearer ' + auth.token }; if (body !== undefined) h['Content-Type'] = 'application/json';
  return fetch(url, { method: method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) }).then(function (r) {
    if (r.ok) return r.json();
    return r.text().then(function (t) {
      var msg = t; try { msg = JSON.parse(t).error.message || t; } catch (e) {}
      if ((r.status === 429 || (method === 'GET' && r.status >= 500)) && attempt < 3) return wait(800 * Math.pow(2, attempt)).then(function () { return sheets(method, path, query, body, attempt + 1); });
      throw sheetsErr(r.status, msg);
    });
  });
}
var sh = {
  meta: function (id) { return sheets('GET', encodeURIComponent(id), { fields: 'spreadsheetId,properties.title,sheets.properties(sheetId,title)' }); },
  get: function (id, ranges) { return sheets('GET', encodeURIComponent(id) + '/values:batchGet', { ranges: ranges, valueRenderOption: 'UNFORMATTED_VALUE' }).then(function (j) { return j.valueRanges || []; }); },
  update: function (id, data) { return sheets('POST', encodeURIComponent(id) + '/values:batchUpdate', null, { valueInputOption: 'RAW', data: data }); },
  append: function (id, range, values) { return sheets('POST', encodeURIComponent(id) + '/values/' + encodeURIComponent(range) + ':append', { valueInputOption: 'RAW', insertDataOption: 'INSERT_ROWS' }, { values: values }); },
  clear: function (id, ranges) { return sheets('POST', encodeURIComponent(id) + '/values:batchClear', null, { ranges: ranges }); },
  batch: function (id, requests) { return sheets('POST', encodeURIComponent(id) + ':batchUpdate', null, { requests: requests }); },
  create: function (title) {
    return sheets('POST', '', null, { properties: { title: title }, sheets: Object.keys(TABS).map(function (t) { return { properties: { title: t, gridProperties: { frozenRowCount: 1 } } }; }) })
      .then(function (s) { return sh.update(s.spreadsheetId, Object.keys(TABS).map(function (t) { return { range: t + '!A1', values: [TABS[t]] }; })).then(function () { return s.spreadsheetId; }); });
  },
  /** adds a missing tab or header row, so a blank sheet made by hand works too */
  ensure: function (id) {
    return sh.meta(id).then(function (m) {
      var have = (m.sheets || []).map(function (s) { return s.properties.title; });
      var add = Object.keys(TABS).filter(function (t) { return have.indexOf(t) < 0; });
      return (add.length ? sh.batch(id, add.map(function (t) { return { addSheet: { properties: { title: t, gridProperties: { frozenRowCount: 1 } } } }; })) : Promise.resolve())
        .then(function () { return sh.get(id, Object.keys(TABS).map(function (t) { return t + '!A1:H1'; })); })
        .then(function (vr) {
          var fix = [];
          Object.keys(TABS).forEach(function (t, i) { if (!((vr[i] && vr[i].values && vr[i].values[0]) || []).length) fix.push({ range: t + '!A1', values: [TABS[t]] }); });
          return fix.length ? sh.update(id, fix) : null;
        }).then(function () { return m.properties && m.properties.title; });
    });
  }
};

/* ------------------------------ access ------------------------------ */
/* Who may use what lives in the database's members table: one row per
   email, a role and the tools ticked for them. Owner and Admin use every
   tool; an Editor works in the ticked tools; a Viewer sees their records
   only. Only the Owner adds, changes or stops people. The database enforces
   it (RLS); the team sheet's Access tab is a copy the owner's portal writes
   (and, once, the source the owner moves into the database). */
var ROLES = ['Owner', 'Admin', 'Editor', 'Viewer', 'Disabled'];
var ACCESS_HEAD = ['Email', 'Name', 'Role'].concat(TOOLS.map(function (t) { return t.n; })).concat(['Updated by', 'Updated at (Cairo)']);
var colL = function (i) { var s = ''; i++; while (i) { var m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
var qt = function (t) { return "'" + String(t).replace(/'/g, "''") + "'"; };
var truthy = function (v) { return v === true || /^(true|yes|y|1|✓|✔|x)$/i.test(String(v == null ? '' : v).trim()); };
var roleName = function (r) { return L({ Owner: 'المالك', Admin: 'أدمن', Editor: 'محرر', Viewer: 'مشاهد', Disabled: 'موقوف' }[r] || r, r); };
var cleanHead = function (head) { return (head || []).map(function (h) { return String(h == null ? '' : h).trim(); }); };
var toolCol = function (t, head) { var i = head.indexOf(t.n); (t.was || []).forEach(function (w) { if (i < 0) i = head.indexOf(w); }); return i; };
var toolOfHead = function (h) { return TOOLS.filter(function (x) { return x.n === h || (x.was || []).indexOf(h) >= 0; })[0]; };
/* the sheet's Access tab: Email, Name, Role first, every tool column found by its header */
function parseAccess(rows, head) {
  head = cleanHead(head);
  var col = function (name, fallback) { return head.length ? head.indexOf(name) : fallback; };
  var tc = TOOLS.map(function (t, j) { return head.length ? toolCol(t, head) : 3 + j; });
  var byC = col('Updated by', 3 + TOOLS.length), atC = col('Updated at (Cairo)', 4 + TOOLS.length);
  return (rows || []).map(function (r, i) {
    var email = String(r[0] || '').trim().toLowerCase(); if (!email) return null;
    var want = String(r[2] || '').trim().toLowerCase();
    var role = want ? (ROLES.filter(function (x) { return x.toLowerCase() === want; })[0] || 'Disabled') : 'Editor';   // a typo never grants more
    var tools = TOOLS.filter(function (t, j) { return tc[j] >= 0 && truthy(r[tc[j]]); }).map(function (t) { return t.id; });
    return { row: i + 2, email: email, name: String(r[1] || ''), role: role, tools: tools, by: byC >= 0 ? String(r[byC] || '') : '', at: atC >= 0 ? String(r[atC] || '') : '' };
  }).filter(Boolean);
}
function grantOf(p) {
  if (!p || p.role === 'Disabled' || ROLES.indexOf(p.role) < 0) return null;
  var all = p.role === 'Owner' || p.role === 'Admin';
  return { role: p.role, tools: all ? TOOLS.map(function (t) { return t.id; }) : p.tools.filter(tool), canAdd: !!p.canAdd && (p.role === 'Admin' || p.role === 'Editor') };
}
var canManage = function (s) { s = s || me(); return !!s && s.role === 'Owner'; };   // only the owner adds, changes or stops people
/* the Owner, or an Admin/Editor the Owner allowed to add people (database/003 checks the same) */
var canAddPeople = function (s) { s = s || me(); return !!s && (s.role === 'Owner' || (!!s.canAdd && (s.role === 'Admin' || s.role === 'Editor'))); };
var LEVEL = { Owner: 4, Admin: 3, Editor: 2, Viewer: 1, Disabled: 0 };
var canBackup = function (s) { s = s || me(); return !!s && (s.role === 'Owner' || s.role === 'Admin'); };   // who writes the team sheet copy
var canSee = function (id, s) { s = s || me(); return !!s && (s.tools || []).indexOf(id) >= 0; };
var canUse = function (id, s) { s = s || me(); return canSee(id, s) && s.role !== 'Viewer'; };
var visibleTools = function () { return TOOLS.filter(function (t) { return canSee(t.id); }); };
/** a person's row in the sheet's column order (null leaves a column the owner added as it is) */
function accessRow(email, name, role, tools, by, head, at) {
  var cols = cleanHead(head); if (!cols.length) cols = ACCESS_HEAD;
  return cols.map(function (h, i) {
    if (i === 0) return email; if (i === 1) return name || ''; if (i === 2) return role;
    var t = toolOfHead(h); if (t) return tools.indexOf(t.id) >= 0;
    if (h === 'Updated by') return by || ''; if (h === 'Updated at (Cairo)') return at || KFO.cairo();
    return null;
  });
}
function denied(msg) { var e = new Error(msg); e.denied = true; return e; }
/** the sheet's Access tab (the copy, or the source of the one-time move) */
async function readAccess() {
  var vr = await sh.get(cfg.sheetId, ['Access!A1:' + colL(Math.max(ACCESS_HEAD.length + 4, 20))]);
  var rows = (vr[0] && vr[0].values) || [];
  return { head: rows[0] || [], people: parseAccess(rows.slice(1), rows[0] || []) };
}

/* ------------------------------ database ------------------------------ */
/** the same error, in words a person can act on */
function dbErr(e) {
  if (!e || e.denied) return e;
  var m = e.status === 401 ? L('الدخول على الداتابيز انتهى. ادخل تاني.', 'Your database sign-in ended. Sign in again.')
    : e.status === 403 || e.code === '42501' ? L('الداتابيز رفضت الطلب ده: مالكش صلاحية عليه.', 'The database refused this: you do not have access to it.')
    : e.status === 429 ? L('الداتابيز بتحد الطلبات دلوقتي. استنى دقيقة.', 'The database is limiting requests right now. Wait a minute.')
    : !e.status ? L('مفيش اتصال بالداتابيز. اتأكد من النت.', 'Cannot reach the database. Check the connection.')
    : L('الداتابيز رفضت الطلب (' + e.status + '). جرّب تاني.', 'The database could not do this (' + e.status + '). Try again.');
  if (e.status && [401, 403, 429].indexOf(e.status) < 0) console.warn('database', e.status, e.code);   // the code only, for support
  var x = new Error(m); x.status = e.status; x.code = e.code; return x;
}
var MEMBER_COLS = 'email,name,role,tools,updated_by,updated_at', HAS_CAN_ADD = true;
var memberCols = function () { return MEMBER_COLS + (HAS_CAN_ADD ? ',can_add' : ''); };
/* reads members; before database/003 there is no can_add column, so ask again without it */
async function selMembers(q) {
  q.select = memberCols();
  try { return await KDB.select('members', q); }
  catch (e) { if (HAS_CAN_ADD && (e.code === '42703' || /can_add/.test(e.message || ''))) { HAS_CAN_ADD = false; q.select = memberCols(); return await KDB.select('members', q); } throw e; }
}
function memberOf(r) {
  return r ? { email: String(r.email || '').toLowerCase(), name: r.name || '', role: r.role, tools: (r.tools || []).filter(tool),
               canAdd: !!r.can_add, by: r.updated_by || '', at: r.updated_at ? KFO.cairo(Date.parse(r.updated_at)) : '' } : null;
}
async function readMembers() {
  try { return (await selMembers({ order: 'email.asc' })).map(memberOf); } catch (e) { throw dbErr(e); }
}
var notAdded = function (email) { return L('حسابك ' + email + ' لسه ما اتضافش على البوابة. اطلب access من صاحبها.', email + ' has not been added to the portal yet. Ask its owner for access.'); };
/** the signed-in person's grant from the members table, or a refusal the gate shows as it is */
async function accessFor(email) {
  var rows;
  try { rows = await selMembers({ email: 'eq.' + email }); } catch (e) { throw dbErr(e); }
  var p = memberOf(rows[0]), g = grantOf(p);
  if (!g) throw denied(p ? L('صلاحيتك على البوابة متوقفة. كلّم صاحبها.', 'Your access to the portal is paused. Talk to its owner.') : notAdded(email));
  g.name = p.name; return g;
}
/* the grant is read again on every visit and every few minutes */
async function refreshAccess() {
  var s = me(); if (!s || !KDB.session()) return;
  try {
    var g = await accessFor(s.email);
    if (g.role !== s.role || g.tools.join() !== (s.tools || []).join() || !!g.canAdd !== !!s.canAdd) { s.role = g.role; s.tools = g.tools; s.canAdd = !!g.canAdd; lsSet(KFO.SESSION, s); renderNav(); go(); }
  } catch (e) {
    if (e.denied || e.status === 401) {
      await KDB.signOut(); endSession(); PFrames.clear();
      showGate(e.denied ? L('صلاحيتك على البوابة اتغيرت أو اتشالت. ادخل تاني أو كلّم صاحبها.', 'Your access to the portal changed or was removed. Sign in again or talk to its owner.') : e.message);
    }
  }
}
setInterval(function () { if (me()) refreshAccess(); }, 5 * 60000);

/* ------------------------------ sheet layout ------------------------------ */
var rgb = function (h) { return { red: parseInt(h.slice(1, 3), 16) / 255, green: parseInt(h.slice(3, 5), 16) / 255, blue: parseInt(h.slice(5, 7), 16) / 255 }; };
function tabLook(sid, n, banding, money, head) {
  var r = [
    { repeatCell: { range: { sheetId: sid, startRowIndex: 0, endRowIndex: 1 }, cell: { userEnteredFormat: { backgroundColor: rgb('#0B3B2C'), textFormat: { bold: true, foregroundColor: rgb('#FFFFFF') }, verticalAlignment: 'MIDDLE' } }, fields: 'userEnteredFormat(backgroundColor,textFormat,verticalAlignment)' } },
    { updateSheetProperties: { properties: { sheetId: sid, gridProperties: { frozenRowCount: 1 }, tabColorStyle: { rgbColor: rgb('#0C7A58') } }, fields: 'gridProperties.frozenRowCount,tabColorStyle' } },
    { updateDimensionProperties: { range: { sheetId: sid, dimension: 'ROWS', startIndex: 0, endIndex: 1 }, properties: { pixelSize: 30 }, fields: 'pixelSize' } },
    { updateDimensionProperties: { range: { sheetId: sid, dimension: 'COLUMNS', startIndex: 0, endIndex: n }, properties: { pixelSize: 150 }, fields: 'pixelSize' } },
    { setBasicFilter: { filter: { range: { sheetId: sid, startRowIndex: 0, startColumnIndex: 0, endColumnIndex: n } } } }
  ];
  if (banding) r.push({ addBanding: { bandedRange: { range: { sheetId: sid, startRowIndex: 0, startColumnIndex: 0, endColumnIndex: n }, rowProperties: { headerColor: rgb('#0B3B2C'), firstBandColor: rgb('#FFFFFF'), secondBandColor: rgb('#F1F4F2') } } } });
  (money || []).forEach(function (c) {
    var j = (head || []).indexOf(c); if (j < 0) return;
    r.push({ repeatCell: { range: { sheetId: sid, startRowIndex: 1, startColumnIndex: j, endColumnIndex: j + 1 }, cell: { userEnteredFormat: { numberFormat: { type: 'NUMBER', pattern: '#,##0.00' } } }, fields: 'userEnteredFormat.numberFormat' } });
  });
  return r;
}
var LAYOUT_FIELDS = 'properties.title,sheets(properties(sheetId,title,index),protectedRanges(protectedRangeId,editors,range),bandedRanges(bandedRangeId))';
/** Owner's first visit (or an older sheet): every tab, header, look, check box
    and the lock on Access. Safe to run again. */
async function setupSheet(u) {
  var id = cfg.sheetId, email = String(u.email || '').toLowerCase();
  var m = await sheets('GET', encodeURIComponent(id), { fields: LAYOUT_FIELDS });
  var by = {}; (m.sheets || []).forEach(function (x) { by[x.properties.title] = x; });
  var add = ['Overview', 'Access', 'Activity', 'Backups'].map(function (t, i) { return by[t] ? null : { addSheet: { properties: { title: t, index: i } } }; }).filter(Boolean);
  if (add.length) (await sh.batch(id, add)).replies.forEach(function (x) { if (x.addSheet) by[x.addSheet.properties.title] = { properties: x.addSheet.properties, protectedRanges: [], bandedRanges: [] }; });
  var hv = await sh.get(id, ['Access!A1:A1', 'Activity!A1:A1', 'Backups!A1:A1', 'Access!A2:A']);
  var put = [];
  if (!(hv[0] && hv[0].values)) put.push({ range: 'Access!A1', values: [ACCESS_HEAD] });
  if (!(hv[1] && hv[1].values)) put.push({ range: 'Activity!A1', values: [TABS.Activity] });
  if (!(hv[2] && hv[2].values)) put.push({ range: 'Backups!A1', values: [TABS.Backups] });
  if (!((hv[3] && hv[3].values) || []).some(function (r) { return r[0]; })) put.push({ range: 'Access!A2', values: [accessRow(email, u.name || '', 'Owner', TOOLS.map(function (t) { return t.id; }), email)] });
  if (put.length) await sh.update(id, put);
  var fx = [];
  [['Access', ACCESS_HEAD.length], ['Activity', TABS.Activity.length], ['Backups', TABS.Backups.length]].forEach(function (x) {
    var t = by[x[0]]; fx = fx.concat(tabLook(t.properties.sheetId, x[1], !(t.bandedRanges || []).length));
  });
  var acc = by.Access.properties.sheetId;
  fx.push({ setDataValidation: { range: { sheetId: acc, startRowIndex: 1, endRowIndex: 500, startColumnIndex: 2, endColumnIndex: 3 }, rule: { condition: { type: 'ONE_OF_LIST', values: ROLES.map(function (r) { return { userEnteredValue: r }; }) }, strict: true, showCustomUi: true } } });
  fx.push({ setDataValidation: { range: { sheetId: acc, startRowIndex: 1, endRowIndex: 500, startColumnIndex: 3, endColumnIndex: 3 + TOOLS.length }, rule: { condition: { type: 'BOOLEAN' } } } });
  fx.push({ updateDimensionProperties: { range: { sheetId: acc, dimension: 'COLUMNS', startIndex: 0, endIndex: 1 }, properties: { pixelSize: 230 }, fields: 'pixelSize' } });
  fx.push({ updateDimensionProperties: { range: { sheetId: acc, dimension: 'COLUMNS', startIndex: 3, endIndex: 3 + TOOLS.length }, properties: { pixelSize: 118 }, fields: 'pixelSize' } });
  fx.push({ updateDimensionProperties: { range: { sheetId: by.Activity.properties.sheetId, dimension: 'COLUMNS', startIndex: 4, endIndex: 5 }, properties: { pixelSize: 420 }, fields: 'pixelSize' } });
  if (!(by.Access.protectedRanges || []).length) fx.push({ addProtectedRange: { protectedRange: { range: { sheetId: acc }, description: 'Access: only the owner changes who gets in', editors: { users: [email] } } } });
  await sh.batch(id, fx);
  await writeOverview(id, Object.keys(by), by.Overview.properties.sheetId, true);
}
/* the cover tab: what each tab holds, live row counts and last save */
var TAB_ABOUT = { Access: 'Who can sign in, their role and their tools. Edit here or from the portal.', Activity: 'Every action in the portal and the tools: who, what, when.', Backups: 'Full JSON copies of each person’s tool data, for an exact restore.', Settings: 'Each tool’s settings, per person.', 'NBE Online': 'NBE Online (MPI) reconciliations: one row per statement date — merchant statement against the bank, with the exceptions.', 'NBE POS': 'NBE POS reconciliations: one row per statement date — merchant statement against the bank, with the exceptions.', 'NBE follow-up': 'NBE MIDs to chase with the bank: not paid, amount differs or missing from the merchant statement — sent or not, and when.', 'NBE not matched': 'Kashier NOT_MATCHED transactions from the NBE statements: still searching, matched, or sent to Finance.' };
async function writeOverview(id, tabs, sid, look) {
  var order = ['Access', 'Activity'].concat(tabs.filter(function (t) { return ['Overview', 'Access', 'Activity', 'Backups'].indexOf(t) < 0; }).sort()).concat(['Backups']).filter(function (t) { return tabs.indexOf(t) >= 0; });
  var rows = order.map(function (t) {
    var dataTab = ['Access', 'Activity', 'Backups'].indexOf(t) < 0;
    var col = t === 'Activity' ? 'A' : t === 'Backups' ? 'D' : dataTab ? 'C' : '';
    var rg = col ? qt(t) + '!' + col + '2:' + col : '';
    var last = col ? '=IFERROR(SORTN(FILTER(' + rg + ',' + rg + '<>""),1,0,1,FALSE),"")' : '';
    return [t, '=COUNTA(' + qt(t) + '!A2:A)', last, TAB_ABOUT[t] || (t + ' data — one row per record, per person.')];
  });
  /* one write that also blanks the rows below, so the cover never shows empty while it updates */
  var cover = [['Kashier · Financial Ops — portal records', '', '', ''], ['Kept by the portal (technicalteam774.github.io/tools). Please don’t rename the tabs; add your own columns at the end if you need them.', '', '', ''], ['', '', '', ''], ['Tab', 'Rows', 'Last saved (Cairo)', 'What it holds']].concat(rows);
  while (cover.length < 60) cover.push(['', '', '', '']);
  await sheets('POST', encodeURIComponent(id) + '/values:batchUpdate', null, { valueInputOption: 'USER_ENTERED', data: [{ range: 'Overview!A1:D60', values: cover }] });
  if (look && sid !== undefined) await sh.batch(id, [
    { repeatCell: { range: { sheetId: sid, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: 1 }, cell: { userEnteredFormat: { textFormat: { bold: true, fontSize: 16, foregroundColor: rgb('#0B3B2C') } } }, fields: 'userEnteredFormat.textFormat' } },
    { repeatCell: { range: { sheetId: sid, startRowIndex: 1, endRowIndex: 2, startColumnIndex: 0, endColumnIndex: 1 }, cell: { userEnteredFormat: { textFormat: { italic: true, foregroundColor: rgb('#54635C') } } }, fields: 'userEnteredFormat.textFormat' } },
    { repeatCell: { range: { sheetId: sid, startRowIndex: 3, endRowIndex: 4, startColumnIndex: 0, endColumnIndex: 4 }, cell: { userEnteredFormat: { backgroundColor: rgb('#0B3B2C'), textFormat: { bold: true, foregroundColor: rgb('#FFFFFF') } } }, fields: 'userEnteredFormat(backgroundColor,textFormat)' } },
    { updateDimensionProperties: { range: { sheetId: sid, dimension: 'COLUMNS', startIndex: 0, endIndex: 1 }, properties: { pixelSize: 190 }, fields: 'pixelSize' } },
    { updateDimensionProperties: { range: { sheetId: sid, dimension: 'COLUMNS', startIndex: 2, endIndex: 3 }, properties: { pixelSize: 160 }, fields: 'pixelSize' } },
    { updateDimensionProperties: { range: { sheetId: sid, dimension: 'COLUMNS', startIndex: 3, endIndex: 4 }, properties: { pixelSize: 520 }, fields: 'pixelSize' } },
    { updateSheetProperties: { properties: { sheetId: sid, tabColorStyle: { rgbColor: rgb('#0B3B2C') }, gridProperties: { hideGridlines: true } }, fields: 'tabColorStyle,gridProperties.hideGridlines' } }
  ]);
}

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
  var ST = { open: 'Searching', matched: 'Matched', finance: 'Sent to Finance', dropped: 'Left out (duplicate / PSP)' };
  return { head: ['Channel', 'Statement date', 'MID', 'Merchant', 'Card', 'Trans. date', 'Approval', 'Amount (EGP)', 'Net (EGP)', 'Status', 'Kashier transaction', 'Kashier row ID', 'Found (Cairo)', 'Matched (Cairo)', 'Sent to Finance (Cairo)', 'By'],
    money: ['Amount (EGP)', 'Net (EGP)'],
    rows: Object.keys(nm || {}).sort().map(function (k) {
      var x = nm[k] || {};
      return { key: k, cells: [NBE_CH[x.ch] || x.ch || '', x.sd || '', String(x.raw || x.mid || '').replace(/^MER/i, ''), x.name || '', x.card || '', x.td || '', x.appr || '', c(x.amt), c(x.net), ST[x.state] || x.state || '', x.ktx || '', x.id || '', t(x.found), t(x.matchedAt), t(x.financeAt), x.financeBy || x.matchedBy || x.by || ''] };
    }) };
}
var permTool = function (k) { var t = toolOfKey(k); return t === 'morning-settlement' ? 'axispay' : t; };
/** everything this person may copy to the sheet, as tables */
function dataSets(s) {
  var out = [], ok = function (id) { return (s.tools || []).indexOf(id) >= 0; };
  var add = function (tool, tab, t) { if (ok(tool) && t && t.rows && t.rows.length) out.push({ tool: tool, tab: tab, head: t.head, rows: t.rows, money: t.money || [] }); };
  var get = function (k) { return lsGet(k, null); };
  add('axispay', 'AxisPay', get('axispay.days.v1') && axisTable(get('axispay.days.v1'), get('axispay.settings.v1') || {}));
  add('recondesk', 'ReconDesk', get('rd.overrides') && reconTable(get('rd.overrides')));
  add('recondesk', 'ReconDesk cases', get('rd.cases') && tabulate(get('rd.cases')));
  add('recondesk', 'ReconDesk PSP', get('rd.psp') && tabulate(get('rd.psp')));
  add('recondesk', 'ReconDesk PSP detail', get('rd.pspdet') && tabulate(get('rd.pspdet')));
  add('wallet-reconciliation', 'Wallets', get('wallet-recon-log-v1') && tabulate(get('wallet-recon-log-v1')));
  add('ipn-splitter', 'Instant (IPN)', get('kashier_ipn_splitter_ledger_v1') && tabulate(get('kashier_ipn_splitter_ledger_v1')));
  add('midlink', 'MIDLink', get('midlink.history') && tabulate(get('midlink.history')));
  add('event-settlement', 'Event Settlement', get('es.batch') && tabulate(get('es.batch')));
  add('nbe-online', 'NBE Online', get('nbe.runs') && nbeTable(get('nbe.runs'), 'online'));
  add('nbe-online', 'NBE POS', get('nbe.runs') && nbeTable(get('nbe.runs'), 'pos'));
  add('nbe-online', 'NBE follow-up', get('nbe.cases') && nbeCasesTable(get('nbe.cases')));
  add('nbe-online', 'NBE not matched', get('nbe.nm') && nbeNmTable(get('nbe.nm')));
  /* settings and anything that is not a list: one row per field */
  var tabled = /^(axispay\.days\.v1|rd\.(overrides|cases|psp|pspdet)|wallet-recon-log-v1|kashier_ipn_splitter_ledger_v1|midlink\.history|es\.batch|nbe\.(runs|cases|nm))$/;
  var rows = [];
  for (var i = 0; i < localStorage.length; i++) {
    var k = localStorage.key(i);
    if (!isSuiteKey(k) || tabled.test(k) || QUIET.test(k) || PORTAL_KEEP.test(k) || !ok(permTool(k))) continue;
    var v = get(k); if (v === null) continue;
    if (isObj(v)) Object.keys(v).forEach(function (f) { rows.push({ key: k + '|' + f, cells: [toolName(permTool(k)), k, f, v[f]] }); });
    else rows.push({ key: k, cells: [toolName(permTool(k)), k, '', v] });
  }
  if (rows.length) out.push({ tool: 'portal', tab: 'Settings', head: ['Tool', 'Key', 'Field', 'Value'], rows: rows, money: [] });
  return out;
}
async function upsertTab(id, tabs, set) {
  var want = FIXED.concat(set.head), header = [];
  if (tabs.indexOf(set.tab) < 0) {
    var r = await sh.batch(id, [{ addSheet: { properties: { title: set.tab } } }]);
    var sid = r.replies[0].addSheet.properties.sheetId; tabs.push(set.tab);
    await sh.update(id, [{ range: qt(set.tab) + '!A1', values: [want] }]);
    await sh.batch(id, tabLook(sid, want.length, true, set.money, want));
    header = want;
  } else {
    var hv = await sh.get(id, [qt(set.tab) + '!1:1']);
    header = (hv[0] && hv[0].values && hv[0].values[0]) || [];
    var more = want.filter(function (c) { return header.indexOf(c) < 0; });
    if (more.length) { header = header.concat(more); await sh.update(id, [{ range: qt(set.tab) + '!A1', values: [header] }]); }
  }
  var iv = await sh.get(id, [qt(set.tab) + '!A2:A']), at = {};
  ((iv[0] && iv[0].values) || []).forEach(function (r, i) { if (r[0]) at[r[0]] = i + 2; });
  var who = me().email, now = KFO.cairo(), upd = [], app = [];
  set.rows.forEach(function (r) {
    var rid = who + '|' + set.tab + '|' + r.key, by = { 'Record ID': rid, User: who, 'Synced at (Cairo)': now };
    set.head.forEach(function (h, j) { by[h] = r.cells[j]; });
    var vals = header.map(function (h) { return h in by ? cellOut(by[h]) : null; });   // null leaves a cell as it is
    if (at[rid]) upd.push({ range: qt(set.tab) + '!A' + at[rid], values: [vals] }); else app.push(vals.map(function (x) { return x === null ? '' : x; }));
  });
  for (var i = 0; i < upd.length; i += 300) await sh.update(id, upd.slice(i, i + 300));
  for (var j = 0; j < app.length; j += 500) await sh.append(id, qt(set.tab) + '!A:A', app.slice(j, j + 500));
  return { updated: upd.length, added: app.length };
}

/* ------------------------------ session ------------------------------ */
var SESSION_HOURS = 12;
/* only a current session counts (an older kit may still be cached for a few minutes) */
var me = function () { var s = KFO.session(); return s && s.v === 2 && s.role && Array.isArray(s.tools) ? s : null; };
function startSession(u, g) {
  var s = { v: 2, email: String(u.email || '').toLowerCase(), name: u.name || u.given_name || '', picture: u.picture || '',
            domain: String(u.email || '').toLowerCase().split('@')[1] || '', role: g.role, tools: g.tools, canAdd: !!g.canAdd, via: 'google', at: Date.now(), exp: Date.now() + SESSION_HOURS * 3600000 };
  lsSet(KFO.SESSION, s);
  return s;
}
function endSession() { try { localStorage.removeItem(KFO.SESSION); } catch (e) {} }

/* ------------------------------ store ------------------------------ */
var db = null, dbReady = null;
function store() { return dbReady || (dbReady = openStore()); }
function openStore() {
  return KFO.db.open('kfo-portal', 1, function (d) {
    var lg = d.createObjectStore('log', { keyPath: 'id' }); lg.createIndex('t', 't');
    d.createObjectStore('outbox', { keyPath: 'id' });
    var sn = d.createObjectStore('snaps', { keyPath: 'id' }); sn.createIndex('t', 't');
    d.createObjectStore('meta', { keyPath: 'k' });
  }).then(function (x) { db = x; return x; });
}
var meta = {
  get: function (k) { return KFO.db.get(db, 'meta', k).then(function (r) { return r ? r.v : undefined; }); },
  set: function (k, v) { return KFO.db.put(db, 'meta', { k: k, v: v }); }
};

/* ------------------------------ recording ------------------------------ */
var LOG = [];                                   // newest first, in memory for the views
async function record(e, quiet) {
  await store();
  e.id = e.id || (Date.now().toString(36) + Math.random().toString(36).slice(2, 7));
  e.t = e.t || Date.now(); e.u = e.u || (me() && me().email) || ''; e.tool = e.tool || 'portal';
  if (LOG.some(function (x) { return x.id === e.id; })) return;
  await KFO.db.put(db, 'log', e);
  await KFO.db.put(db, 'outbox', e);
  LOG.unshift(e);
  if (!quiet) { scheduleFlush(); refreshOnLog(); }
}
var note = function (action, detail, toolId) { return record({ action: action, detail: detail || '', tool: toolId || 'portal' }); };

/* tools' own KFO.log() calls arrive through the inbox */
var drainBusy = false;
async function drain() {
  if (drainBusy) return; drainBusy = true;
  await store();
  try {
    var box = lsGet(KFO.INBOX, []); if (!Array.isArray(box) || !box.length) return;
    var done = {};
    for (var i = 0; i < box.length; i++) { await record(box[i], true); done[box[i].id] = 1; explicitAt[box[i].tool] = Date.now(); }
    var now = lsGet(KFO.INBOX, []); lsSet(KFO.INBOX, (Array.isArray(now) ? now : []).filter(function (x) { return !done[x.id]; }));
    scheduleFlush(); refreshOnLog();
  } finally { drainBusy = false; }
}

/* any change a tool saves to the browser shows up here as a storage event */
var pendingKeys = {}, explicitAt = {};
addEventListener('storage', function (e) {
  if (!e.key) return;
  if (e.key === KFO.INBOX) { drain(); return; }
  if (e.key === KFO.SESSION) { if (!me() && !$('app').hidden) { PFrames.clear(); showGate(); } return; }   // signed out in another tab
  if (QUIET.test(e.key) || !isSuiteKey(e.key) || !me()) return;
  var p = pendingKeys[e.key] || { first: e.oldValue, last: e.newValue };
  p.last = e.newValue;
  clearTimeout(p.timer);
  p.timer = setTimeout(function () { delete pendingKeys[e.key]; flushKey(e.key, p); }, 4000);
  pendingKeys[e.key] = p;
  scheduleRecords();
});
function flushKey(key, p) {
  /* a short wait first: a tool open in its own tab reports the same save
     itself through the inbox, and that line wins */
  setTimeout(function () {
    var tl = toolOfKey(key);
    if (explicitAt[tl] && Date.now() - explicitAt[tl] < 12000) return;    // the tool already said what it did
    var before = p.first ? p.first.length : 0, after = p.last ? p.last.length : 0;
    var action = p.last === null ? L('حذف بيانات', 'Data removed') : p.first === null ? L('بيانات جديدة', 'Data added') : L('تحديث بيانات', 'Data updated');
    var delta = after - before, size = (delta >= 0 ? '+' : '−') + Math.abs(delta).toLocaleString('en-US') + ' B';
    record({ tool: tl, action: action, detail: key + ' · ' + size });
  }, 2500);
}
try { new BroadcastChannel('kfo-log').onmessage = function () { setTimeout(drain, 50); }; } catch (e) {}

/* ------------------------------ database sync ------------------------------ */
/* The outbox holds every recorded line until the database has it. Lines
   carry their own id, so sending one twice never doubles it. */
var sync = { state: 'off', pending: 0, err: '', busy: false, timer: 0 };
function scheduleFlush() { clearTimeout(sync.timer); sync.timer = setTimeout(flush, 1500); }
var actRow = function (e) {
  return { id: String(e.id).slice(0, 64), at: new Date(e.t || Date.now()).toISOString(), user_email: e.u || '', tool: String(e.tool || 'portal').slice(0, 64),
           action: String(e.action || '—').slice(0, 200), detail: String(e.detail == null ? '' : e.detail).slice(0, 4000) };
};
async function flush() {
  await store();
  var box = await KFO.db.all(db, 'outbox');
  sync.pending = box.length;
  if (!me() || !KDB.session()) { sync.state = 'paused'; return paintSync(); }
  if (!box.length) { sync.state = 'ok'; sync.err = ''; return paintSync(); }
  if (sync.busy) return; sync.busy = true; sync.state = 'busy'; paintSync();
  try {
    box.sort(function (a, b) { return a.t - b.t; });
    for (var i = 0; i < box.length; i += 300) {
      var part = box.slice(i, i + 300);
      await KDB.insert('activity', part.map(actRow), true, 'id');
      for (var j = 0; j < part.length; j++) await KFO.db.del(db, 'outbox', part[j].id);
    }
    sync.state = 'ok'; sync.err = ''; sync.pending = 0;
    await meta.set('lastSync', Date.now());
  } catch (err) {
    var x = dbErr(err); sync.state = err.status === 401 ? 'paused' : 'error'; sync.err = x.message;
  } finally { sync.busy = false; paintSync(); }
}
function paintSync() {
  var dot = $('syncDot'), txt = $('syncTxt');
  var map = {
    off: ['', L('الداتابيز مش متوصلة', 'Database not connected')],
    paused: ['warn', L('الحفظ متوقف — ادخل تاني', 'Saving paused — sign in again')],
    busy: ['info', L('بيحفظ في الداتابيز…', 'Saving to the database…')],
    ok: ['ok', L('محفوظ في الداتابيز', 'Saved to the database')],
    error: ['bad', L('مشكلة في الحفظ', 'Saving problem')]
  }[sync.state] || ['', ''];
  dot.className = 'k-dot ' + map[0];
  txt.textContent = map[1] + (sync.pending && sync.state !== 'ok' ? ' · ' + sync.pending : '');
  $('sync').title = sync.err || txt.textContent;
  var st = $('sSheetState');
  if (st) st.innerHTML = cfg.sheetId ? '<span class="k-badge k-badge-mute">' + esc(L('نسخة احتياطية', 'Backup copy')) + '</span>' : '<span class="k-badge k-badge-mute">' + L('مش متوصل', 'Not connected') + '</span>';
}
setInterval(function () { if (me() && KDB.session()) flush(); }, 30000);

/* ------------------------------ tool data → records ------------------------------ */
/* Each saved key of the person's tools is copied to the records table (one
   row per key, the value exactly as stored). Only what changed is sent:
   the portal keeps a fingerprint of what the database already has. A key a
   tool removes is removed there too. */
var REC = { busy: false, timer: 0, again: false, first: 0 };
function fnv(s) { var h = 0x811c9dc5; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36) + '.' + s.length; }
var recTool = function (k) { return PORTAL_KEEP.test(k) ? 'portal' : permTool(k); };
/* 5 s after the last save, but never more than 30 s after the first one: a tool that saves all the time still gets copied */
function scheduleRecords() {
  var now = Date.now(); if (!REC.first) REC.first = now;
  clearTimeout(REC.timer);
  REC.timer = setTimeout(function () { REC.first = 0; pushRecords(); }, Math.max(0, Math.min(5000, REC.first + 30000 - now)));
}
setInterval(function () { if (me() && KDB.session()) pushRecords(); }, 120000);
addEventListener('pagehide', function () { if (REC.timer && me()) { clearTimeout(REC.timer); REC.first = 0; pushRecords(); } });
async function pushRecords() {
  var s = me(); if (!s || s.role === 'Viewer' || !KDB.session()) return null;
  if (REC.busy) { REC.again = true; return null; }
  REC.busy = true;
  try {
    await store();
    var sent = (await meta.get('recSent:' + s.email)) || {}, c = collect(), rows = [], gone = [], n = { sent: 0, removed: 0 };
    Object.keys(c.data).forEach(function (k) {
      var t = recTool(k); if (t !== 'portal' && s.tools.indexOf(t) < 0) return;
      var v = c.data[k], h = fnv(v || '');
      if (sent[k] !== h) rows.push({ row: { user_email: s.email, key: k.slice(0, 200), tool: t, value: v }, h: h, k: k });
    });
    Object.keys(sent).forEach(function (k) { if (!(k in c.data)) gone.push(k); });
    /* batches of about 2 MB, so one request never gets too big */
    for (var i = 0; i < rows.length;) {
      var part = [], size = 0;
      while (i < rows.length && (!part.length || size + (rows[i].row.value || '').length < 2e6)) { size += (rows[i].row.value || '').length; part.push(rows[i++]); }
      await KDB.upsert('records', part.map(function (x) { return x.row; }), 'user_email,key');
      part.forEach(function (x) { sent[x.k] = x.h; }); n.sent += part.length;
      await meta.set('recSent:' + s.email, sent);
    }
    for (var j = 0; j < gone.length; j++) {
      await KDB.remove('records', { user_email: 'eq.' + s.email, key: 'eq.' + gone[j] });
      delete sent[gone[j]]; n.removed++;
    }
    await meta.set('recSent:' + s.email, sent);
    if (n.sent || n.removed) await meta.set('lastRecords', Date.now());
    return n;
  } catch (e) { sync.err = dbErr(e).message; paintSync(); return null; }
  finally { REC.busy = false; if (REC.again) { REC.again = false; scheduleRecords(); } }
}
/** the person's own records, as a backup the restore screen understands */
async function cloudSnap() {
  var s = me(), rows;
  try { rows = await KDB.select('records', { select: 'key,tool,value,updated_at', user_email: 'eq.' + s.email, order: 'key.asc' }); } catch (e) { throw dbErr(e); }
  var data = {}, t = 0;
  rows.forEach(function (r) { if (isSuiteKey(r.key) && !SKIP_BACKUP.test(r.key)) { data[r.key] = r.value; t = Math.max(t, Date.parse(r.updated_at) || 0); } });
  return { t: t || Date.now(), data: data, keys: Object.keys(data).length };
}
/* ------------------------------ backups ------------------------------ */
var SKIP_BACKUP = /^(kfo\.session|kfo\.log\.inbox|kfo\.portal\.tok)$/;
function collect() {
  var data = {}, bytes = 0;
  for (var i = 0; i < localStorage.length; i++) {
    var k = localStorage.key(i); if (SKIP_BACKUP.test(k) || !isSuiteKey(k)) continue;
    var v = localStorage.getItem(k); data[k] = v; bytes += k.length + (v ? v.length : 0);
  }
  return { data: data, bytes: bytes, keys: Object.keys(data).length };
}
async function snapshot(reason) {
  var c = collect();
  var s = { id: 'b' + Date.now().toString(36), t: Date.now(), u: (me() && me().email) || '', reason: reason, keys: c.keys, bytes: c.bytes, data: c.data };
  await KFO.db.put(db, 'snaps', s);
  /* keep the last 30 */
  var all = await KFO.db.all(db, 'snaps', 't');
  for (var i = 0; i < all.length - 30; i++) await KFO.db.del(db, 'snaps', all[i].id);
  await meta.set('lastBackup', s.t);
  await note(L('نسخة احتياطية', 'Backup taken'), c.keys + ' keys · ' + fmtBytes(c.bytes) + (reason ? ' · ' + reason : ''));
  return s;
}
async function dailyBackup() {
  var last = await meta.get('lastBackup');
  if (!last || KFO.cairo(last).slice(0, 10) !== KFO.cairo().slice(0, 10)) await snapshot(L('تلقائي', 'automatic'));
}
async function restore(snap, from) {
  var keys = Object.keys(snap.data || {}).filter(isSuiteKey);
  if (!keys.length) { KFO.toast(L('النسخة فاضية', 'This backup is empty'), 'bad'); return; }
  var msg = L('هتتكتب ' + keys.length + ' قيمة من النسخة (' + KFO.cairo(snap.t) + ') فوق الداتا الحالية للأدوات.\n\nهعمل نسخة احتياطية من الحالي الأول. أكمّل؟',
              'This writes ' + keys.length + ' values from the backup (' + KFO.cairo(snap.t) + ') over the tools’ current data.\n\nThe current data is backed up first. Continue?');
  if (!confirm(msg)) return;
  await snapshot(L('قبل الاسترجاع', 'before restore'));
  var failed = 0;
  keys.forEach(function (k) { if (SKIP_BACKUP.test(k) || !isSuiteKey(k)) return; try { localStorage.setItem(k, snap.data[k]); } catch (e) { failed++; } });
  await note(L('استرجاع نسخة', 'Backup restored'), KFO.cairo(snap.t) + ' · ' + keys.length + ' keys' + (from ? ' · ' + from : '') + (failed ? ' · ' + failed + ' failed' : ''));
  KFO.toast(failed ? L('اترجع مع ' + failed + ' أخطاء', 'Restored with ' + failed + ' errors') : L('اترجعت النسخة', 'Backup restored'), failed ? 'warn' : 'ok');
  PFrames.reloadAll();
  renderBackups(); scheduleRecords();
}
/* ------------------------------ team sheet: the backup copy ------------------------------ */
/* Written from the database by the owner or an admin (the rest of the team
   never needs the sheet): every activity line not in it yet, the access
   list (owner), a readable copy of the tools' data, and a JSON copy of the
   records (owner: everyone's; admin: their own). */
async function uploadJSON(data, email, t) {
  var keys = Object.keys(data), bytes = 0, bid = 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  keys.forEach(function (k) { bytes += k.length + (data[k] ? data[k].length : 0); });
  var json = JSON.stringify(data), CH = 45000, parts = Math.ceil(json.length / CH) || 1;
  if (json.length > 9000000) throw new Error(L('نسخة ' + email + ' أكبر من حد الشيت (9MB)', email + '’s copy is larger than the sheet limit (9MB)'));
  var rows = [];
  for (var i = 0; i < parts; i++) rows.push([bid, i + 1, parts, KFO.cairo(t || Date.now()), email, keys.length, bytes, json.slice(i * CH, (i + 1) * CH)]);
  for (var j = 0; j < rows.length; j += 40) await sh.append(cfg.sheetId, 'Backups!A:H', rows.slice(j, j + 40));
  return { id: bid, parts: parts, keys: keys.length };
}
/** every page of a select (the database hands out at most 1000 rows at a time) */
async function selectAll(table, query, page) {
  page = page || 1000; var out = [];
  for (var off = 0; off < 500000; off += page) {
    var q = {}; Object.keys(query).forEach(function (k) { q[k] = query[k]; }); q.limit = page; q.offset = off;
    var r; try { r = await KDB.select(table, q); } catch (e) { throw dbErr(e); }
    out = out.concat(r); if (r.length < page) break;
  }
  return out;
}
async function mirrorActivity() {
  var vr = await sh.get(cfg.sheetId, ['Activity!F2:F']), have = {};
  ((vr[0] && vr[0].values) || []).forEach(function (r) { if (r[0] != null && r[0] !== '') have[String(r[0])] = 1; });
  var rows = await selectAll('activity', { select: 'id,at,user_email,tool,action,detail', order: 'at.asc,id.asc' });
  var add = rows.filter(function (r) { return !have[r.id]; }).map(function (r) { return [KFO.cairo(Date.parse(r.at)), r.user_email, toolName(r.tool), r.action, r.detail, r.id]; });
  for (var i = 0; i < add.length; i += 500) {
    var part = add.slice(i, i + 500), res = await sh.append(cfg.sheetId, 'Activity!A:F', part);
    var got = (res.updates && res.updates.updatedRows) || 0;
    if (got !== part.length) throw new Error(L('Google حفظ ' + got + ' من ' + part.length + ' سطر.', 'Google saved ' + got + ' of ' + part.length + ' rows.'));
  }
  return { db: rows.length, before: Object.keys(have).length, added: add.length };
}
async function mirrorAccess(tabs) {
  if (tabs.indexOf('Access') < 0) { await sh.batch(cfg.sheetId, [{ addSheet: { properties: { title: 'Access', index: 0 } } }]); tabs.push('Access'); }
  var acc = await readAccess(), head = cleanHead(acc.head);
  if (!head.length) head = ACCESS_HEAD;
  var people = await readMembers();
  var rows = [head].concat(people.map(function (p) { return accessRow(p.email, p.name, p.role, p.role === 'Owner' || p.role === 'Admin' ? TOOLS.map(function (t) { return t.id; }) : p.tools, p.by, head, p.at); }));
  await sh.update(cfg.sheetId, [{ range: 'Access!A1', values: rows }]);
  var last = Math.max(acc.people.reduce(function (n, p) { return Math.max(n, p.row); }, 1), rows.length);
  if (last > rows.length) await sh.clear(cfg.sheetId, ['Access!A' + (rows.length + 1) + ':' + colL(head.length - 1) + last]);
  return { n: people.length };
}
async function mirrorRecords(s) {
  var rows = canManage(s) ? await selectAll('records', { select: 'user_email,key,value,updated_at', order: 'user_email.asc,key.asc' }, 100)
                          : await selectAll('records', { select: 'user_email,key,value,updated_at', user_email: 'eq.' + s.email, order: 'key.asc' }, 100);
  var by = {};
  rows.forEach(function (r) { var u = by[r.user_email] || (by[r.user_email] = { data: {}, t: 0 }); u.data[r.key] = r.value; u.t = Math.max(u.t, Date.parse(r.updated_at) || 0); });
  var done = (await meta.get('sheetRec')) || {}, out = { users: 0, keys: 0, same: 0 };
  for (var u in by) {
    if (done[u] && done[u] >= by[u].t) { out.same++; continue; }              // nothing new since the last copy
    var b = await uploadJSON(by[u].data, u, by[u].t);
    done[u] = by[u].t; out.users++; out.keys += b.keys;
    await meta.set('sheetRec', done);
  }
  return out;
}
var dataBusy = false;
async function syncData(reason) {
  var s = me(); if (!s || !canBackup(s) || !cfg.sheetId || dataBusy) return null;
  dataBusy = true;
  try {
    await flush(); await pushRecords();
    var id = cfg.sheetId;
    await sh.ensure(id);
    var tabs = ((await sh.meta(id)).sheets || []).map(function (x) { return x.properties.title; });
    var a = await mirrorActivity();
    var acc = canManage(s) ? await mirrorAccess(tabs) : null;
    var sets = dataSets(s), tot = { tabs: 0, added: 0, updated: 0 };
    for (var i = 0; i < sets.length; i++) { var r = await upsertTab(id, tabs, sets[i]); tot.tabs++; tot.added += r.added; tot.updated += r.updated; }
    var b = await mirrorRecords(s);
    if (tabs.indexOf('Overview') >= 0) { try { await writeOverview(id, tabs); } catch (e) {} }
    await meta.set('lastDataSync', Date.now());
    await note(L('نسخة في شيت الفريق', 'Copy written to the team sheet'), 'Activity +' + a.added + ' (DB ' + a.db + ')' + (acc ? ' · Access ' + acc.n : '') + ' · ' + tot.tabs + ' tabs · JSON ' + b.users + ' users / ' + b.keys + ' keys' + (reason ? ' · ' + reason : ''));
    return { activity: a, access: acc, records: b, tabs: tot };
  } finally { dataBusy = false; }
}
var isToday = function (t) { return !!t && KFO.cairo(t).slice(0, 10) === KFO.cairo().slice(0, 10); };
/* the Drive archive (tools/archive.js): statements and flags the team saved → monthly sheets, then out of the database */
async function archive(reason) {
  if (!window.KArchive || !canBackup() || !tokenValid()) return null;
  var r = await KArchive.run({ token: auth.token, scope: auth.scope });
  if (!r) return null;
  await meta.set('lastArchive', Date.now());
  if (r.statements || r.flags || r.errors.length) await note(L('أرشيف Drive', 'Drive archive'), r.statements + ' statements / ' + r.rows + ' rows · ' + r.flags + ' flags (' + r.closed + ' closed)' + (r.errors.length ? ' · errors: ' + r.errors.slice(0, 3).join('; ') : '') + (reason ? ' · ' + reason : ''));
  return r;
}
/* uploads reach the sheets right away: a tool that saved a statement or flags pokes the portal, and it also looks every 2 minutes */
var arcSoon = null, arcWarned = false;
function kickArchive(ms) {
  if (!window.KArchive || !canBackup()) return;
  clearTimeout(arcSoon);
  arcSoon = setTimeout(function () {
    if (!tokenValid() || String(auth.scope).split(' ').indexOf(DRIVE_SCOPE) < 0) {
      if (!arcWarned) { arcWarned = true; KFO.toast(L('في كشوف مستنية تتكتب في شيتات Drive. من "النسخ الاحتياطية" اضغط "أرشفة الكشوف والفلاجز في Drive".', 'Statements are waiting for the Drive sheets. In Backups, press “Archive statements and flags to Drive”.'), 'warn'); }
      return;
    }
    archive(L('تلقائي', 'automatic')).catch(function (e) { console.error('archive', e); });
  }, ms == null ? 3000 : ms);
}
setInterval(function () { if (me() && tokenValid()) KDB.count('statements', {}).then(function (n) { if (n) kickArchive(0); }, function () {}); }, 120000);
async function archiveNow() {
  if (!tokenValid() || String(auth.scope).split(' ').indexOf(DRIVE_SCOPE) < 0) { try { await requestToken(false); } catch (e) { KFO.toast(e.message, 'bad'); return; } }
  var btn = $('bArc'); btn.disabled = true;
  try {
    var r = await archive(L('يدوي', 'manual'));
    if (!r) KFO.toast(L('في أرشفة شغالة دلوقتي', 'An archive run is already going'), 'warn');
    else KFO.toast(L('اتأرشف ' + r.statements + ' كشف (' + r.rows + ' سطر) و ' + r.flags + ' فلاج', 'Archived ' + r.statements + ' statements (' + r.rows + ' rows) and ' + r.flags + ' flags') + (r.errors.length ? ' · ' + r.errors[0] : ''), r.errors.length ? 'warn' : 'ok');
  } catch (e) { KFO.toast(e.message, 'bad'); }
  finally { btn.disabled = false; }
}
async function dailySync() {
  var s = me(); if (!s || !canBackup(s)) return;
  if (tokenValid() && !isToday(await meta.get('lastArchive'))) { try { await archive(L('تلقائي', 'automatic')); } catch (e) { console.error('archive', e); } }
  if (!cfg.sheetId) return;
  var last = await meta.get('lastDataSync'); if (isToday(last)) return;
  if (!tokenValid()) { KFO.toast(L('نسخة شيت الفريق بتاعة النهارده لسه ما اتعملتش. من "النسخ الاحتياطية" اضغط "رفع نسخة لشيت الفريق".', 'Today’s team sheet copy is not written yet. In Backups, press “Upload a backup to the team sheet”.'), 'warn'); return; }
  try { await syncData(L('تلقائي', 'automatic')); } catch (e) { sync.err = e.message; paintSync(); }
}
async function uploadLatest() {
  if (!cfg.sheetId) { KFO.toast(L('وصّل شيت الفريق من الإعدادات الأول', 'Connect the team sheet in Settings first'), 'warn'); return; }
  if (!tokenValid()) { try { await requestToken(false); } catch (e) { KFO.toast(e.message, 'bad'); return; } }
  var btn = $('bCloud'); btn.disabled = true;
  try {
    var r = await syncData(L('يدوي', 'manual'));
    KFO.toast(r ? L('اتكتبت النسخة في شيت الفريق: ' + r.activity.added + ' سطر نشاط جديد · ' + r.records.users + ' نسخة داتا', 'Team sheet copy written: ' + r.activity.added + ' new activity lines · ' + r.records.users + ' data copies') : L('في نسخة شغالة دلوقتي', 'A copy is already running'));
    renderBackups();
  }
  catch (e) { KFO.toast(e.message, 'bad'); }
  finally { btn.disabled = false; }
}

/* ------------------------------ one-time move: sheet → database ------------------------------ */
/* The owner moves the old Access tab and the Activity history in. Safe to
   run again: a person is updated, a line already there is skipped. */
function sheetTime(v) {
  if (typeof v === 'number' && v > 20000 && v < 80000) {           // a sheet date serial in Cairo wall time
    var d = new Date(Math.round((v - 25569) * 86400000)).toISOString();
    return cairoEpoch(d.slice(0, 10) + ' ' + d.slice(11, 16));
  }
  return cairoEpoch(v);
}
async function importFromSheet() {
  var s = me(), out = $('sImportMsg');
  if (!canManage(s) || !cfg.sheetId) return;
  var say = function (kind, html) { out.innerHTML = '<div class="k-note ' + kind + '">' + html + '</div>'; };
  if (!tokenValid()) { try { await requestToken(false); } catch (e) { say('bad', esc(e.message)); return; } }
  if (!confirm(L('هنقل تاب Access وكل سطور Activity من شيت الفريق للداتابيز. اللي موجود هيتحدّث، ومفيش سطر هيتكرر. أكمّل؟', 'This moves the Access tab and every Activity line from the team sheet into the database. Existing people are updated; no line is doubled. Continue?'))) return;
  var btn = $('sImport'); btn.disabled = true; say('info', esc(L('بينقل…', 'Moving…')));
  try {
    /* 1. people */
    var acc = await readAccess(), demoted = [];
    var people = acc.people.filter(function (p) { return p.email !== s.email && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(p.email); }).map(function (p) {
      var role = p.role; if (role === 'Owner') { role = 'Admin'; demoted.push(p.email); }   // one owner: you
      return { email: p.email, name: p.name.slice(0, 120), role: role, tools: p.tools };
    });
    var seenP = {}; people = people.filter(function (p) { if (seenP[p.email]) return false; seenP[p.email] = 1; return true; });
    if (people.length) { try { await KDB.upsert('members', people, 'email'); } catch (e) { throw dbErr(e); } }
    /* 2. activity */
    var vr = await sh.get(cfg.sheetId, ['Activity!A2:F']), raw = (vr[0] && vr[0].values) || [], rows = [], seen = {}, noId = 0, dup = 0;
    raw.forEach(function (r) {
      var id = String(r[5] == null ? '' : r[5]).trim().slice(0, 64); if (!id) { if (r.some(function (c) { return c !== '' && c != null; })) noId++; return; }
      if (seen[id]) { dup++; return; } seen[id] = 1;
      var t = sheetTime(r[0]) || Date.now();
      rows.push({ id: id, at: new Date(t).toISOString(), user_email: String(r[1] || '').trim().toLowerCase() || 'unknown', tool: (toolIdOf(String(r[2] || '').trim()) || 'portal').slice(0, 64),
                  action: String(r[3] == null ? '' : r[3]).slice(0, 200) || '—', detail: String(r[4] == null ? '' : r[4]).slice(0, 4000) });
    });
    for (var i = 0; i < rows.length; i += 500) {
      try { await KDB.insert('activity', rows.slice(i, i + 500), true, 'id'); } catch (e) { throw dbErr(e); }
      say('info', esc(L('بينقل السجل… ', 'Moving the log… ') + Math.min(i + 500, rows.length) + ' / ' + rows.length));
    }
    /* 3. tie-out: every moved id is in the database now */
    var found = 0;
    for (var j = 0; j < rows.length; j += 150) {
      var ids = rows.slice(j, j + 150).map(function (x) { return '"' + x.id.replace(/["\\]/g, '') + '"'; }).join(',');
      found += await KDB.count('activity', { id: 'in.(' + ids + ')' });
    }
    var ok = found === rows.length;
    await note(L('نقل من شيت الفريق للداتابيز', 'Moved from the team sheet to the database'), people.length + ' people · ' + rows.length + ' activity lines · found ' + found + (noId ? ' · ' + noId + ' without ID' : '') + (dup ? ' · ' + dup + ' repeated' : ''));
    say(ok ? 'ok' : 'bad', esc(L(
      'الناس: ' + people.length + ' اتنقلوا' + (demoted.length ? ' (' + demoted.join(', ') + ' بقى Admin، لأن المالك واحد بس)' : '') + '. ' +
      'السجل: الشيت فيه ' + raw.length + ' سطر · ' + rows.length + ' بـ ID اتنقلوا · ' + found + ' منهم موجودين في الداتابيز دلوقتي' + (dup ? ' · ' + dup + ' ID متكرر اتساب' : '') + (noId ? ' · ' + noId + ' سطر من غير ID اتساب' : '') + '.',
      'People: ' + people.length + ' moved' + (demoted.length ? ' (' + demoted.join(', ') + ' became Admin: there is one owner)' : '') + '. ' +
      'Log: the sheet has ' + raw.length + ' rows · ' + rows.length + ' with an ID moved · ' + found + ' of them are in the database now' + (dup ? ' · ' + dup + ' repeated IDs skipped' : '') + (noId ? ' · ' + noId + ' rows without an ID skipped' : '') + '.')));
    ACC.people = null; loadTeam(true).then(function (ch) { if (ch) refreshOnLog(); });
  } catch (e) { say('bad', esc(e.message)); }
  finally { btn.disabled = false; }
}

/* ------------------------------ team records ------------------------------ */
/* The Activity page and the overview read the team's records from the
   database (newest first), plus anything here not saved there yet. Editors and
   viewers see their own tools; the owner and admins see everything. */
var TEAM = { rows: null, at: 0, busy: false }, ENT = { key: '', list: [] };
var toolIdOf = function (n) { for (var i = 0; i < TOOLS.length; i++) if (TOOLS[i].n === n || TOOLS[i].id === n) return TOOLS[i].id; return n === 'Portal' ? 'portal' : n === 'Morning Settlement' ? 'morning-settlement' : n; };
function cairoEpoch(v) {
  var m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(String(v || '')); if (!m) return 0;
  var u = Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5]), want = m[1] + '-' + m[2] + '-' + m[3] + ' ' + m[4] + ':' + m[5];
  for (var off = 2; off <= 3; off++) if (KFO.cairo(u - off * 3600000) === want) return u - off * 3600000;
  return u - 2 * 3600000;
}
async function loadTeam(force) {
  if (!me() || !KDB.session() || TEAM.busy) return false;
  if (!force && TEAM.rows && Date.now() - TEAM.at < 60000) return false;
  TEAM.busy = true;
  try {
    /* newest first; the database returns only the lines this person may read */
    var rows = [];
    for (var off = 0; off < 20000; off += 1000) {
      var r = await KDB.select('activity', { select: 'id,at,user_email,tool,action,detail', order: 'at.desc,id.desc', limit: 1000, offset: off });
      rows = rows.concat(r); if (r.length < 1000) break;
    }
    TEAM.rows = rows.map(function (x) { return { id: x.id, t: Date.parse(x.at), u: x.user_email, tool: x.tool, action: x.action, detail: x.detail }; });
    TEAM.at = Date.now(); return true;
  } catch (e) { return false; } finally { TEAM.busy = false; }
}
function entries() {
  var s = me(), key = LOG.length + '|' + (LOG[0] && LOG[0].id) + '|' + TEAM.at + '|' + (s && s.email + s.role + (s.tools || []).join());
  if (ENT.key === key) return ENT.list;
  var seen = {}, out = [];
  (TEAM.rows || []).forEach(function (e) { seen[e.id] = 1; out.push(e); });
  LOG.forEach(function (e) { if (!seen[e.id]) out.push(e); });
  if (s && !canManage(s)) out = out.filter(function (e) { return e.u === s.email || canSee(e.tool, s); });
  out.sort(function (a, b) { return b.t - a.t; });
  ENT = { key: key, list: out };
  return out;
}
var fmtBytes = function (b) { return b < 1024 ? b + ' B' : b < 1048576 ? (b / 1024).toFixed(1) + ' KB' : (b / 1048576).toFixed(2) + ' MB'; };

/* ------------------------------ helpers ------------------------------ */
var toolName = function (id) { var t = tool(id); return t ? t.n : id === 'portal' ? 'Portal' : id === 'morning-settlement' ? 'Morning Settlement' : id; };
function ago(ts) {
  if (!ts) return '—';
  var s = Math.round((Date.now() - ts) / 1000);
  if (s < 60) return L('دلوقتي', 'just now');
  var ar = function (n, one, two, few, many) { return 'من ' + (n === 1 ? one : n === 2 ? two : n <= 10 ? n + ' ' + few : n + ' ' + many); };
  var m = Math.round(s / 60); if (m < 60) return L(ar(m, 'دقيقة', 'دقيقتين', 'دقايق', 'دقيقة'), m + ' min ago');
  var h = Math.round(m / 60); if (h < 24) return L(ar(h, 'ساعة', 'ساعتين', 'ساعات', 'ساعة'), h + ' h ago');
  var d = Math.round(h / 24); return d === 1 ? L('امبارح', 'yesterday') : L(ar(d, 'يوم', 'يومين', 'أيام', 'يوم'), d + ' days ago');
}
/* Arabic counts read naturally: شخص واحد · شخصين · 3 أشخاص · 11 شخص */
var arN = function (n, one, two, few, many) { return n === 1 ? one : n === 2 ? two : (n >= 3 && n <= 10) ? n + ' ' + few : n + ' ' + many; };
function heroLine(p, t) {
  if (!p && !t) return L('لسه مفيش عمليات النهاردة', 'Nothing yet today');
  return L(arN(p, 'شخص واحد', 'شخصين', 'أشخاص', 'شخص') + ' · ' + arN(t, 'أداة واحدة', 'أداتين', 'أدوات', 'أداة'),
           p + (p === 1 ? ' person' : ' people') + ' · ' + t + (t === 1 ? ' tool' : ' tools'));
}
var lastUse = function (id) { var E = entries(); for (var i = 0; i < E.length; i++) if (E[i].tool === id) return E[i]; return null; };
function usage(days) {
  var since = Date.now() - days * 86400000, c = {};
  entries().forEach(function (e) { if (e.t >= since && tool(e.tool)) c[e.tool] = (c[e.tool] || 0) + 1; });
  return c;
}
/* A short line of real figures per tool, as HTML: figures sit in <bdi> so
   they keep their order inside an Arabic sentence. */
var B = function (x) { return '<bdi dir="ltr">' + esc(x) + '</bdi>'; };
function statFor(id) {
  try {
    if (id === 'axispay') {
      var d = lsGet('axispay.days.v1', {}) || {}, mon = KFO.cairo().slice(0, 7), tot = 0, n = 0;
      Object.keys(d).forEach(function (k) { if (k.slice(0, 7) === mon && d[k].cents) { tot += d[k].cents; n++; } });
      return n ? B(KFO.money(tot / 100) + ' EGP') + ' · <span class="nw">' + L(n === 1 ? 'يوم واحد' : n === 2 ? 'يومين' : B(n) + (n <= 10 ? ' أيام' : ' يوم'), B(n) + (n === 1 ? ' day' : ' days')) + '</span>' : '';
    }
    if (id === 'recondesk') {
      var o = lsGet('rd.overrides', {}) || {}, c = 0, last = '';
      Object.keys(o).forEach(function (a) { Object.keys(o[a] || {}).forEach(function (dd) { c++; if (dd > last) last = dd; }); });
      return c ? L(B(c) + ' يوم متسجل · آخر يوم ' + B(KFO.dmy(last)), B(c) + ' days recorded · last ' + B(KFO.dmy(last)))
               : L('داتا بنك مصر من ' + B('05-Nov-2025'), 'BM data from ' + B('05-Nov-2025'));
    }
    if (id === 'ipn-splitter') { var l = lsGet('kashier_ipn_splitter_ledger_v1', null); var len = l && (Array.isArray(l) ? l.length : Object.keys(l).length); return len ? L(B(len) + ' سجل', B(len) + ' entries') : ''; }
    if (id === 'wallet-reconciliation') { var w = lsGet('wallet-recon-log-v1', null); var wl = w && (Array.isArray(w) ? w.length : Object.keys(w).length); return wl ? L(B(wl) + ' حالة', B(wl) + ' cases') : ''; }
    if (id === 'nbe-online') {
      var nr = lsGet('nbe.runs', {}) || {}, ncs = lsGet('nbe.cases', {}) || {}, nnm = lsGet('nbe.nm', {}) || {}, now = Date.now();
      var lr = Object.keys(nr).map(function (k) { return nr[k]; }).sort(function (x, y) { return x.sd < y.sd ? -1 : x.sd > y.sd ? 1 : 0; }).pop();
      var oc = 0, late = 0, on = 0;
      Object.keys(ncs).forEach(function (k) { var c = ncs[k]; if (c.state === 'open') { oc++; if (now - c.found > 86400000) late++; } else if (c.state === 'sent' && now - c.sentAt > 3 * 86400000) late++; });
      Object.keys(nnm).forEach(function (k) { if (nnm[k].state === 'open') on++; });
      if (!lr && !oc && !on) return '';
      var parts = [];
      if (lr) parts.push(L('آخر مطابقة ' + B(KFO.dmy(lr.sd)), 'Last ' + B(KFO.dmy(lr.sd))));
      if (oc || late) parts.push(L(B(oc) + ' متابعة مع البنك' + (late ? ' · ' + B(late) + ' متأخرة' : ''), B(oc) + (oc === 1 ? ' bank follow-up' : ' bank follow-ups') + (late ? ' · ' + B(late) + ' late' : '')));
      if (on) parts.push(L(B(on) + ' NOT MATCHED', B(on) + ' not matched'));
      if (lr && !oc && !on && !late) parts.push(L('كله مطابق', 'all matched'));
      return parts.join(' · ');
    }
    if (id === 'event-settlement') { var b = lsGet('es.batch', null); return b && Array.isArray(b.lines) ? L(B(b.lines.length) + ' سطر في الباتش', B(b.lines.length) + ' lines in batch') : ''; }
  } catch (e) {}
  return '';
}

/* ------------------------------ render: nav ------------------------------ */
var route = { view: 'overview', tool: null };
function renderNav() {
  var item = function (href, icon, label, subl, on, tag) {
    return '<a class="p-item' + (on ? ' on' : '') + '" href="' + href + '">' + ico(icon) + '<span style="min-width:0"><span>' + esc(label) + '</span>' + (subl ? '<span class="p-sub">' + esc(subl) + '</span>' : '') + '</span>' + (tag ? '<span class="p-tag">' + esc(tag) + '</span>' : '') + '</a>';
  };
  var group = function (g) {
    var list = TOOLS.filter(function (t) { return t.g === g && canSee(t.id); });
    return list.length ? '<div class="p-grp">' + KFO.t('g_' + g) + '</div>' + list.map(function (t) {
      var use = canUse(t.id);
      return item(use ? '#' + t.id : '#activity:' + t.id, t.icon, t.n, t.ar && AR() ? t.ar : '', route.tool === t.id || (!use && route.filter === t.id), use ? '' : L('عرض', 'view'));
    }).join('') : '';
  };
  $('nav').innerHTML = item('#overview', 'grid', KFO.t('v_overview'), '', route.view === 'overview') +
    group('recon') + group('pay') +
    '<div class="p-grp">' + KFO.t('g_rec') + '</div>' +
    item('#activity', 'list', KFO.t('v_activity'), '', route.view === 'activity' && !route.filter) +
    (canSee('rrn-check') || canSee('nbe-online') ? item('#flags', 'check', KFO.t('v_flags'), '', route.view === 'flags') : '') +
    item('#backups', 'safe', KFO.t('v_backups'), '', route.view === 'backups') +
    (canAddPeople() ? item('#access', 'users', KFO.t('v_access'), '', route.view === 'access') : '') +
    item('#settings', 'gear', KFO.t('v_settings'), '', route.view === 'settings');
}

/* ------------------------------ render: overview ------------------------------ */
function renderOverview() {
  KSec.overview();
  var s = me() || {}, h = +KFO.cairo().slice(11, 13);
  var first = (s.name || s.email || '').split(/[ @]/)[0];
  $('hello').textContent = (h < 12 ? L('صباح الخير', 'Good morning') : L('مساء الخير', 'Good evening')) + (first ? '، ' + first : '');
  if (!AR()) $('hello').textContent = $('hello').textContent.replace('، ', ', ');
  var dt = new Date(), wd = new Intl.DateTimeFormat(AR() ? 'ar-EG' : 'en-GB', { weekday: 'long', timeZone: 'Africa/Cairo' }).format(dt);
  $('today').innerHTML = esc(wd) + ' · ' + B(KFO.dmy(KFO.cairo().slice(0, 10))) + ' · ' + esc(L('القاهرة ', 'Cairo ')) + B(KFO.cairo().slice(11, 16));

  var E = entries(), dayStart = KFO.cairo().slice(0, 10), todays = E.filter(function (e) { return KFO.cairo(e.t).slice(0, 10) === dayStart; });
  var people = {}; todays.forEach(function (e) { if (e.u) people[e.u] = 1; });
  var last = E[0];
  Promise.all([meta.get('lastBackup'), meta.get('lastSync')]).then(function (v) {
    var lb = v[0], ls = v[1];
    $('kpis').innerHTML =
      kpi('hero', 'list', L('عمليات النهاردة', 'Actions today'), String(todays.length), heroLine(Object.keys(people).length, Object.keys(todays.reduce(function (a, e) { a[e.tool] = 1; return a; }, {})).length)) +
      kpi('', 'clock', L('آخر نشاط', 'Last activity'), last ? KFO.cairo(last.t).slice(11, 16) : '—', last ? toolName(last.tool) + ' · ' + ago(last.t) : L('لسه مفيش', 'Nothing yet')) +
      kpi('', 'safe', L('آخر نسخة احتياطية', 'Last backup'), lb ? KFO.cairo(lb).slice(11, 16) : '—', lb ? ago(lb) : L('لسه ما اتعملتش', 'Not taken yet')) +
      kpi('', 'sync', L('شيت الفريق', 'Team sheet'), cfg.sheetId ? (sync.state === 'ok' ? L('متوصل', 'Live') : L('متوقف', 'Paused')) : L('مش متوصل', 'Off'), cfg.sheetId ? (ls ? L('آخر حفظ ', 'saved ') + ago(ls) : '') + (sync.pending ? ' · ' + sync.pending + L(' مستني', ' waiting') : '') : L('من الإعدادات', 'In Settings'));
  });

  /* most used: pins first, then the 30-day leaders */
  var use = usage(30), ids = prefs.pins.filter(function (id) { return tool(id) && canSee(id); });
  Object.keys(use).sort(function (a, b) { return use[b] - use[a]; }).forEach(function (id) { if (ids.indexOf(id) < 0 && canSee(id)) ids.push(id); });
  ['recondesk', 'axispay', 'ipn-splitter', 'event-settlement'].concat(TOOLS.map(function (t) { return t.id; })).forEach(function (id) { if (ids.indexOf(id) < 0 && canSee(id)) ids.push(id); });
  var openOf = function (id) { return canUse(id) ? id : 'activity:' + id; };
  $('quick').innerHTML = ids.slice(0, 4).map(function (id) {
    var t = tool(id), lu = lastUse(id), st = statFor(id), pinned = prefs.pins.indexOf(id) >= 0;
    return '<div class="p-q" role="link" tabindex="0" data-open="' + openOf(id) + '">' +
      '<button class="p-pin' + (pinned ? ' on' : '') + '" type="button" data-pin="' + id + '" title="' + L('تثبيت', 'Pin') + '" aria-pressed="' + pinned + '"><svg fill="' + (pinned ? 'currentColor' : 'none') + '" stroke="currentColor"><use href="#i-star"/></svg></button>' +
      '<span class="ic">' + ico(t.icon) + '</span><div><b>' + esc(t.n) + (canUse(id) ? '' : '<span class="p-tag">' + L('عرض', 'view') + '</span>') + '</b><small>' + esc(sub(t)) + '</small></div>' +
      '<div class="st">' + (st || esc(lu ? ago(lu.t) : L('افتح الأداة', 'Open'))) + '</div></div>';
  }).join('');

  var card = function (t) {
    var lu = lastUse(t.id), st = statFor(t.id);
    return '<button class="p-t" type="button" data-open="' + openOf(t.id) + '"><span class="ic">' + ico(t.icon) + '</span><span class="tx"><b>' + esc(t.n) + (canUse(t.id) ? '' : '<span class="p-tag">' + L('عرض', 'view') + '</span>') + '</b><small>' + (st || esc(sub(t))) + '</small></span>' +
      '<span class="when">' + (lu ? ago(lu.t) : '') + '</span><svg class="go" width="16" height="16" fill="none" stroke="currentColor"><use href="#i-chev"/></svg></button>';
  };
  ['recon', 'pay'].forEach(function (g) {
    var el = $(g === 'recon' ? 'tRecon' : 'tPay'), list = TOOLS.filter(function (t) { return t.g === g && canSee(t.id); });
    el.innerHTML = list.map(card).join(''); el.hidden = !list.length; el.previousElementSibling.hidden = !list.length;
  });
  $('quick').hidden = $('quick').previousElementSibling.hidden = !ids.length;
  $('axToday').hidden = !canSee('axispay');
  renderReconSum();

  /* AxisPay today — the one thing that goes out every working day */
  var ad = (lsGet('axispay.days.v1', {}) || {})[KFO.cairo().slice(0, 10)], dls = ad && ad.downloads && ad.downloads.length ? ad.downloads[ad.downloads.length - 1] : null;
  $('axToday').innerHTML = '<div class="p-today"><div class="k-row"><span class="k-eyebrow">AxisPay · ' + L('النهاردة', 'today') + '</span><span class="k-spacer"></span>' +
    (dls ? '<span class="k-badge k-badge-ok">' + L('الشيت اتنزل ', 'Sheet downloaded ') + esc(dls.at) + '</span>' : ad && ad.cents ? '<span class="k-badge k-badge-warn">' + L('جاهز يتبعت', 'Ready to send') + '</span>' : '<span class="k-badge k-badge-mute">' + L('لسه مفيش مبلغ', 'No amount yet') + '</span>') +
    '</div><div class="amt">' + (ad && ad.cents ? KFO.money(ad.cents / 100) + ' <span class="k-sm k-faint">EGP</span>' : '—') + '</div>' +
    (canUse('axispay') ? '<button class="k-btn k-btn-sm" type="button" data-open="axispay" style="margin-top:8px">' + L('افتح AxisPay', 'Open AxisPay') + '</button>' : '') + '</div>';

  $('feed').innerHTML = E.length ? E.slice(0, 10).map(feedRow).join('') : '<div class="k-empty">' + L('أول ما حد يشتغل على أي أداة هيظهر هنا.', 'Work done in any tool shows up here.') + '</div>';
}
/* ------------------------------ reconciliation summary (home) ------------------------------ */
/* one line per reconciliation tool: where it stands and what is still open, from this browser's saved work */
function reconState(id) {
  var now = Date.now(), r = { open: 0, late: 0, last: '', note: '' };
  if (id === 'recondesk') {
    var o = lsGet('rd.overrides', {}) || {}, cs = lsGet('rd.cases', {}) || {};
    Object.keys(o).forEach(function (a) { Object.keys(o[a] || {}).forEach(function (d) { if (d > r.last) r.last = d; }); });
    Object.keys(cs).forEach(function (k) { var c = cs[k] || {}; if (c.status !== 'resolved') { r.open++; if (c.status === 'escalated') r.late++; } });
    r.note = r.open ? L(B(r.open) + ' حالة مفتوحة', B(r.open) + ' open cases') : '';
  } else if (id === 'nbe-online') {
    var nr = lsGet('nbe.runs', {}) || {}, nc = lsGet('nbe.cases', {}) || {}, nm = lsGet('nbe.nm', {}) || {}, on = 0;
    Object.keys(nr).forEach(function (k) { var sd = nr[k] && nr[k].sd; if (sd && sd > r.last) r.last = sd; });
    Object.keys(nc).forEach(function (k) { var c = nc[k]; if (c.state === 'open') { r.open++; if (now - c.found > 86400000) r.late++; } else if (c.state === 'sent' && now - c.sentAt > 3 * 86400000) { r.open++; r.late++; } });
    Object.keys(nm).forEach(function (k) { if (nm[k].state === 'open') on++; });
    var parts = [];
    if (r.open) parts.push(L(B(r.open) + ' متابعة مع البنك', B(r.open) + ' bank follow-ups'));
    if (on) { parts.push(B(on) + ' NOT MATCHED'); r.open += on; }
    r.note = parts.join(' · ');
  } else if (id === 'wallet-reconciliation') {
    var w = lsGet('wallet-recon-log-v1', null), n = w ? (Array.isArray(w) ? w.length : Object.keys(w).length) : 0;
    r.note = n ? L(B(n) + ' حالة متسجلة', B(n) + ' cases logged') : '';
  }
  if (r.last && typeof r.last === 'number') r.last = KFO.cairo(r.last).slice(0, 10);
  var lu = lastUse(id); r.used = lu ? lu.t : 0;
  return r;
}
function renderReconSum() {
  var list = TOOLS.filter(function (t) { return t.g === 'recon' && canSee(t.id); }), el = $('reconSum');
  el.hidden = !list.length; if (!list.length) return;
  var tot = { open: 0, late: 0 };
  var rows = list.map(function (t) {
    var r = reconState(t.id); tot.open += r.open; tot.late += r.late;
    var badge = r.late ? '<span class="k-badge k-badge-bad">' + L('متأخر', 'Late') + '</span>'
      : r.open ? '<span class="k-badge k-badge-warn">' + L('مفتوح', 'Open') + '</span>'
      : r.last || r.used ? '<span class="k-badge k-badge-ok">' + L('تمام', 'Clear') + '</span>' : '<span class="k-badge k-badge-mute">' + L('لسه', 'Not yet') + '</span>';
    var when = r.last ? L('آخر يوم ', 'Last day ') + B(KFO.dmy(String(r.last).slice(0, 10))) : r.used ? L('آخر شغل ', 'Last work ') + esc(ago(r.used)) : L('مفيش شغل متسجل', 'No work recorded');
    return '<div class="p-rs" role="link" tabindex="0" data-open="' + (canUse(t.id) ? t.id : 'activity:' + t.id) + '"><span class="ic">' + ico(t.icon) + '</span>' +
      '<div class="tx"><b>' + esc(t.n) + '</b><small>' + when + (r.note ? ' · ' + r.note : '') + '</small></div>' + badge + '</div>';
  }).join('');
  el.innerHTML = '<div class="k-card-h"><h3>' + L('ملخص المطابقات', 'Reconciliation summary') + '</h3><span class="k-spacer"></span>' +
    (tot.open ? '<span class="k-sm k-dim">' + L(B(tot.open) + ' مفتوح' + (tot.late ? ' · ' + B(tot.late) + ' متأخر' : ''), B(tot.open) + ' open' + (tot.late ? ' · ' + B(tot.late) + ' late' : '')) + '</span>' : '') +
    '</div><div class="p-rsl">' + rows + '</div><div class="k-card-b k-sm k-faint" style="padding-top:0">' + L('من الشغل المحفوظ على الجهاز ده.', 'From the work saved on this device.') + '</div>';
}
function kpi(cls, icon, k, v, m) {
  var txt = /[^\d:.,\s—-]/.test(v) ? ' txt' : '';
  return '<div class="p-kpi ' + cls + '"><div class="lbl"><i>' + ico(icon) + '</i>' + esc(k) + '</div><div class="v' + txt + '">' + esc(v) + '</div><div class="m">' + esc(m) + '</div></div>';
}
function feedRow(e) {
  var cls = /حذف|removed|restore|استرجاع/i.test(e.action) ? 'warn' : /download|اتنزل|نسخة|Backup/i.test(e.action) ? 'ok' : 'info';
  return '<div class="p-f"><span class="k-dot dot ' + cls + '"></span><b>' + esc(toolName(e.tool)) + ' · ' + esc(e.action) + '</b>' +
    (e.detail ? '<span class="d">' + esc(e.detail) + '</span>' : '') +
    '<span class="w">' + esc(KFO.cairo(e.t)) + (e.u ? ' · ' + esc(e.u.split('@')[0]) : '') + '</span></div>';
}

/* ------------------------------ render: activity ------------------------------ */
var aLimit = 200;
function filtered() {
  var tl = $('aTool').value, us = $('aUser').value, f = $('aFrom').value, to = $('aTo').value, q = $('aQ').value.trim().toLowerCase();
  return entries().filter(function (e) {
    var d = KFO.cairo(e.t).slice(0, 10);
    return (!tl || e.tool === tl) && (!us || e.u === us) && (!f || d >= f) && (!to || d <= to) &&
      (!q || (e.action + ' ' + e.detail + ' ' + e.u + ' ' + toolName(e.tool)).toLowerCase().indexOf(q) >= 0);
  });
}
function renderActivity(preset) {
  var keepT = preset || $('aTool').value, keepU = $('aUser').value;
  var tools = {}, users = {}; entries().forEach(function (e) { tools[e.tool] = 1; if (e.u) users[e.u] = 1; });
  if (preset) tools[preset] = 1;
  $('aTool').innerHTML = '<option value="">' + L('كل الأدوات', 'All tools') + '</option>' + Object.keys(tools).sort().map(function (t) { return '<option value="' + esc(t) + '">' + esc(toolName(t)) + '</option>'; }).join('');
  $('aUser').innerHTML = '<option value="">' + L('الكل', 'Everyone') + '</option>' + Object.keys(users).sort().map(function (u) { return '<option value="' + esc(u) + '">' + esc(u) + '</option>'; }).join('');
  $('aTool').value = keepT; $('aUser').value = keepU;
  var rows = filtered();
  $('aCount').textContent = rows.length.toLocaleString('en-US') + L(' عملية', ' actions');
  $('aTable').innerHTML = rows.length ? '<table class="k-table"><thead><tr><th>' + L('الوقت', 'Time') + '</th><th>' + L('المستخدم', 'User') + '</th><th>' + L('الأداة', 'Tool') + '</th><th>' + L('الإجراء', 'Action') + '</th><th>' + L('التفاصيل', 'Detail') + '</th></tr></thead><tbody>' +
    rows.slice(0, aLimit).map(function (e) {
      return '<tr><td class="k-num k-sm">' + esc(KFO.cairo(e.t)) + '</td><td class="k-sm" dir="ltr" style="text-align:start">' + esc(e.u || '—') + '</td><td>' + esc(toolName(e.tool)) + '</td><td dir="auto"><b style="font-weight:600">' + esc(e.action) + '</b></td><td class="k-sm k-dim" dir="auto" style="white-space:normal;min-width:220px">' + esc(e.detail) + '</td></tr>';
    }).join('') + '</tbody></table>' : '<div class="k-empty">' + L('مفيش عمليات بالفلاتر دي.', 'No actions match these filters.') + '</div>';
  $('aMoreWrap').hidden = rows.length <= aLimit;
}
function exportActivity(kind) {
  var rows = filtered();
  if (!rows.length) { KFO.toast(L('مفيش حاجة تتصدّر', 'Nothing to export'), 'warn'); return; }
  var head = ['Time (Cairo)', 'User', 'Tool', 'Action', 'Detail'];
  var body = rows.map(function (e) { return [KFO.cairo(e.t), e.u, toolName(e.tool), e.action, e.detail]; });
  var name = 'Activity ' + KFO.cairo().slice(0, 10);
  if (kind === 'csv') SHEET.csv([head].concat(body), name + '.csv');
  else SHEET.write([{ name: 'Activity', head: head, rows: body, widths: [17, 30, 18, 26, 60] }], name + '.xlsx');
  note(L('تصدير السجل', 'Activity exported'), rows.length + ' ' + kind.toUpperCase());
}

/* ------------------------------ render: backups ------------------------------ */
async function renderBackups() {
  await store();
  var all = (await KFO.db.all(db, 'snaps', 't')).reverse(), c = collect();
  $('bCloud').hidden = !(cfg.sheetId && canBackup()); $('bArc').hidden = !(canBackup() && window.KArchive); $('bDb').hidden = !me() || me().role === 'Viewer';
  var lastDb = await meta.get('lastRecords'), lastSheet = await meta.get('lastDataSync');
  $('bStats').innerHTML = stat(L('داتا الأدوات دلوقتي', 'Tool data now'), fmtBytes(c.bytes), c.keys + ' keys') +
    stat(L('النسخ المحفوظة', 'Backups kept'), String(all.length), L('آخر 30 نسخة', 'last 30 kept')) +
    stat(L('آخر نسخة', 'Latest backup'), all[0] ? KFO.cairo(all[0].t).slice(11, 16) : '—', all[0] ? ago(all[0].t) : '') +
    stat(L('آخر حفظ في الداتابيز', 'Last saved to the database'), lastDb ? KFO.cairo(lastDb).slice(11, 16) : '—', lastDb ? ago(lastDb) : '') +
    (canBackup() ? stat(L('آخر نسخة في شيت الفريق', 'Last team sheet copy'), lastSheet ? KFO.cairo(lastSheet).slice(11, 16) : '—', lastSheet ? ago(lastSheet) : L('لسه', 'not yet')) : '');
  $('bTable').innerHTML = all.length ? '<table class="k-table"><thead><tr><th>' + L('الوقت', 'Time') + '</th><th>' + L('السبب', 'Reason') + '</th><th>' + L('بواسطة', 'By') + '</th><th class="k-n">Keys</th><th class="k-n">' + L('الحجم', 'Size') + '</th><th></th></tr></thead><tbody>' +
    all.map(function (s) {
      return '<tr><td class="k-num k-sm">' + esc(KFO.cairo(s.t)) + '</td><td class="k-sm">' + esc(s.reason || '') + '</td><td class="k-sm k-dim" dir="ltr" style="text-align:start">' + esc(s.u || '') + '</td><td class="k-n">' + s.keys + '</td><td class="k-n">' + fmtBytes(s.bytes) +
        '</td><td style="text-align:end"><button class="k-btn k-btn-sm" data-bdl="' + s.id + '">' + L('تنزيل', 'Download') + '</button> <button class="k-btn k-btn-sm k-btn-danger" data-brs="' + s.id + '">' + L('استرجاع', 'Restore') + '</button></td></tr>';
    }).join('') + '</tbody></table>' : '<div class="k-empty">' + L('لسه مفيش نسخ.', 'No backups yet.') + '</div>';
}
function stat(k, v, m) { return '<div class="k-stat"><div class="k-k">' + esc(k) + '</div><div class="k-v">' + esc(v) + '</div><div class="k-m">' + esc(m) + '</div></div>'; }

/* ------------------------------ render: settings ------------------------------ */
function renderSettings() {
  $('sSheet').value = cfg.sheetId ? 'https://docs.google.com/spreadsheets/d/' + cfg.sheetId : '';
  var s = me(); $('sWho').textContent = s ? s.email + ' · ' + L('الجلسة لحد ', 'session until ') + KFO.cairo(s.exp).slice(11, 16) : '';
  var mg = canManage();
  $('sSheetField').hidden = $('sSheetBtns').hidden = !mg;
  $('sImportCard').hidden = !mg || !cfg.sheetId;
  $('sRole').innerHTML = s ? esc(L('دورك: ', 'Your role: ')) + '<span class="x-role ' + s.role + '">' + esc(roleName(s.role)) + '</span> <span class="k-dim">· ' + esc(visibleTools().map(function (t) { return t.n; }).join(' · ')) + '</span>' : '';
  paintSync();
}

/* ------------------------------ routing ------------------------------ */
var pendingDenied = null;
function go() {
  var h = decodeURIComponent(location.hash.replace(/^#/, '')) || 'overview', filt = null;
  if (/^activity:/.test(h)) { filt = h.slice(9); h = 'activity'; }
  if (RETIRED[h]) { route = { view: 'overview', tool: null, retired: h }; }
  else if (tool(h)) route = canUse(h) ? { view: 'tool', tool: h } : { view: 'overview', tool: null, denied: h };
  else route = { view: VIEWS[h] && (h !== 'access' || canAddPeople()) && (h !== 'flags' || canSee('rrn-check') || canSee('nbe-online')) ? h : 'overview', tool: null, filter: filt && canSee(filt) ? filt : null };
  if (pendingDenied && route.view === 'overview') route.denied = pendingDenied;   /* kept through re-draws until they move */
  ['vOverview', 'vTool', 'vActivity', 'vBackups', 'vAccess', 'vSettings', 'vFlags'].forEach(function (v) { $(v).classList.remove('on'); });
  var t = tool(route.tool);
  $('openTab').hidden = !t;
  if (t) {
    $('vTool').classList.add('on'); $('title').textContent = t.n; $('crumb').textContent = sub(t);
    $('openTab').href = '../' + t.id + '/';
    var want = new URL('../' + t.id + '/', location.href).href;
    if (PFrames.show(t.id, want)) { $('load').classList.remove('gone'); note(L('فتح الأداة', 'Tool opened'), '', t.id); } else $('load').classList.add('gone');
  } else {
    var key = route.view, vid = 'v' + key.charAt(0).toUpperCase() + key.slice(1);
    $(vid).classList.add('on');
    $('title').textContent = KFO.t(VIEWS[key].t); $('crumb').textContent = 'Kashier · Financial Ops';
    if (key === 'overview') renderOverview();
    else if (key === 'activity') { renderActivity(route.filter); loadTeam().then(function (ch) { if (ch && route.view === 'activity') renderActivity(); }); }
    else if (key === 'flags') { if (window.KFlags) KFlags.render(); }
    else if (key === 'backups') renderBackups(); else if (key === 'access') renderAccess(); else renderSettings();
  }
  $('retired').innerHTML = route.retired ? '<div class="k-note warn" style="max-width:520px">' + L('Morning Settlement اتشالت من البوابة. الجزء اللي لسه شغال منها — تحويل AxisPay — بقى أداة لوحده. ', 'Morning Settlement has been retired. The part still in use — the AxisPay transfer — is its own tool now. ') + (canUse('axispay') ? '<a href="#axispay">AxisPay</a>' : '') + '</div>'
    : route.denied ? '<div class="k-note warn" style="max-width:520px" id="deniedNote">' + esc(L('مالكش صلاحية تشتغل على ' + toolName(route.denied) + '. اطلبها من صاحب البوابة.', 'You do not have access to work in ' + toolName(route.denied) + '. Ask the portal owner.')) + '</div>' : '';
  renderNav();
  $('app').classList.remove('nav-open');
}
function refreshOnLog() {
  if (route.view === 'overview') renderOverview();
  else if (route.view === 'activity') renderActivity();
}

/* ------------------------------ render: access ------------------------------ */
var ACC = { people: null };
function roleOptions() {
  var lv = LEVEL[(me() || {}).role] || 0, opts = ['Editor', 'Viewer', 'Admin'].filter(function (r) { return LEVEL[r] <= lv; }), keep = $('xRole').value;
  $('xRole').innerHTML = opts.map(function (r) { return '<option value="' + r + '">' + esc(roleName(r)) + (AR() ? ' — ' + r : '') + '</option>'; }).join('');
  if (opts.indexOf(keep) >= 0) $('xRole').value = keep;
}
function toolBoxes(sel) {
  var keep = sel || [].map.call(document.querySelectorAll('#xTools input:checked'), function (i) { return i.value; });
  var s = me() || {}, mine = s.role === 'Editor' ? (s.tools || []) : null;
  $('xTools').innerHTML = TOOLS.filter(function (t) { return !mine || mine.indexOf(t.id) >= 0 || keep.indexOf(t.id) >= 0; }).map(function (t) { return '<label class="x-tool"><input type="checkbox" value="' + t.id + '"' + (keep.indexOf(t.id) >= 0 ? ' checked' : '') + '><span>' + esc(t.n) + '</span></label>'; }).join('');
}
function paintRoleHelp() {
  var r = $('xRole').value, admin = r === 'Admin';
  [].forEach.call(document.querySelectorAll('#xTools .x-tool'), function (l) { l.classList.toggle('off', admin); l.querySelector('input').disabled = admin; });
  $('xHelp').textContent = ({
    Editor: L('محرر: يفتح الأدوات المتعلّم عليها ويشتغل فيها، وكل اللي يعمله بيتسجل باسمه.', 'Editor: opens the ticked tools and works in them; everything they do is recorded under their name.'),
    Viewer: L('مشاهد: يشوف أرقام وسجلات الأدوات المتعلّم عليها بس، من غير ما يفتحها أو يشتغل فيها.', 'Viewer: sees the figures and records of the ticked tools only, without opening or working in them.'),
    Admin: L('أدمن: يفتح كل الأدوات ويشتغل فيها. إضافة الناس وإيقافهم لصاحب البوابة، أو لحد هو سمحله.', 'Admin: opens and works in every tool. Adding and stopping people stays with the owner, or with someone the owner allowed.')
  })[r] || '';
  var ca = $('xCanAdd'); if (ca) { ca.disabled = r === 'Viewer'; if (r === 'Viewer') ca.checked = false; }
}
function xmsg(kind, html) { $('xMsg').innerHTML = html ? '<div class="k-note ' + kind + '">' + html + '</div>' : ''; }
function fillForm(p) {
  $('xEmail').value = p ? p.email : ''; $('xEmail').readOnly = !!p; $('xName').value = p ? p.name : '';
  roleOptions(); $('xRole').value = p && p.role !== 'Disabled' && p.role !== 'Owner' ? p.role : 'Editor';
  $('xCanAdd').checked = !!(p && p.canAdd); $('xInvite').checked = !p;
  toolBoxes(p ? p.tools : []); paintRoleHelp(); xmsg();
  $('xFormTitle').textContent = p ? KFO.t('x_edit') + ' · ' + (p.name || p.email) : KFO.t('x_add');
}
async function renderAccess(force) {
  if (!canAddPeople()) { location.hash = 'overview'; return; }
  $('xSheet').hidden = !canManage(); $('xCanAddRow').hidden = !canManage();
  $('xSheet').href = 'https://docs.google.com/spreadsheets/d/' + cfg.sheetId + '/edit';
  if (!$('xTools').children.length) fillForm(null); else { roleOptions(); paintRoleHelp(); }
  if (force || !ACC.people) {
    $('xTable').innerHTML = '<div class="k-empty">' + KFO.t('loading') + '</div>';
    try { ACC.people = await readMembers(); } catch (e) { $('xTable').innerHTML = '<div class="k-note bad">' + esc(e.message) + '</div>'; return; }
  }
  paintPeople(); KSec.page();
}
function paintPeople() {
  var s = me(), P = ACC.people || [];
  var on = P.filter(function (p) { return p.role !== 'Disabled'; }).length;
  $('xCount').textContent = L(arN(on, 'شخص واحد عنده access', 'شخصين عندهم access', 'أشخاص عندهم access', 'شخص عندهم access'), on + (on === 1 ? ' person' : ' people') + ' with access');
  $('xTable').innerHTML = '<table class="k-table"><thead><tr><th>' + L('الشخص', 'Person') + '</th><th>' + L('الدور', 'Role') + '</th><th>' + L('الأدوات', 'Tools') + '</th><th>' + L('آخر تعديل', 'Last change') + '</th><th></th></tr></thead><tbody>' +
    P.map(function (p) {
      var all = p.role === 'Owner' || p.role === 'Admin';
      var tl = all ? '<span class="x-chip">' + L('كل الأدوات', 'Every tool') + '</span>' : (p.tools.map(function (id) { return '<span class="x-chip">' + esc(toolName(id)) + '</span>'; }).join('') || '<span class="k-faint k-sm">—</span>');
      var fixed = p.role === 'Owner' || p.email === s.email || (s.role !== 'Owner' && (LEVEL[p.role] || 0) > (LEVEL[s.role] || 0))
        || (s.role === 'Editor' && p.tools.some(function (t) { return (s.tools || []).indexOf(t) < 0; }));   // an editor only handles people within their own tools
      if (p.canAdd && (p.role === 'Admin' || p.role === 'Editor')) tl += '<span class="x-chip">' + L('يضيف أشخاص', 'Adds people') + '</span>';
      return '<tr' + (p.role === 'Disabled' ? ' style="opacity:.6"' : '') + '><td><b>' + esc(p.name || p.email.split('@')[0]) + '</b><div class="k-sm k-faint" dir="ltr" style="text-align:start">' + esc(p.email) + '</div></td>' +
        '<td><span class="x-role ' + p.role + '">' + esc(roleName(p.role)) + '</span></td><td><div class="x-chips">' + tl + '</div></td>' +
        '<td class="k-sm k-dim"><bdi dir="ltr">' + esc(p.at) + '</bdi>' + (p.by ? '<div class="k-faint">' + esc(p.by.split('@')[0]) + '</div>' : '') + '</td>' +
        '<td style="text-align:end;white-space:nowrap">' + (fixed ? '' : '<button class="k-btn k-btn-sm" type="button" data-xedit="' + esc(p.email) + '">' + KFO.t('x_edit') + '</button>' +
          (p.role === 'Disabled' ? '' : ' <button class="k-btn k-btn-sm k-btn-danger" type="button" data-xoff="' + esc(p.email) + '">' + L('إيقاف', 'Stop') + '</button>')) + '</td></tr>';
    }).join('') + '</tbody></table>';
}
var portalLink = function () { return location.origin + location.pathname; };
/* save one person: their row in the members table (the database checks it is the owner asking) */
async function saveMember(stop) {
  var s = me(), email = (stop || $('xEmail').value).trim().toLowerCase(), btn = $('xSave');
  var name = stop ? null : $('xName').value.trim(), role = stop ? 'Disabled' : $('xRole').value;
  var tools = stop ? null : [].map.call(document.querySelectorAll('#xTools input:checked'), function (i) { return i.value; });
  if (!canAddPeople(s)) { xmsg('bad', esc(L('صاحب البوابة بس اللي يضيف أو يعدّل، أو حد هو سمحله.', 'Only the portal owner, or someone they allowed, adds or changes people.'))); return; }
  if (!stop && (LEVEL[role] || 0) > (LEVEL[s.role] || 0)) { xmsg('bad', esc(L('تقدر تدي لحد دورك بس.', 'You can give at most your own role.'))); return; }
  if (!stop && s.role === 'Editor' && tools.some(function (t) { return (s.tools || []).indexOf(t) < 0; })) { xmsg('bad', esc(L('تقدر تدي الأدوات اللي معاك بس.', 'You can only give tools you have yourself.'))); return; }
  if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(email)) { xmsg('bad', esc(L('الإيميل ده مش مظبوط.', 'That email does not look right.'))); return; }
  if (!stop && ['Admin', 'Editor', 'Viewer'].indexOf(role) < 0) { xmsg('bad', esc(L('اختار الدور.', 'Pick a role.'))); return; }
  if (!stop && role !== 'Admin' && !tools.length) { xmsg('bad', esc(L('اختار أداة واحدة على الأقل.', 'Pick at least one tool.'))); return; }
  var inv = !stop && window.KInvite && $('xInvite').checked, invErr = null;
  if (inv && !(tokenValid() && String(auth.scope).split(' ').indexOf(KInvite.SCOPE) >= 0)) { try { await requestToken(false, KInvite.SCOPE); } catch (e) { invErr = e; } }
  btn.disabled = true; xmsg('info', esc(L('بيحفظ…', 'Saving…')));
  try {
    var people = ACC.people || await readMembers(), cur = people.filter(function (p) { return p.email === email; })[0];
    if (cur && s.role !== 'Owner' && (LEVEL[cur.role] || 0) > (LEVEL[s.role] || 0)) throw new Error(L('ماتقدرش تعدّل حد دوره أعلى منك.', 'You cannot change someone above your level.'));
    if (cur && (cur.role === 'Owner' || cur.email === s.email)) throw new Error(L('الصلاحيات دي ثابتة.', 'These permissions cannot be changed here.'));
    if (stop && !cur) throw new Error(L('الشخص ده مش موجود.', 'This person is not on the list.'));
    var keepTools = stop ? cur.tools : role === 'Admin' ? TOOLS.map(function (t) { return t.id; }) : tools;
    var nm = (name === null ? cur.name : (name || (cur && cur.name) || '')).slice(0, 120);
    var row = { email: email, name: nm, role: role, tools: keepTools };
    if (HAS_CAN_ADD && s.role === 'Owner' && !stop) row.can_add = (role === 'Admin' || role === 'Editor') && $('xCanAdd').checked;
    try { await KDB.upsert('members', [row], 'email'); } catch (e) { throw dbErr(e); }
    ACC.people = await readMembers();
    var saved = ACC.people.filter(function (p) { return p.email === email; })[0];
    if (!saved || saved.role !== role) throw new Error(L('الداتابيز ما حفظتش التعديل. اعمل تحديث وجرّب تاني.', 'The database did not keep the change. Refresh and try again.'));
    await note(L('صلاحيات', 'Access'), email + ' → ' + role + (stop || role === 'Admin' ? '' : ' · ' + keepTools.map(toolName).join(', ')) + (row.can_add ? ' · ' + L('يضيف أشخاص', 'adds people') : ''));
    if (stop) xmsg('ok', esc(L('اتوقف ' + email + '. مش هيقدر يدخل البوابة ولا يقرا أو يكتب في الداتابيز. لو كان متشير معاه شيت الفريق، شيله من زرار Share في الشيت.', email + ' was stopped. They can no longer sign in or read or write the database. If the team sheet was shared with them, remove them with the sheet’s Share button.')));
    else if (inv) {
      try {
        if (invErr) throw invErr;
        if (String(auth.scope).split(' ').indexOf(KInvite.SCOPE) < 0) throw new Error(L('صلاحية Gmail ما اتعلّمش عليها في نافذة Google.', 'The Gmail permission was not ticked in Google’s window.'));
        await KInvite.send(auth.token, KInvite.message({ to: email, name: nm, role: role, tools: keepTools.map(toolName), link: portalLink(), fromName: s.name, fromEmail: s.email, update: !!(cur && cur.role !== 'Disabled'), canAdd: !!row.can_add }).raw);
        await note(L('صلاحيات', 'Access'), L('إيميل دعوة اتبعت لـ ', 'Invite email sent to ') + email);
        xmsg('ok', esc(L('اتحفظ واتبعتله إيميل على ' + email + ' فيه الدور والأدوات ولينك البوابة.', 'Saved, and an email with the role, tools and portal link went to ' + email + '.')));
      } catch (e) { xmsg('warn', esc(L('اتحفظ، بس الإيميل ما اتبعتش (' + e.message + '). ابعتله لينك البوابة: ', 'Saved, but the email was not sent (' + e.message + '). Send them the portal link: ')) + '<bdi dir="ltr">' + esc(portalLink()) + '</bdi>'); }
    }
    else xmsg('ok', esc(L('اتحفظ. ابعتله لينك البوابة: ', 'Saved. Send them the portal link: ')) + '<bdi dir="ltr">' + esc(portalLink()) + '</bdi>');
    if (!stop) { $('xEmail').readOnly = true; $('xFormTitle').textContent = KFO.t('x_edit') + ' · ' + (nm || email); }
    paintPeople();
  } catch (e) { xmsg('bad', esc(e.message)); }
  finally { btn.disabled = false; }
}
PFrames.loaded(function () { $('load').classList.add('gone'); });

/* ------------------------------ gate ------------------------------ */
/* Google's own button gives an ID token for this site's Google client; the
   database checks it (with a one-time nonce) and opens a session. */
var gid = { raw: null, tries: 0 };
var gidReady = function () { return !!(window.google && google.accounts && google.accounts.id); };
async function mountGoogle() {
  var host = $('gBtn'); if (!host || $('gate').hidden) return;
  if (!gidReady()) {
    if (++gid.tries > 40) { var e = $('gErr'); e.textContent = L('Google sign-in ما اتحملش. اتأكد من النت واعمل reload.', 'Google sign-in did not load. Check the connection and reload.'); e.classList.add('on'); return; }
    setTimeout(mountGoogle, 250); return;
  }
  var n = await KDB.nonce(); gid.raw = n[0];
  google.accounts.id.initialize({ client_id: PORTAL_CLIENT, nonce: n[1], callback: onGoogle, ux_mode: 'popup', auto_select: false, cancel_on_tap_outside: true, itp_support: true, use_fedcm_for_button: true });
  host.textContent = '';
  google.accounts.id.renderButton(host, { type: 'standard', theme: KFO.effectiveTheme() === 'dark' ? 'filled_black' : 'outline', size: 'large', shape: 'pill', text: 'signin_with', logo_alignment: 'left', locale: KFO.lang, width: Math.max(220, Math.min(host.clientWidth || 320, 400)) });
}
function claimsOf(jwt) {
  try { var p = jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'); return JSON.parse(decodeURIComponent(escape(atob(p + '==='.slice((p.length + 3) % 4))))); } catch (e) { return {}; }
}
function showGate(msg) {
  $('app').hidden = true; $('gate').hidden = false;
  var e = $('gErr'); e.textContent = msg || ''; e.classList.toggle('on', !!msg);
  $('gBusy').hidden = true;
  KFO.translate($('gate'));
  gid.tries = 0; mountGoogle();
}
/* the backups go to this sheet, so a link someone sent must be agreed to first */
async function askSheet() {
  var id = linkSheet; linkSheet = ''; if (!id || !canBackup(me())) return;
  if (!confirm(L('اللينك ده عايز يغيّر شيت الفريق اللي النسخ الاحتياطية بتتكتب فيه. وافق بس لو اللينك من صاحب البوابة.\n\nالشيت الجديد: ', 'This link wants to change the team sheet that backups are written to. Agree only if the portal owner sent it.\n\nNew sheet: ') + id)) return;
  cfg.sheetId = id; saveCfg();
  await note(L('شيت الفريق اتغيّر من لينك', 'Team sheet changed from a link'), id);
}
async function showApp() {
  $('gate').hidden = true; $('app').hidden = false;
  var s = me();
  $('uName').textContent = s.name || s.email.split('@')[0];
  $('uMail').textContent = s.email;
  $('uAv').innerHTML = s.picture ? '<img alt="" src="' + esc(s.picture) + '" referrerpolicy="no-referrer">' : esc((s.name || s.email).charAt(0).toUpperCase());
  await store();
  LOG = (await KFO.db.all(db, 'log', 't')).reverse();
  await drain();
  await dailyBackup();
  var next = /[?&]next=([^&]+)/.exec(location.search), den = /[?&]denied=([^&]+)/.exec(location.search);
  if (next) {
    var id = decodeURIComponent(next[1]).split('/').filter(Boolean)[0];
    history.replaceState(null, '', location.pathname + '#' + (tool(id) || RETIRED[id] ? id : 'overview'));
  } else if (den) { pendingDenied = decodeURIComponent(den[1]); history.replaceState(null, '', location.pathname + '#overview'); }
  go(); flush();
  refreshAccess();
  loadTeam(true).then(function (ch) { if (ch) refreshOnLog(); });
  newDevice().then(function () { scheduleRecords(); });
  await askSheet();
  dailySync();
}
/* a browser with none of the person's tool data, while the database has some: say where to get it back */
async function newDevice() {
  var s = me(); if (!s || collect().keys > 0) return;
  try { var n = await KDB.count('records', { user_email: 'eq.' + s.email }); if (n > 0) KFO.toast(L('ليك ' + n + ' قيمة محفوظة في الداتابيز. من "النسخ الاحتياطية" اضغط "استرجاع من الداتابيز".', 'You have ' + n + ' saved values in the database. In Backups, press “Restore from the database”.'), 'warn'); } catch (e) {}
}
async function onGoogle(r) {
  var raw = gid.raw; gid.raw = null;
  var e0 = $('gErr'); e0.textContent = ''; e0.classList.remove('on'); $('gBusy').hidden = false;
  try {
    if (!r || !r.credential || !raw) throw new Error(L('Google ما رجّعش الدخول. جرّب تاني.', 'Google did not complete the sign-in. Try again.'));
    var c = claimsOf(r.credential);
    var sess; try { sess = await KDB.signInWithGoogle(r.credential, raw); } catch (e) { throw dbErr(e); }
    var email = sess.email || String(c.email || '').toLowerCase();
    var g = await accessFor(email);                  // only people in the members table, with their tools
    startSession({ email: email, name: g.name || c.name || '', picture: c.picture || '' }, g);
    await store();
    await note(L('تسجيل دخول', 'Signed in'), email);
    await showApp();
  } catch (e) { if (e.denied) await KSec.denied(); if (e.denied || KDB.session()) await KDB.signOut(); endSession(); showGate(e.message); }
}
async function signOut() {
  var s = me();
  if (db && s) { await note(L('تسجيل خروج', 'Signed out'), s.email); await flush(); }
  dropToken(); await KDB.signOut(); endSession(); PFrames.clear();
  try { if (gidReady()) google.accounts.id.disableAutoSelect(); } catch (e) {}
  showGate();
}

/* ------------------------------ wiring ------------------------------ */
$('signOut').addEventListener('click', signOut);
$('sOut').addEventListener('click', signOut);
/* the menu button: on a phone it slides the menu in; on a wide screen it hides or shows the side list (remembered) */
var wide = function () { return window.matchMedia('(min-width:981px)').matches; };
function paintNavHide() { var h = !!prefs.navHide; $('app').classList.toggle('nav-hide', h); $('burger').setAttribute('aria-expanded', String(wide() ? !h : $('app').classList.contains('nav-open'))); $('burger').title = h ? L('إظهار القايمة', 'Show the menu') : L('إخفاء القايمة', 'Hide the menu'); }
$('burger').addEventListener('click', function () {
  if (wide()) { prefs.navHide = !prefs.navHide; savePrefs(); paintNavHide(); }
  else $('app').classList.toggle('nav-open');
});
paintNavHide();
$('scrim').addEventListener('click', function () { $('app').classList.remove('nav-open'); });
$('sync').addEventListener('click', function () {
  if (!KDB.session()) { signOut(); return; }
  flush(); pushRecords();
  if (sync.err) KFO.toast(sync.err, 'bad');
});
document.body.addEventListener('click', function (e) {
  var pin = e.target.closest('[data-pin]');
  if (pin) {
    e.stopPropagation();
    var id = pin.getAttribute('data-pin'), i = prefs.pins.indexOf(id);
    if (i >= 0) prefs.pins.splice(i, 1); else prefs.pins.unshift(id);
    prefs.pins = prefs.pins.slice(0, 4); savePrefs(); renderOverview(); return;
  }
  var o = e.target.closest('[data-open]'); if (o) { location.hash = o.getAttribute('data-open'); return; }
  var bd = e.target.closest('[data-bdl]');
  if (bd) {
    KFO.db.get(db, 'snaps', bd.getAttribute('data-bdl')).then(function (s) {
      var blob = new Blob([JSON.stringify({ kind: 'kashier-financial-ops-backup', v: 1, id: s.id, t: s.t, at: KFO.cairo(s.t), u: s.u, keys: s.keys, data: s.data }, null, 1)], { type: 'application/json' });
      SHEET.save(blob, 'Financial Ops backup ' + KFO.cairo(s.t).replace(':', '') + '.json');
      note(L('تنزيل نسخة', 'Backup downloaded'), KFO.cairo(s.t));
    }); return;
  }
  var br = e.target.closest('[data-brs]');
  if (br) { KFO.db.get(db, 'snaps', br.getAttribute('data-brs')).then(function (s) { restore(s); }); return; }
  var xe = e.target.closest('[data-xedit]');
  if (xe) { fillForm((ACC.people || []).filter(function (p) { return p.email === xe.getAttribute('data-xedit'); })[0] || null); $('xEmail').scrollIntoView({ block: 'center' }); return; }
  var xo = e.target.closest('[data-xoff]');
  if (xo) {
    var who = xo.getAttribute('data-xoff');
    if (!confirm(L('إيقاف ' + who + '؟ مش هيقدر يدخل البوابة، وشيت الفريق هيتقفل عليه.', 'Stop ' + who + '? They will not be able to sign in, and the team sheet will be closed to them.'))) return;
    saveMember(who); return;
  }
});
$('xSave').addEventListener('click', function () { saveMember(); });
$('xNew').addEventListener('click', function () { fillForm(null); $('xEmail').focus(); });
$('xReload').addEventListener('click', function () { renderAccess(true); });
$('xRole').addEventListener('change', paintRoleHelp);
document.body.addEventListener('keydown', function (e) {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('.p-q[data-open], .p-rs[data-open]')) { e.preventDefault(); location.hash = e.target.getAttribute('data-open'); }
});
['aTool', 'aUser', 'aFrom', 'aTo'].forEach(function (id) { $(id).addEventListener('change', function () { aLimit = 200; renderActivity(); }); });
$('aQ').addEventListener('input', function () { aLimit = 200; renderActivity(); });
$('aMore').addEventListener('click', function () { aLimit += 500; renderActivity(); });
$('aCsv').addEventListener('click', function () { exportActivity('csv'); });
$('aXlsx').addEventListener('click', function () { exportActivity('xlsx'); });
$('bNow').addEventListener('click', async function () { await snapshot(L('يدوي', 'manual')); KFO.toast(L('اتعملت نسخة احتياطية', 'Backup taken')); renderBackups(); });
$('bCloud').addEventListener('click', uploadLatest);
$('bArc').addEventListener('click', archiveNow);
$('bDb').addEventListener('click', async function () {
  var b = this; b.disabled = true;
  try { var snap = await cloudSnap(); if (!snap.keys) { KFO.toast(L('مفيش داتا ليك في الداتابيز لسه', 'No data of yours in the database yet'), 'warn'); return; } await restore(snap, L('الداتابيز', 'database')); }
  catch (e) { KFO.toast(e.message, 'bad'); } finally { b.disabled = false; }
});
$('sImport').addEventListener('click', importFromSheet);
$('bFile').addEventListener('change', function () {
  var f = this.files[0]; this.value = ''; if (!f) return;
  f.text().then(function (txt) {
    var j; try { j = JSON.parse(txt); } catch (e) { KFO.toast(L('الملف مش JSON', 'Not a JSON file'), 'bad'); return; }
    if (!j || j.kind !== 'kashier-financial-ops-backup' || !j.data) { KFO.toast(L('ده مش ملف نسخة احتياطية من البوابة', 'Not a portal backup file'), 'bad'); return; }
    restore({ t: j.t, data: j.data }, f.name);
  });
});
$('sSheetSave').addEventListener('click', async function () {
  var id = idFrom($('sSheet').value);
  if (!id) { cfg.sheetId = ''; saveCfg(); renderSettings(); flush(); return; }
  if (!tokenValid()) { try { await requestToken(false); } catch (e) { KFO.toast(e.message, 'bad'); return; } }
  try {
    var title = await sh.ensure(id);
    cfg.sheetId = id;
    saveCfg();
    await note(L('توصيل شيت الفريق', 'Team sheet connected'), title || id);
    KFO.toast(L('اتوصل: ', 'Connected: ') + (title || id)); renderSettings(); flush();
  } catch (e) { KFO.toast(e.message, 'bad'); }
});
$('sSheetNew').addEventListener('click', async function () {
  if (!tokenValid()) { try { await requestToken(false); } catch (e) { KFO.toast(e.message, 'bad'); return; } }
  try {
    var id = await sh.create('Kashier Financial Ops — Portal records');
    cfg.sheetId = id; saveCfg();
    await setupSheet(me());
    await note(L('شيت فريق جديد', 'New team sheet'), id);
    KFO.toast(L('اتعمل الشيت. شيره مع الفريق من Google Sheets.', 'Sheet created. Share it with the team from Google Sheets.'));
    renderSettings(); flush();
  } catch (e) { KFO.toast(e.message, 'bad'); }
});
$('sLink').addEventListener('click', function () {
  var link = location.origin + location.pathname + (cfg.sheetId !== DEFAULT_SHEET ? '#s=' + encodeURIComponent(cfg.sheetId) : '');
  navigator.clipboard.writeText(link).then(function () { KFO.toast(L('اتنسخ لينك الفريق', 'Team link copied')); }, function () { prompt('Team link', link); });
});

addEventListener('hashchange', function () { pendingDenied = null; if (me() && db) go(); });
KFO.mountToggles('#toggles');
KFO.onChange(function () { if (me() && db && !$('app').hidden) { renderNav(); go(); } paintSync(); });

/* start */
if (me() && KDB.session()) showApp(); else { if (KDB.session()) KDB.signOut(); endSession(); showGate(); }   // the 12 hours are over: the database session ends with them
/* signed out in another tab */
addEventListener('storage', function (e) { if (e.key === KDB.STORE && !e.newValue && me() && !$('app').hidden) { endSession(); PFrames.clear(); showGate(); } });
paintSync();
window.Portal = { kick: kickArchive, record: record, drain: drain, snapshot: snapshot, flush: flush, collect: collect, cfg: function () { return cfg; }, log: function () { return LOG; }, sync: sync, auth: auth,
  entries: entries, loadTeam: loadTeam, syncData: syncData, dataSets: function () { return dataSets(me()); }, readAccess: readAccess, tabulate: tabulate, pushRecords: pushRecords, readMembers: readMembers, importFromSheet: importFromSheet, me: function () { return me(); },
  /* a tool that reads one of the person's own Google Sheets (NBE Recon: the Merchant Statement Processor) */
  googleToken: function (interactive) {
    if (!me()) return Promise.reject(new Error(L('ادخل على البوابة الأول.', 'Sign in to the portal first.')));
    if (tokenValid() && hasSheets()) return Promise.resolve(auth.token);
    if (!interactive) return Promise.reject(new Error(L('الدخول على Google انتهى.', 'Your Google sign-in expired.')));
    return requestToken(false).then(function (t) { if (!hasSheets()) throw new Error(L('لازم توافق على صلاحية Google Sheets.', 'Allow the Google Sheets permission.')); paintSync(); return t; });
  },
  /* extra permissions asked once on top of the others: Gmail drafts/sending, and read-only Drive (the team's Bank Statements folder, tools/drive.js) */
  gmailToken: function (i) { return scopeToken(KInvite.SCOPE, i, 'Gmail'); },
  driveToken: function (i) { return scopeToken('https://www.googleapis.com/auth/drive.readonly', i, 'Google Drive'); } };
function scopeToken(G, interactive, n) {
  var has = function () { return String(auth.scope).split(' ').indexOf(G) >= 0; };
  if (!me()) return Promise.reject(new Error(L('ادخل على البوابة الأول.', 'Sign in to the portal first.')));
  if (tokenValid() && has()) return Promise.resolve(auth.token);
  if (!interactive) return Promise.reject(new Error(L('محتاج إذن ' + n + '.', n + ' permission needed.')));
  return requestToken(false, G).then(function (t) { if (!has()) throw new Error(L('لازم توافق على صلاحية ' + n + '.', 'Allow the ' + n + ' permission.')); return t; });
}
})();
