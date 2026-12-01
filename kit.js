/* =====================================================================
   kit.js — one theme, one language, one storage contract for all tools
   Load after kit.css, before the tool's own script.
   Every tool gets the same dark mode, the same toggles, the same
   number/date formatting, and an IndexedDB + virtual-list layer for
   large data.
   ===================================================================== */
(function (root) {
  'use strict';

  var KEY = 'kfo.ui';                 // the ONE key, shared by every tool
  var CH = 'kfo-ui';                  // same-tab sibling iframes
  var LEGACY = [                      // adopted once, so nobody loses their setting
    { k: 'midlink.theme',      f: 'theme' },
    { k: 'rrntheme',           f: 'theme' },
    { k: 'rd.ui',              f: 'theme' },
    { k: 'wallet-recon-theme', f: 'theme' },
    { k: 'ms.theme',           f: 'theme' },
    { k: 'ipn.theme',          f: 'theme' },
    { k: 'midlink.lang',       f: 'lang'  },
    { k: 'rd.lang',            f: 'lang'  }
  ];

  /* ---------------------------- state ---------------------------- */
  function read() {
    try {
      var raw = localStorage.getItem(KEY);
      if (raw) return JSON.parse(raw);
    } catch (e) {}
    return migrate();
  }

  function migrate() {
    var st = { theme: 'auto', lang: 'ar', density: 'normal' };
    for (var i = 0; i < LEGACY.length; i++) {
      var v;
      try { v = localStorage.getItem(LEGACY[i].k); } catch (e) { v = null; }
      if (!v) continue;
      v = String(v).replace(/^"|"$/g, '').toLowerCase();
      if (LEGACY[i].f === 'theme' && (v === 'dark' || v === 'light')) st.theme = v;
      if (LEGACY[i].f === 'lang'  && (v === 'ar'   || v === 'en'))    st.lang  = v;
    }
    try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) {}
    return st;
  }

  var S = read();
  var bus = null;
  try { bus = new BroadcastChannel(CH); } catch (e) {}

  /* ------------------- adopt an existing page ------------------- */
  /* One script tag with data-kfo-adopt is the whole change a tool or the
     hub needs: it pulls kit.css in from next to kit.js and re-points the
     page's own variable names at the tokens, so the existing CSS gets a
     dark mode without a single rule being rewritten. */
  var ME = document.currentScript || (function () {
    var s = document.getElementsByTagName('script');
    return s[s.length - 1];
  })();
  var ADOPT = !!(ME && ME.hasAttribute && ME.hasAttribute('data-kfo-adopt'));
  var ADOPT_MAP = ADOPT ? String(ME.getAttribute('data-kfo-adopt') || '') : '';
  var TOGGLE_SEL = (ME && ME.getAttribute && ME.getAttribute('data-kfo-toggles')) || '[data-kfo-toggles]';

  function injectCss() {
    if (!ME || !ME.src) return;
    var href = ME.src.replace(/[^\/]*$/, 'kit.css');
    var links = document.getElementsByTagName('link');
    for (var i = 0; i < links.length; i++) {
      if (links[i].rel === 'stylesheet' && links[i].href === href) return;
    }
    var l = document.createElement('link');
    l.rel = 'stylesheet'; l.href = href;
    (document.head || document.documentElement).insertBefore(l, (document.head || document.documentElement).firstChild);
  }

  /* An adopted page says, explicitly, which of ITS variable names map to
     which token: data-kfo-adopt="paper:bg, sheet:surface, ink:ink, ...".
     Nothing is guessed — a tool may well use --rail for a width.         */
  function injectLegacy() {
    if (!ADOPT_MAP.trim() || document.getElementById('kfoAdopt')) return;
    var decls = ADOPT_MAP.split(',').map(function (pair) {
      var kv = pair.split(':');
      if (kv.length !== 2) return '';
      var from = kv[0].trim().replace(/^--/, ''), to = kv[1].trim().replace(/^--k-/, '');
      if (!from || !to) return '';
      return '--' + from + ':var(--k-' + to + ');';
    }).join('');
    if (!decls) return;
    var st = document.createElement('style');
    st.id = 'kfoAdopt';
    st.textContent = ':root{' + decls + '}';
    (document.head || document.documentElement).appendChild(st);
  }

  function save(silent) {
    try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {}
    if (!silent && bus) { try { bus.postMessage(S); } catch (e) {} }
  }

  /* ---------------------------- apply ---------------------------- */
  var listeners = [];

  function apply() {
    var d = document.documentElement;
    if (S.theme === 'auto') d.removeAttribute('data-k-theme');
    else d.setAttribute('data-k-theme', S.theme);
    d.setAttribute('lang', S.lang);
    d.setAttribute('dir', S.lang === 'ar' ? 'rtl' : 'ltr');
    d.setAttribute('data-k-density', S.density || 'normal');
    if (document.body) document.body.classList.add('k');
    paintToggles();
    translate();
    for (var i = 0; i < listeners.length; i++) {
      try { listeners[i](S); } catch (e) {}
    }
  }

  /* other documents on this origin — hub and sibling iframes */
  addEventListener('storage', function (e) {
    if (e.key !== KEY || !e.newValue) return;
    try { S = JSON.parse(e.newValue); } catch (err) { return; }
    apply();
  });
  if (bus) bus.onmessage = function (e) {
    if (!e.data) return;
    S = e.data; apply();
  };

  /* ------------------------- i18n registry ------------------------ */
  var DICT = {
    ar: {
      theme_auto: 'تلقائي', theme_light: 'نهاري', theme_dark: 'ليلي',
      lang_switch: 'EN', search: 'بحث', total: 'الإجمالي', date: 'التاريخ',
      from: 'من', to: 'إلى', account: 'الحساب', merchant: 'التاجر',
      amount: 'المبلغ', tag: 'التاج', apply: 'تطبيق', reset: 'تفريغ',
      export: 'تصدير', columns: 'الأعمدة', rows: 'سجل', no_data: 'لا توجد بيانات',
      copy: 'نسخ', save: 'حفظ', cancel: 'إلغاء', loading: 'جارٍ التحميل…'
    },
    en: {
      theme_auto: 'Auto', theme_light: 'Light', theme_dark: 'Dark',
      lang_switch: 'عربي', search: 'Search', total: 'Total', date: 'Date',
      from: 'From', to: 'To', account: 'Account', merchant: 'Merchant',
      amount: 'Amount', tag: 'Tag', apply: 'Apply', reset: 'Clear',
      export: 'Export', columns: 'Columns', rows: 'rows', no_data: 'No data',
      copy: 'Copy', save: 'Save', cancel: 'Cancel', loading: 'Loading…'
    }
  };

  function addDict(lang, obj) {
    DICT[lang] = DICT[lang] || {};
    for (var k in obj) if (obj.hasOwnProperty(k)) DICT[lang][k] = obj[k];
  }
  function t(k, fb) {
    var d = DICT[S.lang] || {};
    return (k in d) ? d[k] : (fb !== undefined ? fb : k);
  }
  function translate(scope) {
    var nodes = (scope || document).querySelectorAll('[data-t]');
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i], k = n.getAttribute('data-t');
      var a = n.getAttribute('data-t-attr');
      if (a) n.setAttribute(a, t(k, n.getAttribute(a)));
      else n.textContent = t(k, n.textContent);
    }
  }

  /* --------------------------- toggles --------------------------- */
  var SUN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4"/></svg>';
  var MOON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>';
  var AUTO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 0 0 18z" fill="currentColor" stroke="none"/></svg>';

  function mountToggles(el) {
    var host = typeof el === 'string' ? document.querySelector(el) : el;
    if (!host) return;
    host.innerHTML =
      '<button class="k-iconbtn" data-kfo="theme" type="button"></button>' +
      '<button class="k-iconbtn" data-kfo="lang"  type="button"></button>';
    host.querySelector('[data-kfo=theme]').addEventListener('click', cycleTheme);
    host.querySelector('[data-kfo=lang]').addEventListener('click', toggleLang);
    paintToggles();
  }

  function paintToggles() {
    var tb = document.querySelectorAll('[data-kfo=theme]');
    var icon = S.theme === 'dark' ? MOON : (S.theme === 'light' ? SUN : AUTO);
    var lab = t('theme_' + S.theme);
    for (var i = 0; i < tb.length; i++) {
      tb[i].innerHTML = icon + '<span>' + lab + '</span>';
      tb[i].setAttribute('title', lab);
    }
    var lb = document.querySelectorAll('[data-kfo=lang]');
    for (var j = 0; j < lb.length; j++) lb[j].textContent = t('lang_switch');
  }

  function cycleTheme() {
    S.theme = S.theme === 'auto' ? 'light' : (S.theme === 'light' ? 'dark' : 'auto');
    save(); apply();
  }
  function setTheme(v) { S.theme = v; save(); apply(); }
  function toggleLang() { S.lang = S.lang === 'ar' ? 'en' : 'ar'; save(); apply(); }
  function setLang(v) { S.lang = v; save(); apply(); }

  /* -------------------------- formatting ------------------------- */
  var MON = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

  function money(n, cur) {
    if (n === null || n === undefined || n === '' || isNaN(n)) return '—';
    var s = (Math.round(Number(n) * 100) / 100).toFixed(2);
    var p = s.split('.');
    p[0] = p[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return p.join('.') + (cur ? ' ' + cur : '');
  }
  function num(n) {
    if (n === null || n === undefined || n === '' || isNaN(n)) return '—';
    return Number(n).toLocaleString('en-US');
  }
  /* his sheets use 15-Oct-2026 — keep that everywhere */
  function dmy(v) {
    var d = toDate(v); if (!d) return '';
    return String(d.getDate()).padStart(2, '0') + '-' + MON[d.getMonth()] + '-' + d.getFullYear();
  }
  function iso(v) {
    var d = toDate(v); if (!d) return '';
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function toDate(v) {
    if (!v) return null;
    if (v instanceof Date) return isNaN(v) ? null : v;
    var s = String(v).trim();
    var m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
    m = s.match(/^(\d{1,2})[-\/ ]([A-Za-z]{3,})[-\/ ](\d{4})/);
    if (m) {
      var mi = MON.indexOf(m[2].slice(0, 3).replace(/^./, function (c) { return c.toUpperCase(); }));
      if (mi >= 0) return new Date(+m[3], mi, +m[1]);
    }
    m = s.match(/^(\d{1,2})[-\/](\d{1,2})[-\/](\d{4})/);
    if (m) return new Date(+m[3], +m[2] - 1, +m[1]);   // dd/mm/yyyy, bank format
    var d = new Date(s);
    return isNaN(d) ? null : d;
  }
  function days(a, b) {
    var x = toDate(a), y = toDate(b);
    if (!x || !y) return NaN;
    return Math.round((y - x) / 86400000);
  }
  function r2(n) { return Math.round((Number(n) || 0) * 100) / 100; }

  /* --------------------------- IndexedDB -------------------------- */
  /* localStorage caps out around 5 MB; statements do not fit. */
  function openDB(name, version, upgrade) {
    return new Promise(function (res, rej) {
      var rq = indexedDB.open(name, version);
      rq.onupgradeneeded = function (e) { upgrade(rq.result, e.oldVersion, rq.transaction); };
      rq.onsuccess = function () { res(rq.result); };
      rq.onerror = function () { rej(idbErr(rq.error, 'open')); };
      rq.onblocked = function () { rej(idbErr(null, 'open blocked by another connection')); };
    });
  }
  function tx(db, store, mode) { return db.transaction(store, mode || 'readonly').objectStore(store); }
  function idbErr(e, what) {
    if (e && e.name) return e;
    var x = new Error('IndexedDB ' + (what || 'request') + ' failed');
    x.name = 'IDBError';
    return x;
  }
  function rq2p(r) {
    return new Promise(function (res, rej) {
      r.onsuccess = function () { res(r.result); };
      r.onerror = function (ev) { if (ev) ev.preventDefault(); rej(idbErr(r.error, 'request')); };
    });
  }
  function put(db, store, val) { return rq2p(tx(db, store, 'readwrite').put(val)); }
  function add(db, store, val) { return rq2p(tx(db, store, 'readwrite').add(val)); }
  function get(db, store, k) { return rq2p(tx(db, store).get(k)); }
  function del(db, store, k) { return rq2p(tx(db, store, 'readwrite').delete(k)); }
  function all(db, store, idx, range) {
    var s = tx(db, store);
    var src = idx ? s.index(idx) : s;
    return rq2p(src.getAll(range || null));
  }
  /* bulk insert in one transaction — 50k rows without blocking */
  function bulk(db, store, rows, onErr) {
    return new Promise(function (res, rej) {
      var t = db.transaction(store, 'readwrite'), s = t.objectStore(store);
      var ok = 0, bad = [];
      var done = false;
      rows.forEach(function (r, i) {
        var q = s.add(r);
        q.onsuccess = function () { ok++; };
        q.onerror = function (e) {
          /* a rejected row is the duplicate guard doing its job, not a failure:
             stop the error bubbling so the rest of the batch still commits */
          bad.push({ i: i, row: r, err: q.error && q.error.name });
          if (onErr) onErr(r, q.error);
          e.preventDefault();
          e.stopPropagation();
        };
      });
      t.oncomplete = function () { if (!done) { done = true; res({ ok: ok, rejected: bad }); } };
      t.onabort = function () { if (!done) { done = true; rej(idbErr(t.error, 'bulk transaction aborted')); } };
    });
  }
  function count(db, store, idx, range) {
    var s = tx(db, store);
    return rq2p((idx ? s.index(idx) : s).count(range || null));
  }
  /* stream a range without materialising it */
  function each(db, store, idx, range, dir, fn) {
    return new Promise(function (res, rej) {
      var s = tx(db, store);
      var r = (idx ? s.index(idx) : s).openCursor(range || null, dir || 'next');
      r.onsuccess = function () {
        var c = r.result;
        if (!c) return res();
        if (fn(c.value) === false) return res();
        c.continue();
      };
      r.onerror = function () { rej(r.error); };
    });
  }

  /* ------------------------- virtual list ------------------------- */
  /* renders only the visible window — 100k rows scroll at 60fps */
  function vlist(opts) {
    var wrap = opts.el, rowH = opts.rowH || 44, pad = opts.pad || 6;
    var data = opts.rows || [], render = opts.render, head = opts.head || '';
    var sp = document.createElement('div');
    var inner = document.createElement('div');
    wrap.innerHTML = ''; wrap.style.position = 'relative';
    wrap.style.overflow = 'auto';
    sp.style.position = 'relative';
    inner.style.position = 'absolute'; inner.style.inset = '0 0 auto 0';
    sp.appendChild(inner); wrap.appendChild(sp);
    var api = {
      set: function (rows) { data = rows || []; api.draw(true); return api; },
      rows: function () { return data; },
      draw: function (top) {
        sp.style.height = (data.length * rowH) + 'px';
        if (top) wrap.scrollTop = 0;
        var st = wrap.scrollTop;
        var a = Math.max(0, Math.floor(st / rowH) - pad);
        var b = Math.min(data.length, Math.ceil((st + wrap.clientHeight) / rowH) + pad);
        inner.style.transform = 'translateY(' + (a * rowH) + 'px)';
        var html = '';
        for (var i = a; i < b; i++) html += render(data[i], i);
        inner.innerHTML = head ? ('<table class="k-table">' + head + '<tbody>' + html + '</tbody></table>')
                               : html;
      }
    };
    var raf = 0;
    wrap.addEventListener('scroll', function () {
      if (raf) return;
      raf = requestAnimationFrame(function () { raf = 0; api.draw(false); });
    });
    addEventListener('resize', function () { api.draw(false); });
    api.draw(true);
    return api;
  }

  /* ---------------------------- toast ---------------------------- */
  function toast(msg, kind) {
    var h = document.getElementById('kfoToast');
    if (!h) {
      h = document.createElement('div');
      h.id = 'kfoToast';
      h.style.cssText = 'position:fixed;inset-inline-end:18px;bottom:18px;z-index:9999;display:flex;flex-direction:column;gap:8px';
      document.body.appendChild(h);
    }
    var n = document.createElement('div');
    var bg = kind === 'bad' ? 'var(--k-bad-bg)' : kind === 'warn' ? 'var(--k-warn-bg)' : 'var(--k-ok-bg)';
    var fg = kind === 'bad' ? 'var(--k-bad)'   : kind === 'warn' ? 'var(--k-warn)'   : 'var(--k-ok)';
    n.style.cssText = 'background:' + bg + ';color:' + fg + ';border:1px solid currentColor;border-radius:9px;' +
                      'padding:11px 15px;font:600 13px var(--k-font);box-shadow:var(--k-shadow-lg);max-width:380px';
    n.textContent = msg;
    h.appendChild(n);
    setTimeout(function () { n.style.opacity = '0'; n.style.transition = 'opacity .3s'; }, 3200);
    setTimeout(function () { n.remove(); }, 3600);
  }

  /* --------------------------- bootstrap -------------------------- */
  function boot() {
    if (ADOPT) {
      injectLegacy();
      var host = document.querySelector(TOGGLE_SEL);
      if (host) {
        var slot = document.createElement('div');
        slot.className = 'k-row';
        slot.style.cssText = 'gap:6px;margin-top:10px;flex-wrap:wrap';
        host.appendChild(slot);
        mountToggles(slot);
      }
    }
    apply();
  }
  if (ADOPT) injectCss();   /* before first paint, not after DOMContentLoaded */
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  root.KFO = {
    /* state */
    get state() { return S; },
    get lang() { return S.lang; },
    get theme() { return S.theme; },
    embedded: (function () { try { return root.self !== root.top; } catch (e) { return true; } })(),
    onChange: function (fn) { listeners.push(fn); return fn; },
    /* ui */
    mountToggles: mountToggles, cycleTheme: cycleTheme, setTheme: setTheme,
    toggleLang: toggleLang, setLang: setLang, toast: toast,
    /* i18n */
    addDict: addDict, t: t, translate: translate,
    /* format */
    money: money, num: num, dmy: dmy, iso: iso, toDate: toDate, days: days, r2: r2,
    /* data */
    db: { open: openDB, put: put, add: add, get: get, del: del, all: all,
          bulk: bulk, count: count, each: each, store: tx, p: rq2p },
    vlist: vlist,
    KEY: KEY
  };
})(window);
