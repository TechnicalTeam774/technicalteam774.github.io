/* =====================================================================
   tests/midlink.js — MIDLink gives back the same sheet, and matches bank
   rows on card + authorization code + amount + date
   Run:  node tests/midlink.js
   Every row is made up here: no real merchant, card or code.
   Exit code 0 = every check passed.
   ===================================================================== */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json' };
let passed = 0; const failed = [];
const check = (name, ok, info) => { if (ok) { passed++; console.log('  ✓ ' + name); } else { failed.push(name); console.log('  ✗ ' + name + (info !== undefined ? '  → ' + JSON.stringify(info).slice(0, 700) : '')); } };

/* ---------- a coloured workbook, written by hand ---------- */
const X = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const L = (i) => String.fromCharCode(65 + i);
const cell = (v, c, r, s) => v === null ? `<c r="${L(c)}${r}" s="${s}"/>` : typeof v === 'number' ? `<c r="${L(c)}${r}" s="${s}"><v>${v}</v></c>` : v.f ? `<c r="${L(c)}${r}" s="${s}"><f>${X(v.f)}</f><v>7</v></c>` : `<c r="${L(c)}${r}" s="${s}" t="inlineStr"><is><t>${X(v)}</t></is></c>`;
const sheet = (rows, st, extra) => `<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="A1:${L(rows[0].length - 1)}${rows.length}"/><sheetViews><sheetView tabSelected="1" topLeftCell="A3" workbookViewId="0"><pane ySplit="1" topLeftCell="A3" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A4" sqref="A4"/></sheetView></sheetViews><cols><col min="1" max="1" width="33" customWidth="1"/></cols><sheetData>` +
  rows.map((r, i) => `<row r="${i + 1}" spans="1:${r.length}" ht="21" customHeight="1">` + r.map((v, c) => cell(v, c, i + 1, st(i, c))).join('') + '</row>').join('') + `</sheetData>${extra || ''}<pageMargins left="0.7" right="0.7" top="0.7" bottom="0.7" header="0.3" footer="0.3"/></worksheet>`;
