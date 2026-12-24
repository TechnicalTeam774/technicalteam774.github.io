/* ============================================================
   Wallet Reconciliation Engine v2
   Multi-day batch matching, exception capture, XLSX output.
   No dependencies. Runs in the browser and in Node.
   ============================================================ */

/* ---------------- values ---------------- */
const MONTH_NAMES = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const MONTHS = {}; MONTH_NAMES.forEach((m, i) => { MONTHS[m.toLowerCase()] = i; });
const DT_RE = /^\s*(?:[A-Za-z]+,\s*)?([A-Za-z]+)\s+(\d{1,2})\s*,\s*(\d{4})(?:\s+(\d{1,2}):(\d{2}):(\d{2})\s*([AaPp][Mm])?)?\s*$/;

function parseTimestamp(s) {
  const m = DT_RE.exec(s || '');
  if (!m) return null;
  const mo = MONTHS[m[1].toLowerCase()];
  if (mo === undefined) return null;
  let h = m[4] ? +m[4] : 0;
  const ap = m[7] ? m[7].toUpperCase() : null;
  if (ap === 'PM' && h < 12) h += 12;
  if (ap === 'AM' && h === 12) h = 0;
  return { y: +m[3], m: mo, d: +m[2], t: h * 3600 + (m[5] ? +m[5] : 0) * 60 + (m[6] ? +m[6] : 0) };
}
function toNumber(s) {
  if (s === null || s === undefined) return NaN;
  const v = String(s).replace(/,/g, '').trim();
  return v === '' ? NaN : Number(v);
}
const DAY_MS = 86400000;
const pad = n => String(n).padStart(2, '0');
const dateKey = d => d.y + '-' + pad(d.m + 1) + '-' + pad(d.d);
const dateDisp = d => pad(d.d) + '-' + MONTH_NAMES[d.m].slice(0, 3) + '-' + d.y;
const timeDisp = t => pad(Math.floor(t / 3600)) + ':' + pad(Math.floor(t / 60) % 60) + ':' + pad(t % 60);
const excelSerial = d => Math.round((Date.UTC(d.y, d.m, d.d) - Date.UTC(1899, 11, 30)) / DAY_MS);

function nextWorkingDay(d, holidays, weekend) {
  let t = Date.UTC(d.y, d.m, d.d) + DAY_MS;
  for (let g = 0; g < 400; g++) {
    const dt = new Date(t), key = dt.toISOString().slice(0, 10);
    if (!weekend.has(dt.getUTCDay()) && !holidays.has(key))
      return { y: dt.getUTCFullYear(), m: dt.getUTCMonth(), d: dt.getUTCDate() };
    t += DAY_MS;
  }
  return d;
}

/* ---------------- report handling ---------------- */
const AMS_KEY = 'Original_Trancation';
const TR_KEY = 'System Reference';
const REFUND = 'Meeza Digital Refund';

function classify(rows) {
  const head = rows[0].map(h => h.trim());
  if (head.indexOf(AMS_KEY) >= 0) return 'ams';
  if (head.indexOf(TR_KEY) >= 0 && head.indexOf('Mobile') >= 0) return 'tr';
  return 'unknown';
}

function indexOf(rows) {
  const head = rows[0].map(h => h.trim()), idx = {};
  head.forEach((h, i) => { if (!(h in idx)) idx[h] = i; });
  return idx;
}

/** Split a report into data rows and work out which day it covers. */
function readReport(rows) {
  const idx = indexOf(rows);
  if (idx['Type'] === undefined || idx['Date'] === undefined)
    throw new Error('the file has no Type/Date columns');
  const data = [], tally = {};
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    if (!(r[idx['Type']] || '').trim()) continue;      // footer / summary lines
    const ts = parseTimestamp(r[idx['Date']]);
    if (!ts) continue;
    r._ts = ts;
    data.push(r);
    const k = dateKey(ts);
    tally[k] = (tally[k] || 0) + 1;
  }
  const byDay = {};
  for (const r of data) { const k = dateKey(r._ts); (byDay[k] = byDay[k] || []).push(r); }
  const days = Object.keys(byDay).sort();
  let day = '', best = -1;
  for (const k in tally) if (tally[k] > best) { best = tally[k]; day = k; }
  return { idx, data, day, days, byDay, count: data.length };
}

/** The merchant ID carried by a report, if it has one. */
function reportMid(rep) {
  const i = rep.idx['MerchantId'] !== undefined ? rep.idx['MerchantId'] : rep.idx['Merchant'];
  if (i === undefined) return '';
  for (const r of rep.data) {
    const v = String(r[i] || '').split('-')[0].trim();
    if (v) return v;
  }
  return '';
}

/** One calendar day out of a report that may span several. */
function sliceDay(rep, day) {
  return { idx: rep.idx, data: rep.byDay[day] || [], day: day, days: [day],
           sources: [{ fileDay: rep.day, rows: (rep.byDay[day] || []).length }] };
}

/**
 * Join slices of the same day taken from different exported files.
 * A transaction processed late is written into the next day's file while
 * keeping its own date, so the day is only complete once both are in hand.
 */
function mergeSlices(slices, keyCol) {
  if (slices.length === 1) return slices[0];
  const idx = slices[0].idx, data = [], seen = new Set(), sources = [];
  const key = idx[keyCol];
  for (const s of slices) {
    let added = 0;
    for (const r of s.data) {
      const k = key === undefined ? null : String(r[key] || '').trim();
      if (k && seen.has(k)) continue;
      if (k) seen.add(k);
      data.push(r); added++;
    }
    sources.push({ fileDay: s.sources ? s.sources[0].fileDay : s.day, rows: added });
  }
  return { idx: idx, data: data, day: slices[0].day, days: [slices[0].day], sources: sources };
}

