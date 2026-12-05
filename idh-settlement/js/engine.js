/*!
 * IDH Settlement - engine (no DOM).
 * Reads the files, builds the BM sheet and the Finance breakdown, and checks that the two are equal.
 * Money is kept as integer micro-pounds, so no amount is ever rounded.
 */
(function (root) {
'use strict';

/* ------------------------------------------------------------------ */
/*  Config - edit here if an account or MID changes                     */
/* ------------------------------------------------------------------ */
var LABS = {                                // no bank account numbers here: this file is public
  MOK:  { key: 'MOK',  label: 'Almokhtabar', mid: 'MID-22603-278', store: 'Almokhtabar lab',
          creditor: 'ALMOKHTABAR FOR MEDICAL LABS', rx: /mokh?tab|مختبر/i },
  BORG: { key: 'BORG', label: 'Alborg', mid: 'MID-22602-427', store: 'Alborg lab',
          creditor: 'ALBORG LABORATORIES', rx: /borg|برج/i }
};
var LAB_KEYS = ['MOK', 'BORG'];            // BM sheet: Almokhtabar block first, Alborg below it
var BM_HEADERS = ['InstructionID', 'EndtoEndId', 'NationalID', 'CreditorName', 'CreditorAccountNumber', 'CreditorBank',
  'CreditorBankBranch', 'TransactionAmount', 'TransactionPurpose', 'Comments', 'Email'];
var SCALE = 1e6;
var COLS = {                                // header names after norm(): lower-case, letters and digits only
  TRX:  { date: ['date'] },
  IDH:  { kmid: ['kashiermid'], natid: ['nationalid'], creditor: ['creditorname'], account: ['creditoraccountnumber'],
          bic: ['creditorbank'], bbranch: ['creditorbankbranch'], amount: ['transactionamount'],
          comments: ['comments', 'comment'], email: ['email'] },
  BANK: { natid: ['nationalid'], creditor: ['creditorname'], account: ['creditoraccountnumber'], bic: ['creditorbank'],
          bbranch: ['creditorbankbranch'], amount: ['transactionamount'], comments: ['comments', 'comment'], email: ['email'] },
  BD:   { mid: ['merchantid'], store: ['storename'], amount: ['amount'] }
};

/* ------------------------------------------------------------------ */
/*  Small helpers                                                       */
/* ------------------------------------------------------------------ */
function norm(s) { return String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9؀-ۿ]/g, ''); }
function clean(v) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim(); }
function toU(v) {
  if (v === null || v === undefined || v === '') return null;
  var n = typeof v === 'number' ? v : parseFloat(String(v).replace(/[^\d.\-]/g, ''));
  return isFinite(n) ? Math.round(n * SCALE) : null;
}
/** 1,941,926.078 - exact, at least 2 decimals, never rounded */
function fa(u) { return (u / SCALE).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 6 }); }
function plain(u) { return String(u / SCALE); }
function pad(n) { return (n < 10 ? '0' : '') + n; }
function iso(y, m, d) { return (y > 1999 && m >= 1 && m <= 12 && d >= 1 && d <= 31) ? y + '-' + pad(m) + '-' + pad(d) : ''; }
function dmy(s) { return s ? s.slice(8, 10) + '/' + s.slice(5, 7) + '/' + s.slice(0, 4) : ''; }
var MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
var MON3 = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function bmDate(s) { return s ? s.slice(8, 10) + '-' + MON3[+s.slice(5, 7) - 1] + '-' + s.slice(2, 4) : ''; }
function toISO(v, XLSX) {
  if (v === null || v === undefined || v === '') return '';
  if (typeof v === 'number') { var d = XLSX && XLSX.SSF.parse_date_code(v); return d ? iso(d.y, d.m, d.d) : ''; }
  var s = clean(v), m;
  if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s))) return iso(+m[1], +m[2], +m[3]);
  if ((m = /^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})/.exec(s))) return iso(+m[3], +m[2], +m[1]);
  return '';
}
/** 2026-11-03 · 04_Nov_2026 · 19-Nov-26 */
function dateFromName(name) {
  var s = String(name || ''), m = /(20\d{2})[-_.](\d{2})[-_.](\d{2})/.exec(s);
  if (m) return iso(+m[1], +m[2], +m[3]);
  var re = /(\d{1,2})[-_ .]?([A-Za-z]{3})[A-Za-z]*[-_ .]?(20\d{2}|\d{2})(?!\d)/g;
  while ((m = re.exec(s)) !== null) {
    var mon = MON[m[2].toLowerCase()];
    if (mon) return iso(m[3].length === 2 ? 2000 + +m[3] : +m[3], mon, +m[1]);
  }
  return '';
}
function mode(a) {
  var c = {}, best = '', n = 0;
  a.forEach(function (x) { if (!x) return; c[x] = (c[x] || 0) + 1; if (c[x] > n) { n = c[x]; best = x; } });
  return best;
}
function labOf(v) {
  var s = clean(v); if (!s) return null;
  var n = norm(s);
  for (var i = 0; i < LAB_KEYS.length; i++) {
    var L = LABS[LAB_KEYS[i]];
    if (n === norm(L.mid) || n === norm(L.creditor) || n === norm(L.store) || n === norm(L.label)) return L.key;
  }
  return null;
}
function labFromName(name) {
  for (var i = 0; i < LAB_KEYS.length; i++) if (LABS[LAB_KEYS[i]].rx.test(name)) return LAB_KEYS[i];
  return null;
}

