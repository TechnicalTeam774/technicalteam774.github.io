/* =====================================================================
   BM Payout Recon — the logic, with no page around it.
   BPR.run(input)        -> { days, rtn, credited, out, warn, total, byDay }
                            input.days: every transaction date reconciled
                            together (a weekend, a holiday), or one day
   BPR.append(buf, tabs) -> Uint8Array: the same .xlsx with tabs added
   Money is kept in piasters (integers) throughout.
   ===================================================================== */
(function (root) {
'use strict';

var P = function (v) { var n = typeof v === 'number' ? v : parseFloat(String(v == null ? '' : v).replace(/,/g, '')); return isFinite(n) ? Math.round(n * 100) : 0; };
var pad = function (n) { return (n < 10 ? '0' : '') + n; };
var ymd = function (d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
/* '2026-12-13 10:22:01', '13-12-2026 10:22 AM', a Date → '2026-12-13' */
function dayOf(v) {
  if (v instanceof Date) return ymd(v);
  var s = String(v == null ? '' : v).trim(), m;
  if ((m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s))) return m[1] + '-' + m[2] + '-' + m[3];
  if ((m = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/.exec(s))) return m[3] + '-' + pad(+m[2]) + '-' + pad(+m[1]);
  return '';
}
function stamp(v) {
  if (v instanceof Date) return ymd(v) + ' ' + pad(v.getHours()) + ':' + pad(v.getMinutes()) + ':' + pad(v.getSeconds());
  var s = String(v == null ? '' : v).trim(), m = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AP]M)?/i.exec(s);
  if (!m) return s;
  var h = +m[4]; if (m[7]) h = h % 12 + (/p/i.test(m[7]) ? 12 : 0);
  return m[3] + '-' + pad(+m[2]) + '-' + pad(+m[1]) + ' ' + pad(h) + ':' + m[5] + ':' + (m[6] || '00');
}
function addDays(d, n) { var x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); }

/* rows of one sheet → objects, header = first row holding all `need` names */
function table(rows, need) {
  for (var i = 0; i < Math.min(rows.length, 40); i++) {
    var h = (rows[i] || []).map(function (c) { return String(c == null ? '' : c).trim().toLowerCase(); });
    if (need.every(function (n) { return n.some(function (a) { return h.indexOf(a) >= 0; }); })) {
      var out = [];
      for (var r = i + 1; r < rows.length; r++) {
        var row = rows[r] || [], o = {}, any = false;
        h.forEach(function (k, c) { if (k) { o[k] = row[c]; if (row[c] !== '' && row[c] != null) any = true; } });
        if (any) out.push(o);
      }
      return out;
    }
  }
  return null;
}
var pick = function (o, names) { for (var i = 0; i < names.length; i++) if (o[names[i]] != null && o[names[i]] !== '') return o[names[i]]; return ''; };
var C_TRS = ['transfer id'], C_MID = ['mid', 'merchant id'], C_STORE = ['store name'], C_STATUS = ['provider status', 'status'];

/* every sheet of every file that has Transfer ID + MID */
function transfersOf(books) {
  var out = [];
  books.forEach(function (b) { b.sheets.forEach(function (s) { var t = table(s.rows, [C_TRS, C_MID]); if (t) out = out.concat(t); }); });
  return out;
}
function namesOf(books) {
  var m = {};
  books.forEach(function (b) { b.sheets.forEach(function (s) {
    var t = table(s.rows, [C_MID, C_STORE]);
    (t || []).forEach(function (r) { var id = String(pick(r, C_MID)).trim(), n = String(pick(r, C_STORE)).trim(); if (/^MID-/.test(id) && n && n !== 'N/A' && !m[id]) m[id] = n; });
  }); });
  return m;
}

