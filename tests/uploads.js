/* =====================================================================
   tests/uploads.js: adding files, the same in every tool
   Run:  node tests/uploads.js
   Every row is made up here: no real merchant, card or code.
   Exit code 0 = every check passed.
   ===================================================================== */
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json' };
const XLSX_CT = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
let passed = 0; const failed = [];
const check = (name, ok, info) => { if (ok) { passed++; console.log('  ✓ ' + name); } else { failed.push(name); console.log('  ✗ ' + name + (info !== undefined ? '  → ' + JSON.stringify(info).slice(0, 500) : '')); } };
const until = async (fn, ms) => { const end = Date.now() + (ms || 8000); while (Date.now() < end) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 50)); } return false; };

/* ---------- a workbook written by hand, compressed like Excel's ---------- */
const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b) => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
function zip(files) {
  const out = [], dir = []; let at = 0;
  files.forEach(([name, text]) => {
    const raw = Buffer.from(text), z = zlib.deflateRawSync(raw, { level: 1 }), n = Buffer.from(name), h = Buffer.alloc(30), d = Buffer.alloc(46);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(8, 8); h.writeUInt32LE(crc(raw), 14); h.writeUInt32LE(z.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(n.length, 26);
    d.writeUInt32LE(0x02014b50, 0); d.writeUInt16LE(20, 4); d.writeUInt16LE(20, 6); h.copy(d, 10, 8, 30); d.writeUInt32LE(at, 42);
    out.push(h, n, z); dir.push(d, n); at += 30 + n.length + z.length;
  });
  const c = Buffer.concat(dir), e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(files.length, 8); e.writeUInt16LE(files.length, 10); e.writeUInt32LE(c.length, 12); e.writeUInt32LE(at, 16);
  return Buffer.concat([...out, c, e]);
}
const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const L = (i) => String.fromCharCode(65 + i);
const rowXml = (r, i) => '<row r="' + (i + 1) + '">' + r.map((v, c) => v == null ? '' : typeof v === 'number' ? '<c r="' + L(c) + (i + 1) + '"><v>' + v + '</v></c>' : '<c r="' + L(c) + (i + 1) + '" t="inlineStr"><is><t>' + xml(v) + '</t></is></c>').join('') + '</row>';
function book(tabs) {
  const NS = 'http://schemas.openxmlformats.org/', R = NS + 'officeDocument/2006/relationships', M = NS + 'spreadsheetml/2006/main';
  return zip([['[Content_Types].xml', '<Types xmlns="' + NS + 'package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="' + XLSX_CT + '.main+xml"/>' + tabs.map((t, i) => '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('') + '</Types>'],
    ['_rels/.rels', '<Relationships xmlns="' + NS + 'package/2006/relationships"><Relationship Id="r1" Type="' + R + '/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
    ['xl/workbook.xml', '<workbook xmlns="' + M + '" xmlns:r="' + R + '"><sheets>' + tabs.map((t, i) => '<sheet name="' + t[0] + '" sheetId="' + (i + 1) + '" r:id="r' + (i + 1) + '"/>').join('') + '</sheets></workbook>'],
    ['xl/_rels/workbook.xml.rels', '<Relationships xmlns="' + NS + 'package/2006/relationships">' + tabs.map((t, i) => '<Relationship Id="r' + (i + 1) + '" Type="' + R + '/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>').join('') + '</Relationships>'],
    ...tabs.map((t, i) => ['xl/worksheets/sheet' + (i + 1) + '.xml', '<worksheet xmlns="' + M + '"><sheetData>' + t[1].map(rowXml).join('') + '</sheetData></worksheet>'])]);
}
const file = (name, buffer) => ({ name, mimeType: /csv$/.test(name) ? 'text/csv' : XLSX_CT, buffer: Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer) });

/* ---------- made-up data ---------- */
const DAY = '2026-12-13';
const REC = [['Merchant Name', 'Merchant Number', 'Statement Date', 'Transaction Net Value', 'Status'], ['Shop A', '1550001', DAY, 100.5, 'Settled'], ['Shop A', '1550001', DAY, 200, 'Settled']];
const BANK = [['Customer Name:', 'Example'], ['Transaction Date', 'Value Date', 'Transaction Reference', 'Description', 'Debit', 'Credit'], [DAY, DAY, 'FT1', 'MID: 1550001 settlement', 0, 300.5]];
const INSTANT = [['Request Info', [['MID', 'Store Name', 'Transferred amount', 'Account Holder Name', 'Account Number', 'Bank Name', 'Bank Abbreviation', 'Payout Method'], ['MID-1-1', 'Shop A', 1234.56, 'Holder', 'EG001', 'National Bank of Egypt', 'NBE', 'Bank']]],
  ['Breakdown', [['Merchant ID', 'Transaction ID', 'Transferred amount'], ['MID-1-1', 'TX-1', 1234.56]]]];
const AMS = 'Type,Date,Merchant,Original_Trancation,Amount,MDR,Net_Amount,Consumer_Amount\nPurchase,"December 13, 2026 1:05:00 PM",10623877212-1,R1,100.00,-1.00,99.00,100.00\nPurchase,"December 13, 2026 2:05:00 PM",10623877212-1,R2,50.00,-0.50,49.50,50.00\n';
const TRX = 'Type,Date,MerchantId,System Reference,Mobile,NetworkReference,Amount\nPurchase,"December 13, 2026 1:05:00 PM",10623877212,R1,0100,N1,100.00\nPurchase,"December 13, 2026 2:05:00 PM",10623877212,R2,0100,N2,50.00\n';
const LAB = '"CreditorName","CreditorAccountNumber","CreditorBank","TransactionAmount"\nALBORG LABORATORIES,12345678901234567890,BANKEGCX,10.123\nALBORG LABORATORIES,12345678901234567891,BANKEGCX,5\n';
const BIG = 120000;
const bigRows = () => { const r = [['RRN', 'Amount', 'Merchant', 'Status']]; for (let i = 0; i < BIG; i++) r.push([String(100000000000 + i), i / 100, 'Shop ' + (i % 500), 'Settled']); return r; };

const TOOLS = [['nbe-online'], ['recondesk', "S.view='reconcile';render()"], ['recondesk', "S.acct='074';S.view='import';render()"], ['bm-payout-recon'], ['midlink'], ['rrn-check'], ['wallet-reconciliation'], ['idh-settlement'], ['ipn-splitter']];

(async () => {
  const browser = await chromium.launch();
  const open = async (tool, o) => {
    o = o || {};
    const ctx = await browser.newContext({ viewport: { width: o.width || 1280, height: 860 }, locale: 'en-US', timezoneId: 'Africa/Cairo' });
    await ctx.route('**/*', (r) => {
      const u = new URL(r.request().url());
      if (u.origin !== 'https://portal.test') return r.fulfill({ status: 200, body: '' });
      let p = path.join(ROOT, decodeURIComponent(u.pathname)); if (u.pathname.endsWith('/')) p = path.join(p, 'index.html');
      return fs.existsSync(p) ? r.fulfill({ status: 200, headers: { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' }, body: fs.readFileSync(p) }) : r.fulfill({ status: 404, body: '' });
    });
    await ctx.addInitScript((o) => {
      localStorage.setItem('kfo.session', JSON.stringify({ v: 2, email: 'owner@example.com', name: 'Owner', role: 'Owner', via: 'google', at: Date.now(), exp: Date.now() + 3600000, tools: o.tools }));
      localStorage.setItem('kfo.ui', JSON.stringify({ theme: o.theme, lang: 'en' }));
    }, { theme: o.theme || 'light', tools: TOOLS.map((t) => t[0]) });
    const page = await ctx.newPage(); page.errs = [];
    page.on('pageerror', (e) => page.errs.push(e.message)); page.on('dialog', (d) => { page.errs.push('dialog: ' + d.message()); d.dismiss(); });
    await page.goto('https://portal.test/' + tool + '/', { waitUntil: 'load' });
    if (o.go) await page.evaluate(o.go);
    await until(() => page.evaluate(() => !!document.querySelector('.up-slot')));
    return page;
  };
  const done = (page) => page.context().close();

  try {
    console.log('The same place for files in every tool');
    await Promise.all(TOOLS.map(async ([tool, go]) => {
      const phone = await open(tool, { width: 390, go }), dark = await open(tool, { theme: 'dark', go });
      const name = tool + (go && /074/.test(go) ? ' (PSP import)' : '');
      check(name + ': the place for files is there, and a phone does not scroll sideways', await phone.evaluate(() => document.querySelectorAll('.up-slot').length > 0 && document.documentElement.scrollWidth <= 390), await phone.evaluate(() => document.documentElement.scrollWidth));
      check(name + ': dark mode reaches it', await dark.evaluate(() => { const m = getComputedStyle(document.querySelector('.up-slot')).backgroundColor.match(/[\d.]+/g).map(Number); return m[0] + m[1] + m[2] < 200; }), await dark.evaluate(() => getComputedStyle(document.querySelector('.up-slot')).backgroundColor));
      check(name + ': no errors', !phone.errs.length && !dark.errs.length, phone.errs.concat(dark.errs));
      await done(phone); await done(dark);
    }));

    console.log('A large file');
    const page = await open('ipn-splitter');
    await page.evaluate(() => { const i = document.createElement('input'); i.type = 'file'; i.id = 'probe'; document.body.appendChild(i); });
    const read = async (f, how) => {
      await page.setInputFiles('#probe', f);
      return page.evaluate(async (how) => {
        let gap = 0, last = performance.now(), n = 0; const beat = setInterval(() => { const t = performance.now(); gap = Math.max(gap, t - last); last = t; }, 5);
        try {
          const job = READER.read(document.querySelector('#probe').files[0], { as: how.as || 'sheet', onProgress: () => { if (++n === 2 && how.cancel) job.cancel(); } });
          const r = await job; return { rows: r.rows, first: r.sheets[0].rows[1], last: r.sheets[0].rows[r.rows - 1], gap: Math.round(gap) };
        } catch (e) { return { code: e.code, why: UP.why(e) }; } finally { clearInterval(beat); }
      }, how || {});
    };
    const rows = bigRows(), big = book([['Sheet1', rows]]), bigCsv = rows.map((r) => r.join(',')).join('\n');
    for (const [name, body] of [['big.xlsx', big], ['big.csv', bigCsv]]) {
      const r = await read(file(name, body));
      check(name + ': all ' + BIG.toLocaleString('en-US') + ' rows are read', r.rows === BIG + 1 && String(r.last[0]) === String(100000000000 + BIG - 1) && r.last[1] === (BIG - 1) / 100, r);
      check(name + ': the page never stops for half a second', r.gap < 500, r.gap);
    }
    check('stopping a read gives nothing back', (await read(file('big.xlsx', big), { cancel: true })).code === 'cancelled');

    console.log('A file that cannot be read says why');
    const small = book([['Sheet1', REC]]);
    const sheetAt = big.length - 200000;
    const bad = { empty: ['x.xlsx', Buffer.alloc(0)], damaged: ['x.xlsx', big.subarray(0, sheetAt)], format: ['x.xlsx', Buffer.from('%PDF-1.7 not a sheet')] };
    for (const k of Object.keys(bad)) { const r = await read(file(...bad[k])); check(k + ': ' + r.why, r.code === k && r.why.length > 20, r); }
    const half = zip([]);
    check('an empty zip is not taken for an empty sheet', !!(await read(file('x.xlsx', half))).code);
    await done(page);

    console.log('Each file goes to its own place');
    const rd = await open('recondesk', { go: "S.view='reconcile';render()" });
    const [pick] = await Promise.all([rd.waitForEvent('filechooser'), rd.click('#rcAll')]);
    await pick.setFiles([file('statement.xlsx', book([['Sheet1', BANK]])), file('rec.xlsx', small)]);
    check('ReconDesk: both files chosen at once land in the right boxes', await until(async () => /rec\.xlsx/.test(await rd.textContent('#rcMs')) && /statement\.xlsx/.test(await rd.textContent('#rcBk'))), [await rd.textContent('#rcMs'), await rd.textContent('#rcBk')]);
    check('…and the day matches', await until(async () => /Matched/.test(await rd.textContent('#rcOut'))), await rd.textContent('#rcOut'));
    await rd.click('#rcMs .up-x');
    check('the × takes a file away', await until(async () => !/rec\.xlsx/.test(await rd.textContent('#rcMs'))));
    await done(rd);

    console.log('Tools read what they read before');
    const ip = await open('ipn-splitter'), inst = file('instant.xlsx', book(INSTANT));
    await ip.evaluate(([b64, name]) => {                                     // the same file dropped twice before the first one is read
      const f = new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], name);
      addFiles([f]); addFiles([new File([f], name)]);
    }, [inst.buffer.toString('base64'), inst.name]);
    check('Instant: a second copy is refused even while the first is being read', await until(async () => /pay twice/.test(await ip.textContent('#filelist'))) && /1,234\.56/.test(await ip.textContent('#t-in')), await ip.textContent('#filelist'));
    check('Instant: the bank file and the breakdown carry the same total', /1,234\.56/.test(await ip.textContent('#t-bank')) && /1,234\.56/.test(await ip.textContent('#t-bd')));
    await done(ip);

    const wa = await open('wallet-reconciliation');
    await wa.setInputFiles('#picker', [file('AMS.csv', AMS), file('Report.csv', TRX)]);
    check('Wallets: both reports are recognised and matched', await until(async () => (await wa.$$('#files select')).length === 2 && /2026-12-13/.test(await wa.textContent('#days-table'))), await wa.textContent('body').then((t) => t.slice(0, 300)));
    await wa.selectOption('#files .up-f:first-child select', 'bank');
    check('Wallets: a wrong choice says why and keeps the file', await until(async () => /no header row/.test(await wa.textContent('#status'))) && (await wa.$$('#files .up-f')).length === 2, await wa.textContent('#status'));
    check('Wallets: no errors', !wa.errs.length, wa.errs);
    await done(wa);

    const idh = await open('idh-settlement');
    await idh.setInputFiles('#pick', file('BM sheet.csv', LAB));
    check('Almokhtabar / Alborg: a 20-digit account in a CSV keeps every digit', await until(async () => /12345678901234567891 differs .*12345678901234567890/.test(await idh.textContent('#issues'))), await idh.textContent('#issues'));
    await done(idh);
  } catch (e) { check('test run finished', false, e.stack); }
  await browser.close();
  console.log('\n' + passed + ' passed · ' + failed.length + ' failed');
  process.exit(failed.length ? 1 : 0);
})();