/* ------------------------------------------------------------------ */
/*  Reading - every sheet / CSV is recognised by its header row         */
/* ------------------------------------------------------------------ */
function kindOf(H) {
  if (H.has('originalamount')) return 'TRX';                                       // settlement: transactions tab
  if (H.has('kashiermid') && H.has('transactionamount')) return 'IDH';             // settlement: IDH tab (2nd tab)
  if (H.has('creditoraccountnumber') && H.has('transactionamount')) return 'BANK'; // BM upload sheet
  if (H.has('merchantid') && H.has('amount') && !H.has('trxid')) return 'BD';      // Finance breakdown
  return null;
}
function tablesFromWorkbook(XLSX, wb, fileName) {
  var out = [];
  wb.SheetNames.forEach(function (sheetName) {
    var ws = wb.Sheets[sheetName];
    if (!ws || !ws['!ref']) { out.push({ fileName: fileName, sheetName: sheetName, kind: null, rows: [] }); return; }
    var aoa = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '', blankrows: true });
    var r0 = XLSX.utils.decode_range(ws['!ref']).s.r, hi = -1, kind = null;
    for (var i = 0; i < Math.min(aoa.length, 15) && !kind; i++) {
      kind = kindOf(new Set((aoa[i] || []).map(norm)));
      if (kind) hi = i;
    }
    if (!kind) { out.push({ fileName: fileName, sheetName: sheetName, kind: null, rows: [] }); return; }
    var headers = aoa[hi].map(clean), hn = headers.map(norm), map = {};
    Object.keys(COLS[kind]).forEach(function (f) { map[f] = hn.findIndex(function (h) { return COLS[kind][f].indexOf(h) >= 0; }); });
    var rows = [];
    for (var j = hi + 1; j < aoa.length; j++) {
      var a = aoa[j];
      if (!a || a.every(function (v) { return clean(v) === ''; })) continue;
      var o = { _row: r0 + j + 1 };
      Object.keys(map).forEach(function (f) { o[f] = map[f] >= 0 ? a[map[f]] : ''; });
      rows.push(o);
    }
    out.push({ fileName: fileName, sheetName: sheetName, kind: kind, headers: headers, rows: rows });
  });
  return out;
}
function tableLab(t) {
  var votes = {};
  t.rows.forEach(function (r) {
    var k = t.kind === 'BD' ? (labOf(r.mid) || labOf(r.store)) : (labOf(r.creditor) || labOf(r.kmid));
    if (k) votes[k] = (votes[k] || 0) + 1;
  });
  var best = Object.keys(votes).sort(function (a, b) { return votes[b] - votes[a]; })[0];
  return best || labFromName(t.fileName + ' ' + t.sheetName);
}
function linesOf(t, fallbackLab) {
  return t.rows.map(function (r) {
    var c = clean(r.comments);
    return {
      lab: labOf(r.creditor) || fallbackLab || null,
      natid: clean(r.natid), creditor: clean(r.creditor), account: clean(r.account), bic: clean(r.bic),
      bbranch: clean(r.bbranch), amt: toU(r.amount), comments: /^\d+\.0+$/.test(c) ? c.replace(/\.0+$/, '') : c,
      email: clean(r.email), src: t.fileName, row: r._row
    };
  });
}