/* the bank statement: credit lines, overlapping statements counted once */
function statementOf(books) {
  var seen = {}, lines = [], last = '';
  books.forEach(function (b) { b.sheets.forEach(function (s) {
    var t = table(s.rows, [['description'], ['credit'], ['transaction date/time', 'transaction date']]);
    (t || []).forEach(function (r) {
      var when = stamp(pick(r, ['transaction date/time', 'transaction date'])), desc = String(r.description || '').trim();
      var k = [when, desc, P(r.credit), P(r.debit), P(r['balance after txn']), r['transaction reference'] || ''].join('|');
      if (when > last) last = when;
      if (seen[k]) return; seen[k] = 1;
      lines.push({ when: when, day: dayOf(when), vd: dayOf(r['value date']), desc: desc, cr: P(r.credit) });
    });
  }); });
  return { lines: lines, last: last };
}

/* our own accounts (Banque Misr 1550001…120 / 73 / 74 / 37 / 91) and Kashier's own transfers */
var OUR = ['120', '73', '74', '37', '91'];
function internal(desc) {
  if (/OWN transfer/i.test(desc) || /كاشير/.test(desc) || /CASHIER FOR ELECTRONIC/i.test(desc)) return 'Own account';
  if (/^\s*Credit interest/i.test(desc)) return 'Interest';
  var m = /From\s+(\d{10,})/i.exec(desc);
  if (m && /^1550001/.test(m[1]) && OUR.some(function (s) { return m[1].slice(-s.length) === s; })) return 'Own account';
  return '';
}