/* signed amount: the Transaction Report prints refunds positive, AMS prints them negative */
function signedAmount(row, idx, isTR) {
  const v = toNumber(row[idx['Amount']]);
  if (!isTR) return v;
  return (row[idx['Type']] || '').trim() === REFUND ? -Math.abs(v) : v;
}

/* ---------------- reconcile one day ---------------- */
function reconcileDay(ams, tr, opts) {
  const o = Object.assign({
    merchantName: '', merchantAddress1: '', merchantAddress2: '', merchantNumber: '',
    currency: 'EGP', holidays: [], sort: 'commission', refundCardHolder: 'wallet', statementDate: '',
    absCommission: true, expectMid: ''
  }, opts || {});
  const holidays = new Set(o.holidays), weekend = new Set([5, 6]);
  let forced = null;
  const fm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(o.statementDate || '');
  if (fm) forced = { y: +fm[1], m: +fm[2] - 1, d: +fm[3] };

  const A = ams.idx, T = tr.idx;
  for (const c of [AMS_KEY, 'Amount', 'MDR', 'Net_Amount'])
    if (A[c] === undefined) throw new Error('the AMS report has no "' + c + '" column');
  for (const c of [TR_KEY, 'Mobile', 'NetworkReference'])
    if (T[c] === undefined) throw new Error('the Transaction Report has no "' + c + '" column');

  const trByRef = new Map(), dupTr = [];
  for (const r of tr.data) {
    const k = (r[T[TR_KEY]] || '').trim();
    if (trByRef.has(k)) dupTr.push(k); else trByRef.set(k, r);
  }

  const out = [], exceptions = [], dupAms = [], seen = new Set(), used = new Set();
  let badNet = 0, signsRemoved = 0;
  let amsGross = 0, amsMdr = 0, amsNet = 0, amsRef = 0, amsRefCount = 0;

  for (const r of ams.data) {
    const ref = (r[A[AMS_KEY]] || '').trim();
    if (seen.has(ref)) dupAms.push(ref); else seen.add(ref);

    const amount = toNumber(r[A['Amount']]);
    const rawMdr = toNumber(r[A['MDR']]);
    const net = toNumber(r[A['Net_Amount']]);
    let mdr = rawMdr;
    if (o.absCommission && rawMdr < 0) { mdr = Math.abs(rawMdr); signsRemoved++; }
    amsGross += amount; amsMdr += rawMdr; amsNet += net;
    if (amount < 0) { amsRef += amount; amsRefCount++; }
    if (Math.abs(Math.abs(amount) - Math.abs(rawMdr) - Math.abs(net)) > 0.005) badNet++;

    const t = trByRef.get(ref);
    if (!t) {
      exceptions.push(exceptionRow(r, A, 'Settlement report only', ams.day, amount, o));
      continue;
    }
    used.add(ref);

    const ts = r._ts;
    let mobile = (t[T['Mobile']] || '').trim();
    if (amount < 0 && o.refundCardHolder === 'blank') mobile = '';

    out.push({
      merchantName: o.merchantName, address1: o.merchantAddress1, address2: o.merchantAddress2,
      statementDate: forced || nextWorkingDay(ts, holidays, weekend),
      merchantNumber: o.merchantNumber, currency: o.currency,
      cardHolder: mobile, tranDate: { y: ts.y, m: ts.m, d: ts.d }, time: ts.t,
      batchNo: (t[T['NetworkReference']] || '').trim(),
      amount: amount, commission: mdr, net: net
    });
  }

  let trGross = 0, trRefund = 0, trRefCount = 0;
  for (const r of tr.data) {
    const v = signedAmount(r, T, true);
    trGross += v;
    if (v < 0) { trRefund += v; trRefCount++; }
    const ref = (r[T[TR_KEY]] || '').trim();
    if (!used.has(ref) && trByRef.get(ref) === r)
      exceptions.push(exceptionRow(r, T, 'Transaction report only', tr.day, v, o));
  }

  if (o.sort === 'commission') out.sort((a, b) => a.commission - b.commission || a.time - b.time);
  else if (o.sort === 'time') out.sort((a, b) => a.time - b.time);

  const notes = [];
  const midA = new Set(), midT = new Set();
  if (A['Merchant'] !== undefined)
    for (const r of ams.data) midA.add(String(r[A['Merchant']] || '').split('-')[0].trim());
  if (T['MerchantId'] !== undefined)
    for (const r of tr.data) midT.add(String(r[T['MerchantId']] || '').trim());
  if (midA.size && midT.size) {
    let shared = false;
    midA.forEach(m => { if (midT.has(m)) shared = true; });
    if (!shared) notes.push('the two reports belong to different merchant IDs (' +
      Array.from(midA).join(', ') + ' vs ' + Array.from(midT).join(', ') + ')');
  }
  if (o.expectMid) {
    const all = new Set();
    midA.forEach(m => all.add(m)); midT.forEach(m => all.add(m));
    if (all.size && !all.has(String(o.expectMid).trim()))
      notes.push('these reports are for merchant ID ' + Array.from(all).join(', ') +
        ', not ' + o.expectMid + ' — check which provider is selected');
  }
  if (dupAms.length) notes.push(dupAms.length + ' duplicated reference(s) in the settlement report');
  if (dupTr.length) notes.push(dupTr.length + ' duplicated System Reference(s) in the transaction report');
  if (badNet) notes.push(badNet + ' row(s) where Amount − MDR ≠ Net Amount');
  if (signsRemoved) notes.push(signsRemoved + ' commission value(s) had the minus sign removed');
  const carried = (ams.sources || []).filter(x => x.fileDay && x.fileDay !== ams.day && x.rows);
  if (carried.length) notes.push(carried.map(x =>
    x.rows + ' settlement row(s) for this day were carried into the ' + x.fileDay + ' report').join('; '));

  const missingFromSettlement = exceptions.filter(e => e.side === 'Transaction report only');
  const extraInSettlement = exceptions.filter(e => e.side === 'Settlement report only');

  return {
    day: ams.day || tr.day,
    rows: out, exceptions: exceptions, notes: notes,
    stats: {
      amsRows: ams.data.length, trRows: tr.data.length, matched: out.length,
      exceptions: exceptions.length,
      unsettled: missingFromSettlement.reduce((s, e) => s + e.amount, 0),
      unsettledCount: missingFromSettlement.length,
      extraCount: extraInSettlement.length,
      extra: extraInSettlement.reduce((s, e) => s + e.amount, 0),
      carried: carried.reduce((n, x) => n + x.rows, 0), carriedFrom: carried.map(x => x.fileDay),
      signsRemoved: signsRemoved, amsGross: amsGross, amsMdr: amsMdr, amsNet: amsNet, amsRefund: amsRef, amsRefundCount: amsRefCount,
      trGross: trGross, trRefund: trRefund, trRefundCount: trRefCount,
      variance: trGross - amsGross,
      statementDate: out.length ? dateKey(out[0].statementDate) : ''
    }
  };
}