/* ------------------------------------------------------------------ */
/*  Run: BM sheet (uploaded or built) vs breakdown (uploaded or built)  */
/* ------------------------------------------------------------------ */
function run(tables) {
  var by = function (k) { return tables.filter(function (t) { return t.kind === k; }); };
  var bankT = by('BANK'), idhT = by('IDH'), bdT = by('BD'), trxT = by('TRX');
  var issues = [], bm = null, bmSource = '', bd = null, bdSource = '';

  if (bankT.length) {                                   // the BM sheet you will upload wins
    bm = []; bankT.forEach(function (t) { bm = bm.concat(linesOf(t, null)); }); bmSource = 'uploaded';
  } else if (idhT.length) {                             // build it: Almokhtabar block, then Alborg
    var parts = idhT.map(function (t) { return { t: t, lab: tableLab(t), d: dateFromName(t.fileName) }; });
    var seen = {};
    parts.forEach(function (p) {
      var k = p.lab + '|' + p.d;
      if (p.d && seen[k]) issues.push({ code: 'SAME_FILE_TWICE', lab: p.lab, text: 'Same settlement loaded twice: ' + seen[k] + ' and ' + p.t.fileName });
      seen[k] = p.t.fileName;
      if (!p.lab) issues.push({ code: 'LAB_UNKNOWN', text: 'Cannot tell which lab this file is: ' + p.t.fileName });
    });
    parts.sort(function (a, b) {
      return LAB_KEYS.indexOf(a.lab) - LAB_KEYS.indexOf(b.lab) || a.d.localeCompare(b.d) || a.t.fileName.localeCompare(b.t.fileName);
    });
    bm = []; parts.forEach(function (p) { bm = bm.concat(linesOf(p.t, p.lab)); }); bmSource = 'built';
  }

  if (bdT.length) {
    bd = {}; bdSource = 'uploaded';
    bdT.forEach(function (t) {
      t.rows.forEach(function (r) {
        if (/total/i.test(clean(r.mid) + clean(r.store))) return;
        var lab = labOf(r.mid) || labOf(r.store), amt = toU(r.amount);
        if (!lab) { issues.push({ code: 'BD_UNKNOWN', text: 'Breakdown row ' + r._row + ' is not Almokhtabar or Alborg: ' + (clean(r.mid) || clean(r.store)), amount: amt }); return; }
        if (amt === null) { issues.push({ code: 'BD_EMPTY', lab: lab, text: 'Breakdown row ' + r._row + ' has no amount' }); return; }
        if (bd[lab] !== undefined) issues.push({ code: 'BD_TWICE', lab: lab, text: LABS[lab].label + ' appears twice in the breakdown', amount: amt });
        bd[lab] = (bd[lab] || 0) + amt;
      });
    });
  }

  var bmBy = {}, other = [];
  (bm || []).forEach(function (l) {
    if (l.amt === null) { issues.push({ code: 'BM_EMPTY', lab: l.lab, text: 'BM sheet row ' + l.row + ' has no amount' }); return; }
    if (!l.lab) { other.push(l); return; }
    var c = bmBy[l.lab] = bmBy[l.lab] || { lines: 0, amt: 0 };
    c.lines++; c.amt += l.amt;
  });
  LAB_KEYS.forEach(function (k) {                       // each lab is paid to one account: flag a row that differs
    var rows = (bm || []).filter(function (l) { return l.lab === k && l.amt !== null; }), count = {};
    rows.forEach(function (l) { count[l.account] = (count[l.account] || 0) + 1; });
    var main = Object.keys(count).sort(function (a, b) { return count[b] - count[a]; })[0];
    rows.forEach(function (l) {
      if (l.account !== main) issues.push({ code: 'BM_ACCOUNT', lab: k, text: 'BM sheet row ' + l.row + ': ' + LABS[k].label + ' account ' + (l.account || '(empty)') + ' differs from its other rows (' + main + ')', amount: l.amt });
    });
  });
  other.forEach(function (l) {
    issues.push({ code: 'BM_OTHER', text: 'BM sheet row ' + l.row + ' is not an Almokhtabar or Alborg account: ' + (l.creditor || '-') + ' / ' + (l.account || '-'), amount: l.amt });
  });
  if (bm && !bd) {                                      // breakdown for Finance = BM sheet per lab
    bd = {}; bdSource = 'built';
    LAB_KEYS.forEach(function (k) { if (bmBy[k]) bd[k] = bmBy[k].amt; });
  }

  var labs = LAB_KEYS.filter(function (k) { return bmBy[k] || (bd && bd[k] !== undefined); }).map(function (k) {
    var b = bmBy[k] ? bmBy[k].amt : 0, d = bd && bd[k] !== undefined ? bd[k] : null;
    return { lab: k, label: LABS[k].label, mid: LABS[k].mid, store: LABS[k].store, lines: bmBy[k] ? bmBy[k].lines : 0,
      bm: bm ? b : null, bd: d, diff: bm && d !== null ? d - b : null };
  });
  var otherAmt = other.reduce(function (s, l) { return s + l.amt; }, 0);
  var bmTotal = bm ? labs.reduce(function (s, l) { return s + (l.bm || 0); }, 0) + otherAmt : null;
  var bdTotal = bd ? labs.reduce(function (s, l) { return s + (l.bd || 0); }, 0) : null;
  var ready = !!(bm && bd && bm.length);
  var equal = ready && !issues.length && labs.every(function (l) { return l.diff === 0; }) && bdTotal === bmTotal;

  var payout = '', payoutFrom = '';
  bankT.concat(bdT).some(function (t) { var d = dateFromName(t.fileName); if (d) { payout = d; payoutFrom = 'file name'; } return !!d; });
  if (!payout && trxT.length) {
    var ds = []; trxT.forEach(function (t) { t.rows.forEach(function (r) { ds.push(toISO(r.date, root.XLSX)); }); });
    payout = mode(ds); if (payout) payoutFrom = 'settlement Date column';
  }
  return {
    bm: bm || [], bmSource: bmSource, bdSource: bdSource, labs: labs, bmTotal: bmTotal, bdTotal: bdTotal,
    diff: bm && bd ? bdTotal - bmTotal : null, issues: issues, ready: ready, equal: equal,
    payout: payout, payoutFrom: payoutFrom, ignoredSettlement: bmSource === 'uploaded' && idhT.length > 0,
    files: tables.map(function (t) { return t.fileName; }).filter(function (f, i, a) { return a.indexOf(f) === i; })
  };
}
function breakdownRows(res) {
  return res.labs.filter(function (l) { return l.bd !== null; }).map(function (l) {
    return { MerchantID: l.mid, StoreName: l.store, amount: l.bd };
  });
}

