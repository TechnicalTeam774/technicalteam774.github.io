/* =====================================================================
   sheet-reader.js: reads .xlsx / .xls / .csv of any size without freezing
   the page. One file, two lives:
     on a page    window.READER.read(file, opts) → promise (with .cancel())
     as a worker  the same script, off the page's thread
   An .xlsx is never unpacked in one piece: its sheet is inflated, decoded
   and cut into rows as it streams, so a sheet too big for one JavaScript
   string (about 512 MB, some 850,000 rows) still reads in full.

   opts.as says which values the tool gets, the same ones its old reader gave:
     'sheet'  sheet.js: empty = null, dates = Date at local midnight
     'text'   like 'sheet', and a .csv stays text exactly as written
              (windows-1256 when it is not UTF-8); also gives .sig
     'aoa'    SheetJS with cellDates; use READER.aoa() or READER.objects()
     'aoan'   SheetJS without cellDates (dates stay numbers)
     'wallet' Wallet Reconciliation: dates = {y,m,d}, gaps = null
     'grid'   ReconDesk: dates stay numbers, empty = '', rows equally long
   opts.first  only the first sheet          opts.names  only these sheets
   opts.max    stop after this many rows     opts.onProgress({pct, rows})
   opts.onRows(rows, sheet)  take rows as they arrive instead of keeping them
   opts.trim   trim .csv cells ('text')
   Errors carry .code: password, damaged, cut, empty, moved, memory, format.
   Nothing leaves the browser.
   ===================================================================== */
