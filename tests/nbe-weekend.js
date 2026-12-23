/* =====================================================================
   tests/nbe-weekend.js — NBE Recon reconciles a weekend (Thu, Fri, Sat)
   together (nbe-online/js/weekend-nbe.js) and names the Kashier tool file
   with every day (Tool_POS_NBE_11_12_13_Dec_2030.xlsx).
   Run:  node tests/nbe-weekend.js
   The page is opened on its own; Google and the database are not reached.
   Every row is made up here: no real merchant, card or approval.
   Exit code 0 = every check passed.
   ===================================================================== */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const XLSX = require('../rrn-check/vendor/xlsx.full.min.js');

const ROOT = path.resolve(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json' };
let passed = 0; const failed = [];
const check = (name, ok, info) => { if (ok) { passed++; console.log('  ✓ ' + name); } else { failed.push(name); console.log('  ✗ ' + name + (info !== undefined ? '  → ' + JSON.stringify(info).slice(0, 600) : '')); } };
const until = async (fn, ms = 6000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await fn()) return true; } catch (e) {} await new Promise((r) => setTimeout(r, 100)); } return false; };

const HEAD = ['ID', 'Transaction Settlement Type', 'Merchant Name', 'Merchant Address 1', 'Merchant Address 2', 'Statement Date', 'Merchant Number', 'Currency', 'Card Holder No', 'Transaction Date', 'Transaction Batch No', 'Transaction Amount', 'Transaction Commission', 'Transaction Net Value', 'Merchant ID', 'Store Name', 'Kashier Transaction ID', 'Transaction Type', 'Bank', 'Status', 'Upload Date'];
let n = 0;
const row = (sd, mid, amt, net) => { n++; return ['9100' + n, 'pf', 'TEST SHOP ' + mid.slice(-3), '', '', sd + ' 12 2030', 'MER' + mid, 'EGP', '400000******' + String(1000 + n), (sd - 1) + ' 12 2030', '1' + String(10000 + n), amt, Math.round((amt - net) * 100) / 100, net, 'MID-' + n, '', 'TX-' + n, 'pos', 'nbe', 'MATCHED', '']; };
/* statement dates 11, 12, 13 Dec → bank value dates 10, 11, 12 Dec */
const REC = [HEAD,
  row(11, '001555000101', 100, 99), row(12, '001555000101', 100, 99), row(13, '001555000101', 100, 99),   // paid day by day
  row(11, '001555000102', 51, 50), row(12, '001555000102', 51, 50),                                       // paid 100 in one line on value date 11
  row(13, '001555000103', 71, 70),                                                                         // not paid
  row(13, '001555000104', 21, 20)];                                                                        // paid, name differs in the bank line
const bl = (vd, ref, desc, amt) => '2030-12-13,2030-12-' + vd + ',' + ref + ',' + desc + ',EGP,' + amt.toFixed(2) + ',Cr\n';
const BANK = 'Transaction Date,Value Date,Transaction Reference No.,Description,Currency,Amount,Debit/Credit\n' +
  bl(10, 'R1', 'Credit Batch EOD File-TEST SHOP 101 001555000101', 99) + bl(11, 'R2', 'Credit Batch EOD File-TEST SHOP 101 001555000101', 99) + bl(12, 'R3', 'Credit Batch EOD File-TEST SHOP 101 001555000101', 99) +
  bl(11, 'R4', 'Credit Batch EOD File-TEST SHOP 102 001555000102', 100) +
  bl(12, 'R5', 'Credit Batch EOD File-ANOTHER TRADING CO 001555000104', 20) +
  /* two chargebacks on value date 11, and a bank line that is none of ours */
  bl(11, 'C1', 'Misc Customer Debit-CB VISA 01112030 - AUTH (111111) - 1111', 30).replace(',Cr', ',Dr') +
  bl(11, 'C2', 'Misc Customer Debit-CB VISA 02112030 - AUTH (022222) - 2222', 12.5).replace(',Cr', ',Dr') +
  bl(11, 'O1', 'Debit Batch EOD File-ORANGE WALLET Refund', 7).replace(',Cr', ',Dr');

