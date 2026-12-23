/* =====================================================================
   tests/drive.js — the Bank Statements Drive folder → Flags Check and NBE Recon
   Run:  node tests/drive.js
   A stand-in portal page (window.Portal.driveToken) loads tools/drive.js and
   opens each tool in a frame; Google Drive is answered by a fake below.
   Every file is made up here: no real statement or merchant.
   Exit code 0 = every check passed.
   ===================================================================== */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css' };
const FOLDER = 'application/vnd.google-apps.folder', TOP = '1kKQWJ3LcuaU_Sds5V-ZvKyFB-CcgwEu7';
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


/* ------------------------------ made-up bank files ------------------------------ */
const BH = ['TRX NUM', 'MERCHANT NAME', 'TRANSACTION_AMOUNT', 'COMMISSION_AMOUNT', 'NET_AMOUNT', 'MERCHANT NUMBER', 'BATCH NUMBER', 'TRANSACTION_DATE', 'BATCH_DATE', 'CARD NUMBER', 'AUTHORIZATION_CODE', 'REFERENCE_NUMBER', 'TERMINAL_ID'];
const bm = (n, mid, amt, td, bd, card, auth, rrn) => [n, 'KASHIER*Test Shop', amt, 1, amt - 1, mid, '492', td, bd, card, auth, rrn, 'KA000001'];
const D18 = [BH, bm(1, '1550000001', 206, '17/11/2030 18:39:53', '18/11/2030', '473864******2381', '122971', '600000000001'), bm(2, '1550000001', 130, '17/11/2030 19:02:08', '18/11/2030', '458830******4658', '005911', '600000000002')];
const D19 = [BH, bm(1, '1550000002', 99.5, '18/11/2030 10:00:00', '19/11/2030', '422322******1534', '313680', '600000000003')];
const E19 = [BH, bm(1, '1550000009', 750, '18/11/2030 11:00:00', '19/11/2030', '512345******0001', '777777', '600000000009')];
const bmZip = (day, rows) => zip([[day + '/XLSX/Kasheir - All.xlsx', xlsx('Sheet1', rows)]]);
const MSH = 'Merchant Name,Merchant Address1,Merchant Address2,Statement Date,Merchant Number,Currency,Card Holder No.,Trans. Date,Trans. Batch No.,Trans. Approval No.,Trans. Amount,Trans. Commission,Trans. Net Value,Stat. Total Value,Stat. Total Commission,Stat. Total Net Balance';
const nbeCsv = (mid, cur) => MSH + '\nTEST SHOP,1 TEST ST,,20 11 2030,MER' + mid + ',' + cur + ',,,,,,,,100.00,2.00,98.00\nTEST SHOP,,,20 11 2030,MER' + mid + ',' + cur + ',423240******1138,19 11 2030,,1G30NP,100.00,2.00,98.00,,,\n';