function exceptionRow(r, idx, side, day, amount, o) {
  const g = name => idx[name] === undefined ? '' : String(r[idx[name]] || '').trim();
  let mob = g('Mobile');
  if (mob) mob = '0' + mob.replace(/^0+/, '');
  return {
    dayKey: r._ts ? dateKey(r._ts) : day,
    date: r._ts ? dateDisp(r._ts) : day,
    time: r._ts ? timeDisp(r._ts.t) : '',
    sortKey: (r._ts ? dateKey(r._ts) : day) + ' ' + (r._ts ? timeDisp(r._ts.t) : ''),
    side: side,
    merchantId: g('MerchantId') || o.merchantNumber,
    merchantName: g('MerchantName') || o.merchantName,
    terminal: g('Terminal_Id'),
    sysRef: g(idx[TR_KEY] !== undefined ? TR_KEY : AMS_KEY),
    networkRef: g('NetworkReference'),
    urn: g('URN'),
    scheme: g('Payer Scheme Name'),
    mobile: mob,
    amount: amount,
    status: g('Response') ? 'Approved' : (g('Type') || ''),
    type: g('Type')
  };
}

/* ---------------- batch ---------------- */
function reconcileBatch(pairs, opts) {
  const days = [];
  for (const p of pairs) {
    try {
      days.push(Object.assign({ ok: true, label: p.label }, reconcileDay(p.ams, p.tr, opts)));
    } catch (e) {
      days.push({ ok: false, label: p.label, day: p.label, error: e.message, exceptions: [], rows: [], notes: [] });
    }
  }
  days.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
  const all = [];
  days.forEach(d => { d.exceptions.forEach(e => all.push(e)); });
  all.sort((a, b) => (a.sortKey < b.sortKey ? -1 : a.sortKey > b.sortKey ? 1 : 0));
  return { days: days, exceptions: all };
}