(function (root) {
  'use strict';
  var IN_WORKER = typeof document === 'undefined';
  var HOME = IN_WORKER ? root.location.href : (document.currentScript && document.currentScript.src) || '/sheet-reader.js';
  var at = function (p) { return new URL(p, HOME).href; };
  var SLICE = 1 << 20, CUT = 1 << 21, ROWS = 4000, CELLS = 90000;
  var err = function (code, msg) { var e = new Error(msg); e.code = code; return e; };
  var MSG = {
    password: 'The file is password protected. Remove the password in Excel and save it again.',
    damaged: 'The file is damaged or did not finish downloading. Download it again.',
    cut: 'The file ends in the middle of its rows. Download it again.',
    empty: 'The file is empty (0 KB). Download it again.',
    moved: 'The file changed, moved or is still open in Excel. Close it there and add it again.',
    memory: 'The browser ran out of memory. Close other tabs, or add the file as CSV.',
    format: 'This is not a readable spreadsheet. Open it in Excel and save it as .xlsx.'
  };
  function named(e) {
    if (e && e.code && MSG[e.code]) return e;
    var n = (e && e.name) || '', m = String((e && e.message) || e || '');
    var c = n === 'NotReadableError' || n === 'NotFoundError' || /could not be read|not be found/i.test(m) ? 'moved'
      : n === 'RangeError' || /allocation|out of memory|invalid (string|array) length/i.test(m) ? 'memory'
      : /password|encrypt/i.test(m) ? 'password'
      : /not a zip|compressed|inflate|incorrect header|trailing|truncated/i.test(m) ? 'damaged' : '';
    return c ? err(c, MSG[c]) : e instanceof Error ? e : new Error(m);
  }

  /* ============================ rows → page ============================ */
  /* A batch crosses to the page as flat arrays; a repeated text ("EGP") crosses once. */
  var HOLE = 0, NUL = 1, NUM = 2, STR = 3, YES = 4, NO = 5, DATE = 6;
  function Sink(send) {
    var seen = new Map(), next = 0, lens = [], kind = [], val = [], fresh = [], total = 0;
    function text(s) {
      var id = seen.get(s);
      if (id === undefined) { if (seen.size > 1500000) seen.clear(); id = next++; seen.set(s, id); fresh.push(s); }
      return id;
    }
    return {
      total: function () { return total; },
      row: function (r) {
        var n = r.length; lens.push(n); total++;
        for (var i = 0; i < n; i++) {
          var v = r[i];
          if (v === undefined) { kind.push(HOLE); val.push(0); }
          else if (v === null) { kind.push(NUL); val.push(0); }
          else if (typeof v === 'string') { kind.push(STR); val.push(text(v)); }
          else if (typeof v === 'number') { kind.push(NUM); val.push(v); }
          else if (v === true) { kind.push(YES); val.push(0); }
          else if (v === false) { kind.push(NO); val.push(0); }
          else { kind.push(DATE); val.push(v.getTime()); }
        }
        return lens.length >= ROWS || kind.length >= CELLS;
      },
      flush: function () {
        if (!lens.length) return null;
        var b = { lens: Int32Array.from(lens), kind: Uint8Array.from(kind), val: Float64Array.from(val), fresh: fresh };
        lens = []; kind = []; val = []; fresh = [];
        return send(b);
      }
    };
  }
  function unpack(b, words) {
    for (var f = 0; f < b.fresh.length; f++) words.push(b.fresh[f]);
    var out = new Array(b.lens.length), p = 0;
    for (var r = 0; r < b.lens.length; r++) {
      var n = b.lens[r], row = [];
      for (var i = 0; i < n; i++, p++) {
        switch (b.kind[p]) {
          case STR: row[i] = words[b.val[p]]; break;
          case NUM: row[i] = b.val[p]; break;
          case NUL: row[i] = null; break;
          case YES: row[i] = true; break;
          case NO: row[i] = false; break;
          case DATE: row[i] = new Date(b.val[p]); break;
        }
      }
      if (row.length < n) row.length = n;
      out[r] = row;
    }
    return out;
  }

  /* ============================ .xlsx in pieces ============================ */
  async function bytes(file, from, to) { return new Uint8Array(await file.slice(from, to).arrayBuffer()); }
  async function directory(file) {
    var size = file.size, tail = await bytes(file, Math.max(0, size - 66000), size), dv = new DataView(tail.buffer), p = tail.length - 22;
    while (p >= 0 && dv.getUint32(p, true) !== 0x06054B50) p--;
    if (p < 0) throw err('damaged', MSG.damaged);
    var n = dv.getUint16(p + 10, true), len = dv.getUint32(p + 12, true), off = dv.getUint32(p + 16, true);
    if ((off === 0xFFFFFFFF || n === 0xFFFF || len === 0xFFFFFFFF) && p >= 20 && dv.getUint32(p - 20, true) === 0x07064B50) {       /* zip64 */
      var e = new DataView((await bytes(file, Number(dv.getBigUint64(p - 12, true)), Number(dv.getBigUint64(p - 12, true)) + 56)).buffer);
      n = Number(e.getBigUint64(32, true)); len = Number(e.getBigUint64(40, true)); off = Number(e.getBigUint64(48, true));
    }
    var u = await bytes(file, off, off + len), d = new DataView(u.buffer), out = {}, q = 0, dec = new TextDecoder();
    for (var i = 0; i < n; i++) {
      if (q + 46 > u.length || d.getUint32(q, true) !== 0x02014B50) throw err('damaged', MSG.damaged);
      var nl = d.getUint16(q + 28, true), el = d.getUint16(q + 30, true), cl = d.getUint16(q + 32, true);
      var x = { method: d.getUint16(q + 10, true), csize: d.getUint32(q + 20, true), size: d.getUint32(q + 24, true), at: d.getUint32(q + 42, true) };
      for (var z = q + 46 + nl, ze = z + el; z + 4 <= ze; z += 4 + d.getUint16(z + 2, true)) {
        if (d.getUint16(z, true) !== 1) continue;
        var k = z + 4;
        if (x.size === 0xFFFFFFFF) { x.size = Number(d.getBigUint64(k, true)); k += 8; }
        if (x.csize === 0xFFFFFFFF) { x.csize = Number(d.getBigUint64(k, true)); k += 8; }
        if (x.at === 0xFFFFFFFF) x.at = Number(d.getBigUint64(k, true));
      }
      out[dec.decode(u.subarray(q + 46, q + 46 + nl)).replace(/^\//, '').replace(/\\/g, '/')] = x;
      q += 46 + nl + el + cl;
    }
    return out;
  }
  /** one part of the zip as text, piece by piece; take() returning false stops the read */
  async function partText(file, e, take, tick) {
    var h = new DataView((await bytes(file, e.at, e.at + 30)).buffer);
    if (h.byteLength < 30 || h.getUint32(0, true) !== 0x04034B50) throw err('damaged', MSG.damaged);
    var from = e.at + 30 + h.getUint16(26, true) + h.getUint16(28, true), to = from + e.csize, pos = from, got = 0;
    if (to > file.size) throw err('cut', MSG.cut);
    var src = new ReadableStream({
      pull: async function (c) {
        if (pos >= to) { c.close(); return; }
        var end = Math.min(to, pos + SLICE), u = await bytes(file, pos, end);
        if (tick) tick(end - pos); pos = end; c.enqueue(u);
      }
    }, { highWaterMark: 1 });
    var rd = (e.method === 0 ? src : src.pipeThrough(new DecompressionStream('deflate-raw'))).getReader(), dec = new TextDecoder(), buf = [], n = 0;
    for (;;) {
      var r = await rd.read();
      if (r.done) break;
      got += r.value.length; n += r.value.length; buf.push(dec.decode(r.value, { stream: true }));
      if (n >= CUT) { var t = buf.join(''); buf = []; n = 0; if ((await take(t, false)) === false) { rd.cancel().catch(function () {}); return; } }
    }
    if (got !== e.size) throw err('cut', MSG.cut);
    buf.push(dec.decode()); await take(buf.join(''), true);
  }
  async function whole(file, e) { var s = []; if (!e) return ''; await partText(file, e, function (t) { s.push(t); }); return s.join(''); }

  var ENT = { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' };
  function plain(s) {
    return s.indexOf('&') < 0 ? s : s.replace(/&(?:(lt|gt|quot|apos|amp)|#(\d+)|#[xX]([0-9a-fA-F]+));/g, function (_, n, d, h) { return n ? ENT[n] : String.fromCodePoint(d ? +d : parseInt(h, 16)); });
  }
  function attr(tag, k) { var m = new RegExp('(?:^|[\\s<])' + k + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\')').exec(tag); return m ? (m[1] === undefined ? m[2] : m[1]) : null; }
  /** the text of <t> tags, without the phonetic guide */
  function texts(x) {
    if (x.indexOf('rPh') >= 0) x = x.replace(/<(?:\w+:)?rPh\b[\s\S]*?<\/(?:\w+:)?rPh>/g, '');
    var out = '', re = /<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g, m;
    while ((m = re.exec(x))) out += m[1];
    return plain(out);
  }
  var hex = function (s) { return s.indexOf('_x') < 0 ? s : s.replace(/_x([\da-fA-F]{4})_/g, function (_, h) { return String.fromCharCode(parseInt(h, 16)); }); };

  var BUILTIN = { 14: 1, 15: 1, 16: 1, 17: 1, 18: 1, 19: 1, 20: 1, 21: 1, 22: 1, 45: 1, 46: 1, 47: 1 };
  function styles(xml, as) {
    var custom = {}, out = { date: [], fmt: [] }, m, re = /<(?:\w+:)?numFmt\s[^>]*>/g;
    while ((m = re.exec(xml))) custom[+attr(m[0], 'numFmtId')] = plain(attr(m[0], 'formatCode') || '');
    var sjs = as === 'aoa' || as === 'aoan', table = sjs ? XLSX.SSF.get_table() : null;
    var isDate = function (id) {
      var c = custom[id];
      if (sjs) { c = c === undefined ? table[id] : c; return !!c && XLSX.SSF.is_date(c); }
      if (as === 'wallet' && c !== undefined) { c = c.replace(/\[[^\]]*\]/g, '').replace(/"[^"]*"/g, ''); return /d|y|m{3,}|h/i.test(c); }
      return !!BUILTIN[id] || (c !== undefined && /[dy]/i.test(c) && !/\[/.test(c));
    };
    var b = /<(?:\w+:)?cellXfs\b[^>]*>([\s\S]*?)<\/(?:\w+:)?cellXfs>/.exec(xml), xf = /<(?:\w+:)?xf\b[^>]*>/g;
    while (b && (m = xf.exec(b[1]))) { var id = +(attr(m[0], 'numFmtId') || 0); out.date.push(isDate(id)); out.fmt.push(sjs ? (custom[id] === undefined ? table[id] : custom[id]) : ''); }
    return out;
  }
  function midnight(v) { var d = new Date(Math.round((v - 25569) * 86400000)); return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()); }
  /* the same arithmetic as SheetJS 0.18.5, so a date lands on the same millisecond */
  var B0 = new Date(1899, 11, 30, 0, 0, 0), NOW = new Date(), Z0 = NOW.getTimezoneOffset(), T0 = B0.getTime() + (Z0 - B0.getTimezoneOffset()) * 60000;
  function sheetjsDate(v) { var d = new Date(); d.setTime(v * 24 * 60 * 60 * 1000 + T0); if (d.getTimezoneOffset() !== Z0) d.setTime(d.getTime() + (d.getTimezoneOffset() - Z0) * 6e4); return d; }

  /** the value of one cell. type: t=, raw: text inside <v> (null = none), st: style number, inner: the cell's XML */
  function valuer(as, sst, sty) {
    var date = sty.date;
    if (as === 'aoa' || as === 'aoan') return function (type, raw, st, inner) {
      if (type === 's') { if (!raw) return undefined; var s = sst[parseInt(raw, 10)]; return s === undefined ? '' : s; }
      if (type === 'inlineStr') return hex(texts(inner));
      if (type === 'str') return raw === null ? '' : hex(plain(raw));
      if (type === 'b') return raw === '1' || raw === 'true';
      if (type === 'e') return raw === '#NULL!' ? null : undefined;
      if (type === 'd') { if (raw === null) return undefined; var d = new Date(raw); return new Date(d.getTime() + d.getTimezoneOffset() * 60000); }
      if (raw === null || raw === '') return undefined;
      var n = parseFloat(raw);
      return as === 'aoa' && st >= 0 && date[st] ? sheetjsDate(n) : n;
    };
    if (as === 'wallet') return function (type, raw, st, inner) {
      if (type === 'inlineStr') return texts(inner);
      if (raw === null) return null;
      if (type === 's') return sst[+raw];
      if (type === 'str' || type === 'e') return plain(raw);
      if (type === 'b') return raw === '1';
      var n = Number(raw);
      return st >= 0 && date[st] && isFinite(n) && n > 0 ? new Date(Date.UTC(1899, 11, 30) + Math.round(n * 86400000)) : n;
    };
    if (as === 'grid') return function (type, raw, st, inner) {
      if (type === 'inlineStr') return texts(inner);
      if (raw === null || raw === '') return '';
      if (type === 's') return sst[+raw] === undefined ? '' : sst[+raw];
      if (type === 'str' || type === 'e') return plain(raw);
      return +raw;
    };
    return function (type, raw, st, inner) {
      if (type === 'inlineStr') return texts(inner);
      if (raw === null || raw === '') return null;
      if (type === 's') return sst[+raw] === undefined ? '' : sst[+raw];
      if (type === 'str' || type === 'e') return plain(raw);
      if (type === 'b') return raw === '1';
      var n = Number(raw);
      return st >= 0 && date[st] && isFinite(n) && n > 20000 && n < 80000 ? midnight(n) : n;
    };
  }

  /** cuts <row>s out of a piece of sheet XML and hands each to onRow(rowNumber, cells) */
  function scanRows(s, p, value, state, onRow) {
    var ROW = '<' + p + 'row', END = '</' + p + 'row>', C = '<' + p + 'c', CE = '</' + p + 'c>', V = '<' + p + 'v', VE = '</' + p + 'v>', cl = C.length, i = 0;
    var sep = function (c) { return c === 32 || c === 62 || c === 47 || c === 10 || c === 13 || c === 9; };
    for (;;) {
      var a = s.indexOf(ROW, i); if (a < 0) return;
      if (!sep(s.charCodeAt(a + ROW.length))) { i = a + ROW.length; continue; }
      var gt = s.indexOf('>', a), rn = attr(s.slice(a, gt), 'r'), n = rn ? +rn : state.last + 1, cells = [], end = gt;
      state.last = n;
      if (s.charCodeAt(gt - 1) !== 47) {
        end = s.indexOf(END, gt); if (end < 0) end = s.length;
        var k = gt + 1, ci = -1;
        for (;;) {
          var c = s.indexOf(C, k); if (c < 0 || c >= end) break;
          if (!sep(s.charCodeAt(c + cl))) { k = c + cl; continue; }
          /* attributes, read by hand: this loop runs once per cell */
          var q = c + cl, ref = -1, st = -1, type = '', self = false;
          for (;;) {
            var ch = s.charCodeAt(q);
            if (ch === 62) { q++; break; }
            if (ch === 47) { self = true; q++; continue; }
            if (ch <= 32) { q++; continue; }
            var eq = s.indexOf('=', q), qc = s.charCodeAt(eq + 1), name = s.slice(q, eq), vs = eq + 2;
            if (eq < 0 || (qc !== 34 && qc !== 39)) throw err('damaged', MSG.damaged);
            var ve = s.indexOf(qc === 34 ? '"' : "'", vs);
            if (name === 'r') { ref = 0; for (var w = vs; w < ve; w++) { var l = s.charCodeAt(w); if (l < 65 || l > 90) break; ref = ref * 26 + l - 64; } ref--; }
            else if (name === 's') st = +s.slice(vs, ve);
            else if (name === 't') type = s.slice(vs, ve);
            q = ve + 1;
          }
          ci = ref >= 0 ? ref : ci + 1;
          if (self) { if (state.empties) cells[ci] = state.blank; k = q; continue; }
          var ce = s.indexOf(CE, q); if (ce < 0) ce = end;
          var raw = null, v = s.indexOf(V, q);
          if (v >= 0 && v < ce) { var vg = s.indexOf('>', v); if (s.charCodeAt(vg - 1) !== 47) raw = s.slice(vg + 1, s.indexOf(VE, vg)); }
          var got = value(type, raw, st, type === 'inlineStr' || !raw ? s.slice(q, ce) : '');
          if (got !== undefined) cells[ci] = got;
          if (state.head && state.head.row === n) state.head.st[ci] = st;
          k = ce + CE.length;
        }
      }
      if (onRow(n, cells) === false) return false;
      i = end;
    }
  }

  async function readXlsx(file, opts, out) {
    var as = opts.as, sjs = as === 'aoa' || as === 'aoan', dir = await directory(file);
    if (!dir['xl/workbook.xml']) return sjs ? null : Promise.reject(err('format', MSG.format));
    var wb = await whole(file, dir['xl/workbook.xml']), rel = await whole(file, dir['xl/_rels/workbook.xml.rels']), rels = {}, list = [], m;
    var rr = /<(?:\w+:)?Relationship\s[^>]*>/g; while ((m = rr.exec(rel))) { var g = plain(attr(m[0], 'Target') || ''); rels[attr(m[0], 'Id')] = g.charAt(0) === '/' ? g.slice(1) : 'xl/' + g.replace(/^\.\//, ''); }
    var sr = /<(?:\w+:)?sheet\s[^>]*>/g; while ((m = sr.exec(wb))) list.push({ name: plain(attr(m[0], 'name') || 'Sheet'), path: rels[(/\s\w+:id\s*=\s*["']([^"']*)["']/.exec(m[0]) || [])[1]] });
    var all = list.map(function (s) { return s.name; });
    if (opts.first) list = list.slice(0, 1);
    if (opts.names) list = list.filter(function (s) { return opts.names.indexOf(s.name.trim().toLowerCase()) >= 0; });
    var ss = dir['xl/sharedStrings.xml'], work = (ss ? ss.csize : 0) + list.reduce(function (t, s) { return t + (dir[s.path] ? dir[s.path].csize : 0); }, 0), did = 0;
    var tick = function (n) { did += n; out.pct(work ? Math.min(1, did / work) : 1); };
    if (sjs) sheetjs();
    var sst = [];
    if (ss) {
      var rest = '', si = /<(?:\w+:)?si(?:\s[^>]*)?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?si>)/g;
      await partText(file, ss, function (t, last) {
        rest += t; var part = rest, x, to = 0; si.lastIndex = 0;
        while ((x = si.exec(part))) { var v = x[1] ? texts(x[1]) : ''; sst.push(sjs ? hex(v) : v); to = si.lastIndex; }
        rest = part.slice(to);
      }, tick);
    }
    var sty = styles(await whole(file, dir['xl/styles.xml']), as), value = valuer(as, sst, sty);
    for (var i = 0; i < list.length; i++) {
      var e = dir[list[i].path]; out.sheet(list[i].name);
      if (!e) { out.done({}); continue; }
      await sheetOf(file, e, as, value, sty, opts, out, tick);
    }
    return { type: 'xlsx', names: all };
  }
  async function sheetOf(file, e, as, value, sty, opts, out, tick) {
    var sjs = as === 'aoa' || as === 'aoan', rest = '', p = null, begun = false, ended = false, next = 1, n = 0, max = opts.max || Infinity, dim = null, first = 0;
    var lo = Infinity, hi = -1;
    var state = { last: 0, empties: !sjs, blank: as === 'grid' ? '' : null, head: sjs ? { row: -1, st: [] } : null };
    var wait = null, headRow = null;
    var onRow = function (r, cells) {
      if (as === 'wallet') { for (var w = 0; w < cells.length; w++) if (cells[w] === undefined) cells[w] = null; if (out.row(cells)) wait = true; return ++n < max; }
      if (sjs && !first) { first = dim ? Math.min(dim.r, r) : r; next = first; }
      while (next < r && n < max) { if (sjs && next === first) headRow = []; if (out.row([])) wait = true; next++; n++; }
      if (n >= max) return false;
      if (sjs) { for (var q = 0; q < cells.length; q++) if (cells[q] !== undefined) { if (q < lo) lo = q; break; } if (cells.length - 1 > hi) hi = cells.length - 1; if (!headRow) headRow = cells.slice(); }
      if (out.row(cells)) wait = true;
      if (r >= next) next = r + 1; return ++n < max;
    };
    await partText(file, e, async function (t, last) {
      if (ended) return true;
      rest += t;
      if (!begun) {
        var b = /<((?:\w+:)?)sheetData\s*(\/?)>/.exec(rest);
        if (!b) { if (last) throw err('cut', MSG.cut); return true; }
        p = b[1]; begun = true;
        var d = /<(?:\w+:)?dimension\s[^>]*ref="([A-Z]+)(\d+):([A-Z]+)(\d+)"/.exec(rest.slice(0, b.index));
        if (d) dim = { c: colOf(d[1]), r: +d[2], c2: colOf(d[3]) };
        if (state.head) { var f0 = new RegExp('<' + p + 'row\\b[^>]*?\\sr="(\\d+)"').exec(rest); state.head.row = Math.min(dim ? dim.r : 1 / 0, f0 ? +f0[1] : 1); }
        if (b[2]) { ended = true; return true; }
        rest = rest.slice(b.index + b[0].length);
      }
      var close = rest.lastIndexOf('</' + p + 'sheetData>'), cut = close >= 0 ? close : rest.lastIndexOf('</' + p + 'row>');
      if (cut >= 0) {
        if (close < 0) cut += p.length + 6;
        var go = scanRows(rest.slice(0, cut), p, value, state, onRow);
        rest = close >= 0 ? '' : rest.slice(cut); if (close >= 0) ended = true;
        if (wait) { wait = null; await out.flush(); }
        if (go === false) { ended = true; return false; }
      }
      if (last && !ended) throw err('cut', MSG.cut);
      return true;
    }, tick);
    var info = {};
    if (sjs && n) {
      var c1 = dim ? Math.min(dim.c, lo) : lo, c2 = Math.max(dim ? dim.c2 : 0, hi);
      info.ref = { r: first - 1, c: c1 === Infinity ? 0 : c1, c2: c2 };
      info.head = []; headRow = headRow || [];
      for (var h = info.ref.c; h <= c2; h++) info.head.push(headText(headRow[h], sty.fmt[state.head.st[h]]));
    }
    await out.flush(); out.done(info);
  }
  function colOf(s) { var n = 0; for (var i = 0; i < s.length; i++) n = n * 26 + s.charCodeAt(i) - 64; return n - 1; }
  /** a header cell as SheetJS names the column: its text as shown */
  function headText(v, fmt) {
    if (v === undefined || v === null) return null;
    if (typeof v === 'string') return v;
    if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
    try { return XLSX.SSF.format(fmt || 'General', v); } catch (e) { return String(v); }
  }

  /* ============================ .csv in pieces ============================ */
  function Csv(o, onRow) {
    var row = [], cur = '', q = false, pend = false, cr = false, shut = false, sep = o.sep, sep2 = o.sep2 || 0, any = false;
    var put = function () { row.push(o.cell ? o.cell(cur) : cur); cur = ''; shut = false; };
    return {
      push: function (t) {
        var i = 0, n = t.length; any = any || n > 0;
        if (pend) { pend = false; if (t.charCodeAt(0) === 34) { cur += '"'; i = 1; } else { q = false; shut = !!o.strict; } }
        while (i < n) {
          if (q) {
            var j = t.indexOf('"', i);
            if (j < 0) { cur += t.slice(i); return; }
            cur += t.slice(i, j);
            if (j + 1 >= n) { pend = true; return; }
            if (t.charCodeAt(j + 1) === 34) { cur += '"'; i = j + 2; } else { q = false; shut = !!o.strict; i = j + 1; }
            continue;
          }
          var k = i, c = 0;
          for (; k < n; k++) { c = t.charCodeAt(k); if (c === sep || c === 10 || c === 13 || c === 34 || (sep2 && c === sep2)) break; }
          if (k > i && !shut) cur += t.slice(i, k);
          if (k > i) cr = false;
          if (k >= n) return;
          i = k + 1;
          if (c === 34) { if (o.strict && (cur !== '' || shut)) { if (!shut) cur += '"'; } else q = true; cr = false; }
          else if (c === 10) { if (cr) { cr = false; continue; } put(); onRow(row); row = []; }
          else if (c === 13) { if (o.strict) { put(); onRow(row); row = []; cr = true; } }
          else { put(); cr = false; }
        }
      },
      end: function () { if (cur !== '' || row.length) { put(); onRow(row); row = []; } }
    };
  }
  function cast(s) {
    s = s.trim(); if (s === '') return null;
    var c = s.charCodeAt(s.length - 1); if (c < 48 || c > 57) return s;
    if (!/^-?[\d,]*\.?\d+$/.test(s)) return s;
    var n = Number(s.replace(/,/g, '')); return isFinite(n) ? n : s;
  }
  function hashed() { var h = 2166136261 >>> 0; return { add: function (u) { for (var i = 0; i < u.length; i++) { h ^= u[i]; h = Math.imul(h, 16777619); } }, end: function (n) { return (h >>> 0).toString(36) + ':' + n; } }; }
  async function readCsv(file, opts, out, enc) {
    var dec = new TextDecoder(enc || 'utf-8'), p = null, wait = false, n = 0, stop = false, max = opts.max || Infinity, as = opts.as;
    out.sheet('CSV');
    var onRow = function (r) { if (stop) return; if (as === 'wallet' && r.length === 1 && r[0] === '') return; if (out.row(r)) wait = true; if (++n >= max) stop = true; };
    for (var off = 0; off < file.size && !stop; off += CUT) {
      var t = dec.decode(await bytes(file, off, off + CUT), { stream: true });
      if (!p) {
        var line = t.split('\n', 1)[0], semi = line.split(';').length > line.split(',').length;
        p = Csv(as === 'sheet' ? { sep: semi ? 59 : 44, cell: cast } : as === 'text' ? { sep: semi && !opts.comma ? 59 : 44, cell: opts.trim ? function (s) { return s.trim(); } : null }
          : as === 'wallet' ? { sep: 44, strict: true } : { sep: 44, sep2: 9 }, onRow);
      }
      p.push(t); out.pct(Math.min(1, (off + CUT) / file.size));
      if (wait) { wait = false; await out.flush(); }
    }
    if (p && !stop) { p.push(dec.decode()); p.end(); }
    await out.flush(); out.done({});
    return { type: 'csv', names: ['CSV'] };
  }
  /** SheetJS decides a CSV cell's type on its own, so it reads the file in pieces cut at row ends */
  async function csvSheetjs(file, opts, out, bom) {
    sheetjs(); out.sheet('Sheet1');
    var PIECE = 8 << 20, off = 0, carry = new Uint8Array(0), fs = null, c2 = 0, head = [], n = 0, max = opts.max || Infinity, start = bom ? [0xEF, 0xBB, 0xBF, 120, 10] : [120, 10];
    while (off < file.size && n < max) {
      var u = await bytes(file, off, off + PIECE), first = off === 0; off += u.length;
      var last = off >= file.size, buf = new Uint8Array(carry.length + u.length); buf.set(carry); buf.set(u, carry.length);
      var cut = buf.length;
      if (!last) { var q = 0; cut = -1; for (var i = 0; i < buf.length; i++) { if (buf[i] === 34) q ^= 1; else if (buf[i] === 10 && !q) cut = i + 1; } if (cut < 0) { carry = buf; if (first) off = u.length; continue; } }
      var part = buf.subarray(0, cut); carry = buf.slice(cut);
      if (fs === null) fs = sepOf(part);
      var lead = n > 0, x = part;
      if (lead) { x = new Uint8Array(start.length + part.length); x.set(start); x.set(part, start.length); }
      var o = { type: 'array', cellDates: opts.as === 'aoa', dense: true }; if (lead) o.FS = fs; if (max < Infinity) o.sheetRows = max;
      var b = XLSX.read(x, o), ws = b.Sheets[b.SheetNames[0]];
      if (ws && ws['!ref']) {
        var rg = XLSX.utils.decode_range(ws['!ref']), rows = XLSX.utils.sheet_to_json(ws, { header: 1 });
        if (!n) head = heads(ws, rg);
        if (rg.e.c > c2) c2 = rg.e.c;
        for (var r = lead ? 1 : 0; r < rows.length && n < max; r++) { n++; if (out.row(rows[r] || [])) await out.flush(); }
      }
      out.pct(off / file.size);
    }
    await out.flush();
    while (head.length <= c2) head.push(null);
    out.done({ ref: { r: 0, c: 0, c2: c2 }, head: head });
    return { type: 'csv', names: ['Sheet1'] };
  }
  /* SheetJS's own way to guess the separator, from the first 1,024 characters */
  function sepOf(u) {
    var s = ''; for (var i = 0; i < Math.min(1024, u.length); i++) s += String.fromCharCode(u[i]);
    var W = { 44: 3, 9: 2, 59: 1, 124: 0 }, cnt = {}, inq = false;
    for (i = 0; i < s.length; i++) { var c = s.charCodeAt(i); if (c === 34) inq = !inq; else if (!inq && c in W) cnt[c] = (cnt[c] || 0) + 1; }
    var best = Object.keys(cnt).sort(function (a, b) { return cnt[b] - cnt[a] || W[b] - W[a]; })[0];
    return best ? String.fromCharCode(+best) : ',';
  }
  function heads(ws, rg) {
    var row = Array.isArray(ws) ? ws[rg.s.r] || [] : null, out = [];
    for (var c = rg.s.c; c <= rg.e.c; c++) { var x = row ? row[c] : ws[XLSX.utils.encode_cell({ r: rg.s.r, c: c })]; out.push(x == null ? null : XLSX.utils.format_cell(x)); }
    return out;
  }

  /* ============================ everything else ============================ */
  function sheetjs() { if (!root.XLSX) { if (!IN_WORKER) throw new Error('The Excel reader did not load. Reload the page.'); root.importScripts(at('rrn-check/vendor/xlsx.full.min.js')); } }
  function shared() { if (!root.SHEET) root.importScripts(at('sheet.js')); }
  async function viaSheetjs(file, opts, out, type) {
    sheetjs();
    var o = { type: 'array', cellDates: opts.as === 'aoa', dense: true }; if (opts.max) o.sheetRows = opts.max;
    var wb; try { wb = XLSX.read(await bytes(file, 0, file.size), o); } catch (e) { throw /password|encrypt/i.test(e.message) ? err('password', MSG.password) : named(e); }
    var names = wb.SheetNames; if (opts.first) names = names.slice(0, 1);
    if (opts.names) names = names.filter(function (s) { return opts.names.indexOf(s.trim().toLowerCase()) >= 0; });
    for (var i = 0; i < names.length; i++) {
      var ws = wb.Sheets[names[i]]; out.sheet(names[i]);
      if (!ws || !ws['!ref']) { out.done({}); continue; }
      var rg = XLSX.utils.decode_range(ws['!ref']), rows = XLSX.utils.sheet_to_json(ws, { header: 1 });
      /* sheet_to_json counts columns from the range's first one */
      for (var r = 0; r < rows.length; r++) { var x = rows[r] || []; if (rg.s.c) x = new Array(rg.s.c).concat(x); if (out.row(x)) await out.flush(); }
      await out.flush(); out.done({ ref: { r: rg.s.r, c: rg.s.c, c2: rg.e.c }, head: heads(ws, rg) });
    }
    return { type: type, names: wb.SheetNames };
  }
  async function readOld(file, opts, out) {
    var u = await bytes(file, 0, file.size), wb;
    if (hasName(u, 'EncryptedPackage')) throw err('password', MSG.password);
    if (opts.as === 'grid') { if (!root.parseXLS) root.importScripts(at('recondesk/js/2-sheet-io.js')); wb = root.parseXLS(u.buffer); }
    else { shared(); wb = SHEET.readXls(u.buffer); }
    var sheets = opts.first ? wb.sheets.slice(0, 1) : wb.sheets;
    for (var i = 0; i < sheets.length; i++) {
      out.sheet(sheets[i].name);
      for (var r = 0; r < sheets[i].rows.length && r < (opts.max || Infinity); r++) if (out.row(sheets[i].rows[r] || [])) await out.flush();
      await out.flush(); out.done({});
    }
    return { type: 'xls', names: wb.sheets.map(function (s) { return s.name; }) };
  }
  function hasName(u, name) {
    /* directory names are UTF-16 and start on 128-byte lines */
    for (var i = 512; i + 128 <= u.length; i += 128) { var k = 0; while (k < name.length && u[i + k * 2] === name.charCodeAt(k) && u[i + k * 2 + 1] === 0) k++; if (k === name.length) return true; }
    return false;
  }

  async function core(file, opts, out) {
    if (!file.size) throw err('empty', MSG.empty);
    var h = await bytes(file, 0, 4), as = opts.as, sjs = as === 'aoa' || as === 'aoan', sig = '', enc = 'utf-8', res;
    var zip = h[0] === 0x50 && h[1] === 0x4B, old = h[0] === 0xD0 && h[1] === 0xCF;
    if (/^(%PDF|\x89PNG|\xFF\xD8\xFF|GIF8|Rar!)/.test(String.fromCharCode.apply(null, h))) throw err('format', MSG.format);   /* a PDF or a picture under a sheet's name */
    if (as === 'text' && !opts.max) {                      /* the file's fingerprint, and the letters it is written in */
      var hs = hashed(), check = zip || old ? null : new TextDecoder('utf-8', { fatal: true });
      for (var off = 0; off < file.size; off += SLICE * 4) {
        var u = await bytes(file, off, off + SLICE * 4); hs.add(u);
        if (check) try { check.decode(u, { stream: off + SLICE * 4 < file.size }); } catch (e) { check = null; enc = 'windows-1256'; }
      }
      sig = hs.end(file.size);
    }
    if (zip) { res = await readXlsx(file, opts, out); if (!res) res = await viaSheetjs(file, opts, out, 'other'); }
    else if (old && sjs) {
      if (hasName(await bytes(file, 0, file.size), 'EncryptedPackage')) throw err('password', MSG.password);
      res = await viaSheetjs(file, opts, out, 'xls');
    }
    else if (old) res = await readOld(file, opts, out);
    else if (sjs) {
      var bom = h[0] === 0xEF && h[1] === 0xBB, odd = h[0] === 0xFF || h[0] === 0xFE || h[0] === 0x3C || !/\.(csv|txt|tsv)$/i.test(file.name || '');   /* UTF-16, or a web page named .xls */
      res = odd ? await viaSheetjs(file, opts, out, 'other') : await csvSheetjs(file, opts, out, bom);
    }
    else res = await readCsv(file, opts, out, enc);
    res.sig = sig; return res;
  }

  /* ============================ worker side ============================ */
  if (IN_WORKER) {
    var open = 0, free = null;
    root.onmessage = async function (ev) {
      var d = ev.data;
      if (d.ack) { open--; if (free) { free(); free = null; } return; }
      try {
        if (d.call) {
          d.scripts.forEach(function (s) { root.importScripts(at(s)); });
          var fn = d.call.split('.').reduce(function (o, k) { return o[k]; }, root), r = await fn.apply(null, d.args);
          root.postMessage({ end: r }); return;
        }
        var lastPct = -1, sink = Sink(function (b) {
          root.postMessage({ rows: b, n: sink.total() }, [b.lens.buffer, b.kind.buffer, b.val.buffer]);
          if (++open < 6) return null;
          return new Promise(function (go) { free = go; });      /* the page is behind: wait, so memory stays flat */
        });
        var res = await core(d.file, d.opts, {
          sheet: function (n) { root.postMessage({ sheet: n }); }, done: function (i) { root.postMessage({ info: i }); }, row: sink.row, flush: sink.flush,
          pct: function (p) { if (p - lastPct >= 0.01 || p >= 1) { lastPct = p; root.postMessage({ pct: p, n: sink.total() }); } }
        });
        open = 0; root.postMessage({ end: res });
      } catch (e) { open = 0; e = named(e); root.postMessage({ fail: e.message, code: e.code || '' }); }
    };
    return;
  }

  /* ============================ page side ============================ */
  var LIMIT = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1)), idle = [], busy = 0, line = [];
  if (navigator.deviceMemory && navigator.deviceMemory <= 4) LIMIT = Math.min(LIMIT, 2);
  function hire(job) { if (busy < LIMIT) { busy++; job(idle.pop() || new Worker(HOME)); } else line.push(job); }
  function leave(w, dead) {
    if (dead) w.terminate(); else { w.onmessage = w.onerror = null; idle.push(w); }
    busy--; var j = line.shift(); if (j) hire(j);
  }
  /** runs one job on a worker. on(message) sees everything but the end */
  function job(msg, on) {
    var w = null, gone = false, stop;
    var p = new Promise(function (ok, no) {
      var start = function (k) {
        if (gone) { leave(k); return; }
        w = k;
        w.onmessage = function (e) {
          var d = e.data;
          if (d.fail !== undefined) { leave(w); w = null; var x = new Error(d.fail); x.code = d.code; no(x); }
          else if ('end' in d) { leave(w); w = null; ok(d.end); }
          else try { on(d); if (d.rows) w.postMessage({ ack: 1 }); } catch (x2) { leave(w, true); w = null; no(x2); }
        };
        w.onerror = function (e) { e.preventDefault(); var k2 = w; w = null; if (k2) leave(k2, true); no(named(new Error(e.message || 'The file reader stopped.'))); };
        w.postMessage(msg);
      };
      stop = function () { if (gone) return; gone = true; if (w) { leave(w, true); w = null; } else { var i = line.indexOf(start); if (i >= 0) line.splice(i, 1); } no(err('cancelled', 'Cancelled')); };
      hire(start);
    });
    p.cancel = stop; return p;
  }
  var ymd = function (rows) { rows.forEach(function (r) { for (var i = 0; i < r.length; i++) if (r[i] instanceof Date) r[i] = { y: r[i].getUTCFullYear(), m: r[i].getUTCMonth(), d: r[i].getUTCDate() }; }); };
  function read(file, o) {
    o = o || {};
    var opts = { as: o.as || 'sheet', first: !!o.first, names: o.names || null, max: o.max || 0, trim: !!o.trim, comma: !!o.comma }, words = [], sheets = [], total = 0, t0 = performance.now();
    var j = job({ file: file, opts: opts }, function (d) {
      if (d.sheet !== undefined) sheets.push({ name: d.sheet, rows: [] });
      else if (d.info) Object.assign(sheets[sheets.length - 1], d.info);
      else {
        if (d.rows) {
          var rows = unpack(d.rows, words), s = sheets[sheets.length - 1]; total += rows.length;
          if (opts.as === 'wallet') ymd(rows);
          if (o.onRows) o.onRows(rows, s); else for (var i = 0; i < rows.length; i++) s.rows.push(rows[i]);
        }
        if (o.onProgress) o.onProgress({ pct: d.pct === undefined ? null : d.pct, rows: d.n });
      }
    });
    var p = j.then(function (end) {
      words = null;
      if (opts.as === 'grid') sheets.forEach(function (s) { var w = 0; s.rows.forEach(function (r) { if (r.length > w) w = r.length; }); s.rows.forEach(function (r) { for (var i = 0; i < w; i++) if (r[i] === undefined) r[i] = ''; }); });
      return { type: end.type, sig: end.sig, names: end.names, sheets: sheets, rows: total, ms: Math.round(performance.now() - t0) };
    });
    p.cancel = j.cancel; return p;
  }
  var breathe = function () { return new Promise(function (go) { setTimeout(go, 0); }); };
  /** calls fn(item, i) over a long list without holding the page */
  async function each(list, fn) {
    var t = performance.now();
    for (var i = 0; i < list.length; i++) { fn(list[i], i); if ((i & 511) === 511 && performance.now() - t > 24) { await breathe(); t = performance.now(); } }
  }
  /** as XLSX.utils.sheet_to_json(ws, {header: 1, defval: defval, blankrows: true}) */
  async function aoa(s, defval) {
    if (!s.ref) return [];
    var c1 = s.ref.c, w = s.ref.c2 - c1 + 1;
    await each(s.rows, function (r, k) {
      if (c1) r.splice(0, c1);
      for (var i = 0; i < w; i++) if (r[i] === undefined || (r[i] === null && defval !== null)) r[i] = defval;
    });
    return s.rows;
  }
  /** as XLSX.utils.sheet_to_json(ws, {defval: defval}): one object per row, blank rows left out */
  async function objects(s, defval) {
    if (!s.ref || !s.rows.length) return [];
    var used = {}, keys = s.head.map(function (h) { var f = h === null ? '__EMPTY' : h, k = f, n = used[f] || 0; if (!n) used[f] = 1; else { do { k = f + '_' + n++; } while (used[k]); used[f] = n; used[k] = 1; } return k; });
    var out = [], c1 = s.ref.c;
    await each(s.rows, function (r, k) {
      if (!k) return;
      var o = {}, any = false;
      for (var i = 0; i < keys.length; i++) { var v = r[c1 + i]; if (v === undefined || v === null) o[keys[i]] = defval; else { o[keys[i]] = v; any = true; } }
      if (any) out.push(o);
      s.rows[k] = null;
    });
    return out;
  }
  root.READER = { read: read, aoa: aoa, objects: objects, each: each, breathe: breathe,
    /** runs a function of the site's own scripts off the page: call(['sheet.js','midlink/js/keep.js'], 'KEEP.fill', [args]) */
    call: function (scripts, fn, args) { return job({ call: fn, scripts: scripts, args: args }, function () {}); } };
})(typeof window !== 'undefined' ? window : self);