(async () => {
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
      if (sessionStorage.getItem('__seeded')) return; sessionStorage.setItem('__seeded', '1');
      localStorage.setItem('kfo.session', JSON.stringify({ v: 2, email: 'editor@example.com', name: 'Ed', role: 'Editor', via: 'google', at: Date.now(), exp: Date.now() + 3600000, tools: ['nbe-online'] }));
      localStorage.setItem('kfo.ui', JSON.stringify({ theme: 'light', lang: 'en' }));
    });
    const page = await ctx.newPage(); const errs = []; page.on('pageerror', (e) => errs.push(e.message));
    page.on('dialog', (d) => { errs.push('dialog: ' + d.message()); d.dismiss(); });
    await page.goto('https://portal.test/nbe-online/');
    await page.waitForFunction(() => window.NBE && window.NBWK, null, { timeout: 15000 });

    console.log('Tool file name');
    check('three days of one month: Tool_..._11_12_13_Dec_2030', await page.evaluate(() => NBE.toolDays(['2030-12-11', '2030-12-12', '2030-12-13'])) === '11_12_13_Dec_2030');
    check('one day stays as before: 09_Dec_2026', await page.evaluate(() => NBE.toolDays(['2026-12-09'])) === '09_Dec_2026');
    check('across two months each day keeps its month', await page.evaluate(() => NBE.toolDays(['2030-12-31', '2031-01-01'])) === '31_Dec_2030_01_Jan_2031');

    console.log('Weekend reconciliation');
    const b64 = await page.evaluate(async (rows) => { const u8 = new Uint8Array(await SHEET.write([{ name: 'Bank Transactions', head: [], rows, plain: true }]).arrayBuffer()); let s = ''; u8.forEach((b) => { s += String.fromCharCode(b); }); return btoa(s); }, REC);
    await page.evaluate(() => { if (window.NMS) NMS.sync = async () => 0; NBE.setCh('pos'); NBE.setTab('rec'); NBE.state.f.pos.rm = []; NBE.state.f.pos.bk = []; NBE.render(); });
    await page.setInputFiles('#fRm', { name: 'rec.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from(b64, 'base64') });
    await page.setInputFiles('#fBk', { name: 'bank.csv', mimeType: 'text/csv', buffer: Buffer.from(BANK) });
    check('the weekend card shows above the day cards', await until(async () => !!(await page.$('#nbWkCard'))), (await page.textContent('#rOut')).slice(0, 600));
    check('days never reconciled before: no "already reconciled" note', !(await page.$('#nbDone')));
    const W = await page.evaluate(() => { const w = NBWK.last(); const o = {}; w.lines.forEach((l) => { o[l.mid.slice(-3)] = { st: l.st, ms: l.ms, bank: l.bank, name: !!l.nameOff, hint: l.hint }; }); return { days: w.days, ms: w.msNet, bank: w.bankNet, tied: w.tied, vds: w.vds, o }; });
    check('three statement dates with value dates 10, 11, 12 Dec', W.days === 3 && W.vds.join() === '2030-12-10,2030-12-11,2030-12-12', W);
    check('totals: statements 487.00, bank 417.00, and they tie to the day cards', W.ms === 48700 && W.bank === 41700 && W.tied, W);
    const o = W.o;
    check('a MID paid day by day is matched', o['101'] && o['101'].st === 'ok' && o['101'].ms === 29700, o['101']);
    check('a MID paid in one line for two days is matched over the weekend, with a note', o['102'] && o['102'].st === 'ok' && /another day/.test(o['102'].hint), o['102']);
    check('a MID with no bank line is "not paid"', o['103'] && o['103'].st === 'unpaid', o['103']);
    check('a different name in the bank line is flagged', o['104'] && o['104'].st === 'ok' && o['104'].name && /Name differs/.test(o['104'].hint), o['104']);
    check('same name (bank cut it shorter) is not flagged', !o['101'].name);
    const txt = await page.textContent('#rOut');
    check('the day cards stay below (one per statement date)', /Day by day/.test(txt) && (txt.match(/POS statement/g) || []).length >= 3, txt.slice(0, 300));
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#wkXl')]);
    check('the weekend results download as Excel', /^NBE POS weekend recon 2030-12-11 to 2030-12-13\.xlsx$/.test(dl.suggestedFilename()), dl.suggestedFilename());

    console.log('Chargebacks in the POS reconciliation');
    const xl = async (d) => { const w = XLSX.read(fs.readFileSync(await d.path()), { type: 'buffer' }), o = {}; w.SheetNames.forEach((s) => { o[s] = XLSX.utils.sheet_to_json(w.Sheets[s], { header: 1, raw: true }); }); return o; };
    check('the weekend card and the day card each list the 2 chargebacks (42.50)', (txt.match(/Chargebacks2 · 42\.50/g) || []).length === 2 && /111111/.test(await page.textContent('#nbWkCard')), txt.slice(0, 900));
    check('they are not repeated in Other bank lines', /Other bank lines on value date 11 Dec 2030 · 1 · credits 0\.00 · debits 7\.00/.test(txt));
    const wk = await xl(dl);
    check('the weekend file has a Chargebacks tab', wk.Chargebacks && wk.Chargebacks.length === 3, wk.Chargebacks);
    const [dl3] = await Promise.all([page.waitForEvent('download'), page.click('#rXl')]);
    const X3 = await xl(dl3), H = X3.Summary[0], at = H.indexOf('Chargebacks');
    check('the results file: Chargebacks tab with approval, card ending and debit', X3.Chargebacks.length === 3 && X3.Chargebacks[2][4] === '022222' && X3.Chargebacks[2][5] === '2222' && X3.Chargebacks[2][7] === 12.5, X3.Chargebacks);
    check('Summary counts them on their day, apart from the other bank lines', at > 0 && X3.Summary[2].slice(at, at + 3).join() === '2,42.5,1' && X3.Summary[1].slice(at, at + 3).join() === '0,0,0', X3.Summary);
    check('Other bank lines tab keeps only the rest', X3['Other bank lines'].length === 2 && !/CB VISA/.test(JSON.stringify(X3['Other bank lines'])), X3['Other bank lines']);
    check('the Risk email still counts both', await page.evaluate(() => NBR.read(NBE.reconcile()).cb.length === 2));
    check('Online is unchanged: no chargebacks part', await page.evaluate(() => NBE.cbOf({ ch: 'online', off: [{ amt: -100, desc: 'X-CB VISA 1' }] }).length === 0));

    const mc = await page.evaluate(() => NBWK.mailCases().map((c) => c.mid.slice(-3) + ' ' + c.type));
    check('the bank email for all the days is ready on the weekend card (only the MID still not paid)', /Email to the bank · all 3 days/.test(await page.textContent('#nbWkCard')) && /Urgent: Unreceived Funds - Request for Settlement/.test(await page.textContent('#nbWkCard')) && mc.length >= 1 && mc.every((x) => x === '103 unpaid'), mc);
    const [dl2] = await Promise.all([page.waitForEvent('download'), page.click('#wkDl')]);
    check('its sheet downloads from the card, named as the attachment', /^Unsettled NBE POS .*Dec-30\.xlsx$/.test(dl2.suggestedFilename()), dl2.suggestedFilename());
    await page.click('#wkMail');
    check('Email the bank opens the ready email for all the days', await until(() => page.evaluate(() => document.getElementById('mailDlg').open && NBE.state.mail && NBE.state.mail.keys.length >= 1)));
    await page.evaluate(() => document.getElementById('mailDlg').close());
    check('each day card has Download the sheet next to Email the bank', !!(await page.$('[data-dlday]')));

    console.log('A day reconciled before');
    check('the reconciliation of the 3 days was saved', await page.evaluate(() => { const r = NBE.lsGet('nbe.runs', {}); return !!(r['pos|2030-12-11'] && r['pos|2030-12-12'] && r['pos|2030-12-13']); }));
    await page.evaluate(() => { const r = NBE.lsGet('nbe.runs', {}); r['pos|2030-12-14'] = { ch: 'pos', sd: '2030-12-14', ok: 5, mids: 5, unpaid: 0, diff: 0, bankOnly: 0, by: 'sara@example.com', at: Date.now() }; NBE.lsSet('nbe.runs', r); NBE.state.f.pos.rm = []; NBE.render(); });
    await page.setInputFiles('#fRm', { name: 'rec-again.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from(b64, 'base64') });
    check('loading the same days again says they were reconciled, and the next day not done (15 Dec, 14 Dec was done by Sara)', await until(async () => { const t = await page.textContent('#rOut'); return /Already reconciled: 11 Dec 2030 \(1\/2 MIDs matched, 1 to follow up/.test(t) && /Work on the next day: 15 Dec 2030/.test(t); }), (await page.textContent('#rOut')).slice(0, 500));
    check('the Merchant statement tab says the same for a day loaded there', await page.evaluate(() => /Work on the next day/.test(NBDONE.html('pos', ['2030-12-14'])) && /15 Dec 2030/.test(NBDONE.html('pos', ['2030-12-14']))));
    check('a day not done yet gets no note', await page.evaluate(() => NBDONE.html('pos', ['2030-12-15']) === ''));
    check('the note stays after the page saves the new reconciliation', await page.evaluate(() => { NBE.render(); return !!document.getElementById('nbDone'); }));

    console.log('One day only');
    await page.evaluate(() => { NBE.state.f.pos.rm = NBE.state.f.pos.rm.slice(0, 0); NBE.render(); });
    const one = [HEAD, REC[1]];
    const b1 = await page.evaluate(async (rows) => { const u8 = new Uint8Array(await SHEET.write([{ name: 'Bank Transactions', head: [], rows, plain: true }]).arrayBuffer()); let s = ''; u8.forEach((b) => { s += String.fromCharCode(b); }); return btoa(s); }, one);
    await page.setInputFiles('#fRm', { name: 'rec1.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from(b1, 'base64') });
    check('a single day shows no weekend card', await until(async () => /Matched/.test(await page.textContent('#rOut')) && !(await page.$('#nbWkCard'))));

    check('no page errors', errs.length === 0, errs);
  } finally { await browser.close(); }
  console.log('\n' + passed + ' passed, ' + failed.length + ' failed');
  if (failed.length) { failed.forEach((f) => console.log('  ✗ ' + f)); process.exit(1); }
})().catch((e) => { console.error(e); process.exit(1); });
