/* =====================================================================
   Kashier Financial Ops — the portal's home page (#overview)
   1. What needs work now, 2. every tool once, with the last 14 days it was
   worked on, 3. today's figures and the latest activity beside them.
   Look-only: it reads the activity log portal.js hands over and the tools'
   saved work in this browser, and changes nothing.
   ===================================================================== */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var lsGet = function (k, f) { try { var s = localStorage.getItem(k); return s === null ? f : JSON.parse(s); } catch (e) { return f; } };
  var ico = function (id) { return '<svg aria-hidden="true"><use href="#i-' + id + '"/></svg>'; };
  var B = function (x) { return '<bdi dir="ltr">' + esc(x) + '</bdi>'; };
  var AR = function () { return KFO.lang === 'ar'; };
  var L = function (ar, en) { return AR() ? ar : en; };
  var DAY = 86400000, DAYS = 14;
  var OPENED = /^(فتح الأداة|Tool opened)$/;       // looking at a tool is not work on it
  var P = null, F = null;                          // what portal.js handed over · the async figures

  /* ---------- where each reconciliation stands, from this browser's saved work ---------- */
  function reconState(id) {
    var now = Date.now(), r = { open: 0, late: 0 };
    if (id === 'recondesk') {
      var cs = lsGet('rd.cases', {}) || {};
      Object.keys(cs).forEach(function (k) { var c = cs[k] || {}; if (c.status !== 'resolved') { r.open++; if (c.status === 'escalated') r.late++; } });
    } else if (id === 'nbe-online') {
      var nc = lsGet('nbe.cases', {}) || {}, nm = lsGet('nbe.nm', {}) || {};
      Object.keys(nc).forEach(function (k) { var c = nc[k]; if (c.state === 'open') { r.open++; if (now - c.found > DAY) r.late++; } else if (c.state === 'sent' && now - c.sentAt > 3 * DAY) { r.open++; r.late++; } });
      Object.keys(nm).forEach(function (k) { if (nm[k].state === 'open') r.open++; });
    }
    return r;
  }
  function axisToday() {
    var ad = (lsGet('axispay.days.v1', {}) || {})[KFO.cairo().slice(0, 10)];
    return { cents: ad && ad.cents || 0, sent: ad && ad.downloads && ad.downloads.length ? ad.downloads[ad.downloads.length - 1].at : '' };
  }

  /* NBE Recon: is today's statement reconciled, and which days of this month are missing (nbe-online/js/days-nbe.js) */
  function nbeDays(today) {
    var R = lsGet('nbe.runs', {}) || {}, H = lsGet('nbe.dayticks', {}) || {}, now = [], miss = [];
    [['pos', 'POS'], ['online', 'Online']].forEach(function (c) {
      var has = function (d) { return !!(R[c[0] + '|' + d] || H[c[0] + '|' + d]); };
      now.push('<span style="white-space:nowrap">' + B(c[1]) + ' ' + (has(today) ? '✓ ' + L('خلصت', 'done') : L('لسه', 'not yet')) + '</span>');
      var first = Object.keys(R).filter(function (k) { return k.indexOf(c[0] + '|') === 0; }).map(function (k) { return k.split('|')[1]; }).sort()[0], n = 0;
      for (var i = 1; first && i < +today.slice(8); i++) { var d = today.slice(0, 8) + String(i).padStart(2, '0'); if (d > first && !has(d)) n++; }
      if (n) miss.push(B(c[1]) + ' ' + B(n));
    });
    return { now: now.join(' · '), miss: miss.length ? L('أيام ناقصة الشهر ده: ', 'days missing this month: ') + miss.join(L('، ', ', ')) : '' };
  }

  /* BM Payout Recon: the last day reconciled and the days still missing (bm-payout-recon/js/days.js).
     Thursday, Friday and Saturday are worked on Sunday, so they count as missing only once Saturday is over. */
  function payoutDays(today) {
    var R = lsGet('bmpr.runs', {}) || {}, H = lsGet('bmpr.dayticks', {}) || {}, all = Object.keys(R).concat(Object.keys(H)).sort(), miss = 0;
    if (!all.length) return { last: '', miss: 0 };
    for (var t = Date.parse(all[0] + 'T12:00:00Z') + DAY; ; t += DAY) {
      var d = new Date(t).toISOString().slice(0, 10), wd = new Date(t).getUTCDay(), end = new Date(t + (wd >= 4 ? 6 - wd : 0) * DAY).toISOString().slice(0, 10);
      if (d >= today) break;
      if (end < today && !R[d] && !H[d]) miss++;
    }
    return { last: all[all.length - 1], miss: miss };
  }

  /* ---------- 1. needs work now ---------- */
  var openOf = function (id) { return P.canUse(id) ? id : 'activity:' + id; };
  function needs() {
    var out = [], wd = new Date(KFO.cairo().slice(0, 10) + 'T12:00:00Z').getUTCDay();
    P.tools.forEach(function (t) {
      var r = reconState(t.id), rest = r.open - r.late;
      if (r.late) out.push({ k: 'bad', id: t.id, b: L('متأخر', 'Late'), h: t.n,
        d: t.id === 'recondesk' ? L(B(r.late) + ' حالة متصعّدة', B(r.late) + ' escalated') + (rest ? L(' و' + B(rest) + ' مفتوحة', ' and ' + B(rest) + ' open') : '')
          : L(B(r.late) + ' متابعة مع البنك عدّت وقتها', B(r.late) + (r.late === 1 ? ' bank follow-up is overdue' : ' bank follow-ups are overdue')) + (rest ? L('، و' + B(rest) + ' لسه مفتوحة', ', ' + B(rest) + ' more open') : '') });
      else if (r.open) out.push({ k: 'warn', id: t.id, b: L('مفتوح', 'Open'), h: t.n, d: L(B(r.open) + ' لسه مفتوحة', B(r.open) + ' still open') });
    });
    if (P.canUse('axispay') && wd < 5) {            // Sunday to Thursday
      var ax = axisToday();
      if (!ax.sent) out.push(ax.cents ? { k: 'warn', id: 'axispay', b: L('جاهز', 'Ready'), h: 'AxisPay', d: B(KFO.money(ax.cents / 100) + ' EGP') + L(' جاهز يتبعت النهاردة', ' ready to send today') }
        : { k: 'info', id: 'axispay', b: L('النهاردة', 'Today'), h: 'AxisPay', d: L('مبلغ النهاردة لسه ما اتكتبش', 'No amount entered yet today') });
    }
    var o = { bad: 0, warn: 1, info: 2 };
    return out.sort(function (a, b) { return o[a.k] - o[b.k]; });
  }
  function drawNeeds() {
    var n = needs();
    $('need').innerHTML = '<h3>' + L('محتاج شغل دلوقتي', 'Needs work now') + '</h3>' + (n.length
      ? n.map(function (x) {
          return '<a class="p-n ' + x.k + '" href="#' + openOf(x.id) + '"><span class="k-badge k-badge-' + x.k + '">' + x.b + '</span><span class="tx"><b>' + esc(x.h) + '</b> <span>' + x.d + '</span></span><span class="go">' + L('افتح', 'Open') + ico('chev') + '</span></a>';
        }).join('')
      : '<div class="p-n ok"><span class="k-badge k-badge-ok">' + L('تمام', 'Clear') + '</span><span class="tx">' + L('مفيش حاجة متأخرة أو مفتوحة.', 'Nothing late or open.') + '</span></div>');
  }

  /* ---------- 2. every tool once ---------- */
  function lastDays() {
    var today = Date.parse(KFO.cairo().slice(0, 10) + 'T12:00:00Z'), out = [];
    for (var i = DAYS - 1; i >= 0; i--) { var d = new Date(today - i * DAY); out.push({ iso: d.toISOString().slice(0, 10), off: d.getUTCDay() >= 5 }); }
    return out;
  }
  function workByDay(days) {
    var since = Date.now() - (DAYS + 1) * DAY, c = {}, inRange = {};
    days.forEach(function (d) { inRange[d.iso] = 1; });
    P.entries.forEach(function (e) {
      if (e.t < since || OPENED.test(e.action)) return;
      var d = KFO.cairo(e.t).slice(0, 10); if (!inRange[d]) return;
      var m = c[e.tool] || (c[e.tool] = {}); m[d] = (m[d] || 0) + 1;
    });
    return c;
  }
  function strip(days, m) {
    var worked = days.filter(function (d) { return m[d.iso]; }).length;
    return '<span class="p-strip" role="img" aria-label="' + esc(L('شغل متسجل في ' + worked + ' من آخر ' + DAYS + ' يوم', 'Work recorded on ' + worked + ' of the last ' + DAYS + ' days')) + '">' + days.map(function (d) {
      var n = m[d.iso] || 0, tip = KFO.dmy(d.iso) + ': ' + (n ? L('عدد العمليات ', 'actions ') + n : L('مفيش شغل متسجل', 'no work recorded'));
      return '<i class="' + (n ? 'on' : d.off ? 'off' : '') + '" title="' + esc(tip) + '"></i>';
    }).join('') + '</span>';
  }
  function board(el, title, list, days, work) {
    el.hidden = !list.length; if (!list.length) return;
    var pinned = function (t) { var i = P.pins.indexOf(t.id); return i < 0 ? 99 : i; };
    list = list.map(function (t, i) { return { t: t, i: i }; }).sort(function (a, b) { return pinned(a.t) - pinned(b.t) || a.i - b.i; }).map(function (x) { return x.t; });
    el.innerHTML = '<div class="p-bh"><h3>' + esc(title) + '</h3><span class="p-ends"><span>' + L('قبل أسبوعين', '2 weeks ago') + '</span><span>' + L('النهاردة', 'today') + '</span></span><span class="p-last">' + L('آخر شغل', 'Last work') + '</span></div>' +
      list.map(function (t) {
        var r = reconState(t.id), lu = P.entries.filter(function (e) { return e.tool === t.id && !OPENED.test(e.action); })[0], pin = P.pins.indexOf(t.id) >= 0;
        var tag = r.late ? '<span class="k-badge k-badge-bad">' + L('متأخر', 'Late') + '</span>' : r.open ? '<span class="k-badge k-badge-warn">' + L('مفتوح', 'Open') + '</span>' : '';
        return '<div class="p-r" data-open="' + openOf(t.id) + '"><span class="ic">' + ico(t.icon) + '</span>' +
          '<div class="tx"><div class="nm"><a href="#' + openOf(t.id) + '">' + esc(t.n) + '</a>' + tag + (P.canUse(t.id) ? '' : '<span class="k-badge k-badge-mute">' + L('عرض بس', 'View only') + '</span>') + '</div><small>' + (P.stat(t.id) || esc(P.sub(t))) + '</small></div>' +
          strip(days, work[t.id] || {}) + '<span class="p-last">' + esc(lu ? P.ago(lu.t) : '—') + '</span>' +
          '<button class="p-pin' + (pin ? ' on' : '') + '" type="button" data-pin="' + t.id + '" aria-pressed="' + pin + '" title="' + L('ثبّت الأداة فوق', 'Pin to the top') + '" aria-label="' + esc(L('ثبّت ', 'Pin ') + t.n) + '"><svg fill="' + (pin ? 'currentColor' : 'none') + '" stroke="currentColor"><use href="#i-star"/></svg></button></div>';
      }).join('');
  }

  /* ---------- 3. today's figures · latest activity ---------- */
  function drawFacts() {
    var today = KFO.cairo().slice(0, 10), E = P.entries, todays = E.filter(function (e) { return KFO.cairo(e.t).slice(0, 10) === today; });
    var people = {}, tools = {}; todays.forEach(function (e) { if (e.u) people[e.u] = 1; tools[e.tool] = 1; });
    var row = function (k, v, m) { return '<div class="p-fact"><dt>' + k + '</dt><dd>' + v + (m ? '<small>' + m + '</small>' : '') + '</dd></div>'; };
    var ax = axisToday(), h = '';
    if (P.tools.some(function (t) { return t.id === 'axispay'; }))
      h += row(L('تحويل AxisPay', 'AxisPay transfer'), ax.cents ? B(KFO.money(ax.cents / 100) + ' EGP') : '—', ax.sent ? L('الشيت اتنزل ', 'Sheet downloaded ') + B(ax.sent) : ax.cents ? L('لسه ما اتنزلش', 'Not downloaded yet') : L('لسه مفيش مبلغ', 'No amount yet'));
    if (P.tools.some(function (t) { return t.id === 'nbe-online'; })) { var nb = nbeDays(today); h += row(L('مطابقة الأهلي', 'NBE reconciled'), nb.now, nb.miss); }
    if (P.tools.some(function (t) { return t.id === 'bm-payout-recon'; })) {
      var pd = payoutDays(today);
      h += row(L('مطابقة Payouts بنك مصر', 'BM payouts reconciled'), pd.last ? L('لحد ', 'up to ') + B(KFO.dmy(pd.last)) : '—', pd.miss ? L('أيام لسه ما اتعملتش: ', 'days not reconciled yet: ') + B(pd.miss) : '');
    }
    h += row(L('العمليات', 'Actions'), B(todays.length), esc(P.heroLine(Object.keys(people).length, Object.keys(tools).length)));
    if (F) {
      h += row(L('نسخة احتياطية', 'Backup'), F.lb ? B(KFO.cairo(F.lb).slice(0, 10) === today ? KFO.cairo(F.lb).slice(11, 16) : KFO.dmy(KFO.cairo(F.lb).slice(0, 10))) : '—', esc(F.lb ? P.ago(F.lb) : L('لسه ما اتعملتش', 'Not taken yet')));
      h += row(L('شيت الفريق', 'Team sheet'), F.sheet ? (F.sync.state === 'ok' ? L('متوصل', 'Live') : L('متوقف', 'Paused')) : L('مش متوصل', 'Off'),
        esc(F.sheet ? (F.ls ? L('آخر حفظ ', 'saved ') + P.ago(F.ls) : '') + (F.sync.pending ? L('، مستني ', ', waiting ') + F.sync.pending : '') : L('من الإعدادات', 'In Settings')));
    }
    $('kpis').innerHTML = '<div class="k-card-h"><h3>' + L('النهاردة', 'Today') + '</h3></div><dl class="p-facts">' + h + '</dl>';
  }
  function feedRow(e) {
    var cls = /حذف|removed|restore|استرجاع/i.test(e.action) ? 'warn' : /download|اتنزل|نسخة|Backup/i.test(e.action) ? 'ok' : 'info';
    return '<div class="p-f"><span class="k-dot dot ' + cls + '"></span><b>' + esc(P.toolName(e.tool)) + ' · ' + esc(e.action) + '</b>' +
      (e.detail ? '<span class="d">' + esc(e.detail) + '</span>' : '') +
      '<span class="w">' + esc(P.ago(e.t)) + (e.u ? ' · ' + esc(e.u.split('@')[0]) : '') + '</span></div>';
  }

  window.KHome = {
    facts: function (lb, ls, sync, sheet) { F = { lb: lb, ls: ls, sync: sync, sheet: sheet }; if (P) drawFacts(); },
    render: function (p) {
      P = p;
      var now = KFO.cairo(), first = (P.me.name || P.me.email || '').split(/[ @]/)[0];
      $('hello').textContent = (+now.slice(11, 13) < 12 ? L('صباح الخير', 'Good morning') : L('مساء الخير', 'Good evening')) + (first ? L('، ', ', ') + first : '');
      $('today').innerHTML = esc(new Intl.DateTimeFormat(AR() ? 'ar-EG' : 'en-GB', { weekday: 'long', timeZone: 'Africa/Cairo' }).format(new Date())) + ' ' + B(KFO.dmy(now.slice(0, 10))) + L('، الساعة ', ', ') + B(now.slice(11, 16)) + L(' بتوقيت القاهرة', ' Cairo time');
      var days = lastDays(), work = workByDay(days), of = function (g) { return P.tools.filter(function (t) { return t.g === g; }); };
      drawNeeds();
      board($('reconSum'), KFO.t('g_recon'), of('recon'), days, work);
      board($('paySum'), KFO.t('g_pay'), of('pay'), days, work);
      $('boardNote').innerHTML = '<span class="p-strip p-key" aria-hidden="true"><i class="on"></i></span>' + L('يوم فيه شغل متسجل', 'day with recorded work') + ' <span class="p-strip p-key" aria-hidden="true"><i></i></span>' + L('مفيش', 'none') + ' <span class="p-strip p-key" aria-hidden="true"><i class="off"></i></span>' + L('جمعة وسبت.', 'Friday and Saturday.') + ' ' + L('المتأخر والمفتوح من الشغل المحفوظ على الجهاز ده.', 'Late and open come from the work saved on this device.');
      drawFacts();
      $('feed').innerHTML = P.entries.length ? P.entries.slice(0, 8).map(feedRow).join('') : '<div class="k-empty">' + L('أول ما حد يشتغل على أي أداة هيظهر هنا.', 'Work done in any tool shows up here.') + '</div>';
    }
  };
})();
