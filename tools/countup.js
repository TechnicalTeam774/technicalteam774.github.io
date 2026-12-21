/* =====================================================================
   tools/countup.js — the portal's numbers count up when a page opens
   · The big numbers on the tiles (home KPIs, Backups and Flags stats,
     AxisPay today) run from 0 to their value in under a second, and the
     tiles slide in one after the other. A number that changes later runs
     from the old value to the new one; the same value redrawn stays still.
   · Look only: the real value is in the page from the first moment
     (copy, search and tests read it). The running number is drawn on top
     with CSS (::after), so nothing a tool reads ever changes.
   · Off when the phone or PC asks for less motion.
   · Times (14:05), dates and words are not counted; their tile only slides in.
   ===================================================================== */
(function () {
  'use strict';
  if (!window.MutationObserver || !document.documentElement) return;
  var calm = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (calm) return;

  var NUM = '.p-kpi .v, .k-stat .k-v, .p-today .amt';
  var TILE = '.p-kpi, .k-stat, .p-today, .p-q';
  var DUR = 900, STEP = 70;               // ms: one count, delay between tiles
  var last = {}, runs = {}, seen = {};    // by tile key: value shown, running count, tile already in

  /* "1,234.50 EGP" → { pre:'', n:1234.5, dec:2, comma:true, post:' EGP' }; times, dates, words → null */
  function parse(s) {
    if (!s || /[:\/]/.test(s)) return null;
    var m = /^([^\d\-]*)(-?\d[\d,]*(?:\.\d+)?)(\s*(?:[kKmM%]|KB|MB|GB|B)?\s*(?:EGP)?\s*)$/.exec(s.trim());
    if (!m) return null;
    var raw = m[2], n = Number(raw.replace(/,/g, ''));
    if (!isFinite(n)) return null;
    var d = raw.split('.')[1];
    return { pre: m[1], n: n, dec: d ? d.length : 0, comma: raw.indexOf(',') >= 0 || Math.abs(n) >= 1000, post: m[3] };
  }
  function show(p, v) {
    var t = Math.abs(v).toFixed(p.dec), parts = t.split('.');
    if (p.comma) parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return p.pre + (v < 0 ? '-' : '') + parts.join('.') + p.post;
  }
  var ease = function (x) { return 1 - Math.pow(1 - x, 3); };

  /* the first text inside the tile's number that holds digits */
  function numText(el) {
    var w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null), t;
    while ((t = w.nextNode())) if (/\d/.test(t.nodeValue)) return t;
    return null;
  }
  function keyOf(el, tile) {
    var box = el.closest('[id]'), lbl = tile && tile.querySelector('.lbl, .k-k, .k-eyebrow');
    var sib = tile && tile.parentNode ? Array.prototype.indexOf.call(tile.parentNode.children, tile) : 0;
    return (box ? box.id : '') + '|' + (lbl ? lbl.textContent.trim() : sib);
  }

  function count(el) {
    if (el.__cu) return; el.__cu = 1;
    var t = numText(el); if (!t) return;
    var p = parse(t.nodeValue); if (!p) return;
    var tile = el.closest(TILE), key = keyOf(el, tile), run = runs[key];
    var from = run && run.to === p.n ? null : (key in last ? last[key] : 0);
    last[key] = p.n;
    if (!run && from === p.n) return;                       // same value redrawn: stays still

    /* wrap the number (text stays the same) and draw the running value on top */
    var span = document.createElement('span');
    span.className = 'cu-n';
    t.parentNode.insertBefore(span, t); span.appendChild(t);

    if (run && run.to === p.n) { run.span = span; run.p = p; span.classList.add('cu-run'); span.setAttribute('data-cu', show(p, run.now)); return; }   // redrawn mid-count: carry on
    if (run) cancelAnimationFrame(run.raf);
    run = runs[key] = { from: from, to: p.n, now: from, span: span, p: p, t0: 0, delay: (tile && tile.__cuDelay) || 0 };
    span.classList.add('cu-run'); span.setAttribute('data-cu', show(p, from));
    var tick = function (now) {
      if (!run.t0) run.t0 = now + run.delay;
      var x = Math.max(0, Math.min(1, (now - run.t0) / DUR));
      run.now = run.from + (run.to - run.from) * ease(x);
      if (x < 1 && run.span.isConnected) { run.span.setAttribute('data-cu', show(run.p, run.now)); run.raf = requestAnimationFrame(tick); return; }
      run.span.classList.remove('cu-run'); run.span.removeAttribute('data-cu');
      if (runs[key] === run) delete runs[key];
    };
    run.raf = requestAnimationFrame(tick);
  }

  /* tiles slide in once per page view, one after the other */
  function enter(list) {
    var i = 0;
    list.forEach(function (tile) {
      var k = keyOf(tile, tile) + '#' + (tile.parentNode ? tile.parentNode.id : '');
      if (seen[k]) return; seen[k] = 1;
      tile.__cuDelay = i * STEP;
      tile.style.animationDelay = tile.__cuDelay + 'ms';
      tile.classList.add('cu-in');
      tile.addEventListener('animationend', function () { tile.classList.remove('cu-in'); tile.style.animationDelay = ''; }, { once: true });
      i++;
    });
  }

  function scan(root) {
    if (!root.querySelectorAll) return;
    var tiles = Array.prototype.slice.call(root.querySelectorAll(TILE));
    if (root.matches && root.matches(TILE)) tiles.unshift(root);
    if (tiles.length) enter(tiles);
    var nums = Array.prototype.slice.call(root.querySelectorAll(NUM));
    if (root.matches && root.matches(NUM)) nums.unshift(root);
    nums.forEach(count);
  }

  var mo = new MutationObserver(function (muts) {
    var roots = [];
    muts.forEach(function (m) {
      if (m.type === 'characterData') { var el = m.target.parentNode && m.target.parentNode.closest && m.target.parentNode.closest(NUM); if (el) { el.__cu = 0; roots.push(el); } return; }
      for (var i = 0; i < m.addedNodes.length; i++) if (m.addedNodes[i].nodeType === 1) roots.push(m.addedNodes[i]);
    });
    roots.forEach(scan);
  });
  function start() {
    mo.observe(document.body, { childList: true, subtree: true, characterData: true });
    scan(document.body);
  }
  /* opening another page (#backups, #flags, back to home) plays it again */
  window.addEventListener('hashchange', function () { seen = {}; last = {}; });
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
})();
