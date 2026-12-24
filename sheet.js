/* =====================================================================
   sheet.js — read and write spreadsheets with no external library
   (cdnjs is blocked behind the proxy, so this is hand-rolled)
     SHEET.read(file)        -> {sheets:[{name, rows:[[cell,…]]}]}  xlsx | xls | csv
     SHEET.write(tabs, name) -> downloads a real .xlsx
     SHEET.csv(rows, name)   -> downloads a UTF-8 CSV (Excel-safe BOM)
     SHEET.grid(opts)        -> sheet-style view with per-column show/hide
   ===================================================================== */
(function (root) {
  'use strict';

  /* =============================== ZIP =============================== */
  var CRC = (function () {
    var t = new Int32Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c;
    }
    return t;
  })();
  function crc32(u8) {
    var c = -1;
    for (var i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ -1) >>> 0;
  }
  var TE = new TextEncoder();

  /* stored-method ZIP: no deflate needed, every tool can open it */
  function zipStore(files) {
    var parts = [], central = [], off = 0;
    files.forEach(function (f) {
      var name = TE.encode(f.name);
      var data = typeof f.data === 'string' ? TE.encode(f.data) : f.data;
      var crc = crc32(data);
      var lh = new Uint8Array(30 + name.length), dv = new DataView(lh.buffer);
      dv.setUint32(0, 0x04034B50, true);
      dv.setUint16(4, 20, true);
      dv.setUint16(6, 0x0800, true);          // UTF-8 names
      dv.setUint16(8, 0, true);               // stored
      dv.setUint32(14, crc, true);
      dv.setUint32(18, data.length, true);
      dv.setUint32(22, data.length, true);
      dv.setUint16(26, name.length, true);
      lh.set(name, 30);
      parts.push(lh, data);

      var cd = new Uint8Array(46 + name.length), cv = new DataView(cd.buffer);
      cv.setUint32(0, 0x02014B50, true);
      cv.setUint16(4, 20, true); cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, data.length, true);
      cv.setUint32(24, data.length, true);
      cv.setUint16(28, name.length, true);
      cv.setUint32(42, off, true);
      cd.set(name, 46);
      central.push(cd);
      off += lh.length + data.length;
    });
    var cs = central.reduce(function (s, c) { return s + c.length; }, 0);
    var end = new Uint8Array(22), ev = new DataView(end.buffer);
    ev.setUint32(0, 0x06054B50, true);
    ev.setUint16(8, files.length, true);
    ev.setUint16(10, files.length, true);
    ev.setUint32(12, cs, true);
    ev.setUint32(16, off, true);
    var blobParts = parts.concat(central); blobParts.push(end);
    return new Blob(blobParts, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }

  function unzip(buf) {
    var u8 = new Uint8Array(buf), dv = new DataView(buf);
    /* read the central directory from the end */
    var p = u8.length - 22;
    while (p >= 0 && dv.getUint32(p, true) !== 0x06054B50) p--;
    if (p < 0) throw new Error('not a zip');
    var n = dv.getUint16(p + 10, true), cd = dv.getUint32(p + 16, true);
    var out = [], q = cd;
    for (var i = 0; i < n; i++) {
      var nl = dv.getUint16(q + 28, true), el = dv.getUint16(q + 30, true), cl = dv.getUint16(q + 32, true);
      var lo = dv.getUint32(q + 42, true);
      var name = new TextDecoder().decode(u8.subarray(q + 46, q + 46 + nl));
      var method = dv.getUint16(q + 10, true);
      var csz = dv.getUint32(q + 20, true);
      var lnl = dv.getUint16(lo + 26, true), lel = dv.getUint16(lo + 28, true);
      var ds = lo + 30 + lnl + lel;
      out.push({ name: name, method: method, data: u8.subarray(ds, ds + csz) });
      q += 46 + nl + el + cl;
    }
    return out;
  }

  function inflateRaw(u8) {
    if (typeof DecompressionStream === 'undefined') return Promise.reject(new Error('no DecompressionStream'));
    var rs = new Blob([u8]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Response(rs).arrayBuffer();
  }

  /* ============================== XLSX in ============================= */
  var BUILTIN_DATE = { 14: 1, 15: 1, 16: 1, 17: 1, 18: 1, 19: 1, 20: 1, 21: 1, 22: 1, 45: 1, 46: 1, 47: 1 };

  function xmlTags(xml, tag) {
    var re = new RegExp('<' + tag + '(\\s[^>]*?)?(/>|>([\\s\\S]*?)</' + tag + '>)', 'g'), m, out = [];
    while ((m = re.exec(xml))) out.push({ attrs: m[1] || '', inner: m[3] || '' });
    return out;
  }
  function attr(s, k) {
    var m = s.match(new RegExp(k + '="([^"]*)"'));
    return m ? m[1] : null;
  }
  function unesc(s) {
    return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
            .replace(/&apos;/g, "'").replace(/&#(\d+);/g, function (_, d) { return String.fromCharCode(+d); })
            .replace(/&amp;/g, '&');
  }
  function colNum(ref) {
    var m = /^([A-Z]+)/.exec(ref); if (!m) return 0;
    var n = 0, s = m[1];
    for (var i = 0; i < s.length; i++) n = n * 26 + (s.charCodeAt(i) - 64);
    return n - 1;
  }
  function serialToDate(v) {
    var ms = Math.round((v - 25569) * 86400000);
    var d = new Date(ms);
    return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  }

  async function readXlsx(buf) {
    var entries = unzip(buf), map = {};
    for (var i = 0; i < entries.length; i++) {
      var e = entries[i];
      var bytes = e.method === 0 ? e.data : new Uint8Array(await inflateRaw(e.data));
      map[e.name] = new TextDecoder().decode(bytes);
    }
    /* shared strings */
    var sst = [];
    if (map['xl/sharedStrings.xml']) {
      xmlTags(map['xl/sharedStrings.xml'], 'si').forEach(function (si) {
        var txt = '';
        xmlTags(si.inner, 't').forEach(function (t) { txt += unesc(t.inner); });
        sst.push(txt);
      });
    }
    /* which styles are dates */
    var dateXf = {};
    if (map['xl/styles.xml']) {
      var custom = {};
      xmlTags(map['xl/styles.xml'], 'numFmt').forEach(function (f) {
        var id = +attr(f.attrs, 'numFmtId'), code = attr(f.attrs, 'formatCode') || '';
        if (/[dy]/i.test(code) && !/\[/.test(code)) custom[id] = 1;
      });
      var xfs = map['xl/styles.xml'].split('<cellXfs')[1] || '';
      xmlTags(xfs, 'xf').forEach(function (x, i) {
        var id = +(attr(x.attrs, 'numFmtId') || 0);
        if (BUILTIN_DATE[id] || custom[id]) dateXf[i] = 1;
      });
    }
    /* sheet names in order */
    var names = [], rels = {};
    xmlTags(map['xl/_rels/workbook.xml.rels'] || '', 'Relationship').forEach(function (r) {
      rels[attr(r.attrs, 'Id')] = (attr(r.attrs, 'Target') || '').replace(/^\/?xl\//, '').replace(/^\//, '');
    });
    xmlTags(map['xl/workbook.xml'] || '', 'sheet').forEach(function (s) {
      var rid = attr(s.attrs, 'r:id') || attr(s.attrs, 'id');
      names.push({ name: unesc(attr(s.attrs, 'name') || 'Sheet'), path: 'xl/' + (rels[rid] || '') });
    });
    if (!names.length) {
      Object.keys(map).forEach(function (k) {
        if (/^xl\/worksheets\/sheet\d+\.xml$/.test(k)) names.push({ name: k, path: k });
      });
    }

    var sheets = names.map(function (s) {
      var xml = map[s.path] || '';
      var rows = [];
      xmlTags(xml, 'row').forEach(function (r) {
        var ri = +(attr(r.attrs, 'r') || rows.length + 1) - 1;
        var row = [];
        xmlTags(r.inner, 'c').forEach(function (c) {
          var ref = attr(c.attrs, 'r') || '', ci = ref ? colNum(ref) : row.length;
          var ty = attr(c.attrs, 't'), st = +(attr(c.attrs, 's') || -1);
          var v = null;
          if (ty === 'inlineStr') {
            v = ''; xmlTags(c.inner, 't').forEach(function (t) { v += unesc(t.inner); });
          } else {
            var vt = xmlTags(c.inner, 'v')[0];
            var raw = vt ? unesc(vt.inner) : null;
            if (raw === null || raw === '') v = null;
            else if (ty === 's') v = sst[+raw] !== undefined ? sst[+raw] : '';
            else if (ty === 'str' || ty === 'e') v = raw;
            else if (ty === 'b') v = raw === '1';
            else {
              var num = Number(raw);
              v = (dateXf[st] && isFinite(num) && num > 20000 && num < 80000) ? serialToDate(num) : num;
            }
          }
          row[ci] = v;
        });
        rows[ri] = row;
      });
      for (var i = 0; i < rows.length; i++) if (!rows[i]) rows[i] = [];
      return { name: s.name, rows: rows };
    });
    return { sheets: sheets };
  }

  /* ========================== XLS (BIFF8) in ========================= */
  function readXls(buf) {
    var u8 = new Uint8Array(buf), dv = new DataView(buf);
    if (dv.getUint32(0, false) !== 0xD0CF11E0) throw new Error('not an xls');
    var ssz = 1 << dv.getUint16(0x1E, true);
    var msz = 1 << dv.getUint16(0x20, true);
    var dirStart = dv.getUint32(0x30, true);
    var cutoff = dv.getUint32(0x38, true);
    var miniStart = dv.getUint32(0x3C, true);
    var difStart = dv.getUint32(0x44, true);
    var difCnt = dv.getUint32(0x48, true);
    var sec = function (i) { return 512 + i * ssz; };

    /* FAT */
    var fatSecs = [];
    for (var i = 0; i < 109; i++) {
      var s = dv.getUint32(0x4C + i * 4, true);
      if (s === 0xFFFFFFFF) break;
      fatSecs.push(s);
    }
    var dp = difStart;
    for (var d = 0; d < difCnt && dp !== 0xFFFFFFFF && dp !== 0xFFFFFFFE; d++) {
      var base = sec(dp), per = ssz / 4 - 1;
      for (var j = 0; j < per; j++) {
        var v = dv.getUint32(base + j * 4, true);
        if (v !== 0xFFFFFFFF) fatSecs.push(v);
      }
      dp = dv.getUint32(base + per * 4, true);
    }
    var FAT = [];
    fatSecs.forEach(function (fs) {
      var b = sec(fs);
      for (var k = 0; k < ssz / 4; k++) FAT.push(dv.getUint32(b + k * 4, true));
    });

    function chain(start) {
      var out = [], c = start, guard = 0;
      while (c !== 0xFFFFFFFE && c !== 0xFFFFFFFF && c < FAT.length && guard++ < 1e6) { out.push(c); c = FAT[c]; }
      return out;
    }
    function readChain(start, size) {
      var ch = chain(start), out = new Uint8Array(ch.length * ssz);
      ch.forEach(function (s, i) { out.set(u8.subarray(sec(s), sec(s) + ssz), i * ssz); });
      return size ? out.subarray(0, size) : out;
    }

    /* directory */
    var dir = readChain(dirStart), entries = [];
    for (var o = 0; o + 128 <= dir.length; o += 128) {
      var nl = dir[o + 0x40] | (dir[o + 0x41] << 8);
      var nm = '';
      for (var c2 = 0; c2 < nl - 2; c2 += 2) nm += String.fromCharCode(dir[o + c2] | (dir[o + c2 + 1] << 8));
      entries.push({
        name: nm, type: dir[o + 0x42],
        start: new DataView(dir.buffer, dir.byteOffset + o + 0x74, 4).getUint32(0, true),
        size: new DataView(dir.buffer, dir.byteOffset + o + 0x78, 4).getUint32(0, true)
      });
    }
    var rootE = entries[0];

    /* miniFAT */
    var MFAT = [], miniStream = null;
    if (miniStart !== 0xFFFFFFFE) {
      var mf = readChain(miniStart);
      var mdv = new DataView(mf.buffer, mf.byteOffset, mf.length);
      for (var m = 0; m < mf.length / 4; m++) MFAT.push(mdv.getUint32(m * 4, true));
      miniStream = readChain(rootE.start, rootE.size);
    }
    function readMini(start, size) {
      var out = new Uint8Array(size), got = 0, c = start, guard = 0;
      while (c !== 0xFFFFFFFE && got < size && guard++ < 1e6) {
        var take = Math.min(msz, size - got);
        out.set(miniStream.subarray(c * msz, c * msz + take), got);
        got += take; c = MFAT[c];
      }
      return out;
    }

    var wb = null;
    for (var e2 = 0; e2 < entries.length; e2++) {
      if (entries[e2].type === 2 && /^(Workbook|Book)$/i.test(entries[e2].name)) { wb = entries[e2]; break; }
    }
    if (!wb) throw new Error('no Workbook stream');
    var stream = wb.size < cutoff && miniStream ? readMini(wb.start, wb.size) : readChain(wb.start, wb.size);
    return parseBiff(stream);
  }

  function parseBiff(st) {
    var dv = new DataView(st.buffer, st.byteOffset, st.length);
    var p = 0, recs = [];
    while (p + 4 <= st.length) {
      var id = dv.getUint16(p, true), len = dv.getUint16(p + 2, true);
      recs.push({ id: id, off: p + 4, len: len });
      p += 4 + len;
    }
    function u16(o) { return dv.getUint16(o, true); }
    function u32(o) { return dv.getUint32(o, true); }
    function f64(o) { return dv.getFloat64(o, true); }
    function str8(o, n, wide) {
      var s = '';
      if (wide) for (var i = 0; i < n; i++) s += String.fromCharCode(u16(o + i * 2));
      else for (var j = 0; j < n; j++) s += String.fromCharCode(st[o + j]);
      return s;
    }

    /* ---- SST, with CONTINUE handling ---- */
    var sst = [];
    for (var r = 0; r < recs.length; r++) {
      if (recs[r].id !== 0x00FC) continue;
      var chunks = [recs[r]];
      for (var k = r + 1; k < recs.length && recs[k].id === 0x003C; k++) chunks.push(recs[k]);
      var cur = 0, o = chunks[0].off + 8;
      var endOf = function (i) { return chunks[i].off + chunks[i].len; };
      var uniq = u32(chunks[0].off + 4);
      function need(n) {                       // move to the next CONTINUE when exhausted
        while (cur < chunks.length - 1 && o + n > endOf(cur)) { cur++; o = chunks[cur].off; }
      }
      for (var s2 = 0; s2 < uniq && cur < chunks.length; s2++) {
        need(3);
        var cch = u16(o); o += 2;
        var fl = st[o]; o += 1;
        var wide = !!(fl & 1), rich = !!(fl & 8), ext = !!(fl & 4);
        var runs = 0, cbExt = 0;
        if (rich) { runs = u16(o); o += 2; }
        if (ext) { cbExt = u32(o); o += 4; }
        var txt = '', left = cch;
        while (left > 0) {
          var room = Math.floor((endOf(cur) - o) / (wide ? 2 : 1));
          var take = Math.min(left, room);
          txt += str8(o, take, wide);
          o += take * (wide ? 2 : 1);
          left -= take;
          if (left > 0) {
            cur++; if (cur >= chunks.length) break;
            o = chunks[cur].off;
            wide = !!(st[o] & 1); o += 1;      // each CONTINUE restates the width
          }
        }
        if (runs) { need(runs * 4); o += runs * 4; }
        if (cbExt) { o += cbExt; }
        sst.push(txt);
      }
      r += chunks.length - 1;
    }

    /* ---- date styles ---- */
    var fmts = {}, xfFmt = [];
    recs.forEach(function (rc) {
      if (rc.id === 0x041E) {                                   // FORMAT
        var id = u16(rc.off), cch = u16(rc.off + 2), fl = st[rc.off + 4];
        fmts[id] = str8(rc.off + 5, cch, !!(fl & 1));
      } else if (rc.id === 0x00E0) {                            // XF
        xfFmt.push(u16(rc.off + 2));
      }
    });
    function isDateXf(ix) {
      var f = xfFmt[ix];
      if (f === undefined) return false;
      if (BUILTIN_DATE[f]) return true;
      var code = fmts[f];
      return !!(code && /[dy]/i.test(code) && !/\[/.test(code));
    }

    /* ---- sheets ---- */
    var bounds = [];
    recs.forEach(function (rc) {
      if (rc.id !== 0x0085) return;                             // BOUNDSHEET
      var pos = u32(rc.off), cch = st[rc.off + 6], fl = st[rc.off + 7];
      bounds.push({ pos: pos, name: str8(rc.off + 8, cch, !!(fl & 1)) });
    });
    var bofIdx = recs.map(function (rc, i) { return rc.id === 0x0809 ? i : -1; }).filter(function (i) { return i >= 0; });

    function cellVal(ix, num) {
      if (isDateXf(ix) && isFinite(num) && num > 20000 && num < 80000) return serialToDate(num);
      return num;
    }
    function rkVal(v) {
      var isInt = v & 2, div = v & 1, n;
      if (isInt) n = v >> 2;
      else {
        var b = new ArrayBuffer(8), d2 = new DataView(b);
        d2.setUint32(4, v & 0xFFFFFFFC, true);
        n = d2.getFloat64(0, true);
      }
      return div ? n / 100 : n;
    }

    var sheets = bounds.length ? bounds.map(function (b, i) {
      var startRec = 0;
      for (var q = 0; q < bofIdx.length; q++) if (recs[bofIdx[q]].off - 4 >= b.pos) { startRec = bofIdx[q]; break; }
      if (!startRec && bofIdx[i + 1] !== undefined) startRec = bofIdx[i + 1];
      var rows = [];
      for (var z = startRec + 1; z < recs.length; z++) {
        var rc = recs[z];
        if (rc.id === 0x0809) break;                            // next sheet
        var rw, cl, xf;
        if (rc.id === 0x00FD) {                                 // LABELSST
          rw = u16(rc.off); cl = u16(rc.off + 2);
          set(rows, rw, cl, sst[u32(rc.off + 6)] || '');
        } else if (rc.id === 0x0203) {                          // NUMBER
          rw = u16(rc.off); cl = u16(rc.off + 2); xf = u16(rc.off + 4);
          set(rows, rw, cl, cellVal(xf, f64(rc.off + 6)));
        } else if (rc.id === 0x027E) {                          // RK
          rw = u16(rc.off); cl = u16(rc.off + 2); xf = u16(rc.off + 4);
          set(rows, rw, cl, cellVal(xf, rkVal(u32(rc.off + 6) | 0)));
        } else if (rc.id === 0x00BD) {                          // MULRK
          rw = u16(rc.off); var c1 = u16(rc.off + 2);
          var n = (rc.len - 6) / 6;
          for (var q2 = 0; q2 < n; q2++) {
            var xo = rc.off + 4 + q2 * 6;
            set(rows, rw, c1 + q2, cellVal(u16(xo), rkVal(u32(xo + 2) | 0)));
          }
        } else if (rc.id === 0x0006) {                          // FORMULA
          rw = u16(rc.off); cl = u16(rc.off + 2); xf = u16(rc.off + 4);
          if (st[rc.off + 12] === 0xFF && st[rc.off + 13] === 0xFF) {
            if (st[rc.off + 6] === 1) set(rows, rw, cl, st[rc.off + 8] === 1);
            else if (st[rc.off + 6] === 3) set(rows, rw, cl, '');
          } else set(rows, rw, cl, cellVal(xf, f64(rc.off + 6)));
        } else if (rc.id === 0x0204) {                          // LABEL
          rw = u16(rc.off); cl = u16(rc.off + 2);
          var cch2 = u16(rc.off + 6), fl2 = st[rc.off + 8];
          set(rows, rw, cl, str8(rc.off + 9, cch2, !!(fl2 & 1)));
        } else if (rc.id === 0x00BE || rc.id === 0x0201) {       // MULBLANK / BLANK
          /* nothing */
        }
      }
      for (var y = 0; y < rows.length; y++) if (!rows[y]) rows[y] = [];
      return { name: b.name, rows: rows };
    }) : [];
    return { sheets: sheets };
  }
  function set(rows, r, c, v) {
    if (!rows[r]) rows[r] = [];
    rows[r][c] = v;
  }

  /* =============================== CSV =============================== */
  function parseCsv(text) {
    var rows = [], row = [], cur = '', q = false;
    var sep = (text.split('\n')[0].split(';').length > text.split('\n')[0].split(',').length) ? ';' : ',';
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (q) {
        if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; }
        else cur += ch;
      } else if (ch === '"') q = true;
      else if (ch === sep) { row.push(cast(cur)); cur = ''; }
      else if (ch === '\n') { row.push(cast(cur)); rows.push(row); row = []; cur = ''; }
      else if (ch !== '\r') cur += ch;
    }
    if (cur !== '' || row.length) { row.push(cast(cur)); rows.push(row); }
    return { sheets: [{ name: 'CSV', rows: rows }] };
  }
  function cast(s) {
    s = s.trim();
    if (s === '') return null;
    var n = Number(s.replace(/,/g, ''));
    if (s !== '' && isFinite(n) && /^-?[\d,]*\.?\d+$/.test(s)) return n;
    return s;
  }

  /* ============================== dispatch =========================== */
  function read(file) {
    return new Promise(function (res, rej) {
      var fr = new FileReader();
      fr.onerror = function () { rej(fr.error); };
      fr.onload = async function () {
        try {
          var buf = fr.result, u8 = new Uint8Array(buf);
          if (u8[0] === 0x50 && u8[1] === 0x4B) res(await readXlsx(buf));
          else if (u8[0] === 0xD0 && u8[1] === 0xCF) res(readXls(buf));
          else res(parseCsv(new TextDecoder('utf-8').decode(buf)));
        } catch (e) { rej(e); }
      };
      fr.readAsArrayBuffer(file);
    });
  }

  /* ============================= XLSX out ============================ */
  var XESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) { return XESC[c]; })
                    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '');
  }
  function colName(i) {
    var s = '';
    i++;
    while (i > 0) { var m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = (i - m - 1) / 26; }
    return s;
  }
  function dateSerial(d) {
    return Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000) + 25569);
  }

  /* style ids: 0 body · 1 header · 2 date · 3 amount · 4 int · 5 total-amount
                6 bold · 7 percent · 8 total-text */
  var STYLES =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<numFmts count="3">' +
      '<numFmt numFmtId="164" formatCode="dd\\-mmm\\-yyyy"/>' +
      '<numFmt numFmtId="165" formatCode="#,##0.00"/>' +
      '<numFmt numFmtId="166" formatCode="#,##0"/>' +
    '</numFmts>' +
    '<fonts count="3">' +
      '<font><sz val="11"/><name val="Calibri"/></font>' +
      '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>' +
      '<font><b/><sz val="11"/><name val="Calibri"/></font>' +
    '</fonts>' +
    '<fills count="3">' +
      '<fill><patternFill patternType="none"/></fill>' +
      '<fill><patternFill patternType="gray125"/></fill>' +
      '<fill><patternFill patternType="solid"><fgColor rgb="FF16314F"/><bgColor indexed="64"/></patternFill></fill>' +
    '</fills>' +
    '<borders count="2">' +
      '<border><left/><right/><top/><bottom/><diagonal/></border>' +
      '<border><left/><right/><top style="thin"><color rgb="FF999999"/></top><bottom style="double"><color rgb="FF999999"/></bottom><diagonal/></border>' +
    '</borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    '<cellXfs count="9">' +
      '<xf numFmtId="0"   fontId="0" fillId="0" borderId="0" applyAlignment="1"><alignment vertical="center"/></xf>' +
      '<xf numFmtId="0"   fontId="1" fillId="2" borderId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>' +
      '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>' +
      '<xf numFmtId="165" fontId="0" fillId="0" borderId="0" applyNumberFormat="1"/>' +
      '<xf numFmtId="166" fontId="0" fillId="0" borderId="0" applyNumberFormat="1"/>' +
      '<xf numFmtId="165" fontId="2" fillId="0" borderId="1" applyNumberFormat="1" applyFont="1" applyBorder="1"/>' +
      '<xf numFmtId="0"   fontId="2" fillId="0" borderId="0" applyFont="1"/>' +
      '<xf numFmtId="10"  fontId="0" fillId="0" borderId="0" applyNumberFormat="1"/>' +
      '<xf numFmtId="0"   fontId="2" fillId="0" borderId="1" applyFont="1" applyBorder="1"/>' +
    '</cellXfs>' +
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
    '</styleSheet>';

  /* tabs: [{name, head:[…], rows:[[…]], colStyle:[…], widths:[…], totalRow:bool, freeze:bool, plain:bool}]
     plain: no formatting at all — header like any row, no column widths, no number formats, no frozen row, no filter, no total styling (dates keep a date format) */
  function xlsxFiles(tabs) {
    var sheetXml = tabs.map(function (tab, ti) {
      var head = tab.head || [];
      var cs = tab.colStyle || [];
      var widths = tab.widths || head.map(function (h, i) {
        var w = String(h == null ? '' : h).length + 4;
        (tab.rows || []).slice(0, 200).forEach(function (r) {
          var v = r[i]; var L = v instanceof Date ? 12 : String(v == null ? '' : v).length + 2;
          if (L > w) w = L;
        });
        return Math.min(Math.max(w, 9), 46);
      });
      var out = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
        '<sheetViews><sheetView workbookViewId="0"' + (ti === 0 ? ' tabSelected="1"' : '') + '>' +
        (tab.freeze === false || tab.plain ? '' : '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>') +
        '</sheetView></sheetViews>' +
        '<sheetFormatPr defaultRowHeight="15"/>' +
        (tab.plain || !widths.length ? '' : '<cols>' + widths.map(function (w, i) {
          return '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>';
        }).join('') + '</cols>') + '<sheetData>';

      function cell(v, ci, ri, forceStyle) {
        var ref = colName(ci) + (ri + 1);
        var s = tab.plain ? 0 : forceStyle !== undefined ? forceStyle : (cs[ci] || 0);   /* plain: no widths, no number formats, no header style */
        if (v === null || v === undefined || v === '') return '<c r="' + ref + '" s="' + s + '"/>';
        if (v instanceof Date) return '<c r="' + ref + '" s="' + (s || 2) + '"><v>' + dateSerial(v) + '</v></c>';
        if (typeof v === 'number' && isFinite(v)) return '<c r="' + ref + '" s="' + s + '"><v>' + v + '</v></c>';
        if (typeof v === 'boolean') return '<c r="' + ref + '" s="' + s + '" t="b"><v>' + (v ? 1 : 0) + '</v></c>';
        return '<c r="' + ref + '" s="' + s + '" t="inlineStr"><is><t xml:space="preserve">' + esc(v) + '</t></is></c>';
      }

      var ri = 0;
      if (head.length) {
        out += (tab.plain ? '<row r="1">' : '<row r="1" ht="30" customHeight="1">') +
               head.map(function (h, i) { return cell(String(h == null ? '' : h), i, 0, tab.plain ? 0 : 1); }).join('') +
               '</row>';
        ri = 1;
      }
      (tab.rows || []).forEach(function (r) {
        var isTot = tab.totalRow && !tab.plain && ri === (tab.rows.length - 1 + (head.length ? 1 : 0));
        out += '<row r="' + (ri + 1) + '">' + r.map(function (v, i) {
          var st = isTot ? (typeof v === 'number' ? 5 : 8) : undefined;
          return cell(v, i, ri, st);
        }).join('') + '</row>';
        ri++;
      });
      out += '</sheetData>';
      if (head.length && tab.autofilter !== false && !tab.plain) {
        out += '<autoFilter ref="A1:' + colName(Math.max(head.length - 1, 0)) + (ri || 1) + '"/>';
      }
      out += '</worksheet>';
      return out;
    });

    var files = [
      { name: '[Content_Types].xml', data:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
        '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
        tabs.map(function (t, i) {
          return '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>';
        }).join('') +
        '</Types>' },
      { name: '_rels/.rels', data:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
        '</Relationships>' },
      { name: 'xl/workbook.xml', data:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' +
        tabs.map(function (t, i) {
          var nm = String(t.name || ('Sheet' + (i + 1))).replace(/[\\\/\?\*\[\]:]/g, ' ').slice(0, 31);
          return '<sheet name="' + esc(nm) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>';
        }).join('') + '</sheets></workbook>' },
      { name: 'xl/_rels/workbook.xml.rels', data:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        tabs.map(function (t, i) {
          return '<Relationship Id="rId' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>';
        }).join('') +
        '<Relationship Id="rId' + (tabs.length + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
        '</Relationships>' },
      { name: 'xl/styles.xml', data: STYLES }
    ];
    sheetXml.forEach(function (x, i) { files.push({ name: 'xl/worksheets/sheet' + (i + 1) + '.xml', data: x }); });
    return files;
  }
  function write(tabs, filename) {
    var blob = zipStore(xlsxFiles(tabs));
    if (filename) save(blob, filename);
    return blob;
  }
  /* the same workbook, compressed — far smaller for big sheets (falls back to stored) */
  async function writeZ(tabs, filename) {
    var files = xlsxFiles(tabs), blob;
    try { blob = await zipDeflate(files); } catch (e) { blob = zipStore(files); }
    if (filename) save(blob, filename);
    return blob;
  }
  async function zipDeflate(files) {
    if (typeof CompressionStream === 'undefined') return zipStore(files);
    var parts = [], central = [], off = 0;
    for (var i = 0; i < files.length; i++) {
      var f = files[i], name = TE.encode(f.name);
      var data = typeof f.data === 'string' ? TE.encode(f.data) : f.data;
      var crc = crc32(data);
      var comp = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
      var lh = new Uint8Array(30 + name.length), dv = new DataView(lh.buffer);
      dv.setUint32(0, 0x04034B50, true);
      dv.setUint16(4, 20, true);
      dv.setUint16(6, 0x0800, true);          // UTF-8 names
      dv.setUint16(8, 8, true);               // deflate
      dv.setUint32(14, crc, true);
      dv.setUint32(18, comp.length, true);
      dv.setUint32(22, data.length, true);
      dv.setUint16(26, name.length, true);
      lh.set(name, 30);
      parts.push(lh, comp);
      var cd = new Uint8Array(46 + name.length), cv = new DataView(cd.buffer);
      cv.setUint32(0, 0x02014B50, true);
      cv.setUint16(4, 20, true); cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, 8, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, comp.length, true);
      cv.setUint32(24, data.length, true);
      cv.setUint16(28, name.length, true);
      cv.setUint32(42, off, true);
      cd.set(name, 46);
      central.push(cd);
      off += lh.length + comp.length;
    }
    var cs = central.reduce(function (s, c) { return s + c.length; }, 0);
    var end = new Uint8Array(22), ev = new DataView(end.buffer);
    ev.setUint32(0, 0x06054B50, true);
    ev.setUint16(8, files.length, true);
    ev.setUint16(10, files.length, true);
    ev.setUint32(12, cs, true);
    ev.setUint32(16, off, true);
    var blobParts = parts.concat(central); blobParts.push(end);
    return new Blob(blobParts, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }

  function csv(rows, filename) {
    var txt = '﻿' + rows.map(function (r) {
      return r.map(function (v) {
        if (v === null || v === undefined) return '';
        if (v instanceof Date) return (root.KFO ? KFO.dmy(v) : v.toISOString().slice(0, 10));
        var s = String(v);
        return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
      }).join(',');
    }).join('\r\n');
    var blob = new Blob([txt], { type: 'text/csv;charset=utf-8' });
    if (filename) save(blob, filename);
    return blob;
  }

  function save(blob, filename) {
    /* a published artifact hands the file over through the downloads
       capability; a page served from GitHub Pages uses a plain anchor */
    if (root.claude && typeof root.claude.use === 'function') {
      root.claude.use('downloads').then(function (d) {
        if (!d) return anchor(blob, filename);
        return d.save({ filename: filename, data: blob }).catch(function (e) {
          if (e && e.code === 'declined') return;
          anchor(blob, filename);
        });
      }).catch(function () { anchor(blob, filename); });
      return;
    }
    anchor(blob, filename);
  }
  function anchor(blob, filename) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }

  /* ===================== sheet-style grid + column picker ============= */
  /* opts: {el, head:[{key,label,type,width}], rows:[obj], name, totals:[keys]} */
  function grid(opts) {
    var host = typeof opts.el === 'string' ? document.querySelector(opts.el) : opts.el;
    var cols = opts.head.slice();
    var hidden = {};
    try {
      var sv = JSON.parse(localStorage.getItem('kfo.cols.' + (opts.id || opts.name || 'g')) || '{}');
      hidden = sv || {};
    } catch (e) {}
    var rows = opts.rows || [];

    function visible() { return cols.filter(function (c) { return !hidden[c.key]; }); }
    function fmt(v, ty) {
      if (v === null || v === undefined || v === '') return '';
      if (ty === 'money') return root.KFO ? KFO.money(v) : v;
      if (ty === 'date') return root.KFO ? KFO.dmy(v) : v;
      if (ty === 'int') return root.KFO ? KFO.num(v) : v;
      return String(v);
    }
    function persist() {
      try { localStorage.setItem('kfo.cols.' + (opts.id || opts.name || 'g'), JSON.stringify(hidden)); } catch (e) {}
    }

    host.innerHTML =
      '<div class="k-toolbar">' +
        '<details class="sg-cols"><summary class="k-btn k-btn-sm">' +
          (root.KFO ? KFO.t('columns') : 'Columns') + ' <span class="k-chip sg-n"></span></summary>' +
          '<div class="sg-pick"></div></details>' +
        '<span class="k-spacer"></span>' +
        '<span class="k-sm k-faint sg-count"></span>' +
        '<button class="k-btn k-btn-sm sg-csv" type="button">CSV</button>' +
        '<button class="k-btn k-btn-sm k-btn-primary sg-xlsx" type="button">Excel</button>' +
      '</div>' +
      '<div class="k-card"><div class="k-tablewrap sg-wrap"></div></div>';

    var pick = host.querySelector('.sg-pick');
    pick.innerHTML = cols.map(function (c) {
      return '<label class="sg-opt"><input type="checkbox" data-k="' + c.key + '"' +
             (hidden[c.key] ? '' : ' checked') + '> <span>' + c.label + '</span></label>';
    }).join('');
    pick.addEventListener('change', function (e) {
      var k = e.target.getAttribute('data-k'); if (!k) return;
      if (e.target.checked) delete hidden[k]; else hidden[k] = 1;
      persist(); draw();
    });

    function table() {
      var vs = visible();
      var th = '<thead><tr>' + vs.map(function (c) {
        return '<th' + (c.type === 'money' || c.type === 'int' ? ' class="k-n"' : '') + '>' + c.label + '</th>';
      }).join('') + '</tr></thead>';
      var body = rows.map(function (r) {
        return '<tr>' + vs.map(function (c) {
          var cls = (c.type === 'money' || c.type === 'int') ? ' class="k-n"'
                  : (c.type === 'date' ? ' class="k-num k-sm"' : '');
          var v = typeof c.get === 'function' ? c.get(r) : r[c.key];
          return '<td' + cls + '>' + (c.html ? c.html(r) : fmt(v, c.type)) + '</td>';
        }).join('') + '</tr>';
      }).join('');
      var tot = '';
      if (opts.totals && opts.totals.length && rows.length) {
        tot = '<tfoot><tr>' + vs.map(function (c, i) {
          if (opts.totals.indexOf(c.key) >= 0) {
            var s = rows.reduce(function (a, r) {
              var v = typeof c.get === 'function' ? c.get(r) : r[c.key];
              return a + (Number(v) || 0);
            }, 0);
            return '<td class="k-n"><b>' + fmt(s, c.type || 'money') + '</b></td>';
          }
          return '<td>' + (i === 0 ? '<b>' + (root.KFO ? KFO.t('total') : 'Total') + '</b>' : '') + '</td>';
        }).join('') + '</tr></tfoot>';
      }
      return '<table class="k-table sg-table">' + th + '<tbody>' + body + '</tbody>' + tot + '</table>';
    }

    function matrix() {
      var vs = visible();
      var out = [vs.map(function (c) { return c.label; })];
      rows.forEach(function (r) {
        out.push(vs.map(function (c) {
          var v = typeof c.get === 'function' ? c.get(r) : r[c.key];
          if (c.type === 'money' || c.type === 'int') return v === null || v === undefined || v === '' ? null : Number(v);
          if (c.type === 'date') return root.KFO ? KFO.toDate(v) : v;
          return v === null || v === undefined ? '' : String(v);
        }));
      });
      return { head: out[0], rows: out.slice(1), colStyle: vs.map(function (c) {
        return c.type === 'date' ? 2 : c.type === 'money' ? 3 : c.type === 'int' ? 4 : 0;
      }) };
    }

    function draw() {
      host.querySelector('.sg-wrap').innerHTML = rows.length
        ? table()
        : '<div class="k-empty">' + (root.KFO ? KFO.t('no_data') : 'No data') + '</div>';
      host.querySelector('.sg-n').textContent = visible().length + '/' + cols.length;
      host.querySelector('.sg-count').textContent = rows.length + ' ' + (root.KFO ? KFO.t('rows') : 'rows');
    }

    host.querySelector('.sg-csv').addEventListener('click', function () {
      var m = matrix();
      csv([m.head].concat(m.rows), (opts.name || 'export') + '.csv');
    });
    host.querySelector('.sg-xlsx').addEventListener('click', function () {
      var m = matrix();
      var tab = { name: opts.sheetName || opts.name || 'Sheet1', head: m.head, rows: m.rows, colStyle: m.colStyle };
      if (opts.totals && opts.totals.length) {
        var vs = visible();
        tab.rows = tab.rows.concat([vs.map(function (c, i) {
          if (opts.totals.indexOf(c.key) >= 0) {
            return rows.reduce(function (a, r) {
              var v = typeof c.get === 'function' ? c.get(r) : r[c.key];
              return a + (Number(v) || 0);
            }, 0);
          }
          return i === 0 ? 'TOTAL' : null;
        })]);
        tab.totalRow = true;
      }
      write([tab], (opts.name || 'export') + '.xlsx');
    });

    draw();
    return {
      set: function (r) { rows = r || []; draw(); },
      rows: function () { return rows; },
      matrix: matrix,
      hidden: function () { return Object.keys(hidden); },
      redraw: draw
    };
  }

  root.SHEET = { read: read, write: write, writeZ: writeZ, csv: csv, grid: grid, save: save, zipStore: zipStore, zipDeflate: zipDeflate, unzip: unzip, inflateRaw: inflateRaw, readXls: readXls };
})(typeof window !== 'undefined' ? window : self);