/* ================= XLSX ================= */
const enc = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
const xmlEsc = s => String(s).replace(/[&<>]/g, c => (c === '&' ? '&amp;' : c === '<' ? '&lt;' : '&gt;'));
const COLS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[i] = c >>> 0; }
  return t;
})();
function crc32(chunks) {
  let c = 0xffffffff;
  for (const b of chunks) for (let i = 0; i < b.length; i++) c = CRC_TABLE[(c ^ b[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
const u32 = v => new Uint8Array([v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255]);
const u16 = v => new Uint8Array([v & 255, (v >>> 8) & 255]);

async function deflateRaw(chunks) {
  if (typeof CompressionStream === 'undefined') return null;
  try {
    const cs = new CompressionStream('deflate-raw'), w = cs.writable.getWriter();
    (async () => { for (const c of chunks) await w.write(c); await w.close(); })();
    const rd = cs.readable.getReader(), out = []; let size = 0;
    for (;;) { const r = await rd.read(); if (r.done) break; out.push(r.value); size += r.value.length; }
    return { parts: out, size: size };
  } catch (e) { return null; }
}

async function zip(entries) {
  const parts = [], central = [];
  let offset = 0;
  for (const e of entries) {
    const nameBytes = enc.encode(e.name);
    const rawSize = e.chunks.reduce((s, c) => s + c.length, 0);
    const crc = crc32(e.chunks);
    const def = e.store ? null : await deflateRaw(e.chunks);
    const method = def ? 8 : 0, body = def ? def.parts : e.chunks, compSize = def ? def.size : rawSize;
    const local = [u32(0x04034b50), u16(20), u16(0), u16(method), u16(0), u16(0),
      u32(crc), u32(compSize), u32(rawSize), u16(nameBytes.length), u16(0), nameBytes];
    parts.push.apply(parts, local); parts.push.apply(parts, body);
    central.push(u32(0x02014b50), u16(20), u16(20), u16(0), u16(method), u16(0), u16(0),
      u32(crc), u32(compSize), u32(rawSize), u16(nameBytes.length), u16(0), u16(0),
      u16(0), u16(0), u32(0), u32(offset), nameBytes);
    offset += local.reduce((s, c) => s + c.length, 0) + compSize;
  }
  const cdSize = central.reduce((s, c) => s + c.length, 0);
  return parts.concat(central, [u32(0x06054b50), u16(0), u16(0), u16(entries.length), u16(entries.length),
    u32(cdSize), u32(offset), u16(0)]);
}

/* style ids: 0 body(Calibri) 1 date 2 amount 3 title 4 subtitle 5 header 6 cell 7 cell-centre
              8 cell-amount 9 total-label 10 total-amount 11 note 12 total-count            */
const STYLES =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
  '<fonts count="7">' +
  '<font><sz val="11"/><name val="Calibri"/><family val="2"/></font>' +
  '<font><sz val="10"/><name val="Arial"/><family val="2"/></font>' +
  '<font><b/><sz val="13"/><color rgb="FF1F3864"/><name val="Arial"/><family val="2"/></font>' +
  '<font><sz val="10"/><color rgb="FF595959"/><name val="Arial"/><family val="2"/></font>' +
  '<font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Arial"/><family val="2"/></font>' +
  '<font><b/><sz val="10"/><name val="Arial"/><family val="2"/></font>' +
  '<font><sz val="9"/><color rgb="FF595959"/><name val="Arial"/><family val="2"/></font>' +
  '</fonts>' +
  '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
  '<fill><patternFill patternType="solid"><fgColor rgb="FF1F3864"/><bgColor indexed="64"/></patternFill></fill></fills>' +
  '<borders count="4"><border><left/><right/><top/><bottom/><diagonal/></border>' +
  '<border><left/><right/><top/><bottom style="thin"><color rgb="FFBFBFBF"/></bottom><diagonal/></border>' +
  '<border><left/><right/><top style="thin"><color rgb="FF1F3864"/></top><bottom style="double"><color rgb="FF1F3864"/></bottom><diagonal/></border>' +
  '<border><left/><right/><top/><bottom style="thin"><color rgb="FFBFBFBF"/></bottom><diagonal/></border></borders>' +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  '<cellXfs count="13">' +
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
  '<xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
  '<xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
  '<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
  '<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
  '<xf numFmtId="0" fontId="4" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>' +
  '<xf numFmtId="0" fontId="1" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1"/>' +
  '<xf numFmtId="0" fontId="1" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf>' +
  '<xf numFmtId="4" fontId="1" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1"/>' +
  '<xf numFmtId="0" fontId="5" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="right"/></xf>' +
  '<xf numFmtId="4" fontId="5" fillId="0" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1"/>' +
  '<xf numFmtId="0" fontId="6" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
  '<xf numFmtId="0" fontId="5" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="center"/></xf>' +
  '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

function pkgParts(sheetName, extra) {
  return {
    '[Content_Types].xml':
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>',
    '_rels/.rels':
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    'xl/workbook.xml':
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      '<sheets><sheet name="' + xmlEsc(sheetName) + '" sheetId="1" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels':
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
    'xl/styles.xml': STYLES
  };
}

async function pack(sheetName, sheetChunks) {
  const parts = pkgParts(sheetName);
  const entries = [];
  for (const name in parts) entries.push({ name: name, chunks: [enc.encode(parts[name])] });
  entries.splice(4, 0, { name: 'xl/worksheets/sheet1.xml', chunks: sheetChunks });
  return zip(entries);
}

/* ---- Tool sheet (streamed, handles very large days) ---- */
const TOOL_COLUMNS = ['Merchant Name', 'Merchant Address1', 'Merchant Address2', 'Statement Date',
  'Merchant Number', 'Currency', 'Card Holder No.', 'Tran. Date', 'Trans. Batch No.',
  'Trans. Amount', 'Trans. Commission', 'Trans. Net Value'];
const TOOL_WIDTHS = [14.33, 16.78, 13, 13.89, 16, 8.22, 14.22, 9.55, 36.33, 12.89, 16.44, 14.55];

function toolSheet(rows, currency) {
  const chunks = [];
  let b = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols>';
  TOOL_WIDTHS.forEach((w, i) => { b += '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>'; });
  b += '</cols><sheetData><row r="1">';
  TOOL_COLUMNS.forEach((h, i) => { b += '<c r="' + COLS[i] + '1" t="inlineStr"><is><t>' + xmlEsc(h) + '</t></is></c>'; });
  b += '</row>';
  const S = (c, r, v) => (v === '' || v == null) ? '' : '<c r="' + c + r + '" t="inlineStr"><is><t>' + xmlEsc(v) + '</t></is></c>';
  const N = (c, r, v, s) => !isFinite(v) ? '' : '<c r="' + c + r + '"' + (s ? ' s="' + s + '"' : '') + '><v>' + v + '</v></c>';
  rows.forEach((row, i) => {
    const r = i + 2;
    b += '<row r="' + r + '">' + S('A', r, row.merchantName) + S('B', r, row.address1) + S('C', r, row.address2) +
      N('D', r, excelSerial(row.statementDate), 1) + S('E', r, row.merchantNumber) + S('F', r, currency);
    const m = Number(row.cardHolder);
    b += row.cardHolder === '' ? '' : (isFinite(m) && String(m) === row.cardHolder ? N('G', r, m) : S('G', r, row.cardHolder));
    b += N('H', r, excelSerial(row.tranDate), 1) + S('I', r, row.batchNo) +
      N('J', r, row.amount, 2) + N('K', r, row.commission, 2) + N('L', r, row.net, 2) + '</row>';
    if (b.length > 1 << 20) { chunks.push(enc.encode(b)); b = ''; }
  });
  chunks.push(enc.encode(b + '</sheetData></worksheet>'));
  return chunks;
}
const buildToolXlsx = (rows, currency) => pack('Transactions', toolSheet(rows, currency));

/* ---- Variance sheet (styled, small) ---- */
const VAR_HEAD = ['Transaction Date', 'Time', 'Merchant ID', 'Merchant Name', 'Terminal ID',
  'System Reference', 'Network Reference', 'URN / Merchant Reference', 'Payer Scheme',
  'Customer Mobile', 'Amount (EGP)', 'Status in Transaction Report', 'Status in Settlement Report'];
const VAR_WIDTH = [17, 10, 14, 26, 12, 17, 37, 37, 14, 15, 14, 27, 27];

function varianceSheet(ex, meta) {
  const cell = (col, r, v, s, num) => v === '' || v == null ? '' :
    (num ? '<c r="' + col + r + '" s="' + s + '"><v>' + v + '</v></c>'
         : '<c r="' + col + r + '" s="' + s + '" t="inlineStr"><is><t>' + xmlEsc(v) + '</t></is></c>');
  let b = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<sheetViews><sheetView showGridLines="0" workbookViewId="0"><pane ySplit="5" topLeftCell="A6" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>';
  VAR_WIDTH.forEach((w, i) => { b += '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>'; });
  b += '</cols><sheetData>';
  b += '<row r="1">' + cell('A', 1, (meta.brand || 'Wallet') + ' — Variance Report: Transaction Report vs. Settlement Report', 3) + '</row>';
  b += '<row r="2">' + cell('A', 2, meta.line2, 4) + '</row>';
  b += '<row r="3">' + cell('A', 3, meta.line3, 4) + '</row>';
  b += '<row r="4"/>';
  b += '<row r="5" ht="30" customHeight="1">';
  VAR_HEAD.forEach((h, i) => { b += cell(COLS[i], 5, h, 5); });
  b += '</row>';

  const centre = { 0: 1, 1: 1, 2: 1, 4: 1, 8: 1, 11: 1, 12: 1 };
  ex.forEach((e, i) => {
    const r = 6 + i;
    const vals = [e.date, e.time, e.merchantId, e.merchantName, e.terminal, e.sysRef, e.networkRef,
      e.urn, e.scheme, e.mobile, e.amount, e.status || 'Approved',
      e.side === 'Transaction report only' ? 'Not included' : 'Present (not in transaction report)'];
    b += '<row r="' + r + '">';
    vals.forEach((v, c) => {
      if (c === 10) b += cell(COLS[c], r, v, 8, true);
      else b += cell(COLS[c], r, v, centre[c] ? 7 : 6);
    });
    b += '</row>';
  });

  const tr = 6 + ex.length + 1;
  b += '<row r="' + tr + '">' + cell('J', tr, 'Total', 9) +
    '<c r="K' + tr + '" s="10"><f>SUM(K6:K' + (tr - 1) + ')</f></c>' +
    '<c r="L' + tr + '" s="12"><f>COUNT(K6:K' + (tr - 1) + ')&amp;" transaction(s)"</f></c></row>';

  let n = tr + 2;
  b += '<row r="' + n + '">' + cell('A', n, 'Notes', 11) + '</row>';
  meta.notes.forEach((line, i) => {
    const r = n + 1 + i;
    b += '<row r="' + r + '">' + cell('A', r, line, 11) + '</row>';
  });
  b += '</sheetData><autoFilter ref="A5:M' + (tr - 1) + '"/></worksheet>';
  return [enc.encode(b)];
}
const buildVarianceXlsx = (ex, meta) => pack('Variance', varianceSheet(ex, meta));


/* ---- Bank comparison sheet ---- */
const BANK_HEAD = ['Statement Date', 'Transaction Date', 'Bank statement amount',
  'Reconciliation amount', 'Variance', 'Missing records (AMS)', 'Residual variance', 'Status', 'Notes'];
const BANK_WIDTH = [16, 17, 22, 22, 14, 22, 18, 18, 46];

function bankSheet(rows, meta) {
  const round2 = v => (v == null || !isFinite(v)) ? v : Math.round(v * 100) / 100;
  const cell = (col, r, v, st, num) => v === '' || v == null ? '' :
    (num ? '<c r="' + col + r + '" s="' + st + '"><v>' + v + '</v></c>'
         : '<c r="' + col + r + '" s="' + st + '" t="inlineStr"><is><t>' + xmlEsc(v) + '</t></is></c>');
  let b = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<sheetViews><sheetView showGridLines="0" workbookViewId="0"><pane ySplit="5" topLeftCell="A6" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>';
  BANK_WIDTH.forEach((w, i) => { b += '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>'; });
  b += '</cols><sheetData>';
  b += '<row r="1">' + cell('A', 1, (meta.brand || 'Wallet') + ' — Bank Statement vs. Reconciliation Sheet', 3) + '</row>';
  b += '<row r="2">' + cell('A', 2, meta.line2, 4) + '</row>';
  b += '<row r="3">' + cell('A', 3, meta.line3, 4) + '</row><row r="4"/>';
  b += '<row r="5" ht="30" customHeight="1">';
  BANK_HEAD.forEach((h, i) => { b += cell(COLS[i], 5, h, 5); });
  b += '</row>';
  rows.forEach((r, i) => {
    const n = 6 + i;
    b += '<row r="' + n + '">' +
      cell('A', n, r.statementDate, 7) + cell('B', n, r.tranDate, 7) +
      (r.bankNet == null ? '' : cell('C', n, round2(r.bankNet), 8, true)) +
      (r.recNet == null ? '' : cell('D', n, round2(r.recNet), 8, true)) +
      (r.diff == null ? '' : cell('E', n, round2(r.diff), 8, true)) +
      cell('F', n, r.missingLabel || '', 7) +
      (r.residual == null || !r.checked ? '' : cell('G', n, round2(r.residual), 8, true)) +
      cell('H', n, r.status, 7) + cell('I', n, r.note || '', 6) + '</row>';
  });
  const t = 6 + rows.length + 1;
  b += '<row r="' + t + '">' + cell('B', t, 'Total', 9) +
    '<c r="C' + t + '" s="10"><f>SUM(C6:C' + (t - 1) + ')</f></c>' +
    '<c r="D' + t + '" s="10"><f>SUM(D6:D' + (t - 1) + ')</f></c>' +
    '<c r="E' + t + '" s="10"><f>SUM(E6:E' + (t - 1) + ')</f></c>' +
    '<c r="G' + t + '" s="10"><f>SUM(G6:G' + (t - 1) + ')</f></c></row>';
  let n = t + 2;
  b += '<row r="' + n + '">' + cell('A', n, 'Notes', 11) + '</row>';
  meta.notes.forEach((line, i) => {
    b += '<row r="' + (n + 1 + i) + '">' + cell('A', n + 1 + i, line, 11) + '</row>';
  });
  b += '</sheetData></worksheet>';
  return [enc.encode(b)];
}
const buildBankXlsx = (rows, meta) => pack('Bank vs Sheet', bankSheet(rows, meta));


/* ---- Case log sheet ---- */
const LOG_HEAD_X = ['Provider', 'Transaction Date', 'Statement Date', 'Issue', 'Missing records',
  'Missing value (EGP)', 'Bank statement', 'Reconciliation sheet', 'Variance', 'Residual variance',
  'Status', 'Reported on', 'Recorded on', 'Notes'];
const LOG_WIDTH_X = [11, 17, 16, 20, 15, 19, 18, 20, 14, 17, 13, 14, 14, 50];
const LOG_NUMCOL = { 4: 1, 5: 1, 6: 1, 7: 1, 8: 1, 9: 1 };
const LOG_CENTRE = { 0: 1, 1: 1, 2: 1, 4: 1, 10: 1, 11: 1, 12: 1 };

function logSheet(rows, meta) {
  const cell = (col, r, v, st, num) => v === '' || v == null ? '' :
    (num ? '<c r="' + col + r + '" s="' + st + '"><v>' + v + '</v></c>'
         : '<c r="' + col + r + '" s="' + st + '" t="inlineStr"><is><t>' + xmlEsc(v) + '</t></is></c>');
  let b = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<sheetViews><sheetView showGridLines="0" workbookViewId="0"><pane ySplit="5" topLeftCell="A6" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>';
  LOG_WIDTH_X.forEach((w, i) => { b += '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>'; });
  b += '</cols><sheetData>';
  b += '<row r="1">' + cell('A', 1, (meta.brand || 'Wallet') + ' — Reconciliation Case Log', 3) + '</row>';
  b += '<row r="2">' + cell('A', 2, meta.line2, 4) + '</row>';
  b += '<row r="3">' + cell('A', 3, meta.line3, 4) + '</row><row r="4"/>';
  b += '<row r="5" ht="30" customHeight="1">';
  LOG_HEAD_X.forEach((h, i) => { b += cell(COLS[i], 5, h, 5); });
  b += '</row>';
  rows.forEach((row, i) => {
    const r = 6 + i;
    b += '<row r="' + r + '">';
    row.forEach((v, c) => {
      if (LOG_NUMCOL[c] && v !== '' && v != null && isFinite(v)) b += cell(COLS[c], r, v, c === 4 ? 7 : 8, true);
      else b += cell(COLS[c], r, v, LOG_CENTRE[c] ? 7 : 6);
    });
    b += '</row>';
  });
  const t = 6 + rows.length + 1;
  b += '<row r="' + t + '">' + cell('D', t, 'Total', 9) +
    '<c r="E' + t + '" s="10"><f>SUM(E6:E' + (t - 1) + ')</f></c>' +
    '<c r="F' + t + '" s="10"><f>SUM(F6:F' + (t - 1) + ')</f></c>' +
    '<c r="J' + t + '" s="10"><f>SUM(J6:J' + (t - 1) + ')</f></c></row>';
  let n = t + 2;
  b += '<row r="' + n + '">' + cell('A', n, 'Notes', 11) + '</row>';
  meta.notes.forEach((line, i) => {
    b += '<row r="' + (n + 1 + i) + '">' + cell('A', n + 1 + i, line, 11) + '</row>';
  });
  b += '</sheetData><autoFilter ref="A5:N' + (t - 1) + '"/></worksheet>';
  return [enc.encode(b)];
}
const buildLogXlsx = (rows, meta) => pack('Case Log', logSheet(rows, meta));

async function bundleZip(files) {
  return zip(files.map(f => ({ name: f.name, chunks: [f.bytes], store: true })));
}


/* ================= BANK vs RECONCILIATION SHEET ================= */

const norm = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().toLowerCase();

function headerMap(row) {
  const map = {};
  (row || []).forEach(function (h, i) { const k = norm(h); if (k && !(k in map)) map[k] = i; });
  return map;
}
function pick(map, names) {
  for (const n of names) { const i = map[norm(n)]; if (i !== undefined) return i; }
  return -1;
}
const shiftDay = (d, n) => {
  const t = new Date(Date.UTC(d.y, d.m, d.d) + n * DAY_MS);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth(), d: t.getUTCDate() };
};
const asDate = v => {
  if (v && typeof v === 'object' && v.y !== undefined) return { y: v.y, m: v.m, d: v.d };
  if (typeof v !== 'string') return null;
  const t = v.trim();
  let p = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
  if (p) return { y: +p[1], m: +p[2] - 1, d: +p[3] };
  p = /^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})/.exec(t);      // day first, as Egyptian banks write it
  if (p) return { y: +p[3], m: +p[2] - 1, d: +p[1] };
  return null;
};

/** The last date written inside a statement description, e.g. "... bacc10/08/2026 bacc11/08/2026". */
const DESC_DATE = /(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})/g;
function dateInText(text) {
  let m, last = null;
  DESC_DATE.lastIndex = 0;
  while ((m = DESC_DATE.exec(String(text || '')))) last = m;
  return last ? { y: +last[3], m: +last[2] - 1, d: +last[1] } : null;
}

