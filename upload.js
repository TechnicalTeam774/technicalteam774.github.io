/* =====================================================================
   upload.js: one way to add files in every tool
   UP.slot(el, options)  turns an element into a place for one kind of file
     options.title, .sub, .eyebrow   what goes here (string or function)
     options.input     the <input type="file"> (default: the one inside el)
     options.onFiles(files)          files chosen or dropped here
     options.onRemove(id)            the × of a file the tool painted
     options.listId    id for the list of files
     options.key       keeps the state when the tool draws el again
   slot.paint(items)   the files the tool holds: {id, name, size, file, rows, tag, err, note, fixed,
                       pick: {label, value, options: [[value, text]], onPick(value)}} a choice in place of the tag
   slot.read(file, readerOptions)    READER.read with a live line: rows, %, cancel
   slot.queue(files)   shows them as waiting; slot.drop(file) takes the line away
   UP.sorter({ button, slots, detect(file), when() })
     one Upload button for all slots, and drop anywhere on the page:
     detect() names the slot each file belongs to
   UP.lang = () => 'ar' | 'en'   when the page's own language is not on <html lang>
   UP.why(error)       what went wrong, in the page's language
   Look: upload.css. Reading: sheet-reader.js. Nothing leaves the browser.
   ===================================================================== */
(function () {
  'use strict';
  var root = document.documentElement, SVG = 'http://www.w3.org/2000/svg';
  var T = {
    en: { rows: 'rows', row: 'row', wait: 'Waiting', open: 'Opening', choose: 'Choose a file', chooseN: 'Choose files', more: 'Add another', swap: 'Replace it', remove: 'Remove', cancel: 'Stop reading', drop: 'Drop here',
      all: 'Upload files', allSub: 'Or drop them anywhere on the page. Each file goes to its own place.', sort: 'Checking which file is which…', read: 'read', failed: 'not read',
      unknown: 'could not tell where it goes. Add it from its own box.', e: {
        password: 'Protected by a password. Remove it in Excel, save, and add the file again.', damaged: 'Damaged, or it did not finish downloading. Download it again.',
        cut: 'The file ends in the middle of its rows. Download it again.', empty: 'The file is empty (0 KB). Download it again.',
        moved: 'It changed or is still open in Excel. Close it there and add it again.', memory: 'Not enough memory. Close other tabs, or add it as CSV.',
        format: 'Not a readable spreadsheet. Open it in Excel and save it as .xlsx.' } },
    ar: { rows: 'صف', row: 'صف', wait: 'في الانتظار', open: 'بيفتح', choose: 'اختار ملف', chooseN: 'اختار الملفات', more: 'ضيف كمان', swap: 'غيّر الملف', remove: 'شيل', cancel: 'وقّف القراءة', drop: 'سيبه هنا',
      all: 'ارفع الملفات', allSub: 'أو ارميهم في أي حتة في الصفحة، وكل ملف هيروح مكانه لوحده.', sort: 'بنشوف كل ملف مكانه فين…', read: 'اتقرا', failed: 'ماتقراش',
      unknown: 'مش واضح مكانه فين. ارفعه من الخانة بتاعته.', e: {
        password: 'الملف مقفول بباسورد. شيله من Excel واحفظ وارفعه تاني.', damaged: 'الملف تالف أو تنزيله ماكملش. نزّله تاني.',
        cut: 'الملف مقطوع في نص الصفوف. نزّله تاني.', empty: 'الملف فاضي (0 KB). نزّله تاني.',
        moved: 'الملف اتغيّر أو لسه مفتوح في Excel. اقفله وارفعه تاني.', memory: 'الذاكرة مش كفاية. اقفل تابات تانية أو ارفعه CSV.',
        format: 'ده مش شيت يتقري. افتحه في Excel واحفظه .xlsx.' } }
  };
  var fixed = document.currentScript && document.currentScript.getAttribute('data-lang');
  var t = function () { return T[fixed || (UP.lang ? UP.lang() : /^ar/i.test(root.lang) ? 'ar' : 'en')]; };
  var val = function (v) { return typeof v === 'function' ? v() : v; };
  var num = function (n) { return Number(n).toLocaleString('en-US'); };
  var size = function (b) { return b >= 1048576 ? (b / 1048576).toFixed(b >= 104857600 ? 0 : 1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB'; };
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function svg(tag, at, kids) { var n = document.createElementNS(SVG, tag); Object.keys(at).forEach(function (k) { n.setAttribute(k, at[k]); }); (kids || []).forEach(function (k) { n.appendChild(k); }); return n; }

  /* the sheet: 5 rows of 3 cells that fill as the file is read */
  var CELLS = 15;
  function glyph() {
    var kids = [svg('path', { 'class': 'up-paper', d: 'M7 1.5h20.5L38.5 12v30a4.5 4.5 0 0 1-4.5 4.5H7A4.5 4.5 0 0 1 2.5 42V6A4.5 4.5 0 0 1 7 1.5z' }), svg('path', { 'class': 'up-fold', d: 'M27.5 1.5V8a4 4 0 0 0 4 4h7' })];
    for (var i = 0; i < CELLS; i++) kids.push(svg('rect', { 'class': 'up-cell', x: 8 + (i % 3) * 8.7, y: 17 + Math.floor(i / 3) * 5.1, width: 7.4, height: 3.6, rx: 1 }));
    kids.push(svg('g', { 'class': 'up-tick' }, [svg('circle', { cx: 35, cy: 41, r: 8.5 }), svg('path', { d: 'M31.2 41.2l2.7 2.7 5-5.4' })]));
    return svg('svg', { 'class': 'up-g', viewBox: '0 0 46 52', 'aria-hidden': 'true' }, kids);
  }
  function fill(g, p) { var c = g.querySelectorAll('.up-cell'), n = p >= 1 ? CELLS : Math.floor(p * CELLS); for (var i = 0; i < c.length; i++) c[i].classList.toggle('on', i < n); }
  function arrow() { return svg('svg', { 'class': 'up-ic', viewBox: '0 0 24 24', 'aria-hidden': 'true' }, [svg('path', { d: 'M12 15.5V4M7.5 8.3 12 3.8l4.5 4.5M4.5 15v3.2A1.8 1.8 0 0 0 6.3 20h11.4a1.8 1.8 0 0 0 1.8-1.8V15' })]); }

  var live = el('div', 'up-sr'); live.setAttribute('role', 'status');
  function say(s) { if (!live.isConnected && document.body) document.body.appendChild(live); live.textContent = s; }
  function why(e) { var c = e && e.code; return (c && t().e[c]) || (e && e.message) || String(e); }

  var STATE = {}, READ = new WeakMap(), SLOTS = [], SORTERS = [];

  function slot(host, o) {
    var st = (o.key && STATE[o.key]) || { items: [], live: [] }; if (o.key) STATE[o.key] = st;
    var input = o.input || host.querySelector('input[type=file]');
    var inside = input && host.contains(input);
    host.textContent = ''; host.classList.add('up-slot');
    var g = glyph(), head = el('span', 'up-h'), eyebrow = el('span', 'up-e'), title = el('b', 'up-t'), sub = el('span', 'up-s'), cta = el('span', 'up-c'), list = el('ul', 'up-l'); if (o.listId) list.id = o.listId;
    [eyebrow, title, sub, cta].forEach(function (x) { head.appendChild(x); });
    host.appendChild(g); host.appendChild(head); host.appendChild(list);
    if (inside) { input.classList.add('up-in'); host.appendChild(input); }

    function line(x, busy) {
      var li = el('li', 'up-f' + (busy ? ' is-busy' : x.err ? ' is-bad' : '')), nm = el('span', 'up-n', x.name), m = el('span', 'up-m');
      nm.dir = 'ltr'; nm.title = x.name;
      if (x.pick && !busy) {
        var sel = el('select', 'up-k'); sel.setAttribute('aria-label', x.pick.label);
        x.pick.options.forEach(function (p) { var q = el('option', '', p[1]); q.value = p[0]; q.selected = p[0] === x.pick.value; sel.appendChild(q); });
        sel.addEventListener('change', function () { x.pick.onPick(sel.value); });
        li.appendChild(sel);
      } else if (x.tag) li.appendChild(el('span', 'up-k', x.tag));
      li.appendChild(nm); li.appendChild(m);
      if (!x.fixed) {
        var b = el('button', 'up-x'); b.type = 'button'; b.disabled = !!o.lock;
        b.setAttribute('aria-label', (busy && x.job ? t().cancel : t().remove) + ' ' + x.name); if (x.id != null) b.setAttribute('data-rm', x.id);
        b.appendChild(svg('svg', { viewBox: '0 0 16 16', 'aria-hidden': 'true' }, [svg('path', { d: 'M4 4l8 8M12 4l-8 8' })]));
        b.addEventListener('click', function (e) {
          e.preventDefault(); e.stopPropagation();
          if (busy) { if (x.job) x.job.cancel(); else { x.gone = true; out(x); } }
          else if (x.own) out(x); else if (o.onRemove) o.onRemove(x.id);
        });
        li.appendChild(b);
      }
      if (busy) { x.li = li; x.m = m; tick(x); }
      else if (x.err) m.textContent = x.err;
      else {
        var r = READ.get(x.file || x) || {}, rows = x.rows != null ? x.rows : r.rows, bits = [];
        if (rows != null) bits.push(num(rows) + ' ' + (rows === 1 ? t().row : t().rows));
        if (x.size) bits.push(size(x.size)); if (r.ms >= 1000) bits.push((r.ms / 1000).toFixed(1) + ' s');
        if (x.note) bits.push(x.note);
        bits.forEach(function (s, i) { if (i) m.appendChild(document.createTextNode(' · ')); var d = el('bdi', '', s); if (/^[\d.,]+ [A-Za-z]+$/.test(s)) d.dir = 'ltr'; m.appendChild(d); });
      }
      return li;
    }
    function tick(x) {
      if (!x.m) return;
      x.m.textContent = !x.job ? t().wait : x.rows ? num(x.rows) + ' ' + t().rows + ' · ' + Math.floor(x.pct * 100) + '%' : t().open + ' · ' + Math.floor((x.pct || 0) * 100) + '%';
      x.li.style.setProperty('--up-p', (x.pct || 0).toFixed(3));
    }
    function grid() {
      var b = st.live.filter(function (x) { return !x.err; }), good = st.items.filter(function (x) { return !x.err; }).length;
      var p = b.length ? b.reduce(function (n, x) { return n + (x.pct || 0) * (x.size || 1); }, 0) / b.reduce(function (n, x) { return n + (x.size || 1); }, 0) : good ? 1 : 0;
      fill(g, p);
      host.classList.toggle('is-busy', !!b.length); host.classList.toggle('is-ready', !b.length && good > 0);
      host.classList.toggle('is-bad', !b.length && !good && (st.items.length > 0 || st.live.length > 0));
    }
    function draw() {
      eyebrow.textContent = val(o.eyebrow) || ''; title.textContent = val(o.title) || ''; sub.textContent = val(o.sub) || '';
      var multi = input && input.multiple, any = st.items.some(function (x) { return !x.err; });
      cta.textContent = val(o.cta) || (any ? (multi ? t().more : t().swap) : multi ? t().chooseN : t().choose);
      list.textContent = '';
      st.items.forEach(function (x) { list.appendChild(line(x, false)); });
      st.live.forEach(function (x) { list.appendChild(line(x, !x.err)); });
      grid();
    }
    function out(x) { st.live = st.live.filter(function (y) { return y !== x; }); st.draw(); }
    st.draw = draw; st.grid = grid;
    var find = function (f) { return st.live.filter(function (x) { return x.file === f; })[0]; };
    var take = function (files) { files = [].slice.call(files || []); if (files.length && !o.lock) { st.live = st.live.filter(function (x) { return !x.err; }); o.onFiles(files); } };
    if (input && o.onFiles) input.addEventListener('change', function () { var l = [].slice.call(input.files || []); input.value = ''; take(l); });
    if (!inside && input) {
      if (!host.hasAttribute('tabindex')) host.tabIndex = 0; host.setAttribute('role', 'button');
      host.addEventListener('click', function (e) { if (!e.target.closest('.up-f')) input.click(); });
      host.addEventListener('keydown', function (e) { if (e.target === host && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); input.click(); } });
    } else list.addEventListener('click', function (e) { e.preventDefault(); });

    var api = {
      el: host, take: take, draw: draw, options: o,
      paint: function (items) { st.items = items || []; st.live = st.live.filter(function (x) { return !x.done; }); st.draw(); },
      queue: function (files) { [].forEach.call(files, function (f) { if (!find(f)) st.live.push({ file: f, name: f.name, size: f.size, pct: 0 }); }); st.draw(); },
      drop: function (f) { var x = find(f); if (x) out(x); },
      waiting: function (f) { return !!find(f); },
      /** opts.from: the copy to read when f itself may change on disk
          opts.keep: a failed file stays on the slot as a red line (for tools that do not hold failed files) */
      read: function (f, opts) {
        opts = opts || {}; api.queue([f]); var x = find(f), user = opts.onProgress;
        var p = {}; for (var k in opts) p[k] = opts[k];
        p.onProgress = function (q) { if (q.pct != null) x.pct = q.pct; x.rows = q.rows; tick(x); st.grid(); if (user) user(q); };
        x.job = READER.read(p.from || f, p); st.draw();
        return x.job.then(function (r) {
          var n = r.rows != null ? r.rows : r.sheets.reduce(function (a, s) { return a + s.rows.length; }, 0);
          READ.set(f, { rows: n, ms: r.ms }); x.pct = 1; x.rows = n; x.done = true; tick(x); st.grid(); say(f.name + ' · ' + num(n) + ' ' + t().rows + ' ' + t().read);
          return r;
        }, function (e) {
          if (e.code === 'cancelled' || !opts.keep) out(x); else { x.err = why(e); x.own = true; x.done = false; st.draw(); }
          if (e.code !== 'cancelled') say(f.name + ' ' + t().failed + ': ' + why(e));
          throw e;
        });
      }
    };
    SLOTS = SLOTS.filter(function (s) { return s.el.isConnected && s.el !== host; }); SLOTS.push(api);
    draw(); return api;
  }

  /* ------------------------- one button for all ------------------------- */
  function sorter(o) {
    var b = o.button, lab, s1, s2;
    if (b) {
      b.classList.add('up-all'); if (b.tagName === 'BUTTON') b.type = 'button';
      var keep = b.querySelector('input'); b.textContent = '';
      lab = el('span', 'up-al'); s1 = el('b'); s2 = el('span'); lab.appendChild(s1); lab.appendChild(s2);
      b.appendChild(arrow()); b.appendChild(lab); if (keep) b.appendChild(keep);
    }
    var inp = o.input || el('input'); inp.type = 'file'; inp.multiple = true; inp.accept = o.accept || '.xlsx,.xls,.csv'; inp.hidden = true;
    if (!inp.isConnected && b) b.parentNode.insertBefore(inp, b.nextSibling);
    var me = { button: b, when: o.when || function () { return !b || b.offsetParent !== null; }, draw: function () { if (b) { s1.textContent = val(o.label) || t().all; s2.textContent = val(o.sub) || t().allSub; } } };
    me.take = async function (files) {
      files = [].slice.call(files || []); if (!files.length) return;
      var to = {}, order = []; if (b) { b.classList.add('is-busy'); s2.textContent = t().sort; }
      try {
        for (var i = 0; i < files.length; i++) {
          var k = null, e1 = null;
          try { k = await o.detect(files[i], files); } catch (e) { e1 = e; }
          if (k == null || !o.slots[k]) { if (window.KFO && KFO.toast) KFO.toast(files[i].name + ': ' + (e1 ? why(e1) : t().unknown), 'warn'); continue; }
          if (!to[k]) { to[k] = []; order.push(k); } to[k].push(files[i]);
        }
      } finally { if (b) b.classList.remove('is-busy'); me.draw(); }
      for (var j = 0; j < order.length; j++) { var s = o.slots[order[j]]; await (s.take ? s.take(to[order[j]]) : s(to[order[j]])); }
    };
    if (b) b.addEventListener('click', function (e) { if (e.target !== inp) { e.preventDefault(); inp.click(); } });
    inp.addEventListener('change', function () { var l = [].slice.call(inp.files || []); inp.value = ''; me.take(l); });
    me.draw(); SORTERS.push(me); return me;
  }

  /* ------------------------ drop anywhere ------------------------ */
  var depth = 0, hot = null;
  var files = function (e) { return e.dataTransfer && [].indexOf.call(e.dataTransfer.types || [], 'Files') >= 0; };
  var shown = function (s) { return s.el.isConnected && s.el.offsetParent !== null && !s.options.lock; };
  function over(n) { if (hot === n) return; if (hot) hot.classList.remove('is-over'); hot = n; if (n) n.classList.add('is-over'); }
  function end() { depth = 0; over(null); root.classList.remove('up-drag'); }
  window.addEventListener('dragenter', function (e) { if (files(e)) { depth++; if (SLOTS.some(shown)) root.classList.add('up-drag'); } });
  window.addEventListener('dragleave', function (e) { if (files(e) && --depth <= 0) end(); });
  window.addEventListener('dragover', function (e) { if (!files(e)) return; e.preventDefault(); var h = e.target.closest && e.target.closest('.up-slot'); over(h); });
  window.addEventListener('drop', function (e) {
    if (!files(e)) return; var done = e.defaultPrevented; e.preventDefault();   /* a file dropped beside a box must not open in the tab */
    var h = e.target.closest && e.target.closest('.up-slot'), l = [].slice.call(e.dataTransfer.files || []); end();
    if (done || !l.length) return;
    var s = SLOTS.filter(function (x) { return x.el === h; })[0];
    if (s) { if (s.options.onDrop) s.options.onDrop(e, l); else s.take(l); return; }
    var all = SORTERS.filter(function (x) { return x.when(); })[0]; if (all) { all.take(l); return; }
    var vis = SLOTS.filter(shown); if (vis.length === 1) { if (vis[0].options.onDrop) vis[0].options.onDrop(e, l); else vis[0].take(l); }
  });
  function draw() { SLOTS.forEach(function (s) { if (s.el.isConnected) s.draw(); }); SORTERS.forEach(function (s) { s.draw(); }); }
  new MutationObserver(draw).observe(root, { attributes: true, attributeFilter: ['lang'] });

  var UP = window.UP = { slot: slot, sorter: sorter, why: why, draw: draw, glyph: glyph, size: size, t: t };
})();
