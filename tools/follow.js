/* =====================================================================
   Kashier Financial Ops — the Follow-up page of the portal (#follow)
   One screen for every bank and channel: what was sent to the bank, what
   was not sent yet, how long each one has been waiting, and an alert once
   the wait passes the limit. It only reads what the tools already save on
   this device (nothing new to enter):
     · NBE Recon        nbe.cases  (bank follow-ups per day and MID)
                        nbe.nostmt (merchant statement that did not arrive)
     · ReconDesk (BM)   rd.cases   (cases on account 120 / 73)
     · Wallets          wallet-recon-log-v1 (Orange via NBE, Etisalat via BDC)
   Limits and the device alert setting are kept in localStorage (fu.*).
   ===================================================================== */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var get = function (k, f) { try { var s = localStorage.getItem(k); return s === null ? f : JSON.parse(s); } catch (e) { return f; } };
  var put = function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
  var AR = function () { return KFO.lang === 'ar'; };
  var L = function (ar, en) { return AR() ? ar : en; };
  var B = function (x) { return '<bdi dir="ltr">' + esc(x) + '</bdi>'; };
  var H = 3600000, DEF = { notSent: 24, noAnswer: 72 };
  var S = { only: 'all' };

  /* the banks and channels, in the order they are shown */
  var BANKS = [
    { id: 'nbe-online', n: 'NBE · Online', tool: 'nbe-online' },
    { id: 'nbe-pos', n: 'NBE · POS', tool: 'nbe-online' },
    { id: 'bm-pos', n: 'Banque Misr · POS 120', tool: 'recondesk' },
    { id: 'bm-online', n: 'Banque Misr · Online 73', tool: 'recondesk' },
    { id: 'orange', n: 'Orange · NBE', tool: 'wallet-reconciliation' },
    { id: 'etisalat', n: 'Etisalat · BDC', tool: 'wallet-reconciliation' }
  ];
  var limits = function () { var l = get('fu.limits', {}) || {}; return { notSent: +l.notSent > 0 ? +l.notSent : DEF.notSent, noAnswer: +l.noAnswer > 0 ? +l.noAnswer : DEF.noAnswer }; };
  var mine = function () { var s = KFO.session && KFO.session(); return s && Array.isArray(s.tools) ? s.tools : []; };
  /* a YYYY-MM-DD day starts at Cairo midnight */
  var dayMs = function (d) { var m = /^(\d{4}-\d{2}-\d{2})/.exec(d || ''); return m ? Date.parse(m[1] + 'T00:00:00+02:00') : 0; };
  var cents = function (v) { return typeof v === 'number' ? v / 100 : null; };

  /** every open follow-up on this device: { bank, what, date, amount, sent, since, late, wait } */
  function items(now) {
    now = now || Date.now();
    var lim = limits(), tools = mine(), out = [];
    var add = function (x) {
      if (!x.since) return;
      x.wait = now - x.since;
      x.late = x.wait > (x.sent ? lim.noAnswer : lim.notSent) * H;
      out.push(x);
    };
    if (tools.indexOf('nbe-online') >= 0) {
      var ISSUE = { unpaid: ['البنك ما دفعش', 'Not paid by the bank'], diff: ['المبلغ مختلف', 'Amount differs'], bank: ['ناقص من الـ MS', 'Missing from MS'] };
      var cs = get('nbe.cases', {}) || {};
      Object.keys(cs).forEach(function (k) {
        var c = cs[k] || {}; if (c.state !== 'open' && c.state !== 'sent') return;
        var is = ISSUE[c.type] || [c.type || '', c.type || ''];
        add({ bank: c.ch === 'pos' ? 'nbe-pos' : 'nbe-online', key: 'c:' + k, what: L(is[0], is[1]) + ' · MID ' + String(c.raw || c.mid || '').replace(/^MER/i, '') + (c.name ? ' · ' + c.name : ''),
          date: c.sd, amount: cents(typeof c.diff === 'number' ? c.diff : c.ms), sent: c.state === 'sent', since: c.state === 'sent' ? c.sentAt : c.found, by: c.sentBy || c.by });
      });
      var ns = get('nbe.nostmt', {}) || {};
      Object.keys(ns).forEach(function (k) {
        var x = ns[k] || {}; if (x.state !== 'missing') return;
        add({ bank: x.ch === 'pos' ? 'nbe-pos' : 'nbe-online', key: 's:' + k, what: L('الـ MS ما وصلش', 'Merchant statement did not arrive') + ' (' + (x.ch === 'pos' ? 'VST3' : 'MIGS') + ')',
          date: x.sd, amount: null, sent: !!x.sentAt, since: x.sentAt || x.at, by: x.by });
      });
    }
    if (tools.indexOf('recondesk') >= 0) {
      var rc = get('rd.cases', {}) || {};
      Object.keys(rc).forEach(function (k) {
        var c = rc[k] || {}; if (c.status === 'resolved' || (c.acct !== '120' && c.acct !== '73')) return;
        add({ bank: c.acct === '120' ? 'bm-pos' : 'bm-online', key: 'r:' + k, what: (c.status === 'escalated' ? L('متصعّدة', 'Escalated') : L('فرق', 'Variance')) + (c.note ? ' · ' + String(c.note).slice(0, 60) : ''),
          date: c.date, amount: typeof c.amount === 'number' ? c.amount : null, sent: c.status === 'progress' || c.status === 'escalated', since: dayMs(c.opened || c.date), by: c.owner });
      });
    }
    if (tools.indexOf('wallet-reconciliation') >= 0) {
      var w = get('wallet-recon-log-v1', []) || [];
      (Array.isArray(w) ? w : Object.keys(w).map(function (k) { return w[k]; })).forEach(function (e, i) {
        if (!e || (e.status !== 'open' && e.status !== 'reported')) return;
        var amt = typeof e.residual === 'number' ? e.residual : typeof e.variance === 'number' ? e.variance : null;
        add({ bank: e.provider === 'etisalat' ? 'etisalat' : 'orange', key: 'w:' + (e.id || i), what: e.missingCount ? L(e.missingCount + ' عملية ناقصة', e.missingCount + ' missing transactions') : L('فرق', 'Variance'),
          date: e.tranDate, amount: amt, sent: e.status === 'reported', since: dayMs(e.status === 'reported' ? e.reportedOn || e.createdAt : e.createdAt) });
      });
    }
    return out.sort(function (a, b) { return b.wait - a.wait; });
  }
  function count(list) {
    var c = { open: list.length, notSent: 0, sent: 0, late: 0 };
    list.forEach(function (x) { if (x.sent) c.sent++; else c.notSent++; if (x.late) c.late++; });
    return c;
  }
  /* 2 يوم 4 ساعة · 2d 4h */
  function dur(ms) {
    var h = Math.floor(ms / H), d = Math.floor(h / 24); h -= d * 24;
    if (d) return L(d + ' يوم' + (h ? ' و' + h + ' س' : ''), d + 'd' + (h ? ' ' + h + 'h' : ''));
    return h ? L(h + ' ساعة', h + 'h') : L('أقل من ساعة', '< 1h');
  }

  /* ------------------------------ the page ------------------------------ */
  function render() {
    var box = $('fuBody'); if (!box) return;
    var list = items(), c = count(list), lim = limits(), tools = mine();
    var stat = function (k, v, m, cls) { return '<div class="k-stat"><div class="k-k">' + k + '</div><div class="k-v"' + (cls ? ' style="color:var(--k-' + cls + ')"' : '') + '>' + v + '</div>' + (m ? '<div class="k-m">' + m + '</div>' : '') + '</div>'; };
    var h = '<div class="k-stats fu-stats" style="margin-bottom:14px">' +
      stat(L('لسه ما اتبعتش', 'Not sent yet'), B(c.notSent), L('متأخر بعد ', 'late after ') + B(lim.notSent + 'h')) +
      stat(L('اتبعت ومستني رد', 'Sent, waiting'), B(c.sent), L('متأخر بعد ', 'late after ') + B(lim.noAnswer + 'h')) +
      stat(L('متأخر', 'Late'), B(c.late), '', c.late ? 'bad' : '') +
      stat(L('أطول انتظار', 'Longest wait'), list.length ? esc(dur(list[0].wait)) : '—', list.length ? esc(bankName(list[0].bank)) : '') + '</div>';
    if (c.late) h += '<div class="k-note warn" style="margin-bottom:14px" role="alert">' + L(B(c.late) + ' متابعة عدّت الحد. ابدأ بالأقدم.', B(c.late) + ' follow-up' + (c.late > 1 ? 's are' : ' is') + ' past the limit. Start with the oldest.') + '</div>';
    h += '<div class="k-card" style="margin-bottom:14px"><div class="k-card-b k-filters">' +
      '<div class="k-field"><label for="fuShow">' + L('عرض', 'Show') + '</label><select id="fuShow"><option value="all">' + L('الكل', 'All') + '</option><option value="late">' + L('المتأخر بس', 'Late only') + '</option><option value="notsent">' + L('اللي ما اتبعتش', 'Not sent') + '</option><option value="sent">' + L('اللي اتبعت', 'Sent') + '</option></select></div>' +
      '<div class="k-field"><label for="fuNs">' + L('ما اتبعتش: متأخر بعد (ساعة)', 'Not sent: late after (hours)') + '</label><input id="fuNs" type="number" min="1" step="1" inputmode="numeric" value="' + lim.notSent + '"></div>' +
      '<div class="k-field"><label for="fuNa">' + L('اتبعت ومفيش رد: متأخر بعد (ساعة)', 'Sent, no answer: late after (hours)') + '</label><input id="fuNa" type="number" min="1" step="1" inputmode="numeric" value="' + lim.noAnswer + '"></div>' +
      '<div class="k-field"><label>&nbsp;</label><button class="k-btn k-btn-sm" type="button" id="fuBell" aria-pressed="' + (notifyOn() ? 'true' : 'false') + '">' + (notifyOn() ? L('تنبيهات الجهاز شغالة', 'Device alerts on') : L('شغّل تنبيهات الجهاز', 'Turn on device alerts')) + '</button></div>' +
      '</div></div>';
    var shown = list.filter(function (x) { return S.only === 'all' || (S.only === 'late' ? x.late : S.only === 'sent' ? x.sent : !x.sent); });
    var banks = BANKS.filter(function (b) { return tools.indexOf(b.tool) >= 0; });
    if (!banks.length) h += '<div class="k-empty">' + L('مالكش صلاحية على أي أداة فيها متابعة مع البنك.', 'None of your tools has bank follow-ups.') + '</div>';
    banks.forEach(function (b) {
      var mineB = list.filter(function (x) { return x.bank === b.id; }), rows = shown.filter(function (x) { return x.bank === b.id; }), cb = count(mineB);
      var badge = cb.late ? '<span class="k-badge k-badge-bad">' + L(B(cb.late) + ' متأخر', B(cb.late) + ' late') + '</span>'
        : cb.open ? '<span class="k-badge k-badge-warn">' + L(B(cb.open) + ' مفتوح', B(cb.open) + ' open') + '</span>' : '<span class="k-badge k-badge-ok">' + L('مفيش حاجة مفتوحة', 'Nothing open') + '</span>';
      h += '<div class="k-card" style="margin-bottom:14px" data-bank="' + b.id + '"><div class="k-card-h"><div style="min-width:0"><h3>' + esc(b.n) + '</h3><span class="k-sm k-faint">' +
        L(B(cb.notSent) + ' ما اتبعتش · ' + B(cb.sent) + ' اتبعت ومستني', B(cb.notSent) + ' not sent · ' + B(cb.sent) + ' sent, waiting') + '</span></div><span class="k-spacer"></span>' + badge +
        '<a class="k-btn k-btn-sm" href="#' + b.tool + '">' + L('افتح الأداة', 'Open tool') + '</a></div>';
      if (rows.length) h += '<div class="fu-list">' + rows.map(function (x) {
          return '<div class="fu-row' + (x.late ? ' fu-late' : '') + '"><div class="fu-top"><span class="fu-what">' + esc(x.what) + '</span>' +
            '<span class="k-badge ' + (x.late ? 'k-badge-bad' : 'k-badge-mute') + ' fu-wait" title="' + L('مستني من', 'Waiting') + '">' + esc(dur(x.wait)) + '</span></div>' +
            '<div class="fu-meta k-sm k-dim">' + (x.date ? '<span>' + L('اليوم ', 'Day ') + B(KFO.dmy(x.date)) + '</span>' : '') + (x.amount === null ? '' : '<span>' + B(KFO.money(x.amount) + ' EGP') + '</span>') +
            '<span>' + (x.sent ? '<span class="k-dot info"></span> ' + L('اتبعت ', 'Sent ') + B(KFO.dmy(KFO.cairo(x.since).slice(0, 10))) : '<span class="k-dot warn"></span> ' + L('ما اتبعتش', 'Not sent')) + '</span>' +
            (x.by ? '<span>' + esc(x.by) + '</span>' : '') + '</div></div>';
        }).join('') + '</div>';
      else if (mineB.length) h += '<div class="k-card-b k-sm k-faint">' + L('مفيش حاجة في الفلتر ده.', 'Nothing in this filter.') + '</div>';
      h += '</div>';
    });
    h += '<p class="k-sm k-faint">' + L('من الشغل المحفوظ على الجهاز ده. بيتقفل لوحده لما الأداة تعلّم الحالة اتحلّت.', 'From the work saved on this device. An item leaves this page once its tool marks it resolved.') + '</p>';
    box.innerHTML = h;
    $('fuShow').value = S.only;
    $('fuShow').addEventListener('change', function () { S.only = $('fuShow').value; render(); });
    ['fuNs', 'fuNa'].forEach(function (id) {
      $(id).addEventListener('change', function () {
        var v = Math.round(+$(id).value); if (!(v > 0)) { render(); return; }
        var l = limits(); l[id === 'fuNs' ? 'notSent' : 'noAnswer'] = v; put('fu.limits', l);
        KFO.log && KFO.log('Follow-up limit', (id === 'fuNs' ? 'Not sent' : 'Sent, no answer') + ' → ' + v + 'h');
        render(); paintNav();
      });
    });
    $('fuBell').addEventListener('click', bell);
    paintNav();
  }
  function bankName(id) { for (var i = 0; i < BANKS.length; i++) if (BANKS[i].id === id) return BANKS[i].n; return id; }

  /* ------------------------------ alerts ------------------------------ */
  /* the count beside "Follow-up" in the menu, and a line on the overview */
  function lateCount() { return count(items()).late; }
  function paintNav() {
    var a = document.querySelector('#nav a[href="#follow"]'); if (!a) return;
    var n = lateCount(), t = a.querySelector('.p-tag');
    if (!n) { if (t) t.remove(); return; }
    if (!t) { t = document.createElement('span'); t.className = 'p-tag'; a.appendChild(t); }
    t.textContent = String(n); t.title = L('متأخر', 'Late');
  }
  function overview() {
    var el = $('fuAlert'); if (!el) return;
    var c = count(items());
    el.innerHTML = c.late ? '<div class="k-note warn" style="margin-bottom:14px;display:flex;gap:10px;align-items:center;flex-wrap:wrap" role="alert"><span>' +
      L(B(c.late) + ' متابعة مع البنوك متأخرة', B(c.late) + ' bank follow-up' + (c.late > 1 ? 's are' : ' is') + ' late') + '</span><span class="k-spacer"></span><a class="k-btn k-btn-sm" href="#follow">' + L('افتح المتابعة', 'Open Follow-up') + '</a></div>' : '';
  }
  var notifyOn = function () { return !!get('fu.notify', false) && 'Notification' in window && Notification.permission === 'granted'; };
  function bell() {
    if (!('Notification' in window)) { KFO.toast(L('المتصفح ده مش بيدعم التنبيهات.', 'This browser has no notifications.'), 'warn'); return; }
    if (notifyOn()) { put('fu.notify', false); render(); return; }
    Notification.requestPermission().then(function (p) {
      put('fu.notify', p === 'granted');
      if (p !== 'granted') KFO.toast(L('التنبيهات مقفولة من إعدادات المتصفح.', 'Notifications are blocked in the browser settings.'), 'warn');
      render(); tick(true);
    });
  }
  /* once a day, and again when more items turn late */
  function tick(force) {
    paintNav();
    if (!notifyOn()) return;
    var n = lateCount(), day = KFO.cairo().slice(0, 10), last = get('fu.notified', {}) || {};
    if (!n || (!force && last.day === day && n <= last.n)) return;
    put('fu.notified', { day: day, n: n });
    try { new Notification('Kashier FinOps', { body: AR() ? n + ' متابعة مع البنوك متأخرة' : n + ' bank follow-up' + (n > 1 ? 's are' : ' is') + ' late', tag: 'kfo-follow' }); } catch (e) {}
  }
  /* a tool open in a frame saves → repaint */
  window.addEventListener('storage', function (e) {
    if (!e.key || !/^(nbe\.(cases|nostmt)|rd\.cases|wallet-recon-log-v1|fu\.limits)$/.test(e.key)) return;
    tick(); overview(); if (location.hash === '#follow') render();
  });
  setInterval(function () { tick(); }, 10 * 60000);
  setTimeout(function () { tick(); }, 1500);

  window.KFollow = { render: render, items: items, count: count, overview: overview, paintNav: paintNav, lateCount: lateCount, tick: tick };
})();
