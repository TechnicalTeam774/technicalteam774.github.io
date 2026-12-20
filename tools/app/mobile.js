/* =====================================================================
   tools/app/mobile.js — the portal as a phone app (≤ 760px wide)
   Adds a bottom tab bar (Home · Tools · Flags · Activity · Account), a back
   button in the header, a full-screen tools list and an account screen.
   It only reads the portal's own nav (so roles and tool access stay exactly
   as the portal decides) and moves between the portal's own #hash pages.
   Nothing here talks to Google, the database or the team sheet.
   ===================================================================== */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var app = $('app'); if (!app) return;
  var mq = window.matchMedia('(max-width:760px)');
  var AR = function () { return (document.documentElement.getAttribute('lang') || 'ar') !== 'en'; };
  var L = function (a, e) { return AR() ? a : e; };
  var ico = function (id) { return '<svg aria-hidden="true"><use href="#i-' + id + '"/></svg>'; };
  var VIEWS = ['overview', 'activity', 'flags', 'backups', 'access', 'settings'];
  var stack = [location.hash || '#overview'];      // the in-app pages visited, so Back never leaves the app
  var fromMenu = false;                            // a tool opened from the Tools screen goes back to it

  /* ---------- header back button ---------- */
  var back = document.createElement('button');
  back.type = 'button'; back.className = 'm-back'; back.hidden = true; back.innerHTML = ico('chev');
  back.setAttribute('aria-label', 'Back');
  var top = document.querySelector('.p-top'); top.insertBefore(back, top.firstChild);
  back.addEventListener('click', function () {
    if (app.classList.contains('m-menu') || app.classList.contains('m-acct')) { panel(''); return; }
    var reopen = fromMenu && route().tool;
    if (stack.length > 1) history.back(); else location.hash = '#overview';
    if (reopen) setTimeout(function () { panel('tools'); }, 60);
  });

  /* ---------- tab bar ---------- */
  var tabs = document.createElement('nav');
  tabs.className = 'm-tabs'; tabs.setAttribute('aria-label', 'App');
  var TABS = [
    { id: 'overview', icon: 'grid', ar: 'الرئيسية', en: 'Home' },
    { id: 'tools', icon: 'bank', ar: 'الأدوات', en: 'Tools' },
    { id: 'flags', icon: 'check', ar: 'الفلاجز', en: 'Flags' },
    { id: 'activity', icon: 'list', ar: 'السجل', en: 'Activity' },
    { id: 'acct', icon: 'users', ar: 'حسابي', en: 'Account' }
  ];
  tabs.innerHTML = TABS.map(function (t) { return '<button type="button" class="m-tab" data-tab="' + t.id + '">' + ico(t.icon) + '<span></span></button>'; }).join('');
  app.appendChild(tabs);
  tabs.addEventListener('click', function (e) {
    var b = e.target.closest('.m-tab'); if (!b) return;
    var id = b.getAttribute('data-tab');
    if (id === 'tools' || id === 'acct') { panel(app.classList.contains(id === 'tools' ? 'm-menu' : 'm-acct') ? '' : id); return; }
    panel('');
    if (location.hash !== '#' + id) location.hash = '#' + id; else paint();
  });

  /* ---------- account screen ---------- */
  var sheet = document.createElement('div'); sheet.className = 'm-sheet'; app.appendChild(sheet);
  function paintAcct() {
    var has = function (h) { return !!document.querySelector('#nav a.p-item[href="' + h + '"]'); };
    var row = function (href, icon, text) { return '<a class="m-row" href="' + href + '">' + ico(icon) + '<span>' + text + '</span>' + '<svg class="m-chev" aria-hidden="true"><use href="#i-chev"/></svg></a>'; };
    sheet.innerHTML =
      '<div class="m-me"><span class="k-avatar" id="mAv"></span><div style="min-width:0"><b id="mName"></b><small id="mMail"></small></div></div>' +
      '<div class="m-list">' +
        (has('#backups') ? row('#backups', 'safe', L('النسخ الاحتياطية', 'Backups')) : '') +
        (has('#access') ? row('#access', 'users', L('الصلاحيات', 'Access')) : '') +
        (has('#settings') ? row('#settings', 'gear', L('الإعدادات', 'Settings')) : '') +
      '</div>' +
      '<div class="m-list m-tg" id="mToggles"></div>' +
      '<div class="m-list"><button type="button" class="m-row bad" id="mOut">' + ico('out') + '<span>' + L('تسجيل الخروج', 'Sign out') + '</span></button></div>';
    $('mAv').innerHTML = $('uAv').innerHTML; $('mName').textContent = $('uName').textContent; $('mMail').textContent = $('uMail').textContent;
    var tg = $('toggles'); if (tg) { tg.style.display = 'flex'; $('mToggles').appendChild(tg); }
    $('mOut').addEventListener('click', function () { panel(''); $('signOut').click(); });
  }
  function restoreToggles() {
    var tg = $('toggles'); if (tg && tg.parentNode !== top) { tg.style.display = ''; top.appendChild(tg); }
  }

  /* ---------- state ---------- */
  var current = '';
  function panel(which) {
    current = which;
    app.classList.toggle('m-menu', which === 'tools');
    app.classList.toggle('m-acct', which === 'acct');
    if (which === 'acct') paintAcct(); else restoreToggles();
    paint();
  }
  function route() {
    var h = decodeURIComponent(location.hash.replace(/^#/, '')) || 'overview';
    if (/^activity:/.test(h)) return { view: 'activity' };
    return VIEWS.indexOf(h) >= 0 ? { view: h } : { tool: h };
  }
  function paint() {
    var r = route(), inTool = !!r.tool && document.getElementById('vTool').classList.contains('on');
    app.classList.toggle('m-intool', inTool && !current);
    var active = current || (inTool ? 'tools' : r.view === 'backups' || r.view === 'access' || r.view === 'settings' ? 'acct' : r.view);
    [].forEach.call(tabs.children, function (b) {
      var t = TABS.filter(function (x) { return x.id === b.getAttribute('data-tab'); })[0];
      b.querySelector('span').textContent = L(t.ar, t.en);
      b.classList.toggle('on', b.getAttribute('data-tab') === active);
      if (t.id === 'flags') b.hidden = !document.querySelector('#nav a.p-item[href="#flags"]');
    });
    back.hidden = !(current || inTool || r.view === 'backups' || r.view === 'access' || r.view === 'settings');
    if (current === 'tools') $('title').textContent = L('الأدوات', 'Tools');
    else if (current === 'acct') $('title').textContent = L('حسابي', 'Account');
  }
  function mode() {
    document.documentElement.classList.toggle('m-phone', mq.matches);
    if (!mq.matches) { panel(''); app.classList.remove('m-intool'); }
    else paint();
  }

  addEventListener('hashchange', function () {
    var h = location.hash || '#overview';
    if (stack.length > 1 && stack[stack.length - 2] === h) stack.pop(); else stack.push(h);
    if (stack.length > 50) stack.splice(0, stack.length - 50);
    fromMenu = current === 'tools' && !!route().tool ? true : (route().tool ? fromMenu : false);
    if (current) { current = ''; app.classList.remove('m-menu', 'm-acct'); restoreToggles(); }
    setTimeout(paint, 0);
  });
  /* the portal redraws its nav and title after each move; follow it */
  new MutationObserver(function () { if (mq.matches) setTimeout(paint, 0); })
    .observe($('nav'), { childList: true });
  if (mq.addEventListener) mq.addEventListener('change', mode); else mq.addListener(mode);
  mode();
})();
