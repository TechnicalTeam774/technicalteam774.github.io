/* NBE Recon · a check mark per day: is this day reconciled? (Jimy, 2026-12-22)
   One row for POS and one for Online, a cell per statement date of the month.
   A day is ticked by its saved reconciliation (nbe.runs). A day reconciled
   outside the tool can be ticked by hand (nbe.dayticks); pressing it again
   takes the tick off. The portal's home page shows the same for today. */
(function () {
  'use strict';
  if (!window.NBE) return;
  var N = window.NBE, box = document.getElementById('nbDays'), TICKS = 'nbe.dayticks', cur = '';
  if (!box) return;
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (m) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m]; }); };
  var today = function () { return KFO.cairo().slice(0, 10); };
  var MN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  /** done | look (reconciled, a follow-up is still open) | miss | today | none | future */
  function state(ch, sd, R, H, open, first) {
    var k = ch + '|' + sd, t = today();
    if (R[k] || H[k]) return open[k] ? 'look' : 'done';
    if (sd > t) return 'future';
    if (sd === t) return 'today';
    return first && sd > first ? 'miss' : 'none';
  }
  function read() {
    var R = N.lsGet('nbe.runs', {}) || {}, H = N.lsGet(TICKS, {}) || {}, cs = N.lsGet('nbe.cases', {}) || {}, open = {}, first = {};
    Object.keys(cs).forEach(function (k) { var c = cs[k]; if (c.state === 'open' || c.state === 'sent') open[c.ch + '|' + c.sd] = (open[c.ch + '|' + c.sd] || 0) + 1; });
    Object.keys(R).forEach(function (k) { var p = k.split('|'); if (!first[p[0]] || p[1] < first[p[0]]) first[p[0]] = p[1]; });
    return { R: R, H: H, open: open, first: first };
  }
  var WORD = { done: 'reconciled', look: 'reconciled, follow-up still open', miss: 'not reconciled', today: 'today, not reconciled yet', none: 'no record', future: 'not yet' };
  function paint() {
    var d = read(), t = today(), m = cur || t.slice(0, 7), y = +m.slice(0, 4), mo = +m.slice(5), n = new Date(Date.UTC(y, mo, 0)).getUTCDate();
    var now = ['pos', 'online'].map(function (ch) { var s = state(ch, t, d.R, d.H, d.open, d.first[ch]); return N.CH[ch].name + ' ' + (s === 'done' || s === 'look' ? '✓ done' : 'not yet'); });
    var h = '<div class="k-card nb-days"><div class="hd"><b>Today ' + N.dd(t) + '</b><span class="k-sm">' + now.join(' · ') + '</span><span class="k-spacer"></span>' +
      '<button class="k-btn k-btn-sm" type="button" data-dmo="-1" aria-label="Previous month">‹</button><span class="k-sm" id="nbDaysM">' + MN[mo - 1] + ' ' + y + '</span><button class="k-btn k-btn-sm" type="button" data-dmo="1" aria-label="Next month"' + (m >= t.slice(0, 7) ? ' disabled' : '') + '>›</button></div>';
    ['pos', 'online'].forEach(function (ch) {
      h += '<div class="nb-drow"><b>' + N.CH[ch].name + '</b><div class="nb-cells">';
      for (var i = 1; i <= n; i++) {
        var sd = m + '-' + String(i).padStart(2, '0'), s = state(ch, sd, d.R, d.H, d.open, d.first[ch]), r = d.R[ch + '|' + sd], hand = !r && d.H[ch + '|' + sd];
        var tip = N.CH[ch].name + ' ' + N.dd(sd) + ': ' + WORD[s] + (r ? ' (' + r.ok + '/' + r.mids + ' MIDs' + (r.by ? ', ' + r.by.split('@')[0] : '') + ')' : hand ? ' (ticked by hand)' : '');
        h += '<button type="button" class="nb-cell ' + s + (sd === t ? ' today' : '') + '" data-day="' + ch + '|' + sd + '" title="' + esc(tip) + '" aria-label="' + esc(tip) + '"' + (s === 'future' ? ' disabled' : '') + '><span>' + i + '</span><span aria-hidden="true">' + (s === 'done' || s === 'look' ? '✓' : '') + '</span></button>';
      }
      h += '</div></div>';
    });
    box.innerHTML = h + '<div class="k-sm k-faint">✓ reconciled, amber when a follow-up is still open, dashed when missing. Press a day to tick it by hand.</div></div>';
    box.querySelectorAll('[data-dmo]').forEach(function (b) { b.addEventListener('click', function () { var x = new Date(Date.UTC(y, mo - 1 + Number(b.getAttribute('data-dmo')), 1)); cur = x.toISOString().slice(0, 7); paint(); }); });
    box.querySelectorAll('[data-day]').forEach(function (b) { b.addEventListener('click', function () { press(b.getAttribute('data-day')); }); });
  }
  function press(k) {
    var p = k.split('|'), R = N.lsGet('nbe.runs', {}) || {};
    if (R[k]) { N.setCh(p[0]); N.state.open['h|' + k] = true; N.setTab('hist'); return; }      /* a real reconciliation: open it */
    var H = N.lsGet(TICKS, {}) || {}, off = !!H[k];
    if (off) delete H[k]; else H[k] = { at: Date.now(), by: (KFO.session() || {}).email || '' };
    if (!N.lsSet(TICKS, H)) return;
    KFO.log(off ? 'Day tick removed' : 'Day ticked by hand', N.CH[p[0]].name + ' ' + N.dd(p[1]));
    KFO.toast(N.CH[p[0]].name + ' ' + N.dd(p[1]) + (off ? ': tick removed' : ' ticked as reconciled. Press again to undo.'));
    paint();
  }
  window.NBDAYS = { paint: paint };
  paint();
})();
