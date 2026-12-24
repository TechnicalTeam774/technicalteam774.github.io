/* =====================================================================
   tests/nbe-drop.js — NBE Recon leaves duplicates and PSP rows out of
   Kashier's NOT_MATCHED list (nbe-online/js/drop-nbe.js)
   Run:  node tests/nbe-drop.js
   The page is opened on its own; Google and the database are not reached.
   Every row is made up here: no real merchant, card or approval.
   Exit code 0 = every check passed.
   ===================================================================== */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json' };
let passed = 0; const failed = []; let BUMP = false;
const check = (name, ok, info) => { if (ok) { passed++; console.log('  ✓ ' + name); } else { failed.push(name); console.log('  ✗ ' + name + (info !== undefined ? '  → ' + JSON.stringify(info).slice(0, 600) : '')); } };
const until = async (fn, ms = 6000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await fn()) return true; } catch (e) {} await new Promise((r) => setTimeout(r, 100)); } return false; };

const HEAD = ['ID', 'Transaction Settlement Type', 'Merchant Name', 'Merchant Address 1', 'Merchant Address 2', 'Statement Date', 'Merchant Number', 'Currency', 'Card Holder No', 'Transaction Date', 'Transaction Batch No', 'Transaction Amount', 'Transaction Commission', 'Transaction Net Value', 'Merchant ID', 'Store Name', 'Kashier Transaction ID', 'Transaction Type', 'Bank', 'Status', 'Upload Date', 'Comments'];
const row = (id, mid, card, appr, amt, net, st, kmid, ktx, cmt) => [id, 'pf', 'TEST SHOP ' + mid.slice(-3), '', '', '9 12 2030', 'MER' + mid, 'EGP', card, '8 12 2030', appr, amt, Math.round((amt - net) * 100) / 100, net, kmid, '', ktx, 'pos', 'nbe', st, '', cmt];
const REC1 = [HEAD,
  row('900101', '001555000101', '400000******0001', '111111', 100, 99, 'MATCHED', 'MID-1-1', 'TX-1', ''),
  row('900102', '001555000101', '400000******0001', '111111', 100, 99, 'NOT_MATCHED', '', '', ''),                               // same line as the matched one
  row('900103', '001555000102', '400000******0002', '222222', 50, 49.5, 'NOT_MATCHED', '', '', 'Duplicated - Should Be Deleted'),
  row('900104', '001555000103', '400000******0003', '333333', 70, 69.3, 'NOT_MATCHED', '', '', 'PSP'),
  row('900105', '001555000104', '400000******0004', '444444', 20, 19.8, 'NOT_MATCHED', '', '', 'Need Batch Matching'),
  row('900106', '001555000104', '400000******0004', '444444', 20, 19.8, 'NOT_MATCHED', '', '', '')];                             // a second NM copy of 900105
const REC2 = [HEAD.slice(0, 21),                                                                                                     // no Comments column
  row('900103', '001555000102', '400000******0002', '222222', 50, 49.5, 'NOT_MATCHED', '', '', '').slice(0, 21),
  row('900107', '001555000105', '400000******0005', '555555', 30, 29.7, 'NOT_MATCHED', '', '', '').slice(0, 21)];
const BANK = 'Transaction Date,Value Date,Transaction Reference No.,Description,Currency,Amount,Debit/Credit\n' +
  '2030-12-08,2030-12-08,REF1,Credit Batch EOD File-TEST SHOP 001555000101,EGP,99.00,Cr\n';