/* ------------------------------------------------------------------ */
/*  Writing .xlsx - the yellow BM sheet and the breakdown, same format  */
/*  as the sheets already sent to the bank (no library needed)           */
/* ------------------------------------------------------------------ */
var CRC = (function () {
  var t = [];
  for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(u8) { var c = -1; for (var i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 0xFF] ^ (c >>> 8); return (c ^ -1) >>> 0; }
function utf8(s) { return new TextEncoder().encode(s); }
function zip(files) {                                  // stored (no compression) - every Excel opens it
  var parts = [], central = [], off = 0, d = new Date();
  var dt = ((d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)) & 0xFFFF;
  var dd = (((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()) & 0xFFFF;
  files.forEach(function (f) {
    var name = utf8(f.name), data = utf8(f.data), crc = crc32(data);
    var lh = new Uint8Array(30 + name.length), v = new DataView(lh.buffer);
    v.setUint32(0, 0x04034B50, true); v.setUint16(4, 20, true); v.setUint16(6, 0x0800, true); v.setUint16(8, 0, true);
    v.setUint16(10, dt, true); v.setUint16(12, dd, true); v.setUint32(14, crc, true);
    v.setUint32(18, data.length, true); v.setUint32(22, data.length, true); v.setUint16(26, name.length, true);
    lh.set(name, 30); parts.push(lh, data);
    var cd = new Uint8Array(46 + name.length), w = new DataView(cd.buffer);
    w.setUint32(0, 0x02014B50, true); w.setUint16(4, 20, true); w.setUint16(6, 20, true); w.setUint16(8, 0x0800, true);
    w.setUint16(12, dt, true); w.setUint16(14, dd, true); w.setUint32(16, crc, true);
    w.setUint32(20, data.length, true); w.setUint32(24, data.length, true); w.setUint16(28, name.length, true);
    w.setUint32(42, off, true); cd.set(name, 46); central.push(cd);
    off += lh.length + data.length;
  });
  var size = central.reduce(function (s, c) { return s + c.length; }, 0);
  var end = new Uint8Array(22), e = new DataView(end.buffer);
  e.setUint32(0, 0x06054B50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
  e.setUint32(12, size, true); e.setUint32(16, off, true);
  var all = parts.concat(central, [end]), len = all.reduce(function (s, p) { return s + p.length; }, 0);
  var out = new Uint8Array(len), p = 0;
  all.forEach(function (a) { out.set(a, p); p += a.length; });
  return out;
}
function xmlEsc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
function colName(i) { var s = ''; i++; while (i > 0) { var m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; }
/* styles: 0 plain · 1 yellow text · 2 yellow #,##0.00 · 3 yellow text-format · 4 BD header · 5 BD text · 6 BD #,##0.00 */
var STYLES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
  '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
  '<fonts count="3"><font><sz val="11"/><color rgb="FF000000"/><name val="Aptos Narrow"/><family val="2"/></font>' +
  '<font><sz val="10"/><color rgb="FF000000"/><name val="Calibri"/><family val="2"/></font>' +
  '<font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Calibri"/><family val="2"/></font></fonts>' +
  '<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
  '<fill><patternFill patternType="solid"><fgColor rgb="FFFFFF00"/><bgColor indexed="64"/></patternFill></fill>' +
  '<fill><patternFill patternType="solid"><fgColor rgb="FF6C7687"/><bgColor indexed="64"/></patternFill></fill></fills>' +
  '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  '<cellXfs count="7"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
  '<xf numFmtId="0" fontId="0" fillId="2" borderId="0" xfId="0" applyFill="1"/>' +
  '<xf numFmtId="4" fontId="0" fillId="2" borderId="0" xfId="0" applyFill="1" applyNumberFormat="1"/>' +
  '<xf numFmtId="49" fontId="0" fillId="2" borderId="0" xfId="0" applyFill="1" applyNumberFormat="1"/>' +
  '<xf numFmtId="0" fontId="2" fillId="3" borderId="0" xfId="0" applyFont="1" applyFill="1"/>' +
  '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
  '<xf numFmtId="4" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyNumberFormat="1"/></cellXfs>' +
  '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
function xlsx(sheetName, widths, rows) {            // rows: [[{v, s}|null]]
  var sd = rows.map(function (row, ri) {
    var cells = row.map(function (c, ci) {
      if (!c || c.v === null || c.v === undefined || c.v === '') return '';
      var ref = colName(ci) + (ri + 1);
      if (typeof c.v === 'number') return '<c r="' + ref + '" s="' + (c.s || 0) + '"><v>' + String(c.v) + '</v></c>';
      var t = String(c.v);
      return '<c r="' + ref + '" s="' + (c.s || 0) + '" t="inlineStr"><is><t' + (/^\s|\s$/.test(t) ? ' xml:space="preserve"' : '') + '>' + xmlEsc(t) + '</t></is></c>';
    }).join('');
    return '<row r="' + (ri + 1) + '">' + cells + '</row>';
  }).join('');
  var cols = '<cols>' + widths.map(function (w, i) { return '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>'; }).join('') + '</cols>';
  var ns = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
  var head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  return zip([
    { name: '[Content_Types].xml', data: head + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>' },
    { name: '_rels/.rels', data: head + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
    { name: 'xl/workbook.xml', data: head + '<workbook ' + ns + '><sheets><sheet name="' + xmlEsc(sheetName) + '" sheetId="1" r:id="rId1"/></sheets></workbook>' },
    { name: 'xl/_rels/workbook.xml.rels', data: head + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>' },
    { name: 'xl/styles.xml', data: STYLES },
    { name: 'xl/worksheets/sheet1.xml', data: head + '<worksheet ' + ns + '>' + cols + '<sheetData>' + sd + '</sheetData></worksheet>' }
  ]);
}
function bmXlsx(lines) {
  var rows = [BM_HEADERS.map(function (h, i) { return { v: h, s: [3, 4, 5, 7].indexOf(i) >= 0 ? 1 : 0 }; })];
  lines.forEach(function (l) {
    rows.push([null, null, l.natid ? { v: l.natid } : null, { v: l.creditor, s: 1 }, { v: l.account, s: 3 }, { v: l.bic, s: 1 },
      l.bbranch ? { v: l.bbranch } : null, { v: l.amt / SCALE, s: 2 }, null, { v: l.comments }, l.email ? { v: l.email } : null]);
  });
  return xlsx('Sheet1', [11.2, 10, 9.4, 29.9, 21, 13.6, 17.6, 16.8, 17.3, 9.8, 5.4], rows);
}
function bdXlsx(rowsIn) {
  var rows = [[{ v: 'MerchantID', s: 4 }, { v: 'StoreName', s: 4 }, { v: 'amount', s: 4 }]];
  rowsIn.forEach(function (b) { rows.push([{ v: b.MerchantID, s: 5 }, { v: b.StoreName, s: 5 }, { v: b.amount / SCALE, s: 6 }]); });
  return xlsx('Sheet1', [13.4, 14, 14], rows);
}

var API = {
  LABS: LABS, LAB_KEYS: LAB_KEYS, SCALE: SCALE, BM_HEADERS: BM_HEADERS,
  tablesFromWorkbook: tablesFromWorkbook, tableLab: tableLab, run: run, breakdownRows: breakdownRows,
  bmXlsx: bmXlsx, bdXlsx: bdXlsx, toU: toU, fa: fa, plain: plain, dmy: dmy, bmDate: bmDate, dateFromName: dateFromName, labOf: labOf
};
if (typeof module === 'object' && module.exports) module.exports = API;
root.IDHEngine = API;
})(typeof window !== 'undefined' ? window : globalThis);
