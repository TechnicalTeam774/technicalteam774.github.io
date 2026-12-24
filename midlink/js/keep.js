/* MIDLink · the same workbook back
   Writes the MID and store name into the .xlsx the person uploaded and touches
   nothing else: colours, widths, number formats, formulas and the other tabs
   stay as they are, because the file's own XML is edited in place instead of
   being written again. The rows with no MID also get their own tab, built from
   the same tab's rows, so it looks the same.
   Uses SHEET.unzip / inflateRaw / zipDeflate from ../sheet.js. */
(function (root) {
  'use strict';
  var esc = function (s) { return String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
  var unesc = function (s) { return String(s).replace(/&#x([0-9a-f]+);/gi, function (_, h) { return String.fromCodePoint(parseInt(h, 16)); }).replace(/&#(\d+);/g, function (_, d) { return String.fromCodePoint(+d); }).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&'); };
  var attr = function (s, k) { var m = new RegExp('(?:^|\\s)' + k + '="([^"]*)"').exec(s); return m ? m[1] : null; };
  function colName(i) { var s = ''; for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + (i - 1) % 26) + s; return s; }
  function colNum(ref) { var n = 0, m = /^\$?([A-Z]+)/.exec(ref); if (!m) return 0; for (var i = 0; i < m[1].length; i++) n = n * 26 + m[1].charCodeAt(i) - 64; return n - 1; }

  /* ---------- one sheet's XML ---------- */
  function split(xml) {
    var m = /<((?:\w+:)?)sheetData\s*(?:\/>|>)/.exec(xml); if (!m) throw new Error('no sheetData');
    var p = m[1], open = m.index, self = /\/>$/.test(m[0]);
    var end = self ? open + m[0].length : xml.lastIndexOf('</' + p + 'sheetData>');
    return { p: p, head: xml.slice(0, open), body: self ? '' : xml.slice(open + m[0].length, end), tail: self ? xml.slice(end) : xml.slice(end + ('</' + p + 'sheetData>').length) };
  }
  var join = function (x) { return x.head + '<' + x.p + 'sheetData>' + x.body + '</' + x.p + 'sheetData>' + x.tail; };
  function eachRow(x, fn) {
    var re = new RegExp('<' + x.p + 'row\\b([^>]*?)(?:/>|>([\\s\\S]*?)</' + x.p + 'row>)', 'g'), m, last = 0;
    while ((m = re.exec(x.body))) { var r = attr(m[1], 'r'); last = r ? +r : last + 1; fn(last, m[1], m[2] || '', m[0]); }
  }
  function cellsOf(p, inner) {
    var re = new RegExp('<' + p + 'c\\b([^>]*?)(?:/>|>([\\s\\S]*?)</' + p + 'c>)', 'g'), m, out = [], at = -1;
    while ((m = re.exec(inner))) { var r = attr(m[1], 'r'); at = r ? colNum(r) : at + 1; out.push({ c: at, a: m[1], x: m[2] || '', raw: m[0] }); }
    return out;
  }
  function textCell(p, col, row, style, text) {
    var a = '<' + p + 'c r="' + colName(col) + row + '"' + (style ? ' s="' + style + '"' : '');
    if (text === '' || text == null) return a + '/>';
    return a + ' t="inlineStr"><' + p + 'is><' + p + 't' + (/^\s|\s$/.test(text) ? ' xml:space="preserve"' : '') + '>' + esc(text) + '</' + p + 't></' + p + 'is></' + p + 'c>';
  }
  /** put text into cells of one row; a cell keeps its own style, a new one takes the style of `like` */
  function setCells(p, inner, row, set, like) {
    var cells = cellsOf(p, inner), todo = Object.keys(set).map(Number).sort(function (a, b) { return a - b; }), out = [];
    var src = cells.filter(function (c) { return c.c === like; })[0], st = src ? attr(src.a, 's') : null;
    cells.forEach(function (c) {
      while (todo.length && todo[0] < c.c) { var n = todo.shift(); out.push(textCell(p, n, row, st, set[n])); }
      if (todo[0] === c.c) { todo.shift(); out.push(textCell(p, c.c, row, attr(c.a, 's'), set[c.c])); } else out.push(c.raw);
    });
    todo.forEach(function (n) { out.push(textCell(p, n, row, st, set[n])); });
    return out.join('');
  }
  var rowTag = function (p, a, inner) { return '<' + p + 'row' + a + (inner ? '>' + inner + '</' + p + 'row>' : '/>'); };

  /** t: {headRow, add:[{col,label}], like, vals:Map(row→{col: text}), miss:Set(row)} rows and columns counted from 0 */
  function fillSheet(xml, t) {
    var x = split(xml), out = [], kept = [];
    eachRow(x, function (n, a, inner, raw) {
      var set = null, v = t.vals.get(n - 1);
      if (n - 1 === t.headRow && t.add.length) { set = {}; t.add.forEach(function (c) { set[c.col] = c.label; }); }
      else if (v) set = v;
      if (set) { if (t.add.length) a = a.replace(/\s+spans="[^"]*"/, ''); inner = setCells(x.p, inner, n, set, t.like); raw = rowTag(x.p, a, inner); }
      out.push(raw);
      if (n - 1 <= t.headRow || t.miss.has(n - 1)) kept.push({ n: n, a: a, inner: inner });
    });
    x.body = out.join('');
    if (t.add.length) {
      var last = Math.max.apply(null, t.add.map(function (c) { return c.col; }));
      x.head = x.head.replace(/(<(?:\w+:)?dimension\b[^>]*ref=")([A-Z]+\d+)(?::([A-Z]+)(\d+))?"/, function (_, b, s, c, r) { return b + s + ':' + colName(Math.max(last, c ? colNum(c) : 0)) + (r || s.replace(/\D/g, '')) + '"'; });
      x.head = widen(x, t.add);
    }
    return { x: x, kept: kept };
  }
  function widen(x, add) {
    var p = x.p, tag = function (c) { return '<' + p + 'col min="' + (c.col + 1) + '" max="' + (c.col + 1) + '" width="' + (/^match/i.test(c.label) ? 52 : 22) + '" customWidth="1"/>'; };
    var m = new RegExp('</' + p + 'cols>').exec(x.head);
    if (!m) return x.head + '<' + p + 'cols>' + add.map(tag).join('') + '</' + p + 'cols>';
    var max = 0, re = new RegExp('<' + p + 'col\\b[^>]*\\smax="(\\d+)"', 'g'), k; while ((k = re.exec(x.head))) max = Math.max(max, +k[1]);
    return x.head.slice(0, m.index) + add.filter(function (c) { return c.col + 1 > max; }).map(tag).join('') + x.head.slice(m.index);
  }

  /* ---------- the tab of rows with no MID ---------- */
  /** a formula moved with its row: every reference to its own row follows it */
  function moveFormula(f, from, to) {
    return f.split(/("[^"]*")/).map(function (s, i) { return i % 2 ? s : s.replace(/(\$?[A-Z]{1,3})(\d+)(?![\d(])/g, function (m, c, r) { return +r === from ? c + to : m; }); }).join('');
  }
  function moveRow(p, k, to) {
    var a = k.a.replace(/\s+(r|hidden|collapsed|outlineLevel)="[^"]*"/g, '');
    var inner = cellsOf(p, k.inner).map(function (c) {
      var body = c.x, ca = c.a.replace(/\s+(r|cm|vm)="[^"]*"/g, ''), f = new RegExp('<' + p + 'f\\b([^>]*?)(?:/>|>([\\s\\S]*?)</' + p + 'f>)').exec(body);
      if (f) {
        var has = new RegExp('<' + p + 'v>[^<]').test(body), plain = !/\bt="(shared|array|dataTable)"/.test(f[1]) && f[2];
        body = has || !plain ? body.replace(f[0], '') : body.replace(f[0], '<' + p + 'f>' + moveFormula(f[2], k.n, to) + '</' + p + 'f>');
      }
      return '<' + p + 'c r="' + colName(c.c) + to + '"' + ca + (body ? '>' + body + '</' + p + 'c>' : '/>');
    }).join('');
    return rowTag(p, ' r="' + to + '"' + a, inner);
  }
  function remap(sqref, map, lastOld) {
    return sqref.split(/\s+/).map(function (one) {
      var m = /^(\$?[A-Z]+)\$?(\d+)(?::(\$?[A-Z]+)\$?(\d+))?$/.exec(one); if (!m) return '';
      var a = +m[2], b = Math.min(+(m[4] || m[2]), lastOld), lo = 0, hi = 0;
      map.forEach(function (nw, old) { if (old >= a && old <= b) { if (!lo || nw < lo) lo = nw; if (nw > hi) hi = nw; } });
      return lo ? m[1] + lo + ':' + (m[3] || m[1]) + hi : '';
    }).filter(Boolean).join(' ');
  }
  /** parts: one or more filled tabs with the same header; the first gives the look */
  function missingSheet(parts, headRow) {
    var x = parts[0].x, p = x.p, rows = [], map = new Map(), n = 0, width = 0;
    parts.forEach(function (part, i) {
      part.kept.forEach(function (k) {
        if (k.n - 1 <= headRow) { if (i) return; n = k.n; } else n = Math.max(n, headRow + 1) + 1;
        if (!i) map.set(k.n, n);
        rows.push(moveRow(p, k, n));
        cellsOf(p, k.inner).forEach(function (c) { if (c.c > width) width = c.c; });
      });
    });
    var lastOld = 0; map.forEach(function (_, o) { if (o > lastOld) lastOld = o; });
    var E = function (name) { return new RegExp('<' + p + name + '\\b[^>]*?(?:/>|>[\\s\\S]*?</' + p + name + '>)', 'g'); };
    var head = x.head.replace(/\s+(codeName|filterMode|xr:uid|tabSelected)="[^"]*"/g, '')
      .replace(new RegExp('<' + p + 'selection\\b[^>]*?(?:/>|></' + p + 'selection>)', 'g'), '')
      .replace(new RegExp('<' + p + 'sheetView\\b[^>]*>', 'g'), function (s) { return s.replace(/\s+topLeftCell="[^"]*"/, ''); })
      .replace(new RegExp('<' + p + 'pane\\b[^>]*>', 'g'), function (s) {
        return /state="frozen/.test(s) ? s.replace(/topLeftCell="[^"]*"/, 'topLeftCell="' + colName(+(attr(s, 'xSplit') || 0)) + (+(attr(s, 'ySplit') || 0) + 1) + '"') : ''; })
      .replace(/(<(?:\w+:)?dimension\b[^>]*ref=")[^"]*"/, '$1A1:' + colName(width) + Math.max(n, 1) + '"');
    var tail = '', t = x.tail;
    (t.match(E('autoFilter')) || []).slice(0, 1).forEach(function (s) { var r = remap(attr(s, 'ref') || '', map, lastOld); if (r) tail += '<' + p + 'autoFilter ref="' + r + '"/>'; });
    var merges = (t.match(new RegExp('<' + p + 'mergeCell\\b[^>]*>', 'g')) || []).filter(function (s) { var m = /:\$?[A-Z]+\$?(\d+)$/.exec(attr(s, 'ref') || ''); return m && +m[1] <= headRow + 1; });
    if (merges.length) tail += '<' + p + 'mergeCells count="' + merges.length + '">' + merges.map(function (s) { return '<' + p + 'mergeCell ref="' + attr(s, 'ref') + '"/>'; }).join('') + '</' + p + 'mergeCells>';
    (t.match(E('conditionalFormatting')) || []).forEach(function (s) {
      var r = remap(attr(s, 'sqref') || '', map, lastOld); if (!r) return;
      /* a rule written as a formula counts from its first row: kept only where that row did not move */
      if (/<(?:\w+:)?formula>/.test(s) && /[A-Z]\d/.test(s.replace(/^<[^>]*>/, '')) && r.split(/[: ]/)[0] !== (attr(s, 'sqref') || '').split(/[: ]/)[0]) return;
      tail += s.replace(/sqref="[^"]*"/, 'sqref="' + r + '"');
    });
    ['printOptions', 'pageMargins', 'pageSetup', 'headerFooter'].forEach(function (k) { (t.match(E(k)) || []).slice(0, 1).forEach(function (s) { tail += s.replace(/\s+\w+:id="[^"]*"/, ''); }); });
    return join({ p: p, head: head, body: rows.join(''), tail: tail + '</' + p + 'worksheet>' });
  }

  /* ---------- the workbook ---------- */
  async function open(buf) {
    var files = new Map(), dec = new TextDecoder();
    var list = SHEET.unzip(buf);
    for (var i = 0; i < list.length; i++) {
      var e = list[i]; if (/\/$/.test(e.name)) continue;
      files.set(e.name, e.method === 8 ? new Uint8Array(await SHEET.inflateRaw(e.data)) : e.data);
    }
    return { files: files, text: function (n) { var d = files.get(n); return d == null ? null : typeof d === 'string' ? d : dec.decode(d); } };
  }
  /** true when the file is a workbook this can edit in place */
  function can(buf) {
    var u = new Uint8Array(buf, 0, Math.min(4, buf.byteLength)); if (u[0] !== 0x50 || u[1] !== 0x4B) return false;
    try { return SHEET.unzip(buf).some(function (e) { return e.name === 'xl/workbook.xml'; }); } catch (e) { return false; }
  }
  /** groups: [{missing: tab name to write the rows with no MID in ('' = no such tab), exists, tabs:[t…]}], t.name = the tab */
  async function fill(buf, groups) {
    var z = await open(buf), f = z.files, wb = z.text('xl/workbook.xml'), rels = z.text('xl/_rels/workbook.xml.rels'), types = z.text('[Content_Types].xml');
    var target = {}, path = {}, ids = 0, m;
    var rr = /<(?:\w+:)?Relationship\b([^>]*)>/g; while ((m = rr.exec(rels))) { var tg = unesc(attr(m[1], 'Target') || ''); target[attr(m[1], 'Id')] = tg.charAt(0) === '/' ? tg.slice(1) : 'xl/' + tg.replace(/^\.\//, ''); }
    var sr = /<(?:\w+:)?sheet\b([^>]*)>/g; while ((m = sr.exec(wb))) { path[unesc(attr(m[1], 'name') || '')] = target[(/\s\w+:id="([^"]*)"/.exec(m[1]) || [])[1]]; ids = Math.max(ids, +attr(m[1], 'sheetId') || 0); }
    for (var g = 0; g < groups.length; g++) {
      var G = groups[g], parts = [];
      G.tabs.forEach(function (t) {
        var pt = path[t.name]; if (!pt || !f.has(pt)) throw new Error('tab not found: ' + t.name);
        var r = fillSheet(z.text(pt), t); f.set(pt, join(r.x)); parts.push(r);
      });
      var any = G.tabs.some(function (t) { return t.miss.size; });
      if (!G.missing || (!any && !G.exists)) continue;
      var xml = missingSheet(parts, G.tabs[0].headRow);
      if (G.exists) { f.set(path[G.missing], xml); continue; }
      var no = 1; while (f.has('xl/worksheets/sheet' + no + '.xml')) no++;
      var file = 'xl/worksheets/sheet' + no + '.xml', rid = 'rIdMid' + (++ids);
      f.set(file, xml);
      var tp = (/<((?:\w+:)?)Types\b/.exec(types) || [])[1] || '', rp = (/<((?:\w+:)?)Relationships\b/.exec(rels) || [])[1] || '', wp = (/<((?:\w+:)?)workbook\b/.exec(wb) || [])[1] || '';
      types = types.replace('</' + tp + 'Types>', '<' + tp + 'Override PartName="/' + file + '" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></' + tp + 'Types>');
      var relNs = (/xmlns:\w+="([^"]*officeDocument\/(?:2006\/)?relationships)"/.exec(wb) || [])[1] || 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
      rels = rels.replace('</' + rp + 'Relationships>', '<' + rp + 'Relationship Id="' + rid + '" Type="' + relNs + '/worksheet" Target="/' + file + '"/></' + rp + 'Relationships>');
      wb = wb.replace('</' + wp + 'sheets>', '<' + wp + 'sheet xmlns:r="' + relNs + '" name="' + esc(G.missing) + '" sheetId="' + ids + '" r:id="' + rid + '"/></' + wp + 'sheets>');
    }
    /* Excel works the formulas out again when it opens the file */
    var formulas = Object.keys(path).some(function (n) { return path[n] && f.has(path[n]) && /<(?:\w+:)?f[ >]/.test(z.text(path[n])); });
    if (f.has('xl/calcChain.xml')) {
      f.delete('xl/calcChain.xml');
      types = types.replace(/<(?:\w+:)?Override\b[^>]*calcChain\.xml[^>]*>/, ''); rels = rels.replace(/<(?:\w+:)?Relationship\b[^>]*calcChain\.xml[^>]*>/, '');
    }
    if (formulas) {
      if (/<(?:\w+:)?calcPr\b/.test(wb)) wb = wb.replace(/(<(?:\w+:)?calcPr\b)([^>]*?)(\/?>)/, function (_, a, b, c) { return a + b.replace(/\s+fullCalcOnLoad="[^"]*"/, '') + ' fullCalcOnLoad="1"' + c; });
      else wb = wb.replace(/(<\/(?:\w+:)?definedNames>|<(?:\w+:)?definedNames\/>|<\/(?:\w+:)?externalReferences>|<\/(?:\w+:)?functionGroups>|<\/((?:\w+:)?)sheets>)(?![\s\S]*(?:<\/(?:\w+:)?definedNames>|<(?:\w+:)?definedNames\/>|<\/(?:\w+:)?externalReferences>|<\/(?:\w+:)?functionGroups>))/, function (s) { return s + '<' + ((/<((?:\w+:)?)workbook\b/.exec(wb) || [])[1] || '') + 'calcPr fullCalcOnLoad="1"/>'; });
    }
    f.set('xl/workbook.xml', wb); f.set('xl/_rels/workbook.xml.rels', rels); f.set('[Content_Types].xml', types);
    return SHEET.zipDeflate(Array.from(f, function (e) { return { name: e[0], data: e[1] }; }));
  }

  root.KEEP = { can: can, fill: fill, colName: colName };
})(typeof window !== 'undefined' ? window : self);   /* also runs off the page, in sheet-reader.js */
