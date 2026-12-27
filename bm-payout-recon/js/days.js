/* BM Payout Recon · the days (Jimy, 2026-12-27)
   One cell per transaction date of the month: pick the days that are reconciled
   together, and see which days are done and which are not.
   - Thursday, Friday and Saturday always go together: pressing one picks all three.
   - A holiday: press the other days too (6 Jan, then 7-8-9 Jan).
   - A day is done once its REC is downloaded (bmpr.runs), or ticked by hand when
     it was done outside the tool (bmpr.dayticks).
   The portal's home page counts the same missing days (tools/home.js). */
(function () {
'use strict';
var box = document.getElementById('days'), RUNS = 'bmpr.runs', TICKS = 'bmpr.dayticks';
var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
var MN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'], WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
var add = BPR.addDays, text = BPR.daysText;
var today = function () { return KFO.cairo().slice(0, 10); };
var wd = function (d) { return new Date(d + 'T12:00:00Z').getUTCDay(); };
var name = function (d) { return WD[wd(d)] + ' ' + text([d]); };
var get = function (k) { try { return JSON.parse(localStorage.getItem(k)) || {}; } catch (e) { return {}; } };
var set = function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { KFO.toast('This browser is full: the days were not saved.'); return false; } };
var me = function () { return (KFO.session() || {}).email || ''; };
var picked = [], byHand = false, month = '', fresh = {}, changed = function () {};

/** the days that go with this one: Thursday to Saturday, or the day alone */
function unit(d) { var w = wd(d); if (w < 4) return [d]; var th = add(d, 4 - w); return [th, add(th, 1), add(th, 2)]; }

/** every day not done since the first one on record, in groups that are worked together.
    A weekend counts once its Saturday is over. */
function pending() {
  var R = get(RUNS), H = get(TICKS), first = Object.keys(R).concat(Object.keys(H)).sort()[0], t = today(), out = [];
  if (!first) return null;
  for (var d = add(first, 1); d < t;) {
    var u = unit(d), end = u[u.length - 1], from = d;
    if (end < t) { var m = u.filter(function (x) { return x >= from && !R[x] && !H[x]; }); if (m.length) out.push(m); }
    d = add(end, 1);
  }
  return out;
}
var isOn = function (u) { return u.every(function (d) { return picked.indexOf(d) >= 0; }); };
function toggle(u) {
  var off = isOn(u);
  picked = picked.filter(function (d) { return u.indexOf(d) < 0; }).concat(off ? [] : u).sort();
  byHand = picked.length > 0; paint(); changed();
}

function cell(d, R, H, first) {
  var t = today(), r = R[d], h = H[d], u = unit(d), done = r || h;
  var s = done ? 'done' : d >= t ? 'wait' : first && d > first && u[u.length - 1] < t ? 'miss' : '';
  var tip = name(d) + ': ' + (r ? 'reconciled' + (r.by ? ' by ' + r.by.split('@')[0] : '') : h ? 'ticked by hand' : s === 'miss' ? 'not reconciled' : d > t ? 'not yet' : d === t ? 'today' : 'no record');
  return '<button type="button" class="bp-cell ' + s + '" data-day="' + d + '" aria-pressed="' + (picked.indexOf(d) >= 0) + '" title="' + esc(tip) + '" aria-label="' + esc(tip) + '"' + (d > t ? ' disabled' : '') + '><small>' + WD[wd(d)] + '</small><span>' + (+d.slice(8)) + '</span><span class="mk" aria-hidden="true">' + (done ? '✓' : '') + '</span></button>';
}

function paint() {
  var R = get(RUNS), H = get(TICKS), t = today(), m = month || (picked[picked.length - 1] || t).slice(0, 7), first = Object.keys(R).concat(Object.keys(H)).sort()[0];
  var y = +m.slice(0, 4), mo = +m.slice(5), h = '', p = pending();
  h += '<div class="k-card-h"><h2>Days</h2><span class="k-spacer"></span><button class="k-btn k-btn-sm" type="button" data-mo="-1" aria-label="Previous month">‹</button><span class="k-sm" id="daysMonth">' + MN[mo - 1] + ' ' + y + '</span><button class="k-btn k-btn-sm" type="button" data-mo="1" aria-label="Next month"' + (m >= t.slice(0, 7) ? ' disabled' : '') + '>›</button></div><div class="k-card-b">';
  h += '<div class="bp-line" id="pending"><b class="k-sm">Not reconciled yet</b>' + (!p ? '<span class="k-sm k-faint">Nothing on record. Press the last day you finished, then Tick as done: the days after it are counted from there.</span>'
    : !p.length ? '<span class="k-badge k-badge-ok">All done</span>'
    : p.slice(0, 10).map(function (g) { return '<button class="k-btn k-btn-sm" type="button" data-group="' + g.join(',') + '" aria-pressed="' + isOn(g) + '">' + esc(text(g)) + '</button>'; }).join('') + (p.length > 10 ? '<span class="k-sm">and ' + (p.length - 10) + ' more</span>' : '')) + '</div>';
  h += '<div class="bp-cells">';
  /* the month, with a weekend that crosses its edge shown whole */
  for (var d = unit(m + '-01')[0], end = m + '-' + new Date(Date.UTC(y, mo, 0)).getUTCDate(); d <= end;) {
    var u = unit(d), c = u.map(function (x) { return cell(x, R, H, first); }).join('');
    h += u.length > 1 ? '<span class="bp-wk">' + c + '</span>' : c;
    d = add(u[u.length - 1], 1);
  }
  h += '</div><div class="bp-line"><b class="k-sm">This recon</b><span id="picked">' + (picked.length ? esc(text(picked)) : '<span class="k-sm k-faint">No day picked</span>') + '</span>';
  if (picked.length) {
    var rest = picked.filter(function (d) { return !R[d]; }), allTicked = rest.every(function (d) { return H[d]; }), over = picked.every(function (d) { return d < t; });
    h += '<span class="k-spacer"></span>' + (rest.length && over ? '<button class="k-btn k-btn-sm" type="button" id="tick">' + (allTicked ? 'Remove the tick' : 'Tick as done') + '</button>' : '') + '<button class="k-btn k-btn-sm" type="button" id="clear">Clear</button>';
  }
  h += '</div>' + notes(R, H) + '<div class="k-sm k-faint">Thursday, Friday and Saturday go together. For a holiday, press the other days too. A day gets its ✓ when its REC is downloaded.</div></div>';
  box.innerHTML = h;
  box.querySelectorAll('[data-mo]').forEach(function (b) { b.addEventListener('click', function () { month = new Date(Date.UTC(y, mo - 1 + Number(b.getAttribute('data-mo')), 1)).toISOString().slice(0, 7); paint(); }); });
  box.querySelectorAll('[data-day]').forEach(function (b) { b.addEventListener('click', function () { month = m; toggle(unit(b.getAttribute('data-day')).filter(function (x) { return x <= t; })); }); });
  box.querySelectorAll('[data-group]').forEach(function (b) { b.addEventListener('click', function () { var g = b.getAttribute('data-group').split(','); month = g[g.length - 1].slice(0, 7); toggle(g); }); });
  var k = document.getElementById('tick'), c2 = document.getElementById('clear');
  if (k) k.addEventListener('click', tick);
  if (c2) c2.addEventListener('click', function () { picked = []; byHand = false; paint(); changed(); });
}
function notes(R, H) {
  var out = '', was = picked.filter(function (d) { return (R[d] || H[d]) && !fresh[d]; }), gap = [];
  if (was.length) out += '<div class="k-note warn" id="already">Already reconciled before: ' + esc(was.map(function (d) {
    var r = R[d] || H[d]; return text([d]) + ' (' + (R[d] ? 'REC downloaded' : 'ticked by hand') + (r.at ? ' ' + KFO.cairo(r.at) : '') + (r.by ? ', ' + r.by.split('@')[0] : '') + ')'; }).join(' · ')) + '.</div>';
  for (var d = picked[0]; d && d < picked[picked.length - 1]; d = add(d, 1)) if (picked.indexOf(d) < 0 && !R[d] && !H[d]) gap.push(d);
  if (gap.length) out += '<div class="k-note warn" id="gap">' + esc(text(gap)) + (gap.length > 1 ? ' are' : ' is') + ' between the picked days and not picked.</div>';
  return out;
}
function tick() {
  var R = get(RUNS), H = get(TICKS), rest = picked.filter(function (d) { return !R[d]; }), off = rest.every(function (d) { return H[d]; }), t = text(rest);
  rest.forEach(function (d) { if (off) delete H[d]; else if (!H[d]) H[d] = { at: Date.now(), by: me() }; });
  if (!set(TICKS, H)) return;
  KFO.log(off ? 'Day tick removed' : 'Day ticked by hand', 'BM Payout ' + t);
  KFO.toast(t + (off ? ': tick removed' : ' ticked as done'));
  picked = []; byHand = false; paint(); changed();
}

window.BPDAYS = {
  days: function () { return picked.slice(); },
  name: name, unit: unit, pending: pending,
  mount: function (fn) { changed = fn; paint(); },
  /** the days of the transfers file, unless the person already picked */
  suggest: function (days) {
    fresh = {};
    if (!byHand && days.length) {
      picked = []; days.forEach(function (d) { unit(d).forEach(function (x) { if (picked.indexOf(x) < 0 && (x <= today() || days.indexOf(x) >= 0)) picked.push(x); }); });
      picked.sort(); month = '';
    }
    paint();
  },
  /** the REC of these days was downloaded */
  done: function (res) {
    var R = get(RUNS), at = Date.now();
    res.byDay.forEach(function (x) { fresh[x.day] = 1; R[x.day] = { at: at, by: me(), with: text(res.days), credits: x.total / 100, rtn: x.rtn / 100, credited: x.credited / 100, leftOut: x.out / 100 }; });
    set(RUNS, R); byHand = false; paint();
  }
};
})();
