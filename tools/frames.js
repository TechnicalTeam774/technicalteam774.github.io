/* Tool frames that stay open.
   The portal used to have one frame: opening another tool loaded it in the
   same frame, so the tool you left was closed and lost its work (an Instant
   upload, a flags file). Now each opened tool keeps its own frame, hidden
   while you are elsewhere, so coming back shows it exactly as you left it.
   Nothing is saved anywhere: the work lives only in this open page.
   At most MAX tools stay open; the one used longest ago is closed first. */
(function (root) {
  'use strict';
  var MAX = 6, list = [], onLoad = function () {};   // list: [{id, el, used}]
  function box() { return document.getElementById('vTool'); }
  function find(id) { for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i]; return null; }
  function drop(f) {
    list.splice(list.indexOf(f), 1);
    try { f.el.src = 'about:blank'; } catch (e) {}
    if (f.el.id === 'frame') { f.el.hidden = true; f.el.removeAttribute('data-tool'); } else f.el.remove();
  }
  function make(id) {
    var first = document.getElementById('frame'), el;
    if (first && !first.getAttribute('data-tool')) el = first;        // reuse the page's own frame first
    else {
      el = document.createElement('iframe'); el.className = 'p-frame';
      el.title = 'Tool'; box().appendChild(el);
    }
    el.setAttribute('data-tool', id);
    el.addEventListener('load', function () { if (!el.hidden) onLoad(id); });
    return el;
  }
  /** shows the tool's frame; returns true when the tool had to be loaded (new or reloaded). */
  function show(id, url) {
    var f = find(id), fresh = false;
    if (!f) {
      while (list.length >= MAX) {
        var old = list.slice().sort(function (a, b) { return a.used - b.used; })[0];
        drop(old);
      }
      f = { id: id, el: make(id), used: 0 }; list.push(f);
    }
    list.forEach(function (x) { x.el.hidden = x !== f; });
    f.used = Date.now();
    if (f.el.src !== url) { f.el.src = url; fresh = true; }
    return fresh;
  }
  function clear() { list.slice().forEach(drop); }
  function reloadAll() { list.forEach(function (f) { try { f.el.contentWindow.location.reload(); } catch (e) {} }); }
  function open() { return list.map(function (f) { return f.id; }); }
  root.PFrames = { show: show, clear: clear, reloadAll: reloadAll, open: open, loaded: function (fn) { onLoad = fn; }, MAX: MAX };
})(window);