function run(inp) {
  var days = inp.days.slice().sort(), last = days[days.length - 1], st = statementOf(inp.statements), names = Object.assign({}, inp.names || {});
  var all = [inp.base].concat(inp.returns || []);
  Object.assign(names, namesOf(all));
  var trs = {};
  transfersOf(all).forEach(function (r) { var id = String(pick(r, C_TRS)).trim(); if (id && !trs[id]) trs[id] = r; });
  var audit = [];
  inp.audit.forEach(function (b) { b.sheets.forEach(function (s) {
    (table(s.rows, [C_MID, ['amount'], ['value date']]) || []).forEach(function (r) {
      audit.push({ mid: String(pick(r, C_MID)).trim(), amt: P(r.amount), day: dayOf(r['value date']), when: stamp(r['value date']), op: String(r.operation || '').toLowerCase(), used: false });
    });
  }); });
  audit.sort(function (a, b) { return a.when < b.when ? -1 : a.when > b.when ? 1 : 0; });   // the earliest top-up first
  var name = function (mid) { return names[mid] || 'N/A'; };
  var rtn = [], credited = [], out = [], warn = [];
  var lines = st.lines.filter(function (l) { return l.cr > 0 && days.indexOf(l.day) >= 0; })
    .map(function (l, i) { l.i = i; return l; }).sort(function (a, b) { return a.when < b.when ? -1 : a.when > b.when ? 1 : a.i - b.i; });
  lines.forEach(function (l) {
    var m = /TRS-\d+/i.exec(l.desc);
    if (m) {
      var t = trs[m[0].toUpperCase()] || trs[m[0]];
      var mid = t ? String(pick(t, C_MID)).trim() : '', st2 = t ? String(pick(t, C_STATUS)) : '';
      var row = { mid: mid || 'Missing MID', store: mid ? String(pick(t, C_STORE)).trim() || name(mid) : 'N/A', amt: l.cr, line: l, ref: m[0] };
      rtn.push(row);
      if (!t) warn.push({ k: 'trs', text: m[0] + ' (' + money(l.cr) + ') is not in the transfers files: Missing MID.' });
      else if (/accepted|success/i.test(st2)) warn.push({ k: 'status', text: m[0] + ' (' + money(l.cr) + ', ' + row.store + ') came back from the bank but is still ' + st2 + ' in Kashier.' });
      return;
    }
    if (/^\s*IPN BANK FEE/i.test(l.desc) || /^\s*BP Online DR/i.test(l.desc)) {   // an instant payment reversed
      rtn.push({ mid: 'Missing MID', store: /^\s*IPN BANK FEE/i.test(l.desc) ? 'Bank Fees' : 'N/A', amt: l.cr, line: l });
      warn.push({ k: 'ipn', text: 'Instant payment reversed (' + money(l.cr) + '): add its MID by hand.' });
      return;
    }
    var why = internal(l.desc);
    if (why) { out.push({ why: why, amt: l.cr, line: l }); return; }
    var hi = addDays(l.day, 3), hit = null;   // up to 3 days later, and always the first day back at work after the period
    if (hi <= last) hi = addDays(last, 1);
    audit.forEach(function (a) { if (!hit && !a.used && a.amt === l.cr && a.day >= l.day && a.day <= hi && a.op !== 'deduct') hit = a; });
    if (hit) { hit.used = true; credited.push({ mid: hit.mid, store: name(hit.mid), amt: l.cr, line: l, audit: hit }); }
    else { credited.push({ mid: 'Missing MID', store: 'N/A', amt: l.cr, line: l }); warn.push({ k: 'mid', text: money(l.cr) + ' has no top-up in the Audit Logs: Missing MID. ' + l.desc }); }
  });
  /* same amount topped up for two MIDs that day: the pairing is a guess */
  credited.forEach(function (c) { if (c.audit && credited.some(function (o) { return o !== c && o.audit && o.amt === c.amt && o.mid !== c.mid; })) c.twin = true; });
  if (credited.some(function (c) { return c.twin; })) warn.push({ k: 'twin', text: 'Two credits have the same amount and different MIDs: check which MID each one is.' });
  var sum = function (a) { return a.reduce(function (s, x) { return s + x.amt; }, 0); };
  var total = sum(lines.map(function (l) { return { amt: l.cr }; }));
  var byDay = days.map(function (d) {
    var on = function (a) { return a.filter(function (x) { return x.line.day === d; }); };
    var x = { day: d, n: 0, total: 0, rtn: sum(on(rtn)), credited: sum(on(credited)), out: sum(on(out)) };
    lines.forEach(function (l) { if (l.day === d) { x.n++; x.total += l.cr; } });
    return x;
  });
  var empty = byDay.filter(function (x) { return !x.n; }).map(function (x) { return x.day; });
  if (empty.length) warn.push({ k: 'none', text: 'No credit lines on ' + empty.join(', ') + ' in the statement.' });
  if (lines.length && st.last.slice(0, 10) <= last) warn.push({ k: 'cut', text: 'The statement ends at ' + st.last + ': the last day may not be complete.' });
  return { days: days, byDay: byDay, rtn: rtn, credited: credited, out: out, warn: warn, total: total, sums: { rtn: sum(rtn), credited: sum(credited), out: sum(out) }, names: names };
}
function money(p) { var neg = p < 0; p = Math.abs(p); var s = String(Math.floor(p / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ','); return (neg ? '-' : '') + s + '.' + pad(p % 100); }

/* the days the transfers file is for. Its last date is usually a few transfers
   that spilled past midnight (7 to 24 rows of hundreds): those are not a day. */
function daysOfBase(book) {
  var n = {};
  transfersOf([book]).forEach(function (r) { var x = dayOf(pick(r, ['transfer date', 'created at date'])); if (x) n[x] = (n[x] || 0) + 1; });
  var d = Object.keys(n).sort();
  if (d.length > 1) {
    var end = d[d.length - 1], least = Math.min.apply(null, d.slice(0, -1).map(function (x) { return n[x]; }));
    if (n[end] * 10 < least) d.pop();
  }
  return d;
}

/* ---------------------------- the .xlsx out ----------------------------
   The uploaded file is copied byte for byte. Only the workbook list, its
   relationships and the content types change, and two plain sheets are
   added: no styles, no widths, no colours.                              */
var enc = new TextEncoder(), dec = new TextDecoder();
var CRC = (function () { var t = new Uint32Array(256); for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(u8) { var c = 0xFFFFFFFF; for (var i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
async function inflate(u8) { return new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()); }
function xesc(s) { return String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
function col(i) { var s = ''; i++; while (i > 0) { var m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; }
function amt(p) { var neg = p < 0; p = Math.abs(p); var s = String(Math.floor(p / 100)), f = p % 100; if (f) s += '.' + pad(f).replace(/0$/, ''); return (neg ? '-' : '') + s; }
function sheetXml(rows) {
  var x = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>';
  rows.forEach(function (r, ri) {
    x += '<row r="' + (ri + 1) + '">';
    r.forEach(function (v, ci) {
      var ref = col(ci) + (ri + 1);
      if (v && typeof v === 'object' && 'p' in v) x += '<c r="' + ref + '"><v>' + amt(v.p) + '</v></c>';
      else x += '<c r="' + ref + '" t="inlineStr"><is><t>' + xesc(v) + '</t></is></c>';
    });
    x += '</row>';
  });
  return x + '</sheetData></worksheet>';
}
function entries(buf) {
  var u8 = new Uint8Array(buf), dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), p = u8.length - 22;
  while (p >= 0 && dv.getUint32(p, true) !== 0x06054B50) p--;
  if (p < 0) throw new Error('The transfers file is not an .xlsx');
  var n = dv.getUint16(p + 10, true), cd = dv.getUint32(p + 16, true), q = cd, out = [];
  for (var i = 0; i < n; i++) {
    var nl = dv.getUint16(q + 28, true), el = dv.getUint16(q + 30, true), cl = dv.getUint16(q + 32, true);
    out.push({ name: dec.decode(u8.subarray(q + 46, q + 46 + nl)), method: dv.getUint16(q + 10, true), csz: dv.getUint32(q + 20, true),
               lo: dv.getUint32(q + 42, true), cen: u8.slice(q, q + 46 + nl + el + cl) });
    q += 46 + nl + el + cl;
  }
  var offs = out.map(function (e) { return e.lo; }).concat([cd]).sort(function (a, b) { return a - b; });
  out.forEach(function (e) {
    e.raw = u8.subarray(e.lo, offs[offs.indexOf(e.lo) + 1]);           // local header + data (+ descriptor), as is
    var lnl = dv.getUint16(e.lo + 26, true), lel = dv.getUint16(e.lo + 28, true), ds = e.lo + 30 + lnl + lel;
    e.data = u8.subarray(ds, ds + e.csz);
  });
  return out;
}
function stored(name, data) {
  var nb = enc.encode(name), crc = crc32(data);
  var lh = new Uint8Array(30 + nb.length), l = new DataView(lh.buffer);
  l.setUint32(0, 0x04034B50, true); l.setUint16(4, 20, true); l.setUint16(6, 0x0800, true); l.setUint16(8, 0, true);
  l.setUint16(12, 0x21, true); l.setUint32(14, crc, true); l.setUint32(18, data.length, true); l.setUint32(22, data.length, true); l.setUint16(26, nb.length, true);
  lh.set(nb, 30);
  var ch = new Uint8Array(46 + nb.length), c = new DataView(ch.buffer);
  c.setUint32(0, 0x02014B50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
  c.setUint16(14, 0x21, true); c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, nb.length, true);
  ch.set(nb, 46);
  var raw = new Uint8Array(lh.length + data.length); raw.set(lh); raw.set(data, lh.length);
  return { name: name, raw: raw, cen: ch };
}
async function append(buf, tabs) {
  var es = entries(buf), by = {};
  es.forEach(function (e) { by[e.name] = e; });
  var text = async function (n) { var e = by[n]; if (!e) throw new Error(n + ' is missing in the transfers file'); return dec.decode(e.method === 0 ? e.data : await inflate(e.data)); };
  var wb = await text('xl/workbook.xml'), rels = await text('xl/_rels/workbook.xml.rels'), ct = await text('[Content_Types].xml');
  var have = []; wb.replace(/<sheet\b[^>]*\bname="([^"]*)"/g, function (_, n) { have.push(n); });
  tabs.forEach(function (t) { if (have.indexOf(t.name) >= 0) throw new Error('This file already has a "' + t.name + '" sheet. Upload the transfers file as exported.'); });
  var pre = (/<([A-Za-z0-9]+:)?sheets[\s>]/.exec(wb) || [])[1] || '';
  var rp = (/xmlns:([A-Za-z0-9]+)="http:\/\/schemas\.openxmlformats\.org\/officeDocument\/2006\/relationships"/.exec(wb) || [])[1] || 'r';
  var sid = 0; wb.replace(/sheetId="(\d+)"/g, function (_, n) { sid = Math.max(sid, +n); });
  var rid = 0; rels.replace(/Id="rId(\d+)"/g, function (_, n) { rid = Math.max(rid, +n); });
  var fno = 0; es.forEach(function (e) { var m = /^xl\/worksheets\/sheet(\d+)\.xml$/.exec(e.name); if (m) fno = Math.max(fno, +m[1]); });
  var adds = [], sh = '', rl = '', ov = '';
  tabs.forEach(function (t) {
    sid++; rid++; fno++;
    var part = 'xl/worksheets/sheet' + fno + '.xml';
    sh += '<' + pre + 'sheet name="' + xesc(t.name) + '" sheetId="' + sid + '" ' + rp + ':id="rId' + rid + '"/>';
    rl += '<Relationship Id="rId' + rid + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + fno + '.xml"/>';
    ov += '<Override PartName="/' + part + '" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>';
    adds.push(stored(part, enc.encode(sheetXml(t.rows))));
  });
  var close = '</' + pre + 'sheets>';
  if (wb.indexOf(close) < 0) throw new Error('Could not read the sheet list of the transfers file');
  var changed = {
    'xl/workbook.xml': wb.replace(close, sh + close),
    'xl/_rels/workbook.xml.rels': rels.replace('</Relationships>', rl + '</Relationships>'),
    '[Content_Types].xml': ct.replace('</Types>', ov + '</Types>')
  };
  var list = es.map(function (e) { return changed[e.name] != null ? stored(e.name, enc.encode(changed[e.name])) : e; }).concat(adds);
  var parts = [], cen = [], off = 0;
  list.forEach(function (e) {
    var c = e.cen.slice(); new DataView(c.buffer).setUint32(42, off, true);
    parts.push(e.raw); cen.push(c); off += e.raw.length;
  });
  var cs = cen.reduce(function (s, c) { return s + c.length; }, 0), end = new Uint8Array(22), ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054B50, true); ev.setUint16(8, list.length, true); ev.setUint16(10, list.length, true); ev.setUint32(12, cs, true); ev.setUint32(16, off, true);
  var out = new Uint8Array(off + cs + 22), q = 0;
  parts.concat(cen, [end]).forEach(function (x) { out.set(x, q); q += x.length; });
  return out;
}

/* the two sheets, in the REC layout */
function tabsOf(res) {
  var head = ['MID', 'Store Name', 'Amount'];
  var rows = function (a) { return [head].concat(a.map(function (r) { return [r.mid, r.store, { p: r.amt }]; })); };
  return [{ name: 'RTN', rows: rows(res.rtn) }, { name: 'Credited Amounts', rows: rows(res.credited) }];
}
var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/* 13 Dec 2026 · 10-11-12 Dec 2026 · 31 Dec 2026-01 Jan 2027: month and year written once */
function daysText(days) {
  var d = days.slice().sort();
  return d.map(function (x, i) {
    var nx = d[i + 1] || '';
    return x.slice(8) + (nx.slice(0, 7) === x.slice(0, 7) ? '' : ' ' + MON[+x.slice(5, 7) - 1] + (nx.slice(0, 4) === x.slice(0, 4) ? '' : ' ' + x.slice(0, 4)));
  }).join('-');
}
function fileName(days) { return 'REC BM Payout ' + daysText(days) + ' (ACC 026).xlsx'; }

root.BPR = { run: run, append: append, tabsOf: tabsOf, daysOfBase: daysOfBase, daysText: daysText, addDays: addDays, fileName: fileName, money: money, internal: internal };
})(window);