/* the folder tree: id → { name, mimeType, parent, body } */
const T = {};
let seq = 0;
const add = (parent, name, body) => { const id = 'f' + (++seq); T[id] = { id, name, parent, mimeType: body === undefined ? FOLDER : 'application/octet-stream', body }; return id; };
const d18 = add(TOP, '2030-11-18'), d19 = add(TOP, '2030-11-19'), d20 = add(TOP, '2030-11-20');
add(add(d18, 'Daily statement (Kasheir_10120)'), '18-11-2030.zip', bmZip('18-11-2030', D18));
add(add(d19, 'Daily statement (Kasheir_10120)'), '19-11-2030.zip', bmZip('19-11-2030', D19));
add(add(d19, 'Daily statement (KASHEIR_4773)'), '19-11-2030.zip', bmZip('19-11-2030', E19));
add(d20, 'Daily statement (Kasheir_10120)');                       // the folder is there, the file is not yet
const migs = add(d20, 'MIGS1'), tk = add(d20, 'TKST'), vst = add(d20, 'VST3');
add(migs, 'mdc_migs1_(2030-11-20)_Kashier_Collecting1234_mer4.csv', Buffer.from(nbeCsv('001116000111', 'EGP')));
add(migs, 'mdc_migs1_(2030-11-20)_Kashier_Collecting1234_mer4.pdf', Buffer.from('%PDF-1.4'));
add(tk, 'mdc_tkst_(2030-11-20)_Kashier_INKASHRCLT06_mer4.csv', Buffer.from(nbeCsv('INKASHRCLT06', 'INK')));
add(tk, 'mdc_tkst_(20-11-2030)_Kashier_001555012_mer3.csv', Buffer.from(nbeCsv('001555000012', 'INK')));
add(vst, 'mdc_vst3_(20-11-2030)_Kashier_001555053_mer3.csv', Buffer.from(nbeCsv('001555000053', 'EGP')));
add(vst, 'mdc_vst3_(20-11-2030)_Kashier_001555071_mer3.csv', Buffer.from(nbeCsv('001555000071', 'EGP')));
add(add(d19, 'VST3'), 'mdc_vst3_(19-11-2030)_Kashier_001555053_mer3.csv', Buffer.from(nbeCsv('001555000053', 'EGP').replace(/20 11 2030/g, '19 11 2030')));   // weekend: a day before
const calls = [];
function drive(u, auth) {
  if (auth !== 'Bearer tok-1') return { status: 401, body: '{}' };
  const m = /\/drive\/v3\/files\/([^/?]+)/.exec(u.pathname);
  if (m) { calls.push('get ' + T[m[1]].name); return { status: 200, body: T[m[1]].body }; }
  const q = u.searchParams.get('q'), p = /'([^']+)' in parents/.exec(q)[1];
  calls.push('list ' + p);
  const files = Object.values(T).filter((f) => f.parent === p && (/mimeType='/.test(q) ? f.mimeType === FOLDER : /mimeType!='/.test(q) ? f.mimeType !== FOLDER : true))
    .map((f) => ({ id: f.id, name: f.name, mimeType: f.mimeType }));
  return { status: 200, body: JSON.stringify({ files }), json: true };
}
const HARNESS = (tool) => '<!doctype html><meta charset="utf-8"><title>portal stand-in</title><script>' +
  'window.__granted=false;window.Portal={driveToken:function(i){if(window.__granted)return Promise.resolve("tok-1");if(!i)return Promise.reject(new Error("Google Drive permission needed."));window.__granted=true;window.__asked=(window.__asked||0)+1;return Promise.resolve("tok-1");}};' +
  '</script><script src="/tools/drive.js"></script><iframe id="t" src="/' + tool + '/" style="width:1200px;height:2000px"></iframe>';

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'drv-'));
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'en-US', timezoneId: 'Africa/Cairo' });
    await ctx.route('**/*', (r) => {
      const u = new URL(r.request().url());
      if (u.origin === 'https://www.googleapis.com') { const a = drive(u, r.request().headers().authorization); return r.fulfill({ status: a.status, headers: { 'content-type': a.json ? 'application/json' : 'application/octet-stream', 'access-control-allow-origin': '*' }, body: a.body }); }
      if (u.origin !== 'https://portal.test') return r.fulfill({ status: 200, body: '' });
      const h = /^\/__(rrn|nbe)\.html$/.exec(u.pathname);
      if (h) return r.fulfill({ status: 200, headers: { 'content-type': 'text/html' }, body: HARNESS(h[1] === 'rrn' ? 'rrn-check' : 'nbe-online') });
      let f = path.join(ROOT, decodeURIComponent(u.pathname)); if (u.pathname.endsWith('/')) f = path.join(f, 'index.html');
      if (!f.startsWith(ROOT) || !fs.existsSync(f)) return r.fulfill({ status: 404, body: 'nf' });
      return r.fulfill({ status: 200, headers: { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }, body: fs.readFileSync(f) });
    });
    await ctx.addInitScript(() => {
      localStorage.setItem('kfo.session', JSON.stringify({ v: 2, email: 'editor@example.com', name: 'Ed', role: 'Editor', via: 'google', at: Date.now(), exp: Date.now() + 3600000, tools: ['rrn-check', 'nbe-online'] }));
      localStorage.setItem('kfo.ui', JSON.stringify({ theme: 'light', lang: 'en' }));
      try { sessionStorage.setItem('nbe.ch', 'online'); } catch (e) {}
    });

    /* ---------------- unzip on its own ---------------- */
    const page = await ctx.newPage(); const errs = []; page.on('pageerror', (e) => errs.push(e.message));
    page.on('dialog', (d) => { errs.push('dialog: ' + d.message()); d.dismiss(); });
    await page.goto('https://portal.test/__rrn.html');
    const uz = await page.evaluate(async (b64) => { const u = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)); const z = await Portal.drive.unzip(u.buffer); return z.map((x) => x.name + ':' + x.data.length); }, zip([['a/b.txt', 'hello hello hello'], ['c.csv', 'x,y\n1,2\n']]).toString('base64'));
    check('a deflated .zip opens', uz.join('|') === 'b.txt:17|c.csv:8', uz);

    /* ---------------- Flags Check ---------------- */
    const fr = () => page.frame({ url: /rrn-check/ });
    await page.waitForFunction(() => { const f = document.getElementById('t').contentDocument; return f && /Connect Google Drive/.test((f.getElementById('drv') || {}).textContent || ''); }, null, { timeout: 15000 });
    check('without the permission it asks, and reads nothing', !calls.some((c) => c.startsWith('get')), calls);
    /* a statement for 18 Nov loaded by hand before, under another name */
    const hand = path.join(tmp, 'Tool POS 18 Nov.xlsx'); fs.writeFileSync(hand, xlsx('Sheet1', D18));
    await fr().setInputFiles('#iA', hand);
    await fr().waitForFunction(() => DB.pos.files['Tool POS 18 Nov.xlsx']);
    /* the Drive archive already holds 19 Nov (POS): that day must not be sent to it again */
    await fr().evaluate(() => { window.__sent = []; window.KDB = Object.assign({}, window.KDB || {}, { session: () => true, select: async () => [{ value: { pos: { '2030-11-19': { id: 'x', from: 2, to: 2 } } } }] });
      RV.on = () => true; RV.statementsAdded = async (c, names) => { window.__sent.push(c + ':' + names.join(',')); }; });
    await fr().click('[data-drv="connect"]');
    await fr().waitForFunction(() => /Checked at/.test(document.getElementById('drv').textContent), null, { timeout: 15000 });
    let names = await fr().evaluate(() => Object.keys(DB.pos.files).sort());
    check('the new day comes in from Drive by itself', JSON.stringify(names) === JSON.stringify(['BM POS 120 · 2030-11-19.xlsx', 'Tool POS 18 Nov.xlsx']), names);
    check('E-Commerce fills in the same run, without opening its tab', await fr().evaluate(() => !!DB.ecom.files['BM Online 73 · 2030-11-19.xlsx'] && ch === 'pos'));
    check('a day the Drive archive holds is not sent again', await fr().evaluate(() => !window.__sent.some((x) => /^pos:.*2030-11-19/.test(x)) && !!DB.pos.files['BM POS 120 · 2030-11-19.xlsx'].vault), await fr().evaluate(() => window.__sent));
    check('a day the archive lacks is sent', await fr().evaluate(() => window.__sent.some((x) => /^ecom:BM Online 73 · 2030-11-19/.test(x))), await fr().evaluate(() => window.__sent));
    check('a day already loaded by hand is not added twice', await fr().evaluate(() => DB.pos.drive.days['2030-11-18'] === 'had'));
    let box = await fr().innerText('#drv');
    check('a day with no file yet is shown', /Not in Drive yet: 20 Nov 2030/.test(box), box);
    check('1 new statement, 1 day already here', /1 new statement added · 1 day was already here/.test(box), box);
    check('the rows of the Drive file are read', await fr().evaluate(() => DB.pos.files['BM POS 120 · 2030-11-19.xlsx'].cnt === 1));
    const before = calls.filter((c) => c.startsWith('get')).length;
    await fr().click('[data-drv="now"]');
    await fr().waitForFunction(() => /Checked at/.test(document.getElementById('drv').textContent) && !/Checking Google|Reading BM/.test(document.getElementById('drv').textContent));
    await page.waitForTimeout(300);
    names = await fr().evaluate(() => Object.keys(DB.pos.files).length);
    check('checking again adds nothing', names === 2, names);
    check('checking again downloads only the day still missing', calls.filter((c) => c.startsWith('get')).length === before, calls.slice(-6));
    /* the file lands later */
    add(Object.values(T).find((f) => f.parent === d20 && /10120/.test(f.name)).id, '20-11-2030.zip', bmZip('20-11-2030', [BH, bm(1, '1550000003', 10, '19/11/2030 09:00:00', '20/11/2030', '400000******0003', '000003', '600000000010')]));
    await fr().click('[data-drv="now"]');
    await fr().waitForFunction(() => DB.pos.files['BM POS 120 · 2030-11-20.xlsx'], null, { timeout: 15000 });
    check('a late file is picked up', true);
    /* the hand-loaded file that made 18 Nov "already here" is removed: Drive must fill the day again */
    await fr().evaluate(async () => { delete DB.pos.files['Tool POS 18 Nov.xlsx']; await dropIx('pos', 'Tool POS 18 Nov.xlsx'); index('pos'); });
    await fr().click('[data-drv="now"]');
    check('a day marked "already here" whose rows were removed is read again', await fr().waitForFunction(() => DB.pos.files['BM POS 120 · 2030-11-18.xlsx'] && DB.pos.drive.days['2030-11-18'] === 'added', null, { timeout: 15000 }).then(() => true, () => false), await fr().evaluate(() => DB.pos.drive));
    /* a mark from before the rows were remembered (no record) is checked once more, and stays "had" while the rows are here */
    await fr().evaluate(() => { DB.pos.drive.days['2030-11-19'] = 'had'; delete DB.pos.drive.had['2030-11-19']; });
    await fr().click('[data-drv="now"]');
    check('an old "already here" mark is checked again: its Drive file is here, so it is "added"', await fr().waitForFunction(() => DB.pos.drive.days['2030-11-19'] === 'added', null, { timeout: 15000 }).then(() => true, () => false), await fr().evaluate(() => DB.pos.drive));
    check('…without adding it twice', await fr().evaluate(() => Object.keys(DB.pos.files).filter((n) => /2030-11-19/.test(n)).length === 1));
    /* a day marked "added" whose Drive file is no longer here is read again */
    await fr().evaluate(async () => { delete DB.pos.files['BM POS 120 · 2030-11-20.xlsx']; await dropIx('pos', 'BM POS 120 · 2030-11-20.xlsx'); index('pos'); });
    await fr().click('[data-drv="now"]');
    check('a day marked "added" with nothing of it here is read again', await fr().waitForFunction(() => DB.pos.files['BM POS 120 · 2030-11-20.xlsx'] && DB.pos.files['BM POS 120 · 2030-11-20.xlsx'].cnt === 1, null, { timeout: 15000 }).then(() => true, () => false));
    /* "Read every Drive day again": every mark goes, nothing is added twice */
    await fr().evaluate(() => { DB.pos.drive.days['2030-11-18'] = 'none'; });
    await fr().click('[data-drv="reset"]');
    await fr().waitForFunction(() => /Checked at/.test(document.getElementById('drv').textContent) && !/Checking Google|Reading BM/.test(document.getElementById('drv').textContent), null, { timeout: 15000 });
    await page.waitForTimeout(300);
    check('reading every day again brings back the right marks', await fr().evaluate(() => DB.pos.drive.days['2030-11-18'] === 'added' && DB.pos.drive.days['2030-11-19'] === 'added'), await fr().evaluate(() => DB.pos.drive.days));
    check('…and adds no file twice', await fr().evaluate(() => Object.keys(DB.pos.files).length) === 3, await fr().evaluate(() => Object.keys(DB.pos.files)));
    await fr().click('.tab[data-ch="ecom"]');
    await fr().waitForFunction(() => DB.ecom.files['BM Online 73 · 2030-11-19.xlsx'], null, { timeout: 15000 });
    check('E-Commerce reads the account 73 folder', await fr().evaluate(() => Object.keys(DB.ecom.files).join('|')) === 'BM Online 73 · 2030-11-19.xlsx');
    await page.reload();
    await page.waitForFunction(() => { const f = document.getElementById('t').contentWindow; return f && f.RD; }, null, { timeout: 15000 });
    await fr().waitForFunction(() => IX.pos && DB.pos.drive, null, { timeout: 15000 });
    check('what came from Drive is remembered after a reload', await fr().evaluate(() => DB.pos.drive.days['2030-11-19'] === 'added' && !!DB.pos.files['BM POS 120 · 2030-11-19.xlsx']));
    check('Flags Check: no page errors or alerts', errs.length === 0, errs);

    /* ---------------- NBE Recon ---------------- */
    const p2 = await ctx.newPage(); const e2 = []; p2.on('pageerror', (e) => e2.push(e.message)); p2.on('dialog', (d) => { e2.push('dialog: ' + d.message()); d.dismiss(); });
    await p2.addInitScript(() => { window.__pre = 1; });
    await p2.goto('https://portal.test/__nbe.html');
    await p2.evaluate(() => { window.__granted = true; });
    const nf = () => p2.frame({ url: /nbe-online/ });
    await p2.waitForFunction(() => { const f = document.getElementById('t').contentWindow; return f && f.NDrive; }, null, { timeout: 15000 });
    await nf().click('#drvGo');
    await nf().waitForFunction(() => /Loaded 20 Nov 2030/.test(document.getElementById('drvInfo').textContent), null, { timeout: 15000 });
    let z = await nf().evaluate(() => ({ ms: NBE.files().ms.map((x) => x.name), tk: NBE.files().tk.map((x) => x.name) }));
    check('Online: MIGS1 in the statement box (no PDF)', JSON.stringify(z.ms) === JSON.stringify(['mdc_migs1_(2030-11-20)_Kashier_Collecting1234_mer4.csv']), z);
    check('Online: only the _mer4 installment file', JSON.stringify(z.tk) === JSON.stringify(['mdc_tkst_(2030-11-20)_Kashier_INKASHRCLT06_mer4.csv']), z);
    check('Online: the files are read like a dropped file', await nf().evaluate(() => NBE.files().ms.every((x) => x.data && !x.err)));
    await nf().click('.nb-seg [data-ch="pos"]');
    await nf().waitForFunction(() => NBE.state.ch === 'pos' && NBE.files().ms.length === 2, null, { timeout: 15000 });
    z = await nf().evaluate(() => ({ ms: NBE.files().ms.map((x) => x.name), tk: NBE.files().tk.map((x) => x.name) }));
    check('POS: the VST3 files load by themselves, and the _mer3 installment file goes in the installment box (Jimy 2026-12-23)', z.ms.length === 2 && z.ms.every((n) => /vst3/.test(n)) && JSON.stringify(z.tk) === JSON.stringify(['mdc_tkst_(20-11-2030)_Kashier_001555012_mer3.csv']), z);
    /* weekend: from 19 Nov up to 20 Nov puts both days' statements in the box together */
    check('weekend: "up to" lists the days after the chosen one', await nf().evaluate(() => { document.getElementById('drvDay').value = '2030-11-19'; document.getElementById('drvDay').dispatchEvent(new Event('change')); return [].map.call(document.querySelectorAll('#drvTo option'), (o) => o.value).join(); }) === ',2030-11-20');
    await nf().selectOption('#drvTo', '2030-11-20');
    await nf().click('#drvGo');
    await nf().waitForFunction(() => /Loaded 19 Nov 2030 → 20 Nov 2030/.test(document.getElementById('drvInfo').textContent), null, { timeout: 15000 });
    z = await nf().evaluate(() => NBE.files().ms.map((x) => x.name).sort());
    check('weekend: the statements of both days are loaded together', z.length === 3 && z.filter((n) => /19-11-2030/.test(n)).length === 1, z);
    check('NBE: no page errors or alerts', e2.length === 0, e2);
  } finally { await browser.close(); }
  console.log('\n' + passed + ' passed, ' + failed.length + ' failed');
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
