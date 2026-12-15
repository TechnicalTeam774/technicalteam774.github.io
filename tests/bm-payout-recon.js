/* =====================================================================
   tests/bm-payout-recon.js — BM Payout Recon (ACC 026)
   Run:  node tests/bm-payout-recon.js
   Every file here is made up in this script: no real statement, transfer
   or merchant. Exit code 0 = every check passed.
   ===================================================================== */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css' };
let passed = 0; const failed = [];
const check = (name, ok, info) => { if (ok) { passed++; console.log('  ✓ ' + name); } else { failed.push(name); console.log('  ✗ ' + name + (info !== undefined ? '  → ' + JSON.stringify(info).slice(0, 600) : '')); } };

/* ------------------------- a deflated .xlsx, as Kashier exports it ------------------------- */
function crc32(buf) { let c = -1; for (const b of buf) { c ^= b; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; } return (c ^ -1) >>> 0; }
function zip(files) {
  const parts = [], cen = []; let off = 0;
  for (const [name, text] of files) {
    const raw = Buffer.from(text), data = zlib.deflateRawSync(raw), nb = Buffer.from(name);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034B50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(crc32(raw), 14); lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(nb.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014B50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(8, 10);
    ch.writeUInt32LE(crc32(raw), 16); ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(raw.length, 24); ch.writeUInt16LE(nb.length, 28); ch.writeUInt32LE(off, 42);
    parts.push(lh, nb, data); cen.push(ch, nb); off += 30 + nb.length + data.length;
  }
  const cd = Buffer.concat(cen), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054B50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat(parts.concat([cd, end]));
}
const x = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
function sheet(rows) {
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
    rows.map((r, i) => '<row r="' + (i + 1) + '">' + r.map((v) => typeof v === 'number' ? '<c><v>' + v + '</v></c>' : '<c t="str"><v>' + x(v) + '</v></c>').join('') + '</row>').join('') + '</sheetData></worksheet>';
}
function xlsx(name, rows) {
  return zip([
    ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'],
    ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
    ['xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet sheetId="1" name="' + name + '" state="visible" r:id="rId3"/></sheets></workbook>'],
    ['xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'],
    ['xl/worksheets/sheet1.xml', sheet(rows)]
  ]);
}

/* ------------------------------ the made-up day: 20 Nov 2030 ------------------------------ */
const TH = ['ID', 'Transfer ID', 'Batch ID', 'Recipient Name', 'Recipient Number', 'Amount', 'Cost Fees', 'Provider Status', 'Provider', 'Transfer Date', 'MID', 'Store Name', 'Status', 'Upload Date'];
const BASE = [TH,
  [1, 'TRS-1001', 'B-1', 'Test One', '010', 500, 3.5, 'Rejected', 'ebc', '2030-11-20', 'MID-11111-111', 'Shop Alpha', 'WRONG_COST_POSITIVE', '2030-11-21'],
  [2, 'TRS-1002', 'B-1', 'Test Two', '011', 1200.5, 3.5, 'Accepted', 'ebc', '2030-11-20', 'MID-22222-222', 'Shop Beta', 'MATCHED', '2030-11-21'],
  [3, 'TRS-1003', 'B-2', 'Test Three', '012', 75.25, 3.5, 'Returned', 'ebc', '2030-11-21', 'MID-11111-111', 'Shop Alpha', 'WRONG_COST_POSITIVE', '2030-11-21']];
const RET = [['Transfer Id', 'Status', 'Amount', 'Merchant Id', 'Store Name'], ['TRS-0999', 'FAILED', 300, 'MID-33333-333', 'Shop Gamma']];
const SH = ['Balance After Txn', 'Credit', 'Debit', 'Transaction Date/Time', 'Value Date', 'Description', 'Instrument Code'];
const line = (cr, when, desc) => [0, cr, 0, when, when.slice(0, 10), desc, 'X'];
const STMT1 = [['STATEMENT OF ACCOUNT'], [], SH,
  line(500, '2030-11-20 09:00:00', 'Incoming Domestic Transfer | RJT corpay TRS-1001'),
  line(1200.5, '2030-11-20 09:05:00', 'Incoming Domestic Transfer | RTN corpay TRS-1002'),
  line(300, '2030-11-20 10:00:00', 'Miscellaneous Credit | reject corpay - TRS-0999'),
  line(77, '2030-11-20 10:30:00', 'Incoming Domestic Transfer | RJT corpay TRS-4242'),
  line(9000000, '2030-11-20 11:00:00', 'BP Online CR | OWN transfer for id OWN1 From 1550001000000120 to 1550000000000000 - '),
  line(250000, '2030-11-20 12:00:00', 'BP Online CR | IBM transfer for id IBM1 From 1550001000000037 to 1550000000000000 - ')];
const STMT2 = [['STATEMENT OF ACCOUNT'], SH,
  line(300, '2030-11-20 10:00:00', 'Miscellaneous Credit | reject corpay - TRS-0999'),   // same line in the next statement
  line(5000, '2030-11-20 13:00:00', 'LCY incoming swift inside Egypt | - Test Co - top up'),
  line(5000, '2030-11-20 14:00:00', 'IPN Network Fund Transfer | Instant Transfer from Test Person'),
  line(42.42, '2030-11-20 15:00:00', 'Incoming Domestic Transfer | ACH Transfer: Unknown payer'),
  line(1000, '2030-11-20 20:00:00', 'Credit interest | '),
  line(999, '2030-11-21 08:00:00', 'Incoming Domestic Transfer | RJT corpay TRS-1003'),
  [0, 0, 60, '2030-11-20 16:00:00', '2030-11-20', 'Fund transfer debit | BMISEGCX-1', 'DR']];
const AUD = [['Origin', 'Operation', 'Account ID', 'Merchant ID', 'External Reference', 'Amount', 'Balance Before', 'Balance After', 'Value Date', 'User Email', 'User Name', 'Comment'],
  ['ops', 'topup', 'A', 'MID-55555-555', 'R3', 5000, 0, 0, '20-11-2030 04:10 PM', 'a@example.com', 'A', 'Deposit'],
  ['ops', 'topup', 'A', 'MID-44444-444', 'R2', 5000, 0, 0, '20-11-2030 01:30 PM', 'a@example.com', 'A', 'Deposit'],
  ['ops', 'topup', 'A', 'MID-99999-999', 'R1', 250000, 0, 0, '19-11-2030 11:00 AM', 'a@example.com', 'A', 'Deposit']];
const csv = (rows) => rows.map((r) => r.map((v) => /[",\n]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : v).join(',')).join('\n');

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bpr-'));
  const F = (n, b) => { const p = path.join(tmp, n); fs.writeFileSync(p, b); return p; };
  const base = F('transfers_1.xlsx', xlsx('Transfers', BASE)), ret = F('TRANSFERS_x.xlsx', xlsx('Transfers', RET));
  const s1 = F('Statement-1.csv', csv(STMT1)), s2 = F('Statement-2.csv', csv(STMT2)), aud = F('Audit.csv', csv(AUD));
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'en-US', timezoneId: 'Africa/Cairo', acceptDownloads: true });
    await ctx.route('**/*', (r) => {
      const u = new URL(r.request().url());
      if (u.origin !== 'https://portal.test') return r.fulfill({ status: 200, body: '' });
      let f = path.join(ROOT, decodeURIComponent(u.pathname)); if (u.pathname.endsWith('/')) f = path.join(f, 'index.html');
      if (!f.startsWith(ROOT) || !fs.existsSync(f)) return r.fulfill({ status: 404, body: 'nf' });
      return r.fulfill({ status: 200, headers: { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }, body: fs.readFileSync(f) });
    });
    await ctx.addInitScript(() => {
      localStorage.setItem('kfo.session', JSON.stringify({ v: 2, email: 'editor@example.com', name: 'Ed', role: 'Editor', via: 'google', at: Date.now(), exp: Date.now() + 3600000, tools: ['bm-payout-recon'] }));
      localStorage.setItem('kfo.ui', JSON.stringify({ theme: 'light', lang: 'en' }));
      window.__csp = []; document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(e.violatedDirective));
    });
    const page = await ctx.newPage(); const errs = []; page.on('pageerror', (e) => errs.push(e.message));
    await page.goto('https://portal.test/bm-payout-recon/');
    check('download is off until the files are in', await page.isDisabled('#download'));
    await page.setInputFiles('#fBase', base);
    await page.waitForFunction(() => /transfers_1/.test(document.getElementById('iBase').textContent));
    check('the day comes from the transfers file', await page.inputValue('#day') === '2030-11-20', await page.inputValue('#day'));
    await page.setInputFiles('#fStmt', [s1, s2]);
    await page.setInputFiles('#fAudit', aud);
    await page.setInputFiles('#fRet', ret);
    await page.waitForFunction(() => !document.getElementById('download').disabled && !/Reading/.test(document.getElementById('notes').textContent));
    const sum = await page.innerText('#sum');
    check('credits of the day, each line once', /9,263,119\.92/.test(sum), sum);
    check('RTN 4 lines = 2,077.50', /2,077\.50\s+4 lines/.test(sum), sum);
    check('Credited 3 lines = 10,042.42', /10,042\.42\s+3 lines/.test(sum), sum);
    check('own accounts and interest left out = 9,251,000.00', /9,251,000\.00\s+3 lines/.test(sum), sum);
    check('ties out', /Ties out/.test(sum), sum);
    const notes = await page.innerText('#notes');
    check('unknown TRS flagged', /TRS-4242/.test(notes), notes);
    check('a returned transfer still Accepted is flagged', /TRS-1002.*Accepted/.test(notes), notes);
    check('a credit with no top-up is flagged', /42\.42 has no top-up/.test(notes), notes);
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#download')]);
    check('file name in the REC style', dl.suggestedFilename() === 'REC BM Payout 20 Nov 2030 (ACC 026).xlsx', dl.suggestedFilename());
    const out = fs.readFileSync(await dl.path());
    const got = await page.evaluate(async (b64) => {
      const u = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)); const s = await SHEET.read(new File([u], 'o.xlsx'));
      return s.sheets.map((t) => ({ name: t.name, rows: t.rows }));
    }, out.toString('base64'));
    check('three sheets in order', got.map((s) => s.name).join('|') === 'Transfers|RTN|Credited Amounts', got.map((s) => s.name));
    check('the transfers sheet reads back the same', JSON.stringify(got[0].rows.map((r) => r.map(String))) === JSON.stringify(BASE.map((r) => r.map(String))), got[0].rows[1]);
    check('RTN rows', JSON.stringify(got[1].rows) === JSON.stringify([['MID', 'Store Name', 'Amount'], ['MID-11111-111', 'Shop Alpha', 500], ['MID-22222-222', 'Shop Beta', 1200.5], ['MID-33333-333', 'Shop Gamma', 300], ['Missing MID', 'N/A', 77]]), got[1].rows);
    check('Credited rows: earliest top-up to the earliest credit', JSON.stringify(got[2].rows) === JSON.stringify([['MID', 'Store Name', 'Amount'], ['MID-44444-444', 'N/A', 5000], ['MID-55555-555', 'N/A', 5000], ['Missing MID', 'N/A', 42.42]]), got[2].rows);
    /* byte for byte: the uploaded sheet part is not touched */
    const parts = (buf) => { const m = {}; let p = buf.length - 22; while (buf.readUInt32LE(p) !== 0x06054B50) p--; let q = buf.readUInt32LE(p + 16); const n = buf.readUInt16LE(p + 10);
      for (let i = 0; i < n; i++) { const nl = buf.readUInt16LE(q + 28), el = buf.readUInt16LE(q + 30), cl = buf.readUInt16LE(q + 32), lo = buf.readUInt32LE(q + 42), cs = buf.readUInt32LE(q + 20), meth = buf.readUInt16LE(q + 10);
        const name = buf.toString('utf8', q + 46, q + 46 + nl), ds = lo + 30 + buf.readUInt16LE(lo + 26) + buf.readUInt16LE(lo + 28), d = buf.subarray(ds, ds + cs);
        m[name] = meth === 8 ? zlib.inflateRawSync(d) : d; q += 46 + nl + el + cl; } return m; };
    const a = parts(fs.readFileSync(base)), b = parts(out);
    check('the transfers sheet part is byte for byte the same', Buffer.compare(a['xl/worksheets/sheet1.xml'], b['xl/worksheets/sheet1.xml']) === 0);
    check('the new sheets carry no styles', !/ s="/.test(String(b['xl/worksheets/sheet2.xml'])) && !/<cols|<fill|<font/.test(String(b['xl/worksheets/sheet2.xml']) + String(b['xl/worksheets/sheet3.xml'])));
    check('activity logged', await page.evaluate(() => JSON.stringify(localStorage).includes('REC BM Payout 20 Nov 2030')));
    check('store names remembered', await page.evaluate(() => (JSON.parse(localStorage.getItem('bmpr.names.v1')) || {})['MID-33333-333'] === 'Shop Gamma'));
    /* a file already processed is refused, not doubled */
    await page.setInputFiles('#fBase', F('again.xlsx', out));
    await page.waitForFunction(() => !document.getElementById('download').disabled);
    await page.click('#download'); await page.waitForTimeout(400);
    check('an output file uploaded again is refused', /already has a "RTN" sheet/.test(await page.innerText('#kfoToast').catch(() => '')));
    check('no CSP violations', (await page.evaluate(() => window.__csp)).length === 0, await page.evaluate(() => window.__csp));
    check('no script errors', errs.length === 0, errs);
    await page.setViewportSize({ width: 390, height: 860 });
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check('phone width: no sideways scroll', over <= 0, over);
    await page.screenshot({ path: path.join(tmp, 'bpr-phone.png'), fullPage: true });
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.screenshot({ path: path.join(tmp, 'bpr-wide.png'), fullPage: true });
    console.log('  screenshots: ' + tmp);
    await ctx.close();
  } catch (e) { check('test run finished', false, e.stack); }
  await browser.close();
  console.log(`\n${passed} passed, ${failed.length} failed`);
  process.exit(failed.length ? 1 : 0);
})();
