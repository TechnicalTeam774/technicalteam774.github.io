/* =====================================================================
   tests/nbe-recv.js — NBE Recon: rows that look repeated but are two
   transactions, and differences looked up in the merchant statements already
   received (nbe-online/js/recv-nbe.js).
   Run:  node tests/nbe-recv.js
   A stand-in portal page answers for Google Drive. Every row is made up here:
   no real merchant, card or approval.   Exit code 0 = every check passed.
   ===================================================================== */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const XLSX = require('../rrn-check/vendor/xlsx.full.min.js');

const ROOT = path.resolve(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css' };
const FOLDER = 'application/vnd.google-apps.folder', TOP = '1kKQWJ3LcuaU_Sds5V-ZvKyFB-CcgwEu7';
let passed = 0; const failed = [];
const check = (name, ok, info) => { if (ok) { passed++; console.log('  ✓ ' + name); } else { failed.push(name); console.log('  ✗ ' + name + (info !== undefined ? '  → ' + JSON.stringify(info).slice(0, 900) : '')); } };

/* the bank's own POS files (VST3), statement date 20 Nov 2030 */
const MSH = 'Merchant Name,Merchant Address1,Merchant Address2,Statement Date,Merchant Number,Currency,Card Holder No.,Trans. Date,Trans. Batch No.,Trans. Approval No.,Terminal ID, RRN, ARN, Trans. Amount,Trans. Commission,Trans. Net Value,Stat. Total Value,Stat. Total Commission,Stat. Total Net Balance\n';
const tot = (mid, v) => `SHOP ${mid.slice(-3)},1 TEST ST,,20 11 2030,MER${mid},EGP,,,,,,,,,,,${v},0.00,${v}\n`;
const tx = (mid, card, appr, arn, v) => `SHOP ${mid.slice(-3)},,,20 11 2030,MER${mid},EGP,${card},19 11 2030,000040,${appr},30300000,,${arn},${v},,${v},,,\n`;
const A = '001555000007', B = '001555000017', C = '001555000027', E = '001555000037', G = '001555000047';
const ARN = (n) => '7000000000000000000000' + n;
const F07 = MSH + tot(A, '15000.00 CR') + tx(A, '400000******0001', '700111', ARN(1), '7500.00 CR') + tx(A, '400000******0001', '700111', ARN(2), '7500.00 CR');
const F17 = MSH + tot(B, '200.00') + tx(B, '400000******0002', '700222', ARN(3), '100.00') + tx(B, '400000******0002', '700222', ARN(3), '100.00');   // the same line twice
const F27 = MSH + tot(C, '50.00') + tx(C, '400000******0003', '700333', ARN(4), '50.00');
const T = {}; let seq = 0;
const add = (parent, name, body) => { const id = 'f' + (++seq); T[id] = { id, name, parent, mimeType: body === undefined ? FOLDER : 'application/octet-stream', body }; return id; };
const vst = add(add(TOP, '2030-11-20'), 'VST3');
add(vst, 'mdc_vst3_(20-11-2030)_Kashier_001555007_mer3.csv', F07);
add(vst, 'mdc_vst3_(20-11-2030)_Kashier_001555017_mer3.csv', F17);
add(vst, 'mdc_vst3_(20-11-2030)_Kashier_001555027_mer3.csv', F27);
const calls = [];
function drive(u) {
  const m = /\/drive\/v3\/files\/([^/?]+)/.exec(u.pathname); if (m) { calls.push(T[m[1]].name); return { status: 200, body: T[m[1]].body }; }
  const q = u.searchParams.get('q'), p = /'([^']+)' in parents/.exec(q)[1];
  const files = Object.values(T).filter((f) => f.parent === p && (/mimeType='/.test(q) ? f.mimeType === FOLDER : f.mimeType !== FOLDER)).map((f) => ({ id: f.id, name: f.name, mimeType: f.mimeType }));
  return { status: 200, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ files }) };
}
const HARNESS = '<!doctype html><meta charset="utf-8"><title>portal stand-in</title><script>window.__ok=true;window.Portal={driveToken:function(i){if(window.__ok||i){window.__ok=true;return Promise.resolve("t");}return Promise.reject(new Error("no"));},googleToken:function(){return Promise.reject(new Error("no sheet"));}};</script><script src="/tools/drive.js"></script><iframe id="t" src="/nbe-online/" style="width:1200px;height:2000px"></iframe>';

