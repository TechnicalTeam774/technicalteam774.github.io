/* =====================================================================
   Kashier Financial Ops — the security log (Access page + overview alert)
   Owner only. Reads security_log (database/006): every change to the
   Access list and every Google account that tried to get in without being
   on it. The database writes it, nobody can edit it from the site, and it
   holds no passwords, tokens or statement data. Before 006 is applied the
   table is not there and nothing is shown.
   ===================================================================== */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var L = function (ar, en) { return KFO.lang === 'ar' ? ar : en; };
  var SEEN = 'kfo.sec.seen', DAY = 86400000, REPEAT = 3;
  var ROWS = null, busy = null;
  var KIND = {
    denied_signin: ['محاولة دخول مرفوضة', 'Refused sign-in', 'bad'],
    member_added: ['شخص اتضاف', 'Person added', ''],
    member_changed: ['صلاحيات اتغيّرت', 'Access changed', 'warn'],
    member_removed: ['شخص اتشال', 'Person removed', 'warn']
  };
  var owner = function () { var s = window.Portal && Portal.me(); return s && s.role === 'Owner' ? s : null; };
  var seen = function () { try { return Number(localStorage.getItem(SEEN)) || 0; } catch (e) { return 0; } };

  /** the latest 100 lines, or null when there is no log to read */
  function load(force) {
    if (!owner() || !KDB.session()) { ROWS = null; return Promise.resolve(null); }
    if (ROWS && !force) return Promise.resolve(ROWS);
    if (busy) return busy;
    busy = KDB.select('security_log', { select: 'id,at,kind,actor,target,detail', order: 'id.desc', limit: 100 })
      .then(function (r) { ROWS = r; }, function () { ROWS = null; })
      .then(function () { busy = null; return ROWS; });
    return busy;
  }
  /**
   * what the owner should look at, out of the lines not marked as seen:
   * the same account refused 3 times or more in 24 hours, 10 refusals in all,
   * or a change to the Access list that someone else made
   */
  function alerts(rows, me, from, now) {
    var by = {}, all = 0, out = [];
    rows.forEach(function (r) {
      if (Number(r.id) <= from) return;
      if (r.kind === 'denied_signin') { if (now - Date.parse(r.at) < DAY) { by[r.actor] = (by[r.actor] || 0) + 1; all++; } }
      else if (r.actor !== me) out.push({ kind: r.kind, who: r.actor, target: r.target, detail: r.detail });
    });
    var rep = Object.keys(by).filter(function (a) { return by[a] >= REPEAT; });
    rep.forEach(function (a) { out.unshift({ kind: 'denied_signin', who: a, n: by[a] }); });
    if (!rep.length && all >= 10) out.unshift({ kind: 'denied_signin', who: '', n: all });
    return out;
  }
  function paintAlert() {
    var el = $('secAlert'), s = owner(); if (!el) return;
    var a = s && ROWS ? alerts(ROWS, s.email, seen(), Date.now()) : [];
    el.hidden = !a.length; el.textContent = ''; if (!a.length) return;
    var ltr = function (t) { return '<bdi dir="ltr">' + esc(t) + '</bdi>'; };
    el.innerHTML = '<b>' + L('تنبيه أمان', 'Security alert') + '</b><ul class="sec-list">' + a.slice(0, 5).map(function (x) {
      if (x.kind !== 'denied_signin') return '<li>' + esc(L(KIND[x.kind][0], KIND[x.kind][1])) + ': ' + ltr(x.target) + ' · ' + L('عملها ', 'by ') + ltr(x.who) + '</li>';
      return '<li>' + (x.who ? L('الحساب ', 'The account ') + ltr(x.who) + L(' حاول يدخل ', ' tried to get in ') : L('محاولات دخول مرفوضة: ', 'Refused sign-ins: ')) + x.n + L(' مرات في آخر 24 ساعة واترفض', ' times in the last 24 hours and was refused') + '</li>';
    }).join('') + '</ul><div class="k-row"><button class="k-btn k-btn-sm" type="button" id="secOpen">' + L('افتح سجل الأمان', 'Open the security log') + '</button><button class="k-btn k-btn-sm" type="button" id="secSeen">' + L('شفته', 'Mark as seen') + '</button></div>';
    $('secOpen').addEventListener('click', function () { location.hash = 'access'; });
    $('secSeen').addEventListener('click', function () { try { localStorage.setItem(SEEN, String(ROWS[0].id)); } catch (e) {} paintAlert(); });
  }
  function paintTable() {
    var card = $('secCard'); if (!card) return;
    card.hidden = !(owner() && ROWS); if (card.hidden) return;
    $('secTitle').textContent = L('سجل الأمان', 'Security log');
    $('secTable').innerHTML = !ROWS.length ? '<div class="k-empty">' + L('مفيش أحداث لسه', 'No events yet') + '</div>' :
      '<table class="k-table"><thead><tr><th>' + L('الوقت', 'Time') + '</th><th>' + L('الحدث', 'Event') + '</th><th>' + L('مين عملها', 'Who') + '</th><th>' + L('على مين', 'About') + '</th><th>' + L('التفاصيل', 'Detail') + '</th></tr></thead><tbody>' +
      ROWS.map(function (r) {
        var k = KIND[r.kind] || [r.kind, r.kind, ''];
        return '<tr><td><bdi dir="ltr">' + esc(KFO.cairo(Date.parse(r.at)).slice(0, 16)) + '</bdi></td><td class="sec-' + (k[2] || 'ok') + '">' + esc(L(k[0], k[1])) + '</td><td><bdi dir="ltr">' + esc(r.actor) + '</bdi></td><td><bdi dir="ltr">' + esc(r.target) + '</bdi></td><td class="sec-d"><bdi dir="ltr">' + esc(r.detail) + '</bdi></td></tr>';
      }).join('') + '</tbody></table>';
  }
  window.KSec = {
    alerts: alerts,
    overview: function () { paintAlert(); load().then(paintAlert); },
    page: function () { paintTable(); load(true).then(paintTable); },
    /** the Access list refused this Google account: the database writes one line (it knows the email itself) */
    denied: function () { return KDB.rest('POST', 'rpc/report_denied', { body: {} }).catch(function () {}); }
  };
})();