/** Bank statement → wallet settlement net per underlying transaction date. */
function readBankStatement(rows, opts) {
  const o = Object.assign({ keyword: 'ORANGE', dateBasis: 'value-1' }, opts || {});
  const DESC = ['description', 'narrative', 'details', 'transaction details', 'remarks'];
  const DC = ['debit/credit', 'dr/cr', 'debit credit', 'cr/dr'];
  const AMT = ['amount', 'transaction amount'];
  let h = -1;
  for (let i = 0; i < Math.min(rows.length, 80); i++) {
    const map = headerMap(rows[i]);
    if (pick(map, DESC) < 0) continue;
    const hasFlag = pick(map, AMT) >= 0 && pick(map, DC) >= 0;
    const hasPair = pick(map, ['debit']) >= 0 && pick(map, ['credit']) >= 0;
    if (hasFlag || hasPair) { h = i; break; }
  }
  if (h < 0) throw new Error('no header row with a description column plus either an amount and a debit/credit flag, or separate debit and credit columns');
  const map = headerMap(rows[h]);
  const cDesc = pick(map, DESC);
  const cAmt = pick(map, AMT);
  const cDC = pick(map, DC);
  const cDeb = pick(map, ['debit']);
  const cCre = pick(map, ['credit']);
  const splitCols = cDC < 0 && cDeb >= 0 && cCre >= 0;
  const cVal = pick(map, ['value date', 'value dt']);
  const cPost = pick(map, ['transaction date', 'posting date', 'date']);
  const key = norm(o.keyword);

  const byDay = {}, lines = [];
  let scanned = 0, matched = 0, skippedNoDate = 0;
  for (let i = h + 1; i < rows.length; i++) {
    const r = rows[i];
    if (!r || r[cDesc] == null) continue;
    scanned++;
    const desc = String(r[cDesc]);
    if (key && norm(desc).indexOf(key) < 0) continue;
    let amt, credit;
    if (splitCols) {
      const dr = typeof r[cDeb] === 'number' ? r[cDeb] : toNumber(r[cDeb]);
      const cr = typeof r[cCre] === 'number' ? r[cCre] : toNumber(r[cCre]);
      credit = isFinite(cr) && cr !== 0;
      amt = credit ? cr : dr;
    } else {
      amt = typeof r[cAmt] === 'number' ? r[cAmt] : toNumber(r[cAmt]);
      credit = /^c/i.test(String(r[cDC] || '').trim());
    }
    if (!isFinite(amt) || amt === 0) continue;
    const value = cVal >= 0 ? asDate(r[cVal]) : null;
    const post = cPost >= 0 ? asDate(r[cPost]) : null;
    let base;
    if (o.dateBasis === 'description') {
      base = dateInText(desc);
      if (!base) { skippedNoDate++; continue; }
    } else if (o.dateBasis === 'posting') {
      base = post;
    } else {
      base = value || post;
      if (base && o.dateBasis === 'value-1') base = shiftDay(base, -1);
    }
    if (!base) continue;
    const k = dateKey(base);
    const signed = credit ? amt : -amt;
    matched++;
    const b = byDay[k] = byDay[k] || { net: 0, credit: 0, debit: 0, rows: 0 };
    b.net += signed; b.rows++;
    if (credit) b.credit += amt; else b.debit += amt;
    lines.push({ tranDay: k, value: value, posting: post, desc: desc, amount: amt, credit: credit });
  }
  return { byDay: byDay, lines: lines, scanned: scanned, matched: matched,
           skippedNoDate: skippedNoDate, headerRow: h };
}