/* Kashier's export and the bank statement (value date 19 Nov) */
const HEAD = ['ID', 'Merchant Name', 'Statement Date', 'Merchant Number', 'Currency', 'Card Holder No', 'Transaction Date', 'Transaction Batch No', 'Transaction Amount', 'Transaction Commission', 'Transaction Net Value', 'Merchant ID', 'Kashier Transaction ID', 'Status'];
const rec = (id, mid, card, appr, v, st) => [id, 'Shop', '20 11 2030', 'MER' + mid, 'EGP', card, '19 11 2030', appr, v, 0, v, st ? '' : 'MID-1-' + id, st ? '' : 'TX-' + id, st || 'MATCHED'];
const xl = (rows) => { const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([HEAD].concat(rows)), 'MS'); return Buffer.from(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' })); };
const bl = (ref, mid, v) => `2030-11-20,2030-11-19,${ref},${v < 0 ? 'Debit' : 'Credit'} Batch EOD File-SHOP ${mid.slice(-3)} ${mid},EGP,${Math.abs(v).toFixed(2)},${v < 0 ? 'Dr' : 'Cr'}\n`;
const BKH = 'Transaction Date,Value Date,Transaction Reference No.,Description,Currency,Amount,Debit/Credit\n';

(async () => {
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'en-US', timezoneId: 'Africa/Cairo', acceptDownloads: true });
    await ctx.route('**/*', (r) => {
      const u = new URL(r.request().url());
      if (u.hostname === 'www.googleapis.com' && /^\/drive\/v3/.test(u.pathname)) return r.fulfill(drive(u));
      if (u.origin !== 'https://portal.test') return r.fulfill({ status: 200, body: '' });
      if (u.pathname === '/__p.html') return r.fulfill({ status: 200, headers: { 'content-type': 'text/html' }, body: HARNESS });
      let f = path.join(ROOT, decodeURIComponent(u.pathname)); if (u.pathname.endsWith('/')) f = path.join(f, 'index.html');
      if (!f.startsWith(ROOT) || !fs.existsSync(f)) return r.fulfill({ status: 404, body: 'nf' });
      return r.fulfill({ status: 200, headers: { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }, body: fs.readFileSync(f) });
    });
    await ctx.addInitScript(() => {
      if (sessionStorage.getItem('__seeded')) return; sessionStorage.setItem('__seeded', '1');
      sessionStorage.setItem('nbe.ch', 'pos');
      localStorage.setItem('kfo.session', JSON.stringify({ v: 2, email: 'editor@example.com', name: 'Ed', role: 'Editor', via: 'google', at: Date.now(), exp: Date.now() + 3600000, tools: ['nbe-online'] }));
      localStorage.setItem('kfo.ui', JSON.stringify({ theme: 'light', lang: 'en' }));
    });
    const page = await ctx.newPage(); const errs = []; page.on('pageerror', (e) => errs.push(e.message));
    await page.goto('https://portal.test/__p.html');
    const nb = () => page.frame({ url: /nbe-online/ });
    await page.waitForFunction(() => { const w = document.getElementById('t').contentWindow; return w.NBE && w.NBRECV && w.NDrive; }, null, { timeout: 15000 });
    await nb().evaluate(() => { if (window.NMS) NMS.sync = async () => 0; });

    console.log('Step 1 · rows that look repeated');
    await nb().waitForFunction(() => NBE.files().ms.length === 3 && NBE.files().ms.every((x) => x.data), null, { timeout: 15000 });
    const b1 = await nb().evaluate(() => { const b = NBE.build(); return { rows: b.rows.map((r) => r[4].slice(-3) + ' ' + r[11]), dup: b.dup, twice: b.twice.length, checks: b.checks.map((c) => c[0] + ':' + c[1]) }; });
    check('two refunds with their own ARN are both kept', b1.rows.filter((r) => r === '007 -7,500.00').length === 2 && b1.twice === 1, b1);
    check('the same line twice (one ARN) still goes in once', b1.rows.filter((r) => /^017/.test(r)).length === 1 && b1.dup === 1, b1);
    check('it says why the row was kept, and no MID total is off', b1.checks.some((c) => /^ok:1 row looks repeated but/.test(c)) && !b1.checks.some((c) => /^bad:/.test(c)), b1.checks);
    /* the Google Sheet layout: no ARN column */
    const sheet = 'Merchant Name,Merchant Address1,Merchant Address2,Statement Date,Merchant Number,Currency,Card Holder No.,Tran. Date,Trans. Approval No.,Trans. Amount,Trans. Commission,Trans. Net Value\n' +
      [[A, '0001', '700111', -7500], [A, '0001', '700111', -7500], [B, '0002', '700222', 100], [B, '0002', '700222', 100]].map((x) => `SHOP,,,20 11 2030,MER${x[0]},EGP,400000******${x[1]},19 11 2030,${x[2]},${x[3]},,${x[3]}\n`).join('');
    await nb().evaluate(() => { NBE.files().ms = []; NBE.state.twice = {}; NBE.render(); });
    calls.length = 0;
    await nb().setInputFiles('#fMs', { name: 'sheet.csv', mimeType: 'text/csv', buffer: Buffer.from(sheet) });
    await nb().waitForFunction(() => NBE.state.lastBuild && NBE.state.lastBuild.rows.length === 3, null, { timeout: 15000 }).catch(() => {});
    const b2 = await nb().evaluate(() => NBE.state.lastBuild.rows.map((r) => r[4].slice(-3)));
    check('from the sheet (no ARN) the bank’s file in Drive settles it', JSON.stringify(b2) === '["007","007","017"]', b2);
    check('only the files of those MIDs are read', calls.length === 2 && calls.every((n) => /(007|017)_mer3/.test(n)), calls);

    console.log('Step 2 · differences looked up in the received statements');
    /* A: one of the two refunds is missing (and Kashier wrote another approval code) · C: the whole MID is missing · E: the bank never sent it · B: fine */
    const REC = [rec(1, A, '400000******0001', '432000', -7500), rec(2, B, '400000******0002', '700222', 100)];
    const BANK = BKH + bl('R1', A, -15000) + bl('R2', B, 100) + bl('R3', C, 50) + bl('R4', E, 70);
    const load = async (rows, bank) => {
      await nb().evaluate(() => { NBE.setTab('rec'); NBE.files().rm = []; NBE.files().bk = []; NBE.render(); });
      await nb().setInputFiles('#fRm', { name: 'rec.xlsx', mimeType: 'application/octet-stream', buffer: xl(rows) });
      await nb().setInputFiles('#fBk', { name: 'bank.csv', mimeType: 'text/csv', buffer: Buffer.from(bank) });
      await nb().waitForFunction(() => { const l = NBE.reconcile(); return !!(l && l.res.recv && l.res.recv.state !== 'busy'); }, null, { timeout: 15000 });
      return nb().evaluate(() => { const o = {}; NBE.reconcile().res[0].lines.forEach((l) => { o[l.raw.slice(-3)] = { st: l.st, hint: l.hint, ms: l.ms, bank: l.bank }; });
        const cs = NBE.cases(), c = {}; Object.keys(cs).forEach((k) => { c[cs[k].raw.slice(-3)] = cs[k].state; }); return { o, c, box: (document.getElementById('nbRecv') || {}).innerText || '', out: document.getElementById('rOut').innerText }; });
    };
    let r = await load(REC, BANK);
    check('the missing 7,500 is found in the received statement', r.o['007'].st === 'ours' && /^1 row \(.?7,500\.00\) is in the merchant statement we received \(Drive\)/.test(r.o['007'].hint), r.o);
    check('a MID the export lacks altogether is found too', r.o['027'].st === 'ours', r.o);
    check('a MID the bank really did not send stays a follow-up, and says it was checked', r.o['037'].st === 'bank' && /Checked Drive: the MID is not in the statement/.test(r.o['037'].hint), r.o);
    check('only that MID is left to ask the bank about', r.c['037'] === 'open' && r.c['007'] === 'void' && r.c['027'] === 'void', r.c);
    check('the card lists the two rows', /Received, but not in Kashier’s export/.test(r.box) && /2 rows/.test(r.box), r.box);
    check('the day is not called clean', !/All matched/.test(r.out) && (await nb().evaluate(() => { const x = NBE.lsGet('nbe.runs', {})['pos|2030-11-20']; return x.diff === 2 && x.bankOnly === 1; })));
    const [dl] = await Promise.all([page.waitForEvent('download'), nb().click('[data-recvdl]')]);
    const wb = XLSX.read(fs.readFileSync(await dl.path())), rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1 });
    check('the file has the missing rows only, in the Tool file layout', dl.suggestedFilename() === 'Tool_POS_NBE_missing_rows_20_Nov_2030.xlsx' && rows.length === 3 && rows[0][4] === 'chant Number' && rows.slice(1).map((x) => x[4].slice(-3) + x[11]).sort().join() === '007-7500,02750', rows);

    /* after the rows went to Kashier: both refunds come back, one of them not matched and looking like a copy */
    r = await load([rec(1, A, '400000******0001', '700111', -7500), rec(3, A, '400000******0001', '700111', -7500, 'NOT_MATCHED'), rec(2, B, '400000******0002', '700222', 100), rec(4, B, '400000******0002', '700222', 100, 'NOT_MATCHED')], BKH + bl('R1', A, -15000) + bl('R2', B, 100));
    check('a not-matched “copy” the bank counted is a real row; a true copy is still left out', r.o['007'].st === 'ok' && r.o['007'].ms === -1500000 && r.o['017'].st === 'ok' && r.o['017'].ms === 10000, r.o);
    check('only the real one is tracked as not matched', await nb().evaluate(() => { const l = NBE.nmRows('pos'); return l.length === 1 && l[0].raw.slice(-3) === '007' && l[0].state === 'open'; }), await nb().evaluate(() => NBE.nmRows('pos')));

    /* Drive not reachable: say so instead of blaming the bank's file */
    await page.evaluate(() => { window.__ok = false; });
    r = await load([rec(2, B, '400000******0002', '700222', 100)], BKH + bl('R2', B, 100) + bl('R9', G, 40));
    check('nothing could be read: it says the difference was not checked', /not checked against the statements already received/.test(r.box) && r.o['047'].st === 'bank', r);
    await nb().click('[data-recvgo]');
    await nb().waitForFunction(() => NBE.reconcile().res.recv.state === 'done', null, { timeout: 8000 }).catch(() => {});
    check('“Check now” asks for Drive and checks', await nb().evaluate(() => { const l = NBE.reconcile(); return l.res.recv.state === 'done' && /Checked Drive: the MID is not in the statement/.test(l.res[0].lines.filter((x) => x.raw.slice(-3) === '047')[0].hint); }));
    check('no script errors', !errs.length, errs);
  } catch (e) { failed.push('crash'); console.log(e); }
  finally { await browser.close(); }
  console.log('\n' + passed + ' passed, ' + failed.length + ' failed');
  process.exit(failed.length ? 1 : 0);
})();
