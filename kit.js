/* =====================================================================
   kit.js — the suite's shared theme, sign-in session and activity log
   Served from the site root.

   Two ways to load it:
     app   — pages built on kit.css (the portal, AxisPay): theme, language,
             toggles, formatting, IndexedDB and a virtual list.
     sync  — an existing tool: add  data-kfo-sync  to the script tag. Only
             the theme is driven (the tool keeps its own colours, layout,
             language and fonts). Add  data-kfo-guard  to send anyone
             without a Kashier session to the portal's sign-in page.
   ===================================================================== */
(function (root) {
  'use strict';

  /* ---------------------------- hardening ---------------------------- */
  /* 1. Another website can't show these pages inside its own frame
        (clickjacking). The portal framing its own tools is fine. */
  (function noForeignFrame() {
    if (root.top === root.self) return;
    var same = false;
    try { same = root.top.location.origin === root.location.origin; } catch (e) { same = false; }
    if (same) return;
    document.documentElement.style.display = 'none';
    try { root.top.location = root.location.href; } catch (e) {}
  })();
  /* 2. HTML the pages write can never run code. Whatever a bank file, an
        export or a saved record contains, <script>, frames and on…=
        handlers are taken out before anything reaches the page. */
  (function safeHTML() {
    var EP = root.Element && root.Element.prototype, RP = root.Range && root.Range.prototype;
    if (!EP || !RP || EP.__kfoSafe) return;
    var IH = Object.getOwnPropertyDescriptor(EP, 'innerHTML'), OH = Object.getOwnPropertyDescriptor(EP, 'outerHTML');
    var IAH = EP.insertAdjacentHTML, CCF = RP.createContextualFragment;
    if (!IH || !IH.set || !OH || !OH.set || !IAH || !CCF) return;
    var BAD = /^(script|iframe|frame|frameset|object|embed|applet|base|meta|link|portal|noscript|template|animate|animatemotion|animatetransform|set|handler|listener)$/i;
    var URLISH = /^(href|xlink:href|src|srcset|action|formaction|data|poster|background|ping|lowsrc|dynsrc|cite|longdesc|codebase|to|from|values|by)$/i;
    var JS = /^(javascript|vbscript|livescript):/i;
    var RAW = /^(textarea|title|style|script|xmp|noembed|noframes|plaintext|iframe|noscript)$/i;
    var GOOGLE = /^https:\/\/accounts\.google\.com\//i;
    function keepEl(n) {
      var t = (n.localName || '').toLowerCase();
      /* Google's sign-in button draws its own frame */
      if (t === 'iframe') return GOOGLE.test(n.getAttribute('src') || '') && !n.hasAttribute('srcdoc');
      return !BAD.test(t);
    }
    function clean(root_) {
      if (!root_ || !root_.querySelectorAll) return root_;
      var all = root_.querySelectorAll('*');
      for (var i = all.length - 1; i >= 0; i--) {
        var n = all[i];
        if (!keepEl(n)) { if (n.parentNode) n.parentNode.removeChild(n); continue; }
        var at = n.attributes;
        for (var j = at.length - 1; j >= 0; j--) {
          var nm = String(at[j].name).toLowerCase();
          var v = String(at[j].value).replace(/[\u0000-\u0020\u007f-\u00a0\u1680\u180e\u2000-\u2029\u205f\u3000\ufeff]+/g, '');
          if (nm.slice(0, 2) === 'on' || nm === 'srcdoc' || (URLISH.test(nm) && JS.test(v)) || (nm === 'attributename' && /href/i.test(v))) n.removeAttribute(at[j].name);
        }
      }
      return root_;
    }
    function build(ctx, html, select) {
      var r = document.createRange();
      if (select) r.selectNode(ctx); else r.selectNodeContents(ctx);
      return clean(CCF.call(r, String(html)));
    }
    Object.defineProperty(EP, 'innerHTML', { configurable: true, enumerable: IH.enumerable, get: IH.get, set: function (html) {
      var s = html == null ? '' : String(html);
      if (s.indexOf('<') < 0 || RAW.test(this.localName || '')) return IH.set.call(this, s);   /* text only: nothing to strip */
      if ((this.localName || '') === 'template') { IH.set.call(this, s); clean(this.content); return; }
      var f = build(this, s);
      IH.set.call(this, '');
      this.appendChild(f);
    } });
    Object.defineProperty(EP, 'outerHTML', { configurable: true, enumerable: OH.enumerable, get: OH.get, set: function (html) {
      var p = this.parentNode;
      if (!p || p.nodeType !== 1) return OH.set.call(this, html);
      p.replaceChild(build(this, html, true), this);
    } });
    EP.insertAdjacentHTML = function (pos, html) {
      var w = String(pos).toLowerCase(), out = w === 'beforebegin' || w === 'afterend';
      var ctx = out ? this.parentNode : this;
      if (!ctx || ctx.nodeType !== 1 || !/^(beforebegin|afterbegin|beforeend|afterend)$/.test(w)) return IAH.call(this, pos, html);
      var f = build(ctx, html);
      if (w === 'beforebegin') ctx.insertBefore(f, this);
      else if (w === 'afterbegin') this.insertBefore(f, this.firstChild);
      else if (w === 'beforeend') this.appendChild(f);
      else ctx.insertBefore(f, this.nextSibling);
    };
    RP.createContextualFragment = function (html) { return clean(CCF.call(this, html)); };
    Object.defineProperty(EP, '__kfoSafe', { value: true });
  })();

  var KEY = 'kfo.ui';                  // theme + language, shared by every page
  var SESSION = 'kfo.session';         // who is signed in, written by the portal
  var INBOX = 'kfo.log.inbox';         // activity written by tools, drained by the portal
  var CH = 'kfo-ui';
  /* each tool's own theme key: kept in step so its own toggle agrees */
  var MIRRORS = ['rrntheme', 'midlink.theme', 'rd.ui', 'wallet-recon-theme'];

  var ME = document.currentScript || (function () {
    var s = document.getElementsByTagName('script'); return s[s.length - 1];
  })();
  var attr = function (n) { return ME && ME.getAttribute ? ME.getAttribute(n) : null; };
  var MODE = (ME && ME.hasAttribute && ME.hasAttribute('data-kfo-sync')) ? 'sync' : 'app';
  var GUARD = !!(ME && ME.hasAttribute && ME.hasAttribute('data-kfo-guard'));
  var TOOL = attr('data-kfo-tool') || '';
  var FIXED_LANG = !!(ME && ME.hasAttribute && ME.hasAttribute('data-kfo-fixed-lang'));   // an English-only tool
  var BASE = (ME && ME.src) ? ME.src.replace(/kit\.js(\?.*)?$/, '') : '/';
  var BOOT = Date.now();

  function lsGet(k, f) { try { var s = localStorage.getItem(k); return s === null ? f : JSON.parse(s); } catch (e) { return f; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }
  function lsRaw(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }

  /* ----------------------------- state ----------------------------- */
  function read() {
    var s = lsGet(KEY, null);
    if (s && typeof s === 'object') return { theme: s.theme || 'auto', lang: s.lang || 'ar' };
    /* first run: adopt whatever a tool had stored, so nobody loses their choice */
    var st = { theme: 'auto', lang: 'ar' };
    for (var i = 0; i < MIRRORS.length; i++) {
      var v = String(lsRaw(MIRRORS[i]) || '').replace(/"/g, '').toLowerCase();
      if (v === 'dark' || v === 'light') { st.theme = v; break; }
    }
    var l = String(lsRaw('rd.lang') || lsRaw('midlink.lang') || '').replace(/"/g, '');
    if (l === 'ar' || l === 'en') st.lang = l;
    lsSet(KEY, st);
    return st;
  }
  var S = read();
  var bus = null;
  try { bus = new BroadcastChannel(CH); } catch (e) {}

  function save() {
    lsSet(KEY, S);
    if (bus) { try { bus.postMessage(S); } catch (e) {} }
  }

  /* ----------------------------- theme ----------------------------- */
  var mq = root.matchMedia ? root.matchMedia('(prefers-color-scheme: dark)') : null;
  function effective() { return S.theme === 'auto' ? (mq && mq.matches ? 'dark' : 'light') : S.theme; }
  var applying = false;

  function applyTheme() {
    var d = document.documentElement, t = effective();
    applying = true;
    d.setAttribute('data-k-theme', t);
    d.setAttribute('data-theme', t);           // rrn, midlink, wallet, ipn, idh
    if (d.hasAttribute('data-ui') || MODE === 'sync') d.setAttribute('data-ui', t);   // ReconDesk
    applying = false;
    for (var i = 0; i < MIRRORS.length; i++) {
      if (lsRaw(MIRRORS[i]) !== t) { try { localStorage.setItem(MIRRORS[i], t); } catch (e) {} }
    }
  }
  if (mq && mq.addEventListener) mq.addEventListener('change', function () { if (S.theme === 'auto') apply(); });

  /* A tool's own theme button still works: after the first moments of the
     page (when a tool may re-apply its stale value), a change it makes is
     taken as the person's choice and sent to every other page. */
  function watchOwnToggle() {
    if (!root.MutationObserver) return;
    new MutationObserver(function () {
      if (applying) return;
      var d = document.documentElement;
      var v = d.getAttribute('data-theme');
      var u = d.getAttribute('data-ui');
      var seen = (v !== effective() && (v === 'dark' || v === 'light')) ? v
               : (u !== effective() && (u === 'dark' || u === 'light')) ? u : null;
      if (!seen) return;
      if (Date.now() - BOOT < 1500) { applyTheme(); return; }
      S.theme = seen; save(); apply();
    }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-ui'] });
  }

  /* ----------------------------- apply ----------------------------- */
  var listeners = [];
  function apply() {
    applyTheme();
    if (MODE === 'app') {
      var d = document.documentElement;
      if (!FIXED_LANG) {
        d.setAttribute('lang', S.lang);
        d.setAttribute('dir', S.lang === 'ar' ? 'rtl' : 'ltr');
      }
      if (document.body) document.body.classList.add('k');
      paintToggles();
      translate();
    }
    for (var i = 0; i < listeners.length; i++) { try { listeners[i](S); } catch (e) {} }
  }

  addEventListener('storage', function (e) {
    if (e.key === KEY && e.newValue) {
      try { var n = JSON.parse(e.newValue); S.theme = n.theme || 'auto'; S.lang = n.lang || S.lang; } catch (err) { return; }
      apply();
    }
    if (e.key === SESSION && GUARD) guard();
  });
  if (bus) bus.onmessage = function (e) {
    if (!e.data) return;
    S.theme = e.data.theme || S.theme; S.lang = e.data.lang || S.lang; apply();
  };

  /* ---------------------------- session ---------------------------- */
  /* Written by the portal after a Kashier Google sign-in. A page that needs
     it reads it; the data itself is protected by Google Sheets sharing. */
  function session() {
    var s = lsGet(SESSION, null);
    if (!s || s.v !== 2 || !s.email || !s.exp || Date.now() > s.exp || !s.role || !Array.isArray(s.tools)) return null;
    return s;                                     // who may sign in is decided by the portal's Access list
  }
  function inPortal() {
    try { return root.top !== root && /\/tools\/(index\.html)?$/.test(root.top.location.pathname); } catch (e) { return false; }
  }
  function portalUrl() { return BASE + 'tools/'; }
  /* Owner and Admin open every tool; an Editor the tools ticked for them in
     the portal's Access list; a Viewer none (they see records only). */
  function mayUse(s) {
    if (!TOOL || s.role === 'Owner' || s.role === 'Admin') return true;
    return s.role === 'Editor' && s.tools.indexOf(TOOL) >= 0;
  }
  function guard() {
    var s = session();
    if (inPortal() || (s && mayUse(s))) { document.documentElement.style.visibility = ''; return true; }
    document.documentElement.style.visibility = 'hidden';
    location.replace(portalUrl() + (s ? '?denied=' + encodeURIComponent(TOOL) : '?next=' + encodeURIComponent(location.pathname + location.hash)));
    return false;
  }

  /* --------------------------- activity log --------------------------- */
  /* Tools call KFO.log(); the portal drains the inbox into its records and
     the team sheet. Works whether or not the portal is open right now. */
  var logBus = null;
  try { logBus = new BroadcastChannel('kfo-log'); } catch (e) {}
  var explicitAt = 0;
  function log(action, detail, tool, extra) {
    var s = session();
    var e = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7), t: Date.now(),
              u: s ? s.email : '', tool: tool || TOOL || location.pathname.split('/').filter(Boolean)[0] || 'portal',
              action: String(action || ''), detail: String(detail == null ? '' : detail).slice(0, 500) };
    if (extra && extra.key) e.key = String(extra.key); else explicitAt = Date.now();
    var box = lsGet(INBOX, []);
    if (!Array.isArray(box)) box = [];
    box.push(e); if (box.length > 500) box = box.slice(-500);
    lsSet(INBOX, box);
    if (logBus) { try { logBus.postMessage(e); } catch (er) {} }
    return e;
  }

  /* Inside the portal, the portal records every save a tool makes. Opened on
     its own, the tool reports its saves here instead (one line per saved key,
     after 4 s of quiet), so work is recorded even with the portal closed.
     Theme/language keys are not work and are skipped, as in the portal. */
  var QUIET = /^(kfo\.|kfo-)|theme|\.lang$|^rd\.(ui|lang|acct|init)$|^wallet-recon-provider$|^midlink\.lang$|^rrntheme$/;
  var SECRET_KEY = /tok(en)?|jwt|secret|session|passw|auth/i;
  function watchSaves() {
    if (!TOOL || inPortal() || !root.Storage || !root.localStorage) return;
    var proto = root.Storage.prototype, set = proto.setItem, rem = proto.removeItem, pend = {};
    function isLocal(st) { try { return st === root.localStorage; } catch (e) { return false; } }
    function seen(k, old, gone, v) {
      var p = pend[k] || (pend[k] = { first: old === null ? -1 : old.length });
      p.last = gone ? -1 : String(v).length;
      clearTimeout(p.timer); p.timer = setTimeout(function () { report(k); }, 4000);
    }
    function report(k) {
      var p = pend[k]; if (!p) return; delete pend[k]; clearTimeout(p.timer);
      if (!session() || (p.first < 0 && p.last < 0)) return;
      if (Date.now() - explicitAt < 8000) return;                 // the tool already said what it did
      var ar = S.lang === 'ar', d = Math.max(p.last, 0) - Math.max(p.first, 0);
      var action = p.last < 0 ? (ar ? 'حذف بيانات' : 'Data removed') : p.first < 0 ? (ar ? 'بيانات جديدة' : 'Data added') : (ar ? 'تحديث بيانات' : 'Data updated');
      log(action, k + ' · ' + (d >= 0 ? '+' : '−') + Math.abs(d).toLocaleString('en-US') + ' B', TOOL, { key: k });
    }
    function wrap(orig, gone) {
      return function (k) {
        var watch = false, old = null, key = String(k);
        try { watch = isLocal(this) && !QUIET.test(key) && !SECRET_KEY.test(key); if (watch && !pend[key]) old = root.localStorage.getItem(key); } catch (e) { watch = false; }
        var r = orig.apply(this, arguments);                       // a refused save still throws, as before
        if (watch) { try { seen(key, old, gone, arguments[1]); } catch (e) {} }
        return r;
      };
    }
    proto.setItem = wrap(set, false);
    proto.removeItem = wrap(rem, true);
    root.addEventListener('pagehide', function () { Object.keys(pend).forEach(report); });
  }

  /* ------------------------- i18n registry ------------------------ */
  var DICT = {
    ar: { theme_auto: 'تلقائي', theme_light: 'نهاري', theme_dark: 'ليلي', lang_switch: 'EN',
          total: 'الإجمالي', date: 'التاريخ', amount: 'المبلغ', no_data: 'لا توجد بيانات', rows: 'سجل', columns: 'الأعمدة' },
    en: { theme_auto: 'Auto', theme_light: 'Light', theme_dark: 'Dark', lang_switch: 'عربي',
          total: 'Total', date: 'Date', amount: 'Amount', no_data: 'No data', rows: 'rows', columns: 'Columns' }
  };
  function addDict(lang, obj) { DICT[lang] = DICT[lang] || {}; for (var k in obj) if (obj.hasOwnProperty(k)) DICT[lang][k] = obj[k]; }
  function t(k, fb) {
    var lang = FIXED_LANG ? String(document.documentElement.lang || 'en').slice(0, 2) : S.lang;   // an English tool speaks English
    var d = DICT[lang] || {}; return (k in d) ? d[k] : (fb !== undefined ? fb : k);
  }
  function translate(scope) {
    var nodes = (scope || document).querySelectorAll('[data-t]');
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i], k = n.getAttribute('data-t'), a = n.getAttribute('data-t-attr');
      if (a) n.setAttribute(a, t(k, n.getAttribute(a))); else n.textContent = t(k, n.textContent);
    }
  }

  /* --------------------------- toggles --------------------------- */
  var SUN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4"/></svg>';
  var MOON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>';
  var AUTO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 0 0 18z" fill="currentColor" stroke="none"/></svg>';
  function mountToggles(el, opts) {
    var host = typeof el === 'string' ? document.querySelector(el) : el;
    if (!host) return;
    var withLang = !(opts && opts.lang === false);
    host.innerHTML = '<button class="k-iconbtn" data-kfo="theme" type="button"></button>' +
      (withLang ? '<button class="k-iconbtn" data-kfo="lang" type="button"></button>' : '');
    host.querySelector('[data-kfo=theme]').addEventListener('click', cycleTheme);
    if (withLang) host.querySelector('[data-kfo=lang]').addEventListener('click', toggleLang);
    paintToggles();
  }
  function paintToggles() {
    var tb = document.querySelectorAll('[data-kfo=theme]');
    var icon = S.theme === 'dark' ? MOON : (S.theme === 'light' ? SUN : AUTO), lab = t('theme_' + S.theme);
    for (var i = 0; i < tb.length; i++) { tb[i].innerHTML = icon + '<span>' + lab + '</span>'; tb[i].setAttribute('title', lab); }
    var lb = document.querySelectorAll('[data-kfo=lang]');
    for (var j = 0; j < lb.length; j++) lb[j].textContent = t('lang_switch');
  }
  function cycleTheme() { S.theme = S.theme === 'auto' ? 'light' : (S.theme === 'light' ? 'dark' : 'auto'); save(); apply(); }
  function setTheme(v) { S.theme = v; save(); apply(); }
  function toggleLang() { S.lang = S.lang === 'ar' ? 'en' : 'ar'; save(); apply(); }
  function setLang(v) { S.lang = v; save(); apply(); }

  /* -------------------------- formatting ------------------------- */
  var MON = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  function money(n, cur) {
    if (n === null || n === undefined || n === '' || isNaN(n)) return '—';
    var s = (Math.round(Number(n) * 100) / 100).toFixed(2), p = s.split('.');
    p[0] = p[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return p.join('.') + (cur ? ' ' + cur : '');
  }
  function num(n) { return (n === null || n === undefined || n === '' || isNaN(n)) ? '—' : Number(n).toLocaleString('en-US'); }
  function toDate(v) {
    if (!v) return null;
    if (v instanceof Date) return isNaN(v) ? null : v;
    var s = String(v).trim(), m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
    m = s.match(/^(\d{1,2})[-\/ ]([A-Za-z]{3,})[-\/ ](\d{4})/);
    if (m) { var mi = MON.indexOf(m[2].slice(0, 3).replace(/^./, function (c) { return c.toUpperCase(); })); if (mi >= 0) return new Date(+m[3], mi, +m[1]); }
    m = s.match(/^(\d{1,2})[-\/](\d{1,2})[-\/](\d{4})/);
    if (m) return new Date(+m[3], +m[2] - 1, +m[1]);
    var d = new Date(s); return isNaN(d) ? null : d;
  }
  function dmy(v) { var d = toDate(v); return d ? String(d.getDate()).padStart(2, '0') + '-' + MON[d.getMonth()] + '-' + d.getFullYear() : ''; }
  function iso(v) { var d = toDate(v); return d ? d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0') : ''; }
  /** Cairo wall-clock time, the same text for everyone who reads a record. */
  function cairo(ts) {
    var p = {};
    try {
      new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date(ts || Date.now())).forEach(function (x) { p[x.type] = x.value; });
      return p.year + '-' + p.month + '-' + p.day + ' ' + ('0' + (+p.hour % 24)).slice(-2) + ':' + p.minute;
    } catch (e) { return new Date(ts || Date.now()).toISOString().slice(0, 16).replace('T', ' '); }
  }

  /* --------------------------- IndexedDB -------------------------- */
  function idbErr(e, what) { if (e && e.name) return e; var x = new Error('IndexedDB ' + (what || 'request') + ' failed'); x.name = 'IDBError'; return x; }
  function openDB(name, version, upgrade) {
    return new Promise(function (res, rej) {
      var rq = indexedDB.open(name, version);
      rq.onupgradeneeded = function (e) { upgrade(rq.result, e.oldVersion, rq.transaction); };
      rq.onsuccess = function () { res(rq.result); };
      rq.onerror = function () { rej(idbErr(rq.error, 'open')); };
    });
  }
  function tx(db, store, mode) { return db.transaction(store, mode || 'readonly').objectStore(store); }
  function rq2p(r) {
    return new Promise(function (res, rej) {
      r.onsuccess = function () { res(r.result); };
      r.onerror = function (ev) { if (ev) ev.preventDefault(); rej(idbErr(r.error, 'request')); };
    });
  }
  function each(db, store, idx, range, dir, fn) {
    return new Promise(function (res, rej) {
      var s = tx(db, store), r = (idx ? s.index(idx) : s).openCursor(range || null, dir || 'next');
      r.onsuccess = function () { var c = r.result; if (!c) return res(); if (fn(c.value) === false) return res(); c.continue(); };
      r.onerror = function () { rej(r.error); };
    });
  }
  var DB = {
    open: openDB, store: tx, p: rq2p, each: each,
    put: function (db, s, v) { return rq2p(tx(db, s, 'readwrite').put(v)); },
    add: function (db, s, v) { return rq2p(tx(db, s, 'readwrite').add(v)); },
    get: function (db, s, k) { return rq2p(tx(db, s).get(k)); },
    del: function (db, s, k) { return rq2p(tx(db, s, 'readwrite').delete(k)); },
    all: function (db, s, idx, range) { var o = tx(db, s); return rq2p((idx ? o.index(idx) : o).getAll(range || null)); },
    count: function (db, s, idx, range) { var o = tx(db, s); return rq2p((idx ? o.index(idx) : o).count(range || null)); }
  };

  /* ---------------------------- toast ---------------------------- */
  function toast(msg, kind) {
    var h = document.getElementById('kfoToast');
    if (!h) {
      h = document.createElement('div'); h.id = 'kfoToast'; h.setAttribute('role', 'status');
      h.style.cssText = 'position:fixed;inset-inline-end:18px;bottom:18px;z-index:9999;display:flex;flex-direction:column;gap:8px';
      document.body.appendChild(h);
    }
    var n = document.createElement('div');
    var bg = kind === 'bad' ? 'var(--k-bad-bg)' : kind === 'warn' ? 'var(--k-warn-bg)' : 'var(--k-ok-bg)';
    var fg = kind === 'bad' ? 'var(--k-bad)' : kind === 'warn' ? 'var(--k-warn)' : 'var(--k-ok)';
    n.style.cssText = 'background:' + bg + ';color:' + fg + ';border:1px solid currentColor;border-radius:10px;' +
      'padding:11px 15px;font:600 13px var(--k-font);box-shadow:var(--k-shadow-lg);max-width:380px';
    n.textContent = msg; h.appendChild(n);
    setTimeout(function () { n.style.transition = 'opacity .3s'; n.style.opacity = '0'; }, 3600);
    setTimeout(function () { n.remove(); }, 4000);
  }

  /* --------------------------- bootstrap -------------------------- */
  applyTheme();                                   // before first paint
  if (GUARD) guard();
  /* The suite's "all tools" chip: inside the portal it is hidden (the portal
     has its own menu, and following it there would open the portal inside
     itself); on its own it leads back to the portal in suite colours. */
  function suiteNav() {
    var a = document.getElementById('suiteNav'); if (!a) return;
    if (inPortal()) { a.style.setProperty('display', 'none', 'important'); return; }
    a.target = '_top'; a.href = portalUrl();
    var st = document.createElement('style');
    st.textContent = '#suiteNav{background:#0B3B2C!important;color:#fff!important}' +
      ':root[data-k-theme=dark] #suiteNav{background:#3FC694!important;color:#04170F!important}' +
      ':root[data-k-theme=dark] #suiteNav svg{fill:#04170F}' +
      '#suiteNav:hover,#suiteNav:focus-visible{opacity:1!important}';   /* was onmouseover/onmouseout: blocked by the CSP */
    document.head.appendChild(st);
  }
  function boot() { apply(); watchOwnToggle(); suiteNav(); }
  watchSaves();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();

  root.KFO = {
    get state() { return S; }, get lang() { return S.lang; }, get theme() { return S.theme; },
    effectiveTheme: effective, mode: MODE,
    embedded: (function () { try { return root.self !== root.top; } catch (e) { return true; } })(),
    onChange: function (fn) { listeners.push(fn); return fn; },
    mountToggles: mountToggles, cycleTheme: cycleTheme, setTheme: setTheme, toggleLang: toggleLang, setLang: setLang,
    toast: toast, addDict: addDict, t: t, translate: translate,
    money: money, num: num, dmy: dmy, iso: iso, toDate: toDate, cairo: cairo,
    db: DB, session: session, guard: guard, log: log, portalUrl: portalUrl,
    KEY: KEY, SESSION: SESSION, INBOX: INBOX, MIRRORS: MIRRORS
  };
})(window);