/** Reconciliation sheet (portal output) → net per transaction date. */
function readRecSheet(rows) {
  const map = headerMap(rows[0]);
  const cTran = pick(map, ['transaction date', 'tran. date', 'tran date']);
  const cStmt = pick(map, ['statement date']);
  const cNet = pick(map, ['transaction net value', 'trans. net value', 'net value']);
  const cAmt = pick(map, ['transaction amount', 'trans. amount']);
  const cCom = pick(map, ['transaction commission', 'trans. commission']);
  if (cTran < 0 || cNet < 0)
    throw new Error('the reconciliation sheet has no Transaction Date / Transaction Net Value columns');
  const byDay = {};
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    if (!r || r[cTran] == null) continue;
    const d = asDate(r[cTran]);
    if (!d) continue;
    const k = dateKey(d);
    const b = byDay[k] = byDay[k] || { net: 0, amount: 0, commission: 0, rows: 0, statementDate: '' };
    const net = typeof r[cNet] === 'number' ? r[cNet] : toNumber(r[cNet]);
    if (isFinite(net)) b.net += net;
    if (cAmt >= 0) { const a = typeof r[cAmt] === 'number' ? r[cAmt] : toNumber(r[cAmt]); if (isFinite(a)) b.amount += a; }
    if (cCom >= 0) { const c = typeof r[cCom] === 'number' ? r[cCom] : toNumber(r[cCom]); if (isFinite(c)) b.commission += c; }
    b.rows++;
    if (!b.statementDate && cStmt >= 0) { const s = asDate(r[cStmt]); if (s) b.statementDate = dateKey(s); }
  }
  return { byDay: byDay, days: Object.keys(byDay).sort() };
}

