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
for (let i = 0; i < 12; i++) BASE.push([10 + i, 'TRS-2' + (100 + i), 'B-3', 'Test', '013', 10, 1, 'Accepted', 'ebc', '2030-11-20', 'MID-22222-222', 'Shop Beta', 'MATCHED', '2030-11-21']);   // one row on the 21st is spill, not a day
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

/* ------------------- a holiday joined to a weekend: 6 to 9 Jan 2027, worked on Sunday the 10th ------------------- */
async function weekend(ctx, F, tmp) {
  const day = (d, n) => Array.from({ length: n }, (_, i) => [i, 'TRS-' + d + i, 'B', 'T', '010', 10, 1, 'Rejected', 'ebc', '2027-01-' + d, 'MID-11111-111', 'Shop Alpha', 'MATCHED', '']);
  const T = (days) => xlsx('Transfers', [TH].concat(...days.map(([d, n]) => day(d, n))));
  const st = F('St-Jan.csv', csv([SH, line(1, '2027-01-05 09:00:00', 'Incoming Domestic Transfer | RJT corpay TRS-X'),
    line(10, '2027-01-06 09:00:00', 'Incoming Domestic Transfer | RJT corpay TRS-060'), line(700, '2027-01-06 12:00:00', 'LCY incoming swift | A'),
    line(20.25, '2027-01-07 09:00:00', 'Incoming Domestic Transfer | RJT corpay TRS-070'), line(1000, '2027-01-08 20:00:00', 'Credit interest | '),
    line(800, '2027-01-09 12:00:00', 'LCY incoming swift | B'), line(5, '2027-01-10 08:00:00', 'LCY incoming swift | C')]));
  const au = F('Au-Jan.csv', csv([AUD[0], ['o', 'topup', 'A', 'MID-6-6', 'R', 700, 0, 0, '10-01-2027 11:00 AM', '', '', ''], ['o', 'topup', 'A', 'MID-9-9', 'R', 800, 0, 0, '10-01-2027 11:05 AM', '', '', '']]));
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.clock.setFixedTime(new Date('2027-01-10T10:00:00Z'));
  p.setDefaultTimeout(8000);
  await p.goto('https://portal.test/bm-payout-recon/');
  await p.evaluate(() => { localStorage.removeItem('bmpr.runs'); localStorage.removeItem('bmpr.dayticks'); }); await p.reload();
  const picked = () => p.innerText('#picked'), press = (d) => p.click('[data-day="' + d + '"]');
  const groups = () => p.$$eval('#pending [data-group]', (b) => b.map((x) => x.textContent));
  check('days: nothing on record says so', /Nothing on record/.test(await p.innerText('#pending')));
  await press('2027-01-01');
  check('days: a Friday picks Thursday to Saturday, across the month', await picked() === '31 Dec 2026-01-02 Jan 2027', await picked());
  await p.click('#tick');
  check('days: what is not reconciled, weekend as one', JSON.stringify(await groups()) === JSON.stringify(['03 Jan 2027', '04 Jan 2027', '05 Jan 2027', '06 Jan 2027', '07-08-09 Jan 2027']), await groups());
  await press('2027-01-04'); await press('2027-01-06');
  check('days: a gap between picked days is said', /05 Jan 2027 is between/.test(await p.innerText('#gap').catch(() => '')));
  await p.click('#clear');
  await press('2027-01-06'); await p.click('[data-group="2027-01-07,2027-01-08,2027-01-09"]');
  check('days: the day before a holiday joins the weekend', await picked() === '06-07-08-09 Jan 2027', await picked());
  await p.click('#clear');
  await p.setInputFiles('#fBase', F('transfers_4.xlsx', T([['06', 30], ['07', 20], ['08', 12], ['09', 12], ['10', 1]])));
  await p.waitForSelector('#dBase.is-ready');
  check('days: read from the transfers file, spill left out', await picked() === '06-07-08-09 Jan 2027', await picked());
  await p.setInputFiles('#fStmt', st); await p.setInputFiles('#fAudit', au);
  await p.waitForFunction(() => !document.getElementById('download').disabled && !/Reading/.test(document.getElementById('notes').textContent));
  const sum = await p.innerText('#sum'), by = await p.innerText('#tDay');
  check('period: four days together = 2,530.25, tied', /2,530\.25/.test(sum) && /30\.25\s+2 lines/.test(sum) && /1,500\.00\s+2 lines/.test(sum) && /Ties out/.test(sum), sum);
  check('period: a row per day', /Wed 06 Jan 2027\s+710\.00\s+10\.00\s+700\.00\s+0\.00\s+0\.00/.test(by) && /Sat 09 Jan 2027\s+800\.00/.test(by), by);
  check('period: a credit topped up on the first day back is matched', /MID-6-6/.test(await p.innerText('#tCr')) && /MID-9-9/.test(await p.innerText('#tCr')));
  await press('2027-01-06');
  check('period: a day of the file left out is said', /also has 06 Jan 2027/.test(await p.innerText('#notes')), await p.innerText('#notes'));
  await press('2027-01-06');
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#download')]);
  check('period: file name', dl.suggestedFilename() === 'REC BM Payout 06-07-08-09 Jan 2027 (ACC 026).xlsx', dl.suggestedFilename());
  await p.waitForFunction(() => (JSON.parse(localStorage.getItem('bmpr.runs')) || {})['2027-01-09']);
  check('days: done after the download, the rest still listed', JSON.stringify(await groups()) === JSON.stringify(['03 Jan 2027', '04 Jan 2027', '05 Jan 2027']), await groups());
  check('days: no "already" note for the file just made', !(await p.$('#already')));
  await p.setInputFiles('#fBase', F('transfers_5.xlsx', T([['07', 20], ['08', 12], ['09', 12]]))); await p.waitForSelector('#already');
  check('days: a second time is said', /07 Jan 2027 \(REC downloaded/.test(await p.innerText('#already')) && await picked() === '07-08-09 Jan 2027', await p.innerText('#already'));
  await p.click('#clear'); await press('2026-12-31'); await p.click('#tick');
  check('days: a tick can be taken off', await p.evaluate(() => !Object.keys(JSON.parse(localStorage.getItem('bmpr.dayticks'))).length));
  check('days: no script errors', !errs.length, errs);
  await p.evaluate(() => localStorage.setItem('bmpr.dayticks', JSON.stringify({ '2027-01-02': { at: 1, by: '' } }))); await p.reload(); await press('2027-01-06');
  await p.setViewportSize({ width: 1280, height: 900 }); await p.screenshot({ path: path.join(tmp, 'days-wide.png') });
  await p.evaluate(() => { document.documentElement.setAttribute('data-theme', 'dark'); });
  await p.setViewportSize({ width: 390, height: 860 }); await p.screenshot({ path: path.join(tmp, 'days-phone.png') });
  check('days: phone width fits', await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  /* the portal's home page: 3, 4 and 5 Jan are missing after 2 Jan; up to 9 Jan */
  await p.evaluate(() => localStorage.setItem('bmpr.dayticks', JSON.stringify({ '2027-01-02': { at: 1, by: '' } })));
  const h = await ctx.newPage(); await h.clock.setFixedTime(new Date('2027-01-10T10:00:00Z')); await h.goto('https://portal.test/tools/');
  await h.waitForFunction(() => window.KHome);
  const facts = await h.evaluate(() => { KHome.render({ me: { name: 'Ed' }, entries: [], pins: [], tools: [{ id: 'bm-payout-recon', g: 'recon', n: 'BM Payout Recon', icon: 'bank' }], canUse: () => true, stat: () => '', sub: () => '', ago: () => '', heroLine: () => '', toolName: (x) => x }); return document.getElementById('kpis').textContent; });
  check('home: last day reconciled and how many are missing', /up to 09-Jan-2027.*days not reconciled yet: 3/.test(facts), facts);
  await h.close();
  await p.close();
}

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
      localStorage.setItem('kfo.session', JSON.stringify({ v: 2, email: 'editor@example.com', name: 'Ed', role: 'Editor', via: 'google', at: Date.now(), exp: Date.parse('2031-01-01T00:00:00Z'), tools: ['bm-payout-recon'] }));
      localStorage.setItem('kfo.ui', JSON.stringify({ theme: 'light', lang: 'en' }));
      window.__csp = []; document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(e.violatedDirective));
    });
    const page = await ctx.newPage(); const errs = []; page.on('pageerror', (e) => errs.push(e.message));
    await page.goto('https://portal.test/bm-payout-recon/');
    check('download is off until the files are in', await page.isDisabled('#download'));
    await page.setInputFiles('#fBase', base);
    await page.waitForSelector('#dBase.is-ready');
    check('the day comes from the transfers file', await page.innerText('#picked') === '20 Nov 2030', await page.innerText('#picked'));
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
    await weekend(ctx, F, tmp);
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
