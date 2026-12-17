/* NBE Reconciliation · RTN tab (Jimy, 2026-12-17)
   After step 2, every bank statement line on the reconciled value date(s)
   whose description has "Reversal", "Returned" or "Refusal" (POS and Online), e.g.
     "Reversal of outgoing domestic transfer through the corporate payments app …"
   is listed here. "Download REC + RTN" gives back the uploaded REC file with one
   more tab, RTN, next to the merchant statement:
     Transaction Date · Value Date · Transaction Reference No. · Description ·
     Currency · Dr · Cr · MID (empty, filled by hand)
   The REC's own tabs are copied byte for byte (only the workbook's tab list,
   relations and one date style are added), so nothing in them changes.
   Fill the MIDs and upload that file as the REC: the Finance email attaches the
   REC as uploaded, RTN tab included. Uses window.NBE, ../sheet.js. */
(function () {
  'use strict';
  var RTN = /\b(revers\w*|return\w*|refus\w*)\b/i;   /* Refusal of outgoing transfer too (Jimy, 2026-12-17) */
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var $ = function (i) { return document.getElementById(i); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var two = function (n) { return (n < 10 ? '0' : '') + n; };
  var dd = function (iso) { if (!iso) return ''; var p = iso.split('-'); return p[2] + ' ' + MON[+p[1] - 1] + ' ' + p[0]; };
  var fm = function (c) { var a = Math.abs(c), i = Math.floor(a / 100); return String(i).replace(/\B(?=(\d{3})+(?!\d))/g, ',') + '.' + two(a % 100); };
  var HEAD = ['Transaction Date', 'Value Date', 'Transaction Reference No.', 'Description', 'Currency', 'Dr', 'Cr', 'MID'];
  var X = { last: null, lines: [] };

  /* the reversal / returned bank lines on the value dates this reconciliation covers */
  function lines(last) {
    if (!last || !last.bk) return [];
    var vds = {}; (last.res || []).forEach(function (R) { if (R.vd) vds[R.vd] = 1; });
    var seen = {}, out = [];
    (last.bk.lines || []).concat(last.bk.other || []).forEach(function (l) {
      if (!vds[l.vd] || !RTN.test(String(l.desc || ''))) return;
      var k = l.ref + '|' + l.vd + '|' + l.amt; if (seen[k]) return; seen[k] = 1;
      out.push(l);
    });
    return out.sort(function (a, b) { return a.td < b.td ? -1 : a.td > b.td ? 1 : a.ref < b.ref ? -1 : 1; });
  }
  function rows(list) {
    return list.map(function (l) {
      return [l.td || l.vd, l.vd, String(l.ref || ''), String(l.desc || ''), l.cur || 'EGP', l.amt < 0 ? -l.amt / 100 : null, l.amt > 0 ? l.amt / 100 : null, ''];
    });
  }

  /* ---------- add one tab to an existing .xlsx, leaving its other parts as they are ---------- */
  var xe = function (s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
  var colName = function (i) { var s = ''; i++; while (i) { var m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
  var serial = function (iso) { var p = iso.split('-'); return Math.round(Date.UTC(+p[0], +p[1] - 1, +p[2]) / 864e5) + 25569; };
  function sheetXml(head, body, dateXf) {
    var x = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>';
    [head].concat(body).forEach(function (r, ri) {
      x += '<row r="' + (ri + 1) + '">' + r.map(function (v, ci) {
        var ref = colName(ci) + (ri + 1);
        if (v === null || v === undefined || v === '') return '';
        if (ri > 0 && ci < 2) return '<c r="' + ref + '" s="' + dateXf + '"><v>' + serial(v) + '</v></c>';
        if (typeof v === 'number') return '<c r="' + ref + '"><v>' + v + '</v></c>';
        return '<c r="' + ref + '" t="inlineStr"><is><t xml:space="preserve">' + xe(v) + '</t></is></c>';
      }).join('') + '</row>';
    });
    return x + '</sheetData></worksheet>';
  }
  async function addTab(buf, name, head, body) {
    var ents = SHEET.unzip(buf), files = [], by = {}, td = new TextDecoder(), te = new TextEncoder();
    for (var i = 0; i < ents.length; i++) {
      var e = ents[i], data = e.method === 0 ? e.data : new Uint8Array(await SHEET.inflateRaw(e.data));
      files.push({ name: e.name, data: data }); by[e.name] = files[files.length - 1];
    }
    var txt = function (n) { return by[n] ? td.decode(by[n].data) : null; };
    var put = function (n, s) { if (by[n]) by[n].data = te.encode(s); else { by[n] = { name: n, data: te.encode(s) }; files.push(by[n]); } };
    var wb = txt('xl/workbook.xml'), rels = txt('xl/_rels/workbook.xml.rels'), ct = txt('[Content_Types].xml'), st = txt('xl/styles.xml');
    if (!wb || !rels || !ct) throw new Error('the REC file is not a workbook this page can add a tab to');
    var names = []; wb.replace(/<(?:\w+:)?sheet\b[^>]*\bname="([^"]*)"/g, function (_, n) { names.push(n.toUpperCase()); return _; });
    if (names.indexOf(name.toUpperCase()) >= 0) throw new Error('the REC file already has an ' + name + ' tab');
    var n = 1; while (by['xl/worksheets/sheet' + n + '.xml']) n++;
    var part = 'xl/worksheets/sheet' + n + '.xml';
    var ids = []; wb.replace(/\bsheetId="(\d+)"/g, function (_, d) { ids.push(+d); return _; });
    var sid = Math.max.apply(null, ids.concat([0])) + 1, rid = 'rIdRtn' + sid;
    /* a date style (built-in format 15, d-mmm-yy) appended to the workbook's own styles */
    var dateXf = 0;
    if (st && /<cellXfs\b[^>]*>/.test(st)) {
      var cnt = (st.match(/<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/) || ['', ''])[1].match(/<xf\b/g);
      dateXf = cnt ? cnt.length : 0;
      st = st.replace(/<cellXfs\b([^>]*)>([\s\S]*?)<\/cellXfs>/, function (_, a, inner) {
        return '<cellXfs' + a.replace(/\bcount="\d+"/, 'count="' + (dateXf + 1) + '"') + '>' + inner + '<xf numFmtId="15" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs>';
      });
      put('xl/styles.xml', st);
    }
    var pfx = (wb.match(/<(\w+:)?sheets\b/) || [])[1] || '';
    wb = wb.replace(new RegExp('</' + pfx + 'sheets>'), '<' + pfx + 'sheet xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" name="' + xe(name) + '" sheetId="' + sid + '" r:id="' + rid + '"/></' + pfx + 'sheets>');
    put('xl/workbook.xml', wb);
    put('xl/_rels/workbook.xml.rels', rels.replace('</Relationships>', '<Relationship Id="' + rid + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="/xl/worksheets/sheet' + n + '.xml"/></Relationships>'));
    put('[Content_Types].xml', ct.replace('</Types>', '<Override PartName="/' + part + '" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'));
    put(part, sheetXml(head, body, dateXf));
    return SHEET.zipDeflate ? SHEET.zipDeflate(files) : SHEET.zipStore(files);
  }

  function recFiles(last) {
    var fz = window.NBE && NBE.state.f[last.ch];
    return ((fz && fz.rm) || []).filter(function (fe) { return fe.file && /\.xlsx$/i.test(fe.name); });
  }
  function paint(last) {
    var box = $('nbRtn'); if (!box) return;
    X.last = last; X.lines = lines(last);
    if (!X.lines.length) { box.innerHTML = ''; return; }
    var recs = recFiles(last), cr = 0, dr = 0;
    X.lines.forEach(function (l) { if (l.amt > 0) cr += l.amt; else dr -= l.amt; });
    var show = X.lines.slice(0, 50);
    box.innerHTML = '<div class="k-card"><div class="k-card-h"><div><div class="k-eyebrow">Bank statement · reversals and returns</div><b style="font-size:13.5px">RTN · ' + X.lines.length + ' line' + (X.lines.length > 1 ? 's' : '') +
      (cr ? ' · Cr ' + fm(cr) : '') + (dr ? ' · Dr ' + fm(dr) : '') + '</b></div><span class="k-spacer"></span>' +
      (recs.length ? recs.map(function (fe, i) { return '<button class="k-btn k-btn-primary" type="button" data-rtn="' + i + '">Download REC + RTN' + (recs.length > 1 ? ' · ' + esc(fe.name) : '') + '</button>'; }).join(' ')
        : '<span class="k-sm k-faint">Add the REC as .xlsx to get it with the RTN tab.</span>') + '</div>' +
      '<div class="k-card-b" style="padding-top:0"><div class="k-sm k-faint" style="margin-bottom:8px">The RTN tab is added next to the REC’s tabs with an empty MID column. Fill the MIDs, then upload that file as the REC: the Finance email sends it as uploaded.</div>' +
      '<div class="k-tablewrap"><table class="k-table"><thead><tr><th>Posted</th><th>Value date</th><th>Reference</th><th>Description</th><th class="k-n">Dr</th><th class="k-n">Cr</th></tr></thead><tbody>' +
      show.map(function (l) { return '<tr><td>' + dd(l.td) + '</td><td>' + dd(l.vd) + '</td><td class="k-num">' + esc(l.ref) + '</td><td style="white-space:normal;overflow-wrap:anywhere">' + esc(l.desc) + '</td><td class="k-n">' + (l.amt < 0 ? fm(-l.amt) : '') + '</td><td class="k-n">' + (l.amt > 0 ? fm(l.amt) : '') + '</td></tr>'; }).join('') +
      (show.length < X.lines.length ? '<tr><td colspan="6" class="k-sm k-faint">+ ' + (X.lines.length - show.length) + ' more in the RTN tab</td></tr>' : '') +
      '</tbody></table></div></div></div>';
    box.querySelectorAll('[data-rtn]').forEach(function (b) {
      b.addEventListener('click', async function () {
        var fe = recFiles(X.last)[+b.getAttribute('data-rtn')]; if (!fe) return;
        b.disabled = true;
        try {
          var blob = await addTab(await fe.file.arrayBuffer(), 'RTN', HEAD, rows(X.lines));
          SHEET.save(blob, fe.name);
          KFO.log('REC + RTN tab', fe.name + ' · ' + X.lines.length + ' reversal/returned line' + (X.lines.length > 1 ? 's' : ''));
          KFO.toast('Downloaded. Fill the MIDs in the RTN tab, then upload it as the REC.');
        } catch (e) { KFO.toast('RTN tab not added: ' + (e.message || e), 'bad'); }
        b.disabled = false;
      });
    });
  }
  window.NBRTN = { paint: paint, lines: lines, addTab: addTab, HEAD: HEAD, RTN: RTN };
})();