/** Streaming accumulator for very large reconciliation sheets. */
function recAccumulator() {
  let map = null, cTran = -1, cStmt = -1, cNet = -1, cAmt = -1, cCom = -1;
  const byDay = {};
  return {
    push: function (row) {
      if (!map) {
        map = headerMap(row);
        cTran = pick(map, ['transaction date', 'tran. date', 'tran date']);
        cStmt = pick(map, ['statement date']);
        cNet = pick(map, ['transaction net value', 'trans. net value', 'net value']);
        cAmt = pick(map, ['transaction amount', 'trans. amount']);
        cCom = pick(map, ['transaction commission', 'trans. commission']);
        if (cTran < 0 || cNet < 0)
          throw new Error('the reconciliation sheet has no Transaction Date / Transaction Net Value columns');
        return true;
      }
      if (!row || row[cTran] == null) return true;
      const d = asDate(row[cTran]);
      if (!d) return true;
      const k = dateKey(d);
      const b = byDay[k] = byDay[k] || { net: 0, amount: 0, commission: 0, rows: 0, statementDate: '' };
      const net = typeof row[cNet] === 'number' ? row[cNet] : toNumber(row[cNet]);
      if (isFinite(net)) b.net += net;
      if (cAmt >= 0) { const a = typeof row[cAmt] === 'number' ? row[cAmt] : toNumber(row[cAmt]); if (isFinite(a)) b.amount += a; }
      if (cCom >= 0) { const c = typeof row[cCom] === 'number' ? row[cCom] : toNumber(row[cCom]); if (isFinite(c)) b.commission += c; }
      b.rows++;
      if (!b.statementDate && cStmt >= 0) { const s = asDate(row[cStmt]); if (s) b.statementDate = dateKey(s); }
      return true;
    },
    finish: function () { return { byDay: byDay, days: Object.keys(byDay).sort() }; }
  };
}