(async () => {
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'en-US', timezoneId: 'Africa/Cairo' });
    await ctx.route('**/*', (r) => {
      const u = new URL(r.request().url());
      if (u.origin !== 'https://portal.test') return r.fulfill({ status: 200, body: '' });
      let f = path.join(ROOT, decodeURIComponent(u.pathname)); if (u.pathname.endsWith('/')) f = path.join(f, 'index.html');
      if (!f.startsWith(ROOT) || !fs.existsSync(f)) return r.fulfill({ status: 404, body: 'nf' });
      let body = fs.readFileSync(f); if (BUMP && /app-nbe\.js$/.test(f)) body = Buffer.concat([body, Buffer.from('\n/* a newer version */\n')]);
      return r.fulfill({ status: 200, headers: { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }, body });
    });
    await ctx.addInitScript(() => {
      if (sessionStorage.getItem('__seeded')) return; sessionStorage.setItem('__seeded', '1');
      localStorage.setItem('kfo.session', JSON.stringify({ v: 2, email: 'editor@example.com', name: 'Ed', role: 'Editor', via: 'google', at: Date.now(), exp: Date.now() + 3600000, tools: ['nbe-online'] }));
      localStorage.setItem('kfo.ui', JSON.stringify({ theme: 'light', lang: 'en' }));
      localStorage.setItem('nbe.excl', JSON.stringify(['MER001555000999']));
      const e = (id, mid, card, appr, net, st) => ({ ch: 'pos', id, sd: '2030-12-05', mid, raw: 'MER00' + mid, name: 'OLD ' + id, card, td: '2030-12-04', appr, amt: net + 100, net, found: 1, state: st || 'open', by: 'x' });
      localStorage.setItem('nbe.nm', JSON.stringify({
        'pos|800001': e('800001', '1555000201', '400000******0101', '9.38E+04', 5000),
        'pos|800002': e('800002', '1555000201', '400000******0101', '9.38E+04', 5000),                // a second Kashier row ID for the same line
        'pos|800003': e('800003', '1555000999', '400000******0102', '123456', 7000),                  // a PSP MID
        'pos|800004': e('800004', '1555000202', '400000******0103', '654321', 3000),                  // a real one
        'pos|800005': e('800005', '1555000203', '400000******0104', '777777', 9000, 'matched'),
        'pos|800006': e('800006', '1555000203', '400000******0104', '777777', 9000)                   // copy of a line already matched
      }));
    });
    const page = await ctx.newPage(); const errs = []; page.on('pageerror', (e) => errs.push(e.message));
    page.on('dialog', (d) => { errs.push('dialog: ' + d.message()); d.dismiss(); });
    await page.goto('https://portal.test/nbe-online/');
    await page.waitForFunction(() => window.NBE && window.NBDROP, null, { timeout: 15000 });

    console.log('Saved list on opening the page');
    const st = () => page.evaluate(() => { const r = NBE.lsGet('nbe.nm', {}); const o = {}; Object.keys(r).forEach((k) => { o[k.split('|')[1]] = r[k].state + (r[k].dropWhy ? ':' + r[k].dropWhy : ''); }); return o; });
    check('copies of one statement line: the lowest row ID stays, the other is left out as a duplicate', await until(async () => { const s = await st(); return s['800001'] === 'open' && s['800002'] === 'dropped:dup'; }), await st());
    let s = await st();
    check('a row of a PSP MID (Settings list) is left out as PSP', s['800003'] === 'dropped:psp', s);
    check('a real not-matched row stays open', s['800004'] === 'open', s);
    check('a copy of a line already matched is left out, the matched one kept', s['800005'] === 'matched' && s['800006'] === 'dropped:dup', s);
    check('the follow-up list and counts no longer show left-out rows', await page.evaluate(() => NBE.nmRows('pos').map((x) => x.id).sort().join()) === '800001,800004,800005');

    console.log('Kashier export with a Comments column');
    const upload = async (rows, name) => {
      const b64 = await page.evaluate(async (rows) => { const u8 = new Uint8Array(await SHEET.write([{ name: 'Bank Transactions', head: [], rows, plain: true }]).arrayBuffer()); let s = ''; u8.forEach((b) => { s += String.fromCharCode(b); }); return btoa(s); }, rows);
      await page.evaluate(() => { NMS.sync = async () => 0; NBE.setCh('pos'); NBE.setTab('rec'); NBE.state.f.pos.rm = []; NBE.state.f.pos.bk = []; NBE.render(); });
      await page.setInputFiles('#fRm', { name, mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from(b64, 'base64') });
      await page.setInputFiles('#fBk', { name: 'bank.csv', mimeType: 'text/csv', buffer: Buffer.from(BANK) });
    };
    await upload(REC1, 'rec1.xlsx');
    const note = /Left out of Kashier’s not matched: 3 duplicate rows · 168\.30 — 1 PSP row · 69\.30\./;
    check('the reconciliation says what was left out: 3 duplicates and 1 PSP row, with totals', await until(async () => note.test(await page.textContent('#rOut'))), (await page.textContent('#rOut')).slice(0, 800));
    s = await st();
    check('only the real not-matched row of the file joins the list', s['900105'] === 'open' && !s['900102'] && !s['900103'] && !s['900104'] && !s['900106'], s);
    check('the commented row IDs are remembered with their reason', await page.evaluate(() => { const l = NBDROP.list(); return l['900103'].why === 'dup' && l['900104'].why === 'psp' && !l['900105'] && !l['900102']; }));
    check('the left-out rows are not counted in the statement total (99.00 + 19.80, 2 MIDs)', /Merchant statement118\.802 MIDs/.test(await page.textContent('#rOut')));
    await page.evaluate(() => NBE.setTab('follow'));
    check('Follow-up shows the left-out count', await until(async () => /Left out, not chased: 2 duplicates \((EGP )?140\.00\) · 1 PSP \((EGP )?70\.00\)\./.test(await page.textContent('#fOut'))), (await page.textContent('#fOut')).slice(0, 600));

    console.log('A later export without comments');
    await upload(REC2, 'rec2.xlsx');
    check('a remembered row ID is left out again', await until(async () => /Left out of Kashier’s not matched: 1 duplicate row · 49\.50\./.test(await page.textContent('#rOut'))), (await page.textContent('#rOut')).slice(0, 600));
    s = await st();
    check('the new real row joins the list, the remembered one does not', s['900107'] === 'open' && !s['900103'], s);

    console.log('Step 1 · POS file for Kashier: PSP MIDs, repeats, installments');
    const msH = 'Merchant Name,Merchant Address1,Merchant Address2,Statement Date,Merchant Number,Currency,Card Holder No.,Trans. Date,Trans. Batch No.,Trans. Approval No.,Terminal ID, RRN, ARN, Trans. Amount,Trans. Commission,Trans. Net Value,Stat. Total Value,Stat. Total Commission,Stat. Total Net Balance\n';
    const ln = (mid, card, appr, amt, comm, net) => 'TEST SHOP,,,20 12 2030,MER' + mid + ',EGP,' + card + ',19 12 2030,000001,' + appr + ',T1,R1,,' + amt + ',' + comm + ',' + net + ',,,\n';
    const tot = (mid, net) => 'TEST SHOP,1 TEST ST,,20 12 2030,MER' + mid + ',EGP,,,,,,,,,,,0,0,' + net + '\n';
    const vst = msH + tot('001555000301', '198.00') + ln('001555000301', '400000******0301', '301301', 100, 1, 99) + ln('001555000301', '400000******0301', '301301', 100, 1, 99) +   // the bank counts the repeat
      tot('001555000302', '50.00') + ln('001555000302', '400000******0302', '302302', 51, 1, 50) +
      tot('001555000999', '500.00') + ln('001555000999', '400000******0399', '399399', 505, 5, 500);                                                                    // a PSP MID
    const tkst = msH + tot('001555000303', '40.00') + ln('001555000303', '400000******0303', '303303', 45, 5, 40);
    await page.evaluate(() => { NBE.setCh('pos'); NBE.setTab('build'); NBE.state.f.pos.ms = []; NBE.state.f.pos.tk = []; NBE.render(); });
    check('POS step 1 has the installment (TKST) box', await page.evaluate(() => !document.getElementById('dTk').hidden));
    await page.setInputFiles('#fMs', { name: 'mdc_vst3_(20-12-2030)_Kashier_001555300_mer3.csv', mimeType: 'text/csv', buffer: Buffer.from(vst) });
    await page.setInputFiles('#fTk', { name: 'mdc_tkst_(20-12-2030)_Kashier_001555303_mer3.csv', mimeType: 'text/csv', buffer: Buffer.from(tkst) });
    await until(() => page.evaluate(() => NBE.state.f.pos.ms.length === 1 && NBE.state.f.pos.tk.length === 1 && NBE.state.f.pos.ms[0].data && NBE.state.f.pos.tk[0].data));
    const b1 = await page.evaluate(() => { const b = NBE.build(); return { rows: b.rows.map((r) => r[4] + '|' + r[5] + '|' + r[11]), dup: b.dup, checks: b.checks.map((c) => c[0] + ':' + c[1].replace(/<[^>]+>/g, ' ')) }; });
    check('the file has one copy of the repeat, the other MID and the installment row; no PSP row', JSON.stringify(b1.rows) === JSON.stringify(['MER001555000301|EGP|99.00', 'MER001555000302|EGP|50.00', 'MER001555000303|EGP|40.00']) && b1.dup === 1, b1.rows);
    check('it says the PSP MID was left out, with rows and net', b1.checks.some((c) => /^info:PSP MIDs left out of the file \(MIDs list in Settings\): MER001555000999 · 1 row · 500\.00\./.test(c)), b1.checks);
    check('it says the repeat is counted twice by the bank and was left out all the same, and every MID still ties', b1.checks.some((c) => /^warn:1 of them is counted twice in the bank’s own total line too/.test(c)) && b1.checks.some((c) => /^ok:Every MID adds up to the bank’s own total line in the file \(3 MIDs\)/.test(c)) && !b1.checks.some((c) => /^bad:/.test(c)), b1.checks);
    check('the MIDs card counts 2 POS and 1 installment', /3\s*2 POS · 1 installment/.test(await page.textContent('#bOut')), (await page.textContent('#bOut')).slice(0, 400));

    console.log('A page opened before the latest version went live');
    const dls = []; page.on('download', (d) => dls.push(d));
    check('nothing is stale while the site has the same files', await page.evaluate(() => NBFRESH.stale()) === false);
    await page.click('#bDl'); await until(() => dls.length === 1);
    check('so the file downloads as usual', dls.length === 1, dls.length);
    BUMP = true;
    await page.click('#bDl'); await new Promise((r) => setTimeout(r, 1200));
    check('when the site has a newer script, the download waits', dls.length === 1, dls.length);
    check('and the page says so with a Reload button', await page.evaluate(() => { const d = document.getElementById('nbFresh'); return !!d && /newer version of NBE Recon went live/.test(d.textContent) && !!document.getElementById('nbFreshGo'); }));
    BUMP = false;

    check('no page errors', errs.length === 0, errs);
  } finally { await browser.close(); }
  console.log('\n' + passed + ' passed, ' + failed.length + ' failed');
  if (failed.length) { failed.forEach((f) => console.log('  ✗ ' + f)); process.exit(1); }
})().catch((e) => { console.error(e); process.exit(1); });
