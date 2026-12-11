
/* =====================================================================
   AxisPay — the AxisPay part of the retired Morning Settlement tool.
   Same bank sheet (same writer, same columns, same file name), same fee,
   same email; plus a record of every day and a guard against sending
   the sheet twice. Money is kept in piasters (integers) throughout.
   ===================================================================== */
(function () {
'use strict';

/* --------------------------- xlsx writer ---------------------------
   Ported unchanged from Morning Settlement, so the file the bank gets is
   the file it was getting.                                              */
var enc = new TextEncoder();
var CRC_TABLE = (function () {
  var t = new Uint32Array(256);
  for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1); t[n] = c >>> 0; }
  return t;
})();
function crc32(u8) { var c = 0xFFFFFFFF; for (var i = 0; i < u8.length; i++) c = CRC_TABLE[(c ^ u8[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
async function pipe(u8, ts) { var stream = new Blob([u8]).stream().pipeThrough(ts); return new Uint8Array(await new Response(stream).arrayBuffer()); }
var canDeflate = typeof CompressionStream !== 'undefined';
var deflateRaw = function (u8) { return pipe(u8, new CompressionStream('deflate-raw')); };
async function zip(entries) {
  var now = new Date();
  var dosTime = ((now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)) & 0xFFFF;
  var dosDate = (((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xFFFF;
  var parts = [], central = [], offset = 0;
  for (var ei = 0; ei < entries.length; ei++) {
    var e = entries[ei];
    var raw = typeof e.data === 'string' ? enc.encode(e.data) : e.data;
    var crc = crc32(raw), method = 0, body = raw;
    if (canDeflate && raw.length > 128) {
      try { var cmp = await deflateRaw(raw); if (cmp.length < raw.length) { method = 8; body = cmp; } } catch (_) { /* keep stored */ }
    }
    var nb = enc.encode(e.name);
    var lh = new Uint8Array(30 + nb.length), l = new DataView(lh.buffer);
    l.setUint32(0, 0x04034b50, true); l.setUint16(4, 20, true); l.setUint16(6, 0x0800, true); l.setUint16(8, method, true);
    l.setUint16(10, dosTime, true); l.setUint16(12, dosDate, true); l.setUint32(14, crc, true);
    l.setUint32(18, body.length, true); l.setUint32(22, raw.length, true); l.setUint16(26, nb.length, true);
    lh.set(nb, 30);
    var ch = new Uint8Array(46 + nb.length), c = new DataView(ch.buffer);
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
    c.setUint16(10, method, true); c.setUint16(12, dosTime, true); c.setUint16(14, dosDate, true); c.setUint32(16, crc, true);
    c.setUint32(20, body.length, true); c.setUint32(24, raw.length, true); c.setUint16(28, nb.length, true);
    c.setUint32(42, offset, true);
    ch.set(nb, 46);
    parts.push(lh, body); central.push(ch);
    offset += lh.length + body.length;
  }
  var cdSize = central.reduce(function (s, x) { return s + x.length; }, 0);
  var end = new Uint8Array(22), ed = new DataView(end.buffer);
  ed.setUint32(0, 0x06054b50, true); ed.setUint16(8, entries.length, true); ed.setUint16(10, entries.length, true);
  ed.setUint32(12, cdSize, true); ed.setUint32(16, offset, true);
  var out = new Uint8Array(offset + cdSize + 22), q = 0;
  parts.forEach(function (x) { out.set(x, q); q += x.length; });
  central.forEach(function (x) { out.set(x, q); q += x.length; });
  out.set(end, q);
  return out;
}
function xmlEsc(s) {
  return String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function colName(i) { var s = ''; i += 1; while (i > 0) { var m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; }
function centsToXml(c) {
  var neg = c < 0; c = Math.abs(c);
  var ip = Math.floor(c / 100), fp = c % 100, s = String(ip);
  if (fp) s += '.' + String(fp).padStart(2, '0').replace(/0$/, '');
  return (neg ? '-' : '') + s;
}
async function writeXlsx(spec) {
  var styleKeys = Object.keys(spec.styles || {});
  var fonts = [], fontIdx = {};
  var fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'], fillIdx = {};
  var fontXml = function (f) { return '<font>' + (f.bold ? '<b/>' : '') + '<sz val="' + (f.size || 11) + '"/><color rgb="FF000000"/><name val="' + xmlEsc(f.font || 'Calibri') + '"/><family val="2"/></font>'; };
  var getFont = function (st) { var x = fontXml(st); if (!(x in fontIdx)) { fontIdx[x] = fonts.length; fonts.push(x); } return fontIdx[x]; };
  var getFill = function (rgb) { if (!rgb) return 0; if (!(rgb in fillIdx)) { fillIdx[rgb] = fills.length; fills.push('<fill><patternFill patternType="solid"><fgColor rgb="' + rgb + '"/><bgColor indexed="64"/></patternFill></fill>'); } return fillIdx[rgb]; };
  getFont({ font: spec.font || 'Calibri' });
  var xfs = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'], xfIdx = {};
  styleKeys.forEach(function (k) {
    var st = Object.assign({ font: spec.font || 'Calibri' }, spec.styles[k]);
    var fid = getFont(st), flid = getFill(st.fill), nf = st.numFmt || 0;
    var al = st.h ? '<alignment horizontal="' + st.h + '"/>' : '';
    xfIdx[k] = xfs.length;
    xfs.push('<xf numFmtId="' + nf + '" fontId="' + fid + '" fillId="' + flid + '" borderId="0" xfId="0"' + (nf ? ' applyNumberFormat="1"' : '') + (fid ? ' applyFont="1"' : '') + (flid ? ' applyFill="1"' : '') + (al ? ' applyAlignment="1">' + al + '</xf>' : '/>'));
  });
  var stylesXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="' + fonts.length + '">' + fonts.join('') + '</fonts><fills count="' + fills.length + '">' + fills.join('') + '</fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="' + xfs.length + '">' + xfs.join('') + '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles><dxfs count="0"/><tableStyles count="0" defaultTableStyle="TableStyleMedium2" defaultPivotStyle="PivotStyleLight16"/></styleSheet>';
  var sst = [], sstIdx = new Map();
  var si = function (s) { if (!sstIdx.has(s)) { sstIdx.set(s, sst.length); sst.push(s); } return sstIdx.get(s); };
  var maxCol = 0, refs = 0, rowsXml = [];
  spec.rows.forEach(function (row, r) {
    var cells = [];
    row.forEach(function (cell, ci) {
      if (!cell || cell.v === null || cell.v === undefined || cell.v === '') {
        if (cell && cell.s && cell.keepStyle) cells.push('<c r="' + colName(ci) + (r + 1) + '" s="' + (xfIdx[cell.s] || 0) + '"/>');
        return;
      }
      maxCol = Math.max(maxCol, ci + 1); refs++;
      var ref = colName(ci) + (r + 1), s = cell.s ? ' s="' + (xfIdx[cell.s] || 0) + '"' : '';
      if (cell.money) cells.push('<c r="' + ref + '"' + s + '><v>' + centsToXml(cell.v) + '</v></c>');
      else if (typeof cell.v === 'number') cells.push('<c r="' + ref + '"' + s + '><v>' + cell.v + '</v></c>');
      else cells.push('<c r="' + ref + '"' + s + ' t="s"><v>' + si(String(cell.v)) + '</v></c>');
    });
    rowsXml.push('<row r="' + (r + 1) + '">' + cells.join('') + '</row>');
  });
  var lastCol = Math.max(maxCol, (spec.cols || []).length, 1);
  var dim = 'A1:' + colName(lastCol - 1) + Math.max(spec.rows.length, 1);
  var colsXml = (spec.cols || []).map(function (w, i) { return '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>'; }).join('');
  var sheetXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><dimension ref="' + dim + '"/><sheetViews><sheetView workbookViewId="0"/></sheetViews><sheetFormatPr defaultRowHeight="14.4"/>' + (colsXml ? '<cols>' + colsXml + '</cols>' : '') + '<sheetData>' + rowsXml.join('') + '</sheetData><pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/></worksheet>';
  var sstXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="' + refs + '" uniqueCount="' + sst.length + '">' + sst.map(function (s) { return '<si><t xml:space="preserve">' + xmlEsc(s) + '</t></si>'; }).join('') + '</sst>';
  var isoNow = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  return zip([
    { name: '[Content_Types].xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>' },
    { name: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>' },
    { name: 'docProps/core.xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:creator>AxisPay</dc:creator><cp:lastModifiedBy>AxisPay</cp:lastModifiedBy><dcterms:created xsi:type="dcterms:W3CDTF">' + isoNow + '</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">' + isoNow + '</dcterms:modified></cp:coreProperties>' },
    { name: 'docProps/app.xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"><Application>Microsoft Excel</Application><DocSecurity>0</DocSecurity><ScaleCrop>false</ScaleCrop><HeadingPairs><vt:vector size="2" baseType="variant"><vt:variant><vt:lpstr>Worksheets</vt:lpstr></vt:variant><vt:variant><vt:i4>1</vt:i4></vt:variant></vt:vector></HeadingPairs><TitlesOfParts><vt:vector size="1" baseType="lpstr"><vt:lpstr>' + xmlEsc(spec.sheetName) + '</vt:lpstr></vt:vector></TitlesOfParts><LinksUpToDate>false</LinksUpToDate><SharedDoc>false</SharedDoc><HyperlinksChanged>false</HyperlinksChanged><AppVersion>16.0300</AppVersion></Properties>' },
    { name: 'xl/workbook.xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView xWindow="0" yWindow="0" windowWidth="23040" windowHeight="9384"/></bookViews><sheets><sheet name="' + xmlEsc(spec.sheetName) + '" sheetId="1" r:id="rId1"/></sheets><calcPr calcId="191029"/></workbook>' },
    { name: 'xl/_rels/workbook.xml.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>' },
    { name: 'xl/worksheets/sheet1.xml', data: sheetXml },
    { name: 'xl/styles.xml', data: stylesXml },
    { name: 'xl/sharedStrings.xml', data: sstXml }
  ]);
}
var C = function (v, s) { return (v === null || v === undefined || v === '') ? null : { v: v, s: s }; };
var M = function (cents, s) { return { v: cents, s: s, money: true }; };
/** The AxisPay bank sheet, exactly as Morning Settlement built it. */
function sheetAxis(cfg, cents) {
  return {
    sheetName: 'Sheet1', font: 'Calibri', cols: [9.44, 30, 21, 14, 17.55, 16.78, 9.78, 5.44],
    styles: { t: { h: 'center', numFmt: 49 }, m: { h: 'center', numFmt: 4 } },
    rows: [
      ['NationalID', 'CreditorName', 'CreditorAccountNumber', 'CreditorBank', 'CreditorBankBranch', 'TransactionAmount', 'Comments', 'Email'].map(function (h) { return C(h, 't'); }),
      [null, C(cfg.name, 't'), C(cfg.account, 't'), C(cfg.swift, 't'), null, M(cents, 'm'), null, null]
    ]
  };
}

/* --------------------------- money & dates --------------------------- */
function fm(c) {
  var neg = c < 0; c = Math.abs(c);
  return (neg ? '-' : '') + Math.floor(c / 100).toLocaleString('en-US') + '.' + String(c % 100).padStart(2, '0');
}
var fmShort = function (c) { return fm(c).replace(/\.00$/, ''); };
function amountWords(c) { return c % 100000000 === 0 ? (c / 100000000) + 'M' : fmShort(c); }
/** "22m", "500k", "22,000,000", "22000000.50" -> piasters; null when empty, undefined when not an amount. */
function parseAmount(v) {
  var s = String(v || '').trim().toLowerCase().replace(/[,\s]/g, '').replace(/egp|le|l\.e\.?/g, '');
  if (!s) return null;
  var mult = 1;
  if (/m$/.test(s)) { mult = 1000000; s = s.slice(0, -1); } else if (/k$/.test(s)) { mult = 1000; s = s.slice(0, -1); }
  if (!/^\d+(\.\d+)?$/.test(s)) return undefined;
  var parts = s.split('.'), ip = parts[0], fp = (parts[1] || '');
  /* exact decimal arithmetic: no float rounding on the money itself */
  if (mult === 1) {
    var cents = Number(ip) * 100 + Number((fp + '00').slice(0, 2));
    if (fp.length > 2 && fp[2] >= '5') cents += 1;
    return cents;
  }
  return Math.round(parseFloat(s) * mult * 100);
}
var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
var WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
var dFromIso = function (iso) { var p = iso.split('-').map(Number); return new Date(Date.UTC(p[0], p[1] - 1, p[2])); };
var weekday = function (iso) { return dFromIso(iso).getUTCDay(); };
function dateLabel(iso, dot) { var d = dFromIso(iso); return String(d.getUTCDate()).padStart(2, '0') + ' ' + MONTHS[d.getUTCMonth()] + (dot ? '.' : '') + ' ' + d.getUTCFullYear(); }
function todayCairo() {
  try {
    var p = {};
    new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' })
      .formatToParts(new Date()).forEach(function (x) { p[x.type] = x.value; });
    return p.year + '-' + p.month + '-' + p.day;
  } catch (e) { var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
}
var nowHM = function () { return KFO.cairo().slice(11, 16); };

/* ------------------------------ storage ------------------------------ */
var SKEY = 'axispay.settings.v1', DKEY = 'axispay.days.v1';
var MS_SETTINGS = 'morningSettlement.settings.v1', MS_DAY = 'morningSettlement.day.v1';
var DEF = { name: 'AxisPay for Electronic Payments', account: '60010951645', swift: 'BCBIEGCXXXX', feeRate: 0.65, weekend: [5, 6], holidays: [],
            limits: { firstDays: 10, firstDaily: 3000000000, firstWeekend: 5000000000, restDaily: 2500000000, restWeekend: 4500000000, step: 100000000 } };
var read = function (k, f) { try { var s = localStorage.getItem(k); return s ? JSON.parse(s) : f; } catch (e) { return f; } };
var write = function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } };

/* First run: carry over what Morning Settlement held — the beneficiary,
   the holidays, and the last AxisPay day it recorded.                   */
function migrate() {
  if (read(SKEY, null)) return;
  var s = Object.assign({}, DEF), ms = read(MS_SETTINGS, null);
  if (ms && typeof ms === 'object') {
    if (ms.axis) ['name', 'account', 'swift', 'feeRate'].forEach(function (k) { if (ms.axis[k] !== undefined && ms.axis[k] !== '') s[k] = ms.axis[k]; });
    if (Array.isArray(ms.holidays)) s.holidays = ms.holidays.slice();
    if (Array.isArray(ms.weekend)) s.weekend = ms.weekend.slice();
  }
  write(SKEY, s);
  var day = read(MS_DAY, null), days = read(DKEY, {});
  if (day && day.date && day.daily && day.daily.axisAmount && !days[day.date]) {
    var sent = day.daily.axisSent;
    days[day.date] = { cents: day.daily.axisAmount, by: '', setAt: '',
      downloads: sent ? [{ at: sent.at || '', cents: sent.cents || day.daily.axisAmount, by: '', from: 'Morning Settlement' }] : [] };
    write(DKEY, days);
  }
}
migrate();
var settings = Object.assign({}, DEF, read(SKEY, {}));
settings.limits = Object.assign({}, DEF.limits, settings.limits || {});
var days = read(DKEY, {});
var saveDays = function () { write(DKEY, days); };
var saveSettings = function () { write(SKEY, settings); };

/* ------------------------------ state ------------------------------ */
var $ = function (id) { return document.getElementById(id); };
var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
var cur = todayCairo();
var fee = function (c) { return c ? Math.round(c * Number(settings.feeRate) / 100) : 0; };
var isHoliday = function (iso) { return settings.holidays.indexOf(iso) >= 0; };
var isWeekend = function (iso) { return settings.weekend.indexOf(weekday(iso)) >= 0; };
var who = function () { var s = KFO.session(); return s ? s.email : ''; };
var dayRec = function () { return days[cur] || null; };
var lastDownload = function (d) { return d && d.downloads && d.downloads.length ? d.downloads[d.downloads.length - 1] : null; };
var mailFor = function (c) {
  return { subj: 'BM PF SETTLEMENT ' + dateLabel(cur, true),
           body: 'Dear Team,\n\nWe have submitted a transfer to AxisPay for an amount of ' + amountWords(c) + '; our fee is ' + fmShort(fee(c)) + '.' };
};
var fileName = function () { return 'Axispay transfer ' + dateLabel(cur) + '.xlsx'; };

/* ------------------------------ render ------------------------------ */
function render(keepInput) {
  var d = dayRec(), c = d ? d.cents : 0, dl = lastDownload(d);
  $('day').value = cur;
  $('dayInfo').textContent = WEEKDAYS[weekday(cur)] + ' · ' + dateLabel(cur);
  if (!keepInput) $('amt').value = c ? fm(c) : '';
  renderCalc();
  $('fee').textContent = c ? fm(fee(c)) : '—';
  $('feeRate').textContent = String(settings.feeRate);

  var st;
  if (isHoliday(cur) || isWeekend(cur)) st = '<span class="k-badge k-badge-mute">' + (isHoliday(cur) ? 'Bank holiday' : 'Weekend') + '</span>';
  else if (dl && dl.cents !== c) st = '<span class="k-badge k-badge-bad">Changed after download</span>';
  else if (dl) st = '<span class="k-badge k-badge-ok">Sheet downloaded ' + esc(dl.at) + '</span>';
  else if (c) st = '<span class="k-badge k-badge-warn">Ready to send</span>';
  else st = '<span class="k-badge k-badge-mute">No amount</span>';
  $('status').innerHTML = st;

  var notes = [];
  if (isHoliday(cur) || isWeekend(cur)) notes.push('<div class="k-note bad">' + WEEKDAYS[weekday(cur)] + ' ' + esc(dateLabel(cur)) + ' is ' + (isHoliday(cur) ? 'a bank holiday' : 'a weekend day') + '. AxisPay is not sent on holidays.</div>');
  if (dl && dl.cents !== c) notes.push('<div class="k-note bad">You downloaded the AxisPay sheet for <b class="k-num">' + fm(dl.cents || 0) + '</b> at ' + esc(dl.at) + '; the amount is now <b class="k-num">' + fm(c || 0) + '</b>. Upload only one AxisPay sheet.</div>');
  else if (dl) notes.push('<div class="k-note ok">AxisPay sheet for this date downloaded at ' + esc(dl.at) + (dl.by ? ' by ' + esc(dl.by) : '') + (d.downloads.length > 1 ? ' — downloaded ' + d.downloads.length + ' times. Upload only one.' : '.') + '</div>');
  $('notes').innerHTML = notes.join('');

  $('download').disabled = !c;
  $('copyMail').disabled = !c;
  $('clearDay').hidden = !d;
  $('mail').hidden = !c;
  if (c) { var m = mailFor(c); $('mailSubj').textContent = m.subj; $('mailBody').textContent = m.body; }

  $('benef').innerHTML = '<dt>Name</dt><dd style="font-family:var(--k-font)">' + esc(settings.name) + '</dd><dt>Account</dt><dd>' + esc(settings.account) +
    '</dd><dt>SWIFT</dt><dd>' + esc(settings.swift) + '</dd><dt>Fee</dt><dd>' + esc(settings.feeRate) + '%</dd>';
  renderMonth();
}

function months() {
  var set = {}; Object.keys(days).forEach(function (k) { set[k.slice(0, 7)] = 1; }); set[cur.slice(0, 7)] = 1;
  return Object.keys(set).sort().reverse();
}
function renderMonth() {
  var sel = $('month'), keep = sel.value || cur.slice(0, 7);
  sel.innerHTML = months().map(function (m) {
    var p = m.split('-'); return '<option value="' + m + '">' + MONTHS[+p[1] - 1] + ' ' + p[0] + '</option>';
  }).join('');
  sel.value = months().indexOf(keep) >= 0 ? keep : cur.slice(0, 7);
  var mon = sel.value;
  var rows = Object.keys(days).filter(function (k) { return k.slice(0, 7) === mon && days[k].cents; }).sort().reverse();
  var tot = 0, ftot = 0, sent = 0;
  rows.forEach(function (k) { tot += days[k].cents; ftot += fee(days[k].cents); if (lastDownload(days[k])) sent++; });
  var p = mon.split('-');
  $('monthLabel').textContent = MONTHS[+p[1] - 1] + ' ' + p[0] + ' · total sent to AxisPay';
  $('monthTotal').textContent = fm(tot);
  $('monthMeta').textContent = rows.length ? rows.length + ' day' + (rows.length === 1 ? '' : 's') + ' · fee ' + fm(ftot) + ' · ' + sent + ' sheet' + (sent === 1 ? '' : 's') + ' downloaded' : 'No transfers this month';
  $('hist').innerHTML = rows.length ? '<table class="k-table"><thead><tr><th>Date</th><th>Day</th><th class="k-n">Balance</th><th class="k-n">Amount</th><th class="k-n">Fee</th><th>Sheet</th><th>By</th></tr></thead><tbody>' +
    rows.map(function (k) {
      var r = days[k], dl = lastDownload(r);
      return '<tr' + (k === cur ? ' style="background:var(--k-accent-soft)"' : '') + '><td class="k-num">' + esc(dateLabel(k)) + '</td><td class="k-dim">' + WEEKDAYS[weekday(k)].slice(0, 3) +
        '</td><td class="k-n k-dim">' + (r.balance != null ? fm(r.balance) : '') + '</td><td class="k-n">' + fm(r.cents) + '</td><td class="k-n k-dim">' + fm(fee(r.cents)) + '</td><td>' +
        (dl ? (dl.cents !== r.cents ? '<span class="k-badge k-badge-bad">changed</span>' : '<span class="k-badge k-badge-ok">' + esc(dl.at) + '</span>') + (r.downloads.length > 1 ? ' <span class="k-badge k-badge-warn">×' + r.downloads.length + '</span>' : '') : '<span class="k-badge k-badge-mute">not yet</span>') +
        '</td><td class="k-sm k-dim">' + esc((dl && dl.by) || r.by || '') + '</td></tr>';
    }).join('') + '</tbody><tfoot><tr><td colspan="2">Total</td><td class="k-n">' + fm(tot) + '</td><td class="k-n">' + fm(ftot) + '</td><td colspan="2"></td></tr></tfoot></table>'
    : '<div class="k-empty">No transfers recorded for this month.</div>';
}

/* ------------------------------ top-up calculator ------------------------------
   AxisPay must hold a set balance each morning (Axis Daily Transfer Limits):
   days 1–10 of the month 30M on a working day, 50M before a weekend; from the
   11th 25M and 45M. The transfer tops their portal balance up to that target,
   rounded UP to a whole million, so they never start the day short.
   "Weekend" = the next day is a Friday/Saturday or a bank holiday, because
   AxisPay is not sent on those days and today's transfer must cover them.   */
var addDays = function (iso, n) { var d = dFromIso(iso); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
var offDay = function (iso) { return isWeekend(iso) || isHoliday(iso); };
function targetFor(iso, kind) {
  var L = settings.limits, first = dFromIso(iso).getUTCDate() <= Number(L.firstDays);
  var wk = kind === 'weekend' ? true : kind === 'daily' ? false : (offDay(iso) || offDay(addDays(iso, 1)));
  return { cents: first ? (wk ? L.firstWeekend : L.firstDaily) : (wk ? L.restWeekend : L.restDaily),
           weekend: wk, band: first ? 'days 1–' + L.firstDays : 'day ' + (Number(L.firstDays) + 1) + ' to month end' };
}
/** target − balance, rounded up to the step (1M); never negative. */
function topUp(targetC, balanceC, stepC) {
  var gap = targetC - balanceC;
  if (gap <= 0) return 0;
  stepC = stepC > 0 ? stepC : 100;
  return Math.ceil(gap / stepC) * stepC;
}
var calcKind = 'auto';
function renderCalc() {
  var d = dayRec(), bal = parseAmount($('bal').value);
  var t = targetFor(cur, calcKind);
  $('calcTarget').textContent = fm(t.cents);
  $('calcWhy').textContent = (t.weekend ? 'Weekend' : 'Working day') + ' · ' + t.band + (calcKind === 'auto' && t.weekend && !offDay(cur) ? ' · next day is off' : '');
  if (bal === null || bal === undefined) {
    $('calcOut').textContent = '—'; $('calcMath').textContent = bal === undefined ? 'Type the balance like 9,200,000 or 9.2m' : 'Type the balance shown on the AxisPay portal';
    $('useCalc').disabled = true; return;
  }
  var step = Number(settings.limits.step) || 100000000, need = topUp(t.cents, bal, step);
  $('calcOut').textContent = fm(need);
  $('calcMath').textContent = need ? fm(t.cents) + ' − ' + fm(bal) + ' = ' + fm(t.cents - bal) + ' → rounded up to ' + fm(need)
                                   : 'Balance already covers the target. No transfer needed.';
  $('useCalc').disabled = !need || (d && d.cents === need);
  $('useCalc').textContent = need ? 'Use ' + fmShort(need) : 'Use';
}
function useCalc() {
  var bal = parseAmount($('bal').value); if (bal === null || bal === undefined) return;
  var t = targetFor(cur, calcKind), need = topUp(t.cents, bal, Number(settings.limits.step) || 100000000);
  if (!need) return;
  setAmount(need);
  var d = days[cur]; if (d) { d.balance = bal; d.target = t.cents; saveDays(); }
  KFO.log('Top-up calculated', 'balance ' + fm(bal) + ' · target ' + fm(t.cents) + ' · transfer ' + fm(need));
  render();
}

/* ------------------------------ actions ------------------------------ */
function setAmount(v) {
  var d = days[cur] || { cents: 0, downloads: [] };
  if (v === null) {
    if (!days[cur]) return;
    if (d.downloads.length) { KFO.toast('This day already has a downloaded sheet. Use "Clear this day" to remove it.', 'warn'); render(); return; }
    delete days[cur]; saveDays(); KFO.log('Amount cleared', dateLabel(cur)); render(); return;
  }
  if (d.cents === v) { render(); return; }
  d.cents = v; d.by = who(); d.setAt = KFO.cairo();
  days[cur] = d; saveDays();
  KFO.log('Amount set', fm(v) + ' EGP for ' + dateLabel(cur));
  render();
  KFO.toast('AxisPay amount: ' + fm(v));
}
async function download() {
  var d = dayRec(); if (!d || !d.cents) return;
  var dl = lastDownload(d);
  if (dl) {
    var same = dl.cents === d.cents;
    var msg = same ? 'The AxisPay sheet for ' + dateLabel(cur) + ' was already downloaded at ' + dl.at + '.\n\nUploading it twice pays AxisPay twice. Download it again anyway?'
                   : 'A sheet for ' + fm(dl.cents) + ' was downloaded at ' + dl.at + '; the amount is now ' + fm(d.cents) + '.\n\nUpload only ONE of them. Download the new sheet?';
    if (!confirm(msg)) return;
  }
  if (isHoliday(cur) || isWeekend(cur)) {
    if (!confirm(dateLabel(cur) + ' is ' + (isHoliday(cur) ? 'a bank holiday' : 'a weekend day') + '. AxisPay is not sent on holidays. Download anyway?')) return;
  }
  var bytes = await writeXlsx(sheetAxis(settings, d.cents));
  var a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  a.download = fileName(); document.body.appendChild(a); a.click();
  setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  d.downloads.push({ at: nowHM(), ts: Date.now(), cents: d.cents, by: who() });
  saveDays();
  KFO.log('Bank sheet downloaded', fm(d.cents) + ' EGP · ' + fileName() + (dl ? ' · again' : ''));
  render();
}
async function copyMail() {
  var d = dayRec(); if (!d || !d.cents) return;
  var m = mailFor(d.cents), text = 'Subject: ' + m.subj + '\n\n' + m.body;
  try { await navigator.clipboard.writeText(text); KFO.toast('Email copied'); }
  catch (e) { KFO.toast('Copy blocked by the browser — select the text below instead', 'warn'); }
  KFO.log('Email copied', m.subj);
}
function exportMonth() {
  var mon = $('month').value;
  var rows = Object.keys(days).filter(function (k) { return k.slice(0, 7) === mon && days[k].cents; }).sort();
  if (!rows.length) { KFO.toast('Nothing to export for this month', 'warn'); return; }
  var tot = 0, ftot = 0;
  var body = rows.map(function (k) {
    var r = days[k], dl = lastDownload(r); tot += r.cents; ftot += fee(r.cents);
    return [C(dateLabel(k), 't'), C(WEEKDAYS[weekday(k)], 't'), M(r.cents, 'm'), M(fee(r.cents), 'm'), C(dl ? dl.at : '', 't'), C((dl && dl.by) || r.by || '', 't')];
  });
  var spec = { sheetName: 'AxisPay', font: 'Calibri', cols: [14, 12, 18, 14, 12, 30],
    styles: { h: { bold: true, h: 'center' }, t: { h: 'center' }, m: { h: 'right', numFmt: 4 }, tb: { bold: true, h: 'center' }, mb: { bold: true, h: 'right', numFmt: 4 } },
    rows: [['Date', 'Day', 'Amount', 'Kashier fee', 'Sheet downloaded', 'By'].map(function (h) { return C(h, 'h'); })]
      .concat(body).concat([[C('Total', 'tb'), null, M(tot, 'mb'), M(ftot, 'mb'), null, null]]) };
  writeXlsx(spec).then(function (bytes) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    a.download = 'AxisPay ' + mon + '.xlsx'; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
    KFO.log('Month exported', mon);
  });
}

/* ------------------------------ settings ------------------------------ */
function paintHol() {
  $('sHol').innerHTML = settings.holidays.length ? settings.holidays.slice().sort().map(function (h) {
    return '<span class="k-badge k-badge-mute" data-h="' + h + '" title="Remove">' + esc(dateLabel(h)) + ' ✕</span>';
  }).join('') : '<span class="k-sm k-faint">No holidays added.</span>';
}
function openSettings() {
  var Lm = settings.limits; $('lDays').value = Lm.firstDays; $('lFD').value = fmShort(Lm.firstDaily); $('lFW').value = fmShort(Lm.firstWeekend);
  $('lRD').value = fmShort(Lm.restDaily); $('lRW').value = fmShort(Lm.restWeekend); $('lStep').value = fmShort(Lm.step);
  $('sName').value = settings.name; $('sAcct').value = settings.account; $('sSwift').value = settings.swift; $('sFee').value = settings.feeRate;
  paintHol(); $('settings').showModal();
}
function saveSettingsForm() {
  var f = Number(String($('sFee').value).replace(',', '.'));
  if (!(f >= 0 && f < 10)) { KFO.toast('Fee rate looks wrong', 'bad'); return; }
  if (!$('sName').value.trim() || !$('sAcct').value.trim() || !$('sSwift').value.trim()) { KFO.toast('Name, account and SWIFT are all needed', 'bad'); return; }
  var lim = { firstDays: Number($('lDays').value), firstDaily: parseAmount($('lFD').value), firstWeekend: parseAmount($('lFW').value),
              restDaily: parseAmount($('lRD').value), restWeekend: parseAmount($('lRW').value), step: parseAmount($('lStep').value) };
  if (!(lim.firstDays >= 1 && lim.firstDays <= 30 && Math.floor(lim.firstDays) === lim.firstDays)) { KFO.toast('First days must be a whole number from 1 to 30', 'bad'); return; }
  if (['firstDaily', 'firstWeekend', 'restDaily', 'restWeekend', 'step'].some(function (k) { return !lim[k]; })) { KFO.toast('Every limit needs an amount, like 30m', 'bad'); return; }
  settings.limits = lim;
  settings.name = $('sName').value.trim(); settings.account = $('sAcct').value.trim(); settings.swift = $('sSwift').value.trim().toUpperCase(); settings.feeRate = f;
  saveSettings(); KFO.log('Settings changed', settings.name + ' · ' + settings.account + ' · ' + settings.feeRate + '% · limits ' + [lim.firstDaily, lim.firstWeekend, lim.restDaily, lim.restWeekend].map(amountWords).join('/'));
  $('settings').close(); render(); KFO.toast('Settings saved');
}

/* ------------------------------ wiring ------------------------------ */
var bal = $('bal');
bal.addEventListener('input', renderCalc);
bal.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' && !ev.isComposing) { ev.preventDefault(); if (!$('useCalc').disabled) useCalc(); } });
$('calcKind').addEventListener('change', function () { calcKind = $('calcKind').value; renderCalc(); });
$('useCalc').addEventListener('click', useCalc);
var amt = $('amt');
amt.addEventListener('input', function () {
  var v = parseAmount(amt.value);
  amt.setAttribute('aria-invalid', v === undefined ? 'true' : 'false');
  $('fee').textContent = v ? fm(fee(v)) : '—';
});
amt.addEventListener('keydown', function (ev) {
  if (ev.key !== 'Enter' || ev.isComposing) return;
  ev.preventDefault();
  var v = parseAmount(amt.value);
  if (v === undefined) { KFO.toast('Type an amount like 22,000,000 or 22m', 'bad'); return; }
  amt.setAttribute('aria-invalid', 'false');
  setAmount(v || null); amt.blur();
});
amt.addEventListener('blur', function () {
  var v = parseAmount(amt.value), d = dayRec();
  if (v === undefined) return;
  if ((v || 0) !== (d ? d.cents : 0)) setAmount(v || null);
});
var loadBal = function () { var d = dayRec(); $('bal').value = d && d.balance != null ? fm(d.balance) : ''; };
$('day').addEventListener('change', function () { if (/^\d{4}-\d{2}-\d{2}$/.test($('day').value)) { cur = $('day').value; loadBal(); render(); } });
$('download').addEventListener('click', download);
$('copyMail').addEventListener('click', copyMail);
$('export').addEventListener('click', exportMonth);
$('month').addEventListener('change', renderMonth);
$('clearDay').addEventListener('click', function () {
  var d = dayRec(); if (!d) return;
  if (!confirm('Remove the record for ' + dateLabel(cur) + '?' + (d.downloads.length ? '\n\nIts sheet was already downloaded — this only removes the record here.' : ''))) return;
  delete days[cur]; saveDays(); KFO.log('Day cleared', dateLabel(cur)); render();
});
$('openSettings').addEventListener('click', openSettings);
$('sSave').addEventListener('click', saveSettingsForm);
$('sHolAdd').addEventListener('click', function () {
  var v = $('sHolDate').value; if (!v) return;
  if (settings.holidays.indexOf(v) < 0) settings.holidays.push(v);
  saveSettings(); paintHol(); render();
});
$('sHol').addEventListener('click', function (e) {
  var h = e.target.closest('[data-h]'); if (!h) return;
  settings.holidays = settings.holidays.filter(function (x) { return x !== h.getAttribute('data-h'); });
  saveSettings(); paintHol(); render();
});
/* another tab or the portal changed the records */
addEventListener('storage', function (e) {
  if (e.key === DKEY) { days = read(DKEY, {}); render(); }
  if (e.key === SKEY) { settings = Object.assign({}, DEF, read(SKEY, {})); settings.limits = Object.assign({}, DEF.limits, settings.limits || {}); render(); }
});

KFO.mountToggles('#toggles', { lang: false });
if (KFO.embedded) document.body.classList.add('embedded');
var s = KFO.session();
$('who').innerHTML = s ? '<span class="k-avatar">' + esc((s.name || s.email).charAt(0).toUpperCase()) + '</span>' + esc(s.email) : '';
loadBal();
render();

/* exposed for checks */
window.AxisPay = { parseAmount: parseAmount, fee: fee, amountWords: amountWords, dateLabel: dateLabel, sheetAxis: sheetAxis, writeXlsx: writeXlsx, fm: fm, topUp: topUp, targetFor: targetFor };
})();