/** Line up the two sides, one row per transaction date. */
function compareBank(bank, rec, opts) {
  const o = Object.assign({ tolerance: 20, exceptionsByDay: {}, checkedDays: {} }, opts || {});
  const holidays = new Set(o.holidays || []), weekend = new Set([5, 6]);
  const keys = {};
  Object.keys(bank ? bank.byDay : {}).forEach(k => { keys[k] = 1; });
  Object.keys(rec ? rec.byDay : {}).forEach(k => { keys[k] = 1; });
  const out = Object.keys(keys).sort().map(function (k) {
    const b = bank && bank.byDay[k], r = rec && rec.byDay[k];
    const bankNet = b ? b.net : null, recNet = r ? r.net : null;
    const diff = (bankNet == null || recNet == null) ? null : bankNet - recNet;
    const p = k.split('-');
    const tran = { y: +p[0], m: +p[1] - 1, d: +p[2] };
    const ex = o.exceptionsByDay[k];
    const checked = !!o.checkedDays[k];
    const missingNet = ex ? ex.net : 0;
    const residual = diff == null ? null : diff - missingNet;
    let status;
    if (bankNet == null) status = 'No bank entry';
    else if (recNet == null) status = 'Not in the sheet';
    else if (!checked && Math.abs(diff) > o.tolerance) status = 'Not checked';
    else if (Math.abs(residual) <= o.tolerance) status = (ex && ex.count) ? 'Explained' : 'Within tolerance';
    else if (residual > 0) status = 'Bank higher';
    else status = 'Sheet higher';
    return {
      checked: checked,
      tranDate: k, tranDisp: dateDisp(tran),
      statementDate: (r && r.statementDate) || dateKey(nextWorkingDay(tran, holidays, weekend)),
      bankNet: bankNet, bankCredit: b ? b.credit : null, bankDebit: b ? b.debit : null, bankRows: b ? b.rows : 0,
      recNet: recNet, recRows: r ? r.rows : 0, recAmount: r ? r.amount : null, recCommission: r ? r.commission : null,
      diff: diff, status: status,
      known: ex ? { count: ex.count, net: ex.net, gross: ex.gross == null ? ex.net : ex.gross } : null,
      residual: residual
    };
  });
  const totals = out.reduce(function (a, r) {
    if (r.bankNet != null) a.bank += r.bankNet;
    if (r.recNet != null) a.rec += r.recNet;
    if (r.diff != null) a.diff += r.diff;
    if (r.status === 'Bank higher' || r.status === 'Sheet higher' || r.status === 'Not checked') a.flagged++;
    return a;
  }, { bank: 0, rec: 0, diff: 0, flagged: 0 });
  return { rows: out, totals: totals };
}


