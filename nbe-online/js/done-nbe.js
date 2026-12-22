/* NBE Recon · "was this day already reconciled?"
   When a day's merchant statement is loaded (Drive, or dropped in a box),
   say whether that statement date already has a saved reconciliation
   (nbe.runs, written by saveRuns) and, if it has, which day to work on next:
   the first day after it that has no reconciliation yet.
   The check looks at the record as it was when the files came in, so the
   reconciliation that the page saves right after does not count as "done before". */
(function () {
  'use strict';
  if (!window.NBE) return;
  var dd = NBE.dd, CH = NBE.CH;
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (m) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m]; }); };
  var add1 = function (iso, n) { var d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  var when = function (t) { if (!t) return ''; var d = new Date(t); return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }) + ' ' + d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }); };
  var snap = {};   /* sig → the runs of those days as they were before this page reconciled them */
  /* days ticked by hand in the check marks (js/days-nbe.js) count as done too */
  var runs = function () { var r = NBE.lsGet('nbe.runs', {}) || {}, h = NBE.lsGet('nbe.dayticks', {}) || {}; Object.keys(h).forEach(function (k) { if (!r[k]) r[k] = { hand: true, at: h[k].at, by: h[k].by }; }); return r; };

  /** the first day after the last of sds with no reconciliation (looks 60 days ahead) */
  function next(ch, sds, R) {
    R = R || runs(); var d = add1(sds.slice().sort().pop(), 1);
    for (var i = 0; i < 60 && R[ch + '|' + d]; i++) d = add1(d, 1);
    return d;
  }
  /** what is known about these days: { done: [{sd, run}], todo: [sd], next } */
  function status(ch, sds, sig) {
    var R;
    if (sig && snap[sig]) R = snap[sig];
    else { R = runs(); if (sig) { var keep = {}; sds.forEach(function (d) { var k = ch + '|' + d; if (R[k]) keep[k] = R[k]; }); snap[sig] = R = keep; } }
    var done = [], todo = [];
    sds.forEach(function (d) { var r = R[ch + '|' + d]; if (r) done.push({ sd: d, run: r }); else todo.push(d); });
    return { done: done, todo: todo, next: sds.length ? next(ch, sds) : '' };
  }
  function line(x) {
    var r = x.run; if (r.hand) return dd(x.sd) + ' (ticked by hand' + (r.at ? ', ' + when(r.at) : '') + (r.by ? ' by ' + r.by : '') + ')';
    var e = (r.unpaid || 0) + (r.diff || 0) + (r.bankOnly || 0);
    return dd(x.sd) + ' (' + (r.ok || 0) + '/' + (r.mids || 0) + ' MIDs matched' + (e ? ', ' + e + ' to follow up' : '') + (r.at ? ', ' + when(r.at) : '') + (r.by ? ' by ' + r.by : '') + ')';
  }
  /** a note for the top of the results; empty when none of the days was done before */
  function html(ch, sds, sig) {
    if (!sds.length) return '';
    var s = status(ch, sds, sig);
    if (!s.done.length) return '';
    var all = !s.todo.length;
    return '<div class="k-note ' + (all ? 'warn' : '') + '" id="nbDone" style="margin-bottom:12px;display:flex;gap:10px;align-items:center;flex-wrap:wrap"><span>' +
      (all ? 'Already reconciled: ' : 'Already reconciled before: ') + esc(s.done.map(line).join(' · ')) + '.' +
      (all ? ' Work on the next day: <b>' + dd(s.next) + '</b>.' : ' Not yet: ' + s.todo.map(dd).join(', ') + '.') + '</span>' +
      (all && window.NDrive && NDrive.has && NDrive.has(s.next) ? '<span class="k-spacer"></span><button class="k-btn k-btn-sm" type="button" data-loadnext="' + s.next + '">Load ' + dd(s.next) + ' from Drive</button>' : '') + '</div>';
  }
  function wire(box) {
    (box || document).querySelectorAll('[data-loadnext]').forEach(function (b) {
      b.addEventListener('click', function () { var d = b.getAttribute('data-loadnext'); if (NBE.state.tab !== 'build') NBE.setTab('build'); if (window.NDrive) NDrive.load(d, false); });
    });
  }
  window.NBDONE = { status: status, next: next, html: html, wire: wire, line: line };
})();