const STYLES = '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="5"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' + ['FFF16623', 'FF07A99F', 'FFFFFF00'].map((c) => `<fill><patternFill patternType="solid"><fgColor rgb="${c}"/></patternFill></fill>`).join('') + '</fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="5"><xf/><xf fillId="2" applyFill="1"/><xf fillId="3" applyFill="1"/><xf fillId="4" applyFill="1"/><xf numFmtId="14" fillId="3" applyFill="1" applyNumberFormat="1"/></cellXfs></styleSheet>';
const book = (tabs) => {
  const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', P = 'http://schemas.openxmlformats.org/package/2006/';
  return [{ name: '[Content_Types].xml', data: `<Types xmlns="${P}content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/calcChain.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.calcChain+xml"/>${tabs.map((t, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>` },
    { name: '_rels/.rels', data: `<Relationships xmlns="${P}relationships"><Relationship Id="r1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    { name: 'xl/workbook.xml', data: `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${R}"><sheets>${tabs.map((t, i) => `<sheet name="${X(t[0])}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>` },
    { name: 'xl/_rels/workbook.xml.rels', data: `<Relationships xmlns="${P}relationships">${tabs.map((t, i) => `<Relationship Id="rId${i + 1}" Type="${R}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rS" Type="${R}/styles" Target="styles.xml"/><Relationship Id="rC" Type="${R}/calcChain" Target="calcChain.xml"/></Relationships>` },
    { name: 'xl/styles.xml', data: STYLES }, { name: 'xl/calcChain.xml', data: '<calcChain xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><c r="B2" i="1"/></calcChain>' }]
    .concat(tabs.map((t, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: t[1] })));
};

/* ---------- made-up data ---------- */
const D = (d) => 47800 + d;                                                  // Excel days; 47800 = 12 Nov 2030
const iso = (d) => new Date((D(d) - 25569) * 864e5).toISOString().slice(0, 10);
const KH = ['Merchant ID', 'Account ID', 'Store Name', 'Transaction ID', 'Gateway Transaction Reference', 'Type', 'Date', 'amount', 'Card Number', 'Authorization ID', 'Reference Number', 'Card Holder Name', 'Card Type', 'Credentials bank', 'Status'];
const K = (n, ref, d, amt, card, auth, rrn) => ['MID-100-' + n, 'ACC-' + n, 'Shop ' + n, 'TX-' + ref, ref, 'PAYMENT', iso(d), amt, card, auth, rrn];
const csv = (rows) => rows.map((r) => r.join(',')).join('\n') + '\n';
const LOANS = csv([KH, K(1, 'CL900000000001', 1, 500, '', '', ''), K(2, 'CL900000000002', 1, 700, '', '', '')]);
const CARDS = csv([KH,
  K(1, 'G1', 1, 100, '40000011****0001', '012345', ''), K(2, 'G2', 1, 200, '40000022****0002', 'KA12B9', ''), K(2, 'G2R', 1, 200, '40000022****0002', 'KA12B9', '').map((v) => v === 'PAYMENT' ? 'REFUND' : v),
  K(3, 'G3', 1, 300, '40000033****0003', '333333', ''), K(4, 'G4', 1, 400, '40000044****0004', '444444', ''),
  K(5, 'G5', 1, 500, '40000055****0005', '555555', ''), K(6, 'G6', 1, 600, '40000066****0006', '666666', ''),
  K(7, 'G7', 1, 700, '40000077****0007', '777777', ''), K(8, 'G8', 1, 700, '40000077****0007', '777777', ''),
  K(20, 'A1', 1, 210, '50000020****7001', '202020', '').concat('Apple Pay Digital Wallet'), K(21, 'A2', 1, 220, '50000021****7002', '212121', '').concat('Apple Pay Digital Wallet'),
  K(22, 'A3', 1, 230, '50000022****7003', '222222', '').concat('Apple Pay Digital Wallet'), K(23, 'A4', 1, 230, '50000022****7004', '222222', '').concat('Apple Pay Digital Wallet'), K(24, 'A5', 1, 240, '50000024****7005', '242424', '').concat('Some Person'),
  K(30, 'M1', 1, 310, '50780978****8001', '303030', '').concat('', 'MEEZA', 'nbe', 'Approved'),
  K(31, 'M2', 1, 320, '50780978****8002', '313131', '').concat('', 'MEEZA', 'nbe', 'Rejected'), K(32, 'M3', 1, 320, '50780978****8002', '313131', '').concat('', 'MEEZA', 'nbe', 'Approved'),
  K(33, 'M4', 1, 330, '41000000****8003', '323232', '').concat('', 'Visa', 'banque misr', 'Approved'), K(34, 'M5', 1, 330, '41000000****8003', '323232', '').concat('', 'Visa', 'nbe', 'Approved'),
  K(35, 'M6', 20, 340, '41000000****8004', '343434', '').concat('', 'Visa', 'nbe', 'Approved').map((v) => v === 'PAYMENT' ? 'REFUND' : v),
  K(36, 'M7', 5, 350, '41000000****8005', '353535', '').concat('', 'Visa', 'nbe', 'Approved').map((v) => v === 'PAYMENT' ? 'REVERSAL' : v),
  K(37, 'M8', 5, 360, '41000000****8006', '363636', '').concat('', 'Visa', 'nbe', 'Approved'),
  ...[[40, 'R1', 1, 75, 'MOCK01'], [41, 'R2', 1, 76, '414141'], [42, 'R3', 1, 77, 'MOCK01'], [43, 'R4', 1, 77, 'MOCK01'], [44, 'R5', 9, 78, 'MOCK01'], [45, 'R6', 1, 79, 'MOCK01'], [47, 'R8', 1, 81, 'MOCK01']]
    .map((x) => K(x[0], x[1], x[2], x[3], '50780978****9462', x[4], '').concat('Apple Pay Digital Wallet', 'MEEZA', 'nbe', 'Approved').map((v) => v === 'PAYMENT' ? 'REFUND' : v)),
  K(46, 'R7', 1, 80, '50780978****9462', '464646', '').concat('', 'MEEZA', 'nbe', 'Approved'),
  K(9, 'G9', 1, 900, '40000099****0009', '999999', '634100000009')]);
const LH = ['Breakdown Date', 'Vendor', 'Loan Number', 'Settled amount', 'Branch', 'MID', 'Merchant Name'];
const loan = (n, amt) => [D(1), 'Vendor A', n, amt, 'Retail', 'Missing MID', 'Missing MID'];
const VALU = book([
  ['Summary', sheet([['Item', 'Transactions', 'Settled amount'], ['Sales', { f: 'COUNTA(Loans!C2:C4)' }, 1200]], (r) => r ? 0 : 1)],
  ['Loans', sheet([LH, loan('CL900000000001', 495), loan('CL900000000404', 50), loan('CL900000000002', 693), [null, null, null, 1238, null, null, null]], (r, c) => !r ? 1 : c > 4 ? 3 : c ? 2 : 4, '<conditionalFormatting sqref="C2:C4"><cfRule type="duplicateValues" priority="1"/></conditionalFormatting>')],
  ['Missing MID', sheet([LH, loan('CL900000000001', 495), loan('CL900000000404', 50), loan('CL900000000002', 693)], () => 0)]]);
const NH = ['chant Name', 'chant Number', 'Card Holder No.', 'Tran. Date', 'Trans. Batch No.', 'Trans. Amount'];
const nd = (d) => { const p = iso(d).split('-'); return p[2] + ' ' + p[1] + ' ' + p[0]; };
const N = (card, d, auth, amt) => ['BANK SHOP', 'MER001', card, nd(d), auth, amt];
const NBE = book([['Sheet1', sheet([NH,
  N('400000******0001', 1, 12345, 100),                 // all four; Excel dropped the code's leading zero
  N('400000******0002', 1, 'KA12B9', '200.00 CR'),      // a refund, code with letters
  N('499999******9999', 1, 333333, 300),                // another card
  N('400000******0004', 1, 444444, 401),                // another amount
  N('400000******0005', 2, 555555, 500),                // one day later
  N('400000******0006', 4, 666666, 600),                // three days later
  N('400000******0007', 1, 777777, 700),                // two merchants fit
  ['BANK SHOP TOTAL', 'MER001', null, null, null, 2801]], (r) => r ? 2 : 1)]]);
const APPLE = book([['Sheet1', sheet([NH,
  N('500000******1001', 1, 202020, 210),                // Apple Pay, the bank's own last 4
  N('599999******1002', 1, 212121, 220),                // Apple Pay, another first 6
  N('500000******1003', 1, 222222, 230),                // Apple Pay, two merchants fit
  N('500000******1005', 1, 242424, 240),                // not Apple Pay: the last 4 still do not matter
  N('500000******1001', 1, 202020, 211)], (r) => r ? 2 : 1)]]);   // another amount
const POS = book([['Sheet1', sheet([NH.concat('Bank'),
  N('507809******1001', 1, 303030, 310),                // Meeza on a phone, POS: no holder name
  N('507809******1002', 1, 313131, 320),                // a declined try at another merchant
  N('410000******8003', 1, 323232, 330),                // the same keys at another bank
  N('410000******8004', 1, 343434, -340),               // a refund, 19 days later at Kashier
  N('410000******8005', 1, 353535, 350),                // paid by the bank, reversed at Kashier
  N('410000******8006', 1, 363636, 360),                // a payment 4 days apart
  N('507809******1001', 1, 303030, 311)].map((x, i) => i ? x.concat('nbe') : x), (r) => r ? 2 : 1)]]);   // another amount
const REF = book([['Sheet1', sheet([NH,
  N('507809******0599', 1, 900001, -75),                // the code differs at Kashier
  N('507809******0598', 1, 414141, -76),                // the code agrees …
  N('507809******0597', 1, 900002, -76),                // … so this one cannot take the same transaction
  N('507809******0596', 1, 900003, -77),                // two merchants
  N('507809******0595', 1, 900004, -78),                // 8 days apart
  N('507809******0594', 1, 900005, 79),                 // a payment, not a refund
  N('507809******0593', 1, 900006, -80),                // Kashier has a payment only
  N('507809******0592', 1, 900007, -81), N('507809******0591', 1, 900008, -81)], (r) => r ? 2 : 1)]]);   // two bank refunds, one at Kashier
const BM = csv([['Merchant Name', 'Card Number', 'Authorization Code', 'RRN', 'Transaction Amount', 'Transaction Date'],
  ['BANK SHOP', '512345******1111', '000001', '634100000009', 900, iso(1)], ['BANK SHOP', '400000******0001', '012345', '634100000777', 100, iso(1)]]);

(async () => {
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US', timezoneId: 'Africa/Cairo', acceptDownloads: true });
    await ctx.route('**/*', (r) => {
      const u = new URL(r.request().url());
      if (u.origin !== 'https://portal.test') return r.fulfill({ status: 200, body: '' });
      let f = path.join(ROOT, decodeURIComponent(u.pathname)); if (u.pathname.endsWith('/')) f = path.join(f, 'index.html');
      if (!f.startsWith(ROOT) || !fs.existsSync(f)) return r.fulfill({ status: 404, body: 'nf' });
      return r.fulfill({ status: 200, headers: { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }, body: fs.readFileSync(f) });
    });
    await ctx.addInitScript(() => {
      localStorage.setItem('kfo.session', JSON.stringify({ v: 2, email: 'editor@example.com', name: 'Ed', role: 'Editor', via: 'google', at: Date.now(), exp: Date.now() + 3600000, tools: ['midlink'] }));
    });
    const errs = [];
    const zip = async (page, files) => Buffer.from(await page.evaluate(async (fs) => { const u = new Uint8Array(await (await SHEET.zipDeflate(fs)).arrayBuffer()); let s = ''; u.forEach((b) => { s += String.fromCharCode(b); }); return btoa(s); }, files), 'base64');
    /* upload both files with the one button, run, download, and read the file back raw */
    const run = async (src, name, target) => {
      const page = await ctx.newPage(); page.on('pageerror', (e) => errs.push(e.message)); page.on('dialog', (d) => { errs.push('dialog: ' + d.message()); d.dismiss(); });
      await page.goto('https://portal.test/midlink/'); await page.waitForFunction(() => window.KEEP && window.MBANK);
      const buf = typeof target === 'string' ? Buffer.from(target) : await zip(page, target);
      const before = await page.evaluate(() => ({ run: document.querySelector('#run').disabled, out: getComputedStyle(document.querySelector('#out')).display }));
      await page.setInputFiles('#fileAll', [{ name, mimeType: 'application/octet-stream', buffer: buf }, { name: 'TRX.csv', mimeType: 'text/csv', buffer: Buffer.from(src) }]);
      await page.waitForFunction(() => !document.querySelector('#run').disabled);
      const boxes = await page.evaluate(() => { const a = document.querySelector('#boxSrc').getBoundingClientRect(), b = document.querySelector('#boxFill').getBoundingClientRect(); return { src: document.querySelector('#listA').textContent, fill: document.querySelector('#listB').textContent, side: Math.abs(a.top - b.top) < 2 && a.left !== b.left }; });
      await page.click('#run'); await page.waitForSelector('#out.on');
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), warns = await page.textContent('#warns');
      const [d] = await Promise.all([page.waitForEvent('download'), page.click('#dl')]);
      const b64 = fs.readFileSync(await d.path()).toString('base64');
      const out = await page.evaluate(async (b64) => {
        const u = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)), files = {};
        for (const e of SHEET.unzip(u.buffer)) files[e.name] = new TextDecoder().decode(e.method === 8 ? await SHEET.inflateRaw(e.data) : e.data);
        const wb = XLSX.read(u, { type: 'array' }), rows = {};
        wb.SheetNames.forEach((n) => { rows[n] = XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, defval: null }); });
        const bad = Object.keys(files).filter((n) => new DOMParser().parseFromString(files[n], 'application/xml').querySelector('parsererror'));
        return { names: wb.SheetNames, rows, files, bad };
      }, b64);
      await page.close();
      return Object.assign(out, { before, boxes, wide, warns, file: d.suggestedFilename() });
    };

    console.log('Instalment sheet: the same workbook back');
    let o = await run(LOANS, 'ValU.xlsx', VALU);
    check('nothing to run and no results before the files are in', o.before.run && o.before.out === 'none', o.before);
    check('one Upload button puts each file in its own box, side by side on a phone', /TRX\.csv/.test(o.boxes.src) && /ValU\.xlsx/.test(o.boxes.fill) && o.boxes.side, o.boxes);
    check('no sideways scroll on a phone', o.wide <= 0, o.wide);
    check('an .xlsx is not reported as another kind of file', !/xlsx/.test(o.warns), o.warns);
    check('no tab is added', o.names.join() === 'Summary,Loans,Missing MID', o.names);
    check('MID and store name go in their own columns, no other column is added', JSON.stringify(o.rows.Loans.map((r) => r.slice(5))) === JSON.stringify([['MID', 'Merchant Name'], ['MID-100-1', 'Shop 1'], ['Missing MID', 'Missing MID'], ['MID-100-2', 'Shop 2'], [null, null]]), o.rows.Loans);
    const was = VALU.find((f) => f.name === 'xl/worksheets/sheet2.xml').data, strip = (x) => x.replace(/<is>.*?<\/is>/g, '');
    check('the tab\'s XML is unchanged apart from those texts: colours, widths, heights, freeze, rules', strip(was) === strip(o.files['xl/worksheets/sheet2.xml']), o.files['xl/worksheets/sheet2.xml'].slice(0, 600));
    check('the other tab and the styles are byte for byte the same', o.files['xl/worksheets/sheet1.xml'] === VALU.find((f) => f.name === 'xl/worksheets/sheet1.xml').data && o.files['xl/styles.xml'] === STYLES);
    check('the missing tab holds the missing rows only', o.rows['Missing MID'].length === 2 && o.rows['Missing MID'][1][2] === 'CL900000000404', o.rows['Missing MID']);
    const m = o.files['xl/worksheets/sheet3.xml'];
    check('and looks like the main tab: same cell styles, width, height and freeze', /<c r="A1" s="1"/.test(m) && /<c r="A2" s="4"/.test(m) && /<c r="C2" s="2"/.test(m) && /<c r="F2" s="3"/.test(m) && /width="33"/.test(m) && /ht="21"/.test(m) && /state="frozen"/.test(m) && !/tabSelected/.test(m), m.slice(0, 900));
    check('Excel is told to work the formulas out again', /fullCalcOnLoad="1"/.test(o.files['xl/workbook.xml']) && !o.files['xl/calcChain.xml'] && !/calcChain/.test(o.files['[Content_Types].xml'] + o.files['xl/_rels/workbook.xml.rels']));
    check('every part is well-formed', o.bad.length === 0, o.bad);
    check('the file keeps its name', o.file === 'ValU - MID.xlsx', o.file);

    console.log('National Bank statement: card + code + amount + date');
    const EX = ['MID', 'Store Name', 'Transaction ID', 'Match Key', 'Matched Value'];
    o = await run(CARDS, 'NBE.xlsx', NBE);
    const got = o.rows.Sheet1.map((r) => r[6]);
    check('MID, store name, transaction ID and what it matched on are added, in the header\'s own style', JSON.stringify(o.rows.Sheet1[0]) === JSON.stringify(NH.concat(EX)) && /<c r="G1" s="1"/.test(o.files['xl/worksheets/sheet1.xml']), o.rows.Sheet1[0]);
    check('all four agree → MID (a dropped leading zero and a refund included)', got[1] === 'MID-100-1' && got[2] === 'MID-100-2' && o.rows.Sheet1[1][7] === 'Shop 1', got);
    check('each row says what it matched on, with the values', JSON.stringify(o.rows.Sheet1[1].slice(8)) === JSON.stringify(['TX-G1', 'Card Number + Authorization Code + Amount + Date', '400000******0001 · 12345 · 100.00 · ' + iso(1)]), o.rows.Sheet1[1]);
    check('a refund takes the refund\'s transaction, not the payment\'s', o.rows.Sheet1[2][8] === 'TX-G2R', o.rows.Sheet1[2]);
    check('a missing row has no transaction and no match', o.rows.Sheet1[3].slice(8).every((x) => !x), o.rows.Sheet1[3]);
    check('another card → missing', got[3] === 'Missing MID', got);
    check('another amount → missing', got[4] === 'Missing MID', got);
    check('one day apart → MID, and the page says so', got[5] === 'MID-100-5' && /فرق التاريخ/.test(o.warns), [got, o.warns]);
    check('three days apart → missing', got[6] === 'Missing MID', got);
    check('two merchants fit → missing, no guess', got[7] === 'Missing MID', got);
    check('the merchant\'s total line is left alone', got[8] == null, got);
    check('no Missing MID tab for a bank, though rows are missing', o.names.join() === 'Sheet1' && o.bad.length === 0, [o.names, o.bad]);

    console.log('Apple Pay: the bank prints another last 4 for the same card');
    o = await run(CARDS, 'NBE Apple.xlsx', APPLE);
    const ap = o.rows.Sheet1.map((r) => r[6]);
    check('code + amount + date + first 6 → MID, store and transaction, and the row says how', JSON.stringify(o.rows.Sheet1[1].slice(6)) === JSON.stringify(['MID-100-20', 'Shop 20', 'TX-A1', 'Authorization Code + Amount + Date + Card First 6', '500000******1001 (Kashier 50000020****7001) · 202020 · 210.00 · ' + iso(1)]), o.rows.Sheet1[1]);
    check('another first 6, two merchants, another amount → missing; any card type matches', ap.slice(2).join() === 'Missing MID,Missing MID,MID-100-24,Missing MID', ap);

    console.log('POS: Meeza, refunds, declined and other banks');
    o = await run(CARDS, 'NBE POS.xlsx', POS);
    const ps = o.rows.Sheet1.map((r) => r[7]);
    check('a Meeza row with another last 4 matches without a holder name', ps[1] === 'MID-100-30', ps);
    check('a declined transaction and another bank\'s never compete', ps[2] === 'MID-100-32' && ps[3] === 'MID-100-34' && /1.{0,40}مرفوض/.test(o.warns) && /1.{0,40}لبنك تاني/.test(o.warns), [ps, o.warns]);
    check('a refund on another date matches, and the row shows both dates', ps[4] === 'MID-100-35' && o.rows.Sheet1[4][9] === 'TX-M6' && o.rows.Sheet1[4][10] === 'Card Number + Authorization Code + Amount (refund or reversal, another date)' && o.rows.Sheet1[4][11].includes(iso(1) + ' (Kashier ' + iso(20) + ')'), o.rows.Sheet1[4]);
    check('paid by the bank but reversed at Kashier → MID, and the page says so', ps[5] === 'MID-100-36' && /Reversal/.test(o.warns), [ps, o.warns]);
    check('a payment on another date, or another amount → missing', ps[6] === 'Missing MID' && ps[7] === 'Missing MID', ps);
    check('a complete file is not reported as cut', !/65,536/.test(o.warns), o.warns);

    console.log('Refunds whose code differs');
    o = await run(CARDS, 'NBE refunds.xlsx', REF);
    const rf = o.rows.Sheet1.map((r) => r[6]);
    check('first 6 + amount + date → MID, store and transaction, and the page asks to check it', JSON.stringify(o.rows.Sheet1[1].slice(6, 10)) === JSON.stringify(['MID-100-40', 'Shop 40', 'TX-R1', 'Refund: Card First 6 + Amount + Date (authorization code differs)']) && /1.{0,10}ريفاند/.test(o.warns), [o.rows.Sheet1[1], o.warns]);
    check('a refund whose code agrees keeps its transaction; another row cannot take it', rf[2] === 'MID-100-41' && rf[3] === 'Missing MID', rf);
    check('two merchants, 8 days apart, a payment, a payment at Kashier, more bank refunds than Kashier has → missing', rf.slice(4).join() === Array(6).fill('Missing MID').join(), rf);

    const cut = await ctx.newPage(); await cut.goto('https://portal.test/midlink/'); await cut.waitForFunction(() => window.KEEP && window.MBANK);
    const xls = Buffer.from(await cut.evaluate((h) => {                          // an .xls filled to its last row
      const rows = [h]; for (let i = 1; i < 65536; i++) rows.push(['MID-1-1', 'ACC', 'Shop', 'TX-' + i]);
      const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'T'); return XLSX.write(wb, { type: 'base64', bookType: 'biff8' });
    }, KH), 'base64');
    await cut.setInputFiles('#fileA', { name: 'TRX.xls', mimeType: 'application/octet-stream', buffer: xls });
    await cut.setInputFiles('#fileB', { name: 'NBE.xlsx', mimeType: 'application/octet-stream', buffer: await zip(cut, POS) });
    await cut.waitForFunction(() => !document.querySelector('#run').disabled); await cut.click('#run'); await cut.waitForSelector('#out.on');
    const cw = await cut.textContent('#warns'); await cut.close();
    check('an .xls filled to row 65,536 is reported as cut', /TRX\.xls/.test(cw) && /65,536/.test(cw), cw);

    o = await run(LOANS, 'ValU2.xlsx', book([['Loans', VALU.find((f) => f.name === 'xl/worksheets/sheet2.xml').data]]));
    check('a BNPL sheet without a Missing MID tab gets one', o.names.join() === 'Loans,Missing MID' && o.rows['Missing MID'].length === 2 && o.rows.Loans[0].length === 7 && o.bad.length === 0, [o.names, o.rows]);

    console.log('Banque Misr: RRN when both files have it');
    o = await run(CARDS, 'BM.csv', BM);
    check('RRN + amount finds the merchant, and the four keys do when the RRN is not there', o.rows.Sheet1[1][6] === 'MID-100-9' && o.rows.Sheet1[2][6] === 'MID-100-1', o.rows.Sheet1);
    check('codes keep their leading zeros and the bank\'s Merchant Name is not touched', o.rows.Sheet1[1][2] === '000001' && o.rows.Sheet1[1][0] === 'BANK SHOP', o.rows.Sheet1);
    check('the row says it matched on the RRN', o.rows.Sheet1[1][8] === 'TX-G9' && o.rows.Sheet1[1][9] === 'RRN + Amount' && /634100000009/.test(o.rows.Sheet1[1][10]) && o.names.length === 1, o.rows.Sheet1);
    check('no script errors', errs.length === 0, errs);
  } catch (e) { failed.push('crashed: ' + e.message); console.log(e); } finally { await browser.close(); }
  console.log('\n' + passed + ' passed · ' + failed.length + ' failed');
  process.exit(failed.length ? 1 : 0);
})();
