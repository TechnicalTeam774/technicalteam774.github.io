/* =====================================================================
   tests/instant-axis.js — Instant → tracker sheet, and the AxisPay top-up
   Run:  node tests/instant-axis.js
   Google Sheets is a fake held in memory here: nothing reaches the real
   tracker. Exit code 0 = every check passed.
   ===================================================================== */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css' };
const SHEET_ID = '1TESTtrackerSheetIdAAAAAAAAAAAAAAAAAAAAAAAA';
const TAB = 'Instant SettlementTracker';
const ME = 'owner@example.com';

let passed = 0; const failed = [];
const check = (name, ok, info) => { if (ok) { passed++; console.log('  ✓ ' + name); } else { failed.push(name); console.log('  ✗ ' + name + (info !== undefined ? '  → ' + JSON.stringify(info).slice(0, 600) : '')); } };

/* ------------------------- fake Google Sheets ------------------------- */
const HEAD = ['MID', 'Store Name', 'Count of TRX', 'Amount', 'Settled amount', 'Extra fees', 'Transfer fees', 'Vat', 'transfered  amount', 'Date', 'Agent', 'Comment'];
let G;
function freshSheet() {
  G = { calls: [], rows: [HEAD.slice(),
    ['MID-40164-275', 'Beehive', 4, 89000, 87985.4, 439.93, 200, 61.59, 87283.88, 46366, 'omar'],
    // the same request as row 2 of the test file: it is added again all the same
    ['MID-51070-981', 'El-Rahaf Instant', 9, 423447, 420502.35, 0, 0, 0, 420502.35, 46367, 'jimy', 'Weeknd']],
    formats: [] };
}
function sheetsRoute(route) {
  const req = route.request(), u = new URL(req.url()), m = req.method();
  const auth = req.headers()['authorization'] || '';
  G.calls.push(m + ' ' + decodeURIComponent(u.pathname));
  const ok = (b) => route.fulfill({ status: 200, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' }, body: JSON.stringify(b) });
  if (auth !== 'Bearer good-token') return route.fulfill({ status: 401, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' }, body: JSON.stringify({ error: { message: 'bad token' } }) });
  if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization,content-type', 'access-control-allow-methods': 'GET,POST,PUT' } });
  const p = decodeURIComponent(u.pathname);
  if (!p.includes(SHEET_ID)) return route.fulfill({ status: 404, body: '{}' });
  if (m === 'GET' && /\/spreadsheets\/[^/]+$/.test(p)) return ok({ sheets: [{ properties: { sheetId: 1251696992, title: TAB } }, { properties: { sheetId: 1, title: 'Sheet4' } }] });
  if (m === 'GET' && p.includes('/values/')) return ok({ values: G.rows });
  if (m === 'PUT' && p.endsWith("!M1")) { G.rows[0][12] = JSON.parse(req.postData()).values[0][0]; return ok({}); }
  if (m === 'POST' && p.endsWith(':append')) {
    const body = JSON.parse(req.postData()), first = G.rows.length + 1;
    body.values.forEach((v) => G.rows.push(v));
    G.appended = (G.appended || []).concat(body.values);
    G.lastAppendQuery = u.search;
    return ok({ updates: { updatedRange: `'${TAB}'!A${first}:M${G.rows.length}`, updatedRows: body.values.length } });
  }
  if (m === 'POST' && p.endsWith('/values:batchUpdate')) {
    JSON.parse(req.postData()).data.forEach((d) => { const c = /!([A-Z])(\d+)$/.exec(d.range); G.rows[c[2] - 1][c[1].charCodeAt(0) - 65] = d.values[0][0]; (G.edits = G.edits || []).push(c[1] + c[2]); });
    return ok({});
  }
  if (m === 'POST' && p.endsWith(':batchUpdate')) { G.formats.push(JSON.parse(req.postData())); return ok({}); }
  return route.fulfill({ status: 400, body: '{}' });
}

function server(route) {
  const u = new URL(route.request().url());
  if (u.origin === 'https://portal.test') {
    let f = path.join(ROOT, decodeURIComponent(u.pathname)); if (u.pathname.endsWith('/')) f = path.join(f, 'index.html');
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return route.fulfill({ status: 404, body: 'nf' });
    return route.fulfill({ status: 200, headers: { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }, body: fs.readFileSync(f) });
  }
  if (u.host === 'sheets.googleapis.com') return sheetsRoute(route);
  return route.fulfill({ status: 200, body: '' });
}

async function open(browser, tool, opts) {
  opts = opts || {};
  const ctx = await browser.newContext({ viewport: { width: opts.w || 1280, height: 860 }, locale: 'en-US', timezoneId: 'Africa/Cairo' });
  await ctx.route('**/*', server);
  await ctx.addInitScript(([tok, ls]) => {
    const s = { v: 2, email: 'owner@example.com', name: 'Jimy Soliman', picture: '', role: 'Owner', via: 'google', at: Date.now(), exp: Date.now() + 3600000,
      tools: ['ipn-splitter', 'axispay'] };
    localStorage.setItem('kfo.session', JSON.stringify(s));
    localStorage.setItem('kfo.ui', JSON.stringify({ theme: 'light', lang: 'en' }));
    if (tok && !sessionStorage.getItem('kfo.portal.tok')) sessionStorage.setItem('kfo.portal.tok', JSON.stringify({ token: tok, exp: Date.now() + 3000000, scope: 'https://www.googleapis.com/auth/spreadsheets openid email' }));
    for (const k in ls) if (!localStorage.getItem(k)) localStorage.setItem(k, ls[k]);
    window.__csp = [];
    document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(e.violatedDirective + ' ' + e.blockedURI));
  }, [opts.token === undefined ? 'good-token' : opts.token, opts.ls || {}]);
  const page = await ctx.newPage();
  page.errs = [];
  page.on('pageerror', (e) => page.errs.push(e.message));
  await page.goto('https://portal.test/' + tool + '/', { waitUntil: 'load' });
  await page.waitForTimeout(400);
  return { ctx, page };
}
const until = async (fn, ms) => { const end = Date.now() + (ms || 4000); while (Date.now() < end) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 100)); } return false; };

/* an Instant settlement file, made with the tool's own SheetJS copy */
async function makeFile(page, file, rows) {
  const b64 = await page.evaluate((rows) => {
    const ri = [['MID', 'Store Name', 'Count of TRX', 'Amount', 'Settled amount', 'Extra fees (Instant settlement fees)', 'Transfer fees (ACH)', 'Vat', 'Transferred amount',
      'Account Holder Name', 'Account Number', 'Bank Name', 'Bank Abbreviation', 'Payout Method']].concat(rows.map((r) => r.ri));
    const bd = [['Merchant ID', 'Transaction ID', 'Transferred amount']].concat(rows.flatMap((r) => r.tx));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(ri), 'Request Info');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(bd), 'Breakdown');
    return XLSX.write(wb, { type: 'base64', bookType: 'xlsx' });
  }, rows);
  fs.writeFileSync(file, Buffer.from(b64, 'base64'));
}
const R1 = { ri: ['MID-37427-597', 'Women Shoe Club', 2, 10400, 10182.03, 101.82, 200, 14.25, 9865.96, 'Women Shoe Club LLC', '1234567890123', 'National Bank of Egypt', 'NBE', 'Bank Account'],
  tx: [['MID-37427-597', 'TX-1', 4932.98], ['MID-37427-597', 'TX-2', 4932.98]] };
const R2 = { ri: ['MID-51070-981', 'El-Rahaf Instant', 9, 423447, 420502.35, 0, 0, 0, 420502.35, 'El Rahaf Co', '9876543210987', 'National Bank of Egypt', 'NBE', 'Bank Account'],
  tx: [['MID-51070-981', 'TX-3', 420502.35]] };
const R3 = { ri: ['MID-28452-972', 'SNG Hosting', 4, 4514.21, 4371.29, 43.71, 200, 6.12, 4121.46, 'SNG Hosting', '5555555555555', 'National Bank of Egypt', 'NBE', 'Bank Account'],
  tx: [['MID-28452-972', 'TX-4', 4121.46]] };

(async () => {
  const browser = await chromium.launch();
  const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'ia-'));
  const f1 = path.join(tmp, 'instant-1.xlsx'), f2 = path.join(tmp, 'instant-2.xlsx');
  const CFG = { 'ipn.tracker.v1': JSON.stringify({ sheetId: SHEET_ID, tab: TAB, auto: true }) };
  try {
    /* ================= Instant ================= */
    console.log('Instant → tracker');
    freshSheet();
    {
      const { ctx, page } = await open(browser, 'ipn-splitter', { ls: CFG });
      await makeFile(page, f1, [R1, R2]); await makeFile(page, f2, [R3]);
      check('agent filled from the signed-in name', await page.inputValue('#agent') === 'jimy');
      await page.fill('#tdate', '2026-12-11'); await page.dispatchEvent('#tdate', 'change');   // a Friday
      await page.setInputFiles('#picker', f1);
      check('rows were appended on upload', await until(() => G.appended && G.appended.length > 0), G.calls);
      const a = G.appended || [];
      check('every row of the file was added, the one already there too', a.length === 2 && a[0][0] === 'MID-37427-597' && a[1][0] === 'MID-51070-981', a);
      check('row values match the file', JSON.stringify(a[0].slice(0, 9)) === JSON.stringify(['MID-37427-597', 'Women Shoe Club', 2, 10400, 10182.03, 101.82, 200, 14.25, 9865.96]), a[0]);
      check('date mm/dd/yyyy, agent, Weekend on Friday, email', a[0][9] === '12/11/2026' && a[0][10] === 'jimy' && a[0][11] === 'Weekend' && a[0][12] === ME, a[0]);
      check('USER_ENTERED + INSERT_ROWS', /valueInputOption=USER_ENTERED/.test(G.lastAppendQuery) && /INSERT_ROWS/.test(G.lastAppendQuery));
      check('"Uploaded by" header written once in M1', G.rows[0][12] === 'Uploaded by');
      const fr = G.formats[0] && G.formats[0].requests;
      check('number and date formats copied to the new row', fr && fr.length === 2 && fr[0].repeatCell.cell.userEnteredFormat.numberFormat.pattern === '#,##0.00' &&
        fr[1].repeatCell.cell.userEnteredFormat.numberFormat.pattern === 'mm/dd/yyyy' && fr[0].repeatCell.range.startRowIndex === 3 && fr[0].repeatCell.range.sheetId === 1251696992, fr);
      const st = await page.textContent('#tr-status');
      check('status says 2 added and nothing about repeats', /Added 2 rows/.test(st) && !/already/.test(st), st);
      check('send button shows nothing left', await page.isDisabled('#tr-send'));

      // a deduction after the row was sent corrects that row, and only that row
      await page.click('#tab-bank'); await page.click('#prev-bank .act.ded >> nth=1');
      await page.fill('#ded-amt', '20,502.35'); await page.fill('#ded-why', 'owed to us'); await page.press('#ded-amt', 'Enter');
      check('a deduction after sending asks to correct the tracker', /Update tracker \(1\)/.test(await page.textContent('#tr-send')) && G.rows.length === 5 && !G.edits, await page.textContent('#tr-send'));
      G.rows.splice(3, 0, ['MID-X', 'someone else', 1, 5, 5, 0, 0, 0, 5, 46367, 'omar', '', 'omar@example.com']);   // a teammate inserts a row above
      await page.click('#tr-send');
      check('the row is found though it moved: net amount and comment', await until(() => G.edits) && G.rows[5][0] === 'MID-51070-981' && G.rows[5][8] === 400000 && G.rows[5][11] === 'Weekend - Deduct 20,502.35 owed to us' && G.rows[5][3] === 423447, G.rows[5]);
      check('nothing else was written', G.edits.join() === 'I6,L6' && G.rows[2][8] === 420502.35, G.edits);
      check('and nothing is left to send', await until(() => page.isDisabled('#tr-send')));
      await page.click('#prev-bank .act.ded.on'); await page.click('#ded-drop'); await page.click('#tr-send');
      check('removing it puts the row back', await until(() => G.rows[5][8] === 420502.35) && G.rows[5][11] === 'Weekend', G.rows[5]);
      G.rows[5][8] = 1; await page.click('#prev-bank .act.ded >> nth=1'); await page.fill('#ded-amt', '5'); await page.press('#ded-amt', 'Enter'); await page.click('#tr-send');
      check('a row someone changed is left alone, and it says so', await until(async () => /Correct it by hand/.test(await page.textContent('#tr-status'))) && G.rows[5][8] === 1, await page.textContent('#tr-status'));

      // an amount typed in the bank file never reaches the tracker
      G.rows[5][8] = 420502.35; G.edits = null; const before = JSON.stringify(G.rows);
      await page.click('#prev-bank .act.ded.on'); await page.click('#ded-drop');
      await page.fill('#prev-bank .amt >> nth=0', '5,000'); await page.press('#prev-bank .amt >> nth=0', 'Enter'); await page.waitForTimeout(300);
      check('a typed amount changes the bank file, not the tracker', await page.evaluate(() => state.bank[0].amountP) === 500000 && await page.isDisabled('#tr-send') && JSON.stringify(G.rows) === before && !G.edits, await page.textContent('#tr-send'));

      // remove and upload the same file again → its rows go again
      G.rows.splice(3, 1); let n0 = G.rows.length;
      await page.click('#filelist .up-x'); await page.setInputFiles('#picker', f1);
      check('same file uploaded again: its rows are added again', await until(() => G.rows.length === n0 + 2), G.rows.length);
      await page.setInputFiles('#picker', f2);
      check('a file added next sends its own rows only', await until(() => G.rows.length === n0 + 3) && (await page.waitForTimeout(300), G.rows.length === n0 + 3), G.rows.length);
      n0 = G.rows.length;

      // a Thursday with a holiday note, second file, sent by the button
      await page.evaluate(() => { const c = JSON.parse(localStorage.getItem('ipn.tracker.v1')); c.auto = false; localStorage.setItem('ipn.tracker.v1', JSON.stringify(c)); });
      await page.reload(); await page.waitForTimeout(400);
      await page.fill('#tdate', '2026-12-10'); await page.dispatchEvent('#tdate', 'change');
      await page.fill('#tr-comment', 'weekend EID');
      await page.setInputFiles('#picker', f2);
      await page.waitForTimeout(600);
      check('auto off: nothing sent on upload', G.rows.length === n0);
      check('button shows 1 to send', /\(1\)/.test(await page.textContent('#tr-send')));
      await page.click('#tr-send');
      check('button sends it', await until(() => G.rows.length === n0 + 1));
      const last = G.rows[n0];
      check('Thursday row: typed comment, date 12/10/2026', last[0] === 'MID-28452-972' && last[9] === '12/10/2026' && last[11] === 'weekend EID', last);
      check('no script errors / CSP refusals', page.errs.length === 0 && (await page.evaluate(() => window.__csp.length)) === 0, page.errs.concat(await page.evaluate(() => window.__csp)));
      await ctx.close();
    }
    {
      // another person's browser: what the sheet already has does not matter there either
      const { ctx, page } = await open(browser, 'ipn-splitter', { ls: CFG });
      await page.fill('#tdate', '2026-12-11'); await page.dispatchEvent('#tdate', 'change');
      const n = G.rows.length;
      await page.setInputFiles('#picker', f1);
      check('other browser: every row is added', await until(() => G.rows.length === n + 2), G.rows.slice(n));
      await ctx.close();
    }
    {
      // not connected to Google: auto send asks for one click, sends nothing
      freshSheet();
      const { ctx, page } = await open(browser, 'ipn-splitter', { ls: CFG, token: null });
      await page.setInputFiles('#picker', f2);
      await page.waitForTimeout(600);
      check('no Google token: nothing sent, asks to press Send', G.calls.length === 0 && /Press Send to tracker/.test(await page.textContent('#tr-status')), await page.textContent('#tr-status'));
      await ctx.close();
    }
    {
      // no sheet set yet
      const { ctx, page } = await open(browser, 'ipn-splitter');
      check('no sheet yet: asks for the link', /Paste the tracker sheet link/.test(await page.textContent('#tr-status')));
      await page.click('#tr-edit'); await page.fill('#tr-url', 'https://docs.google.com/spreadsheets/d/' + SHEET_ID + '/edit?gid=1251696992#gid=1251696992');
      await page.click('#tr-save');
      const c = await page.evaluate(() => JSON.parse(localStorage.getItem('ipn.tracker.v1')));
      check('link saved as the sheet id, default tab', c.sheetId === SHEET_ID && c.tab === TAB && c.auto === true, c);
      await ctx.close();
    }

    /* ================= AxisPay ================= */
    console.log('AxisPay top-up');
    {
      const { ctx, page } = await open(browser, 'axispay');
      const r = await page.evaluate(() => {
        const A = window.AxisPay, M = 100000000;
        return {
          ex: A.topUp(20 * M, 920000000, M), half: A.topUp(20 * M, 950000000, M), exact: A.topUp(20 * M, 9 * M, M), over: A.topUp(20 * M, 21 * M, M),
          wed: A.targetFor('2026-12-02', 'auto'), thu: A.targetFor('2026-12-03', 'auto'), d10: A.targetFor('2026-12-10', 'auto'),
          tue: A.targetFor('2026-12-15', 'auto'), thu2: A.targetFor('2026-12-17', 'auto'), d31: A.targetFor('2026-12-31', 'auto'), forced: A.targetFor('2026-12-15', 'weekend')
        };
      });
      const M = 100000000;
      check('9.2M to reach 20M → 11M', r.ex === 11 * M, r.ex);
      check('9.5M to reach 20M → 11M', r.half === 11 * M, r.half);
      check('exact million gap stays as is (9M → 11M)', r.exact === 11 * M, r.exact);
      check('balance above target → 0', r.over === 0, r.over);
      check('Wed 2 Dec: 30M working day', r.wed.cents === 30 * M && !r.wed.weekend, r.wed);
      check('Thu 3 Dec (Friday next): 50M weekend', r.thu.cents === 50 * M && r.thu.weekend, r.thu);
      check('Thu 10 Dec: still first band, 50M', r.d10.cents === 50 * M, r.d10);
      check('Tue 15 Dec: 25M', r.tue.cents === 25 * M && !r.tue.weekend, r.tue);
      check('Thu 17 Dec: 45M', r.thu2.cents === 45 * M, r.thu2);
      check('Thu 31 Dec: 45M', r.d31.cents === 45 * M, r.d31);
      check('forced Weekend on a Tuesday: 45M', r.forced.cents === 45 * M, r.forced);

      await page.fill('#day', '2026-12-15'); await page.dispatchEvent('#day', 'change');
      await page.fill('#bal', '9.2m');
      check('screen: target 25,000,000.00', (await page.textContent('#calcTarget')) === '25,000,000.00');
      check('screen: transfer 16,000,000.00', (await page.textContent('#calcOut')) === '16,000,000.00');
      check('screen: the math is shown', /25,000,000\.00 − 9,200,000\.00 = 15,800,000\.00 → rounded up to 16,000,000\.00/.test(await page.textContent('#calcMath')), await page.textContent('#calcMath'));
      await page.click('#useCalc');
      check('Use puts 16,000,000.00 in the amount', (await page.inputValue('#amt')) === '16,000,000.00');
      const rec = await page.evaluate(() => JSON.parse(localStorage.getItem('axispay.days.v1'))['2026-12-15']);
      check('day keeps amount, balance and target', rec.cents === 16 * M && rec.balance === 920000000 && rec.target === 25 * M, rec);
      check('fee follows the amount', (await page.textContent('#fee')) === '104,000.00', await page.textContent('#fee'));
      await page.fill('#amt', '15m'); await page.press('#amt', 'Enter');
      const rec2 = await page.evaluate(() => JSON.parse(localStorage.getItem('axispay.days.v1'))['2026-12-15']);
      check('amount can still be edited by hand', rec2.cents === 15 * M && rec2.balance === 920000000, rec2);
      check('balance stays in the box after editing the amount', (await page.inputValue('#bal')) === '9.2m');
      check('history shows the balance', /9,200,000\.00/.test(await page.textContent('#hist')));
      await page.fill('#bal', '30,000,000');
      check('balance above target: no transfer, Use disabled', /No transfer needed/.test(await page.textContent('#calcMath')) && await page.isDisabled('#useCalc'));

      // a holiday on Wed 16 makes Tue 15 a weekend target
      await page.click('#openSettings');
      await page.fill('#sHolDate', '2026-12-16'); await page.click('#sHolAdd');
      await page.fill('#lRD', '20m');
      await page.click('#sSave');
      await page.fill('#bal', '9.2m');
      check('holiday next day → weekend target 45M', (await page.textContent('#calcTarget')) === '45,000,000.00', await page.textContent('#calcTarget'));
      await page.selectOption('#calcKind', 'daily');
      check('edited limit (rest working = 20M) with 9.2M → 11M', (await page.textContent('#calcTarget')) === '20,000,000.00' && (await page.textContent('#calcOut')) === '11,000,000.00');
      const lim = await page.evaluate(() => JSON.parse(localStorage.getItem('axispay.settings.v1')).limits);
      check('limits saved', lim.restDaily === 20 * M && lim.firstDaily === 30 * M && lim.firstDays === 10, lim);
      check('axispay: no script errors', page.errs.length === 0, page.errs);
      await ctx.close();
    }
    {
      // phone width: nothing wider than the screen
      const { ctx, page } = await open(browser, 'axispay', { w: 390 });
      await page.fill('#bal', '9,200,000.55');
      const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      check('axispay at phone width: no sideways scroll', over <= 0, over);
      await page.screenshot({ path: path.join(tmp, 'axis-phone.png'), fullPage: true });
      await ctx.close();
      const o2 = await open(browser, 'ipn-splitter', { w: 390, ls: CFG });
      const over2 = await o2.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      check('instant at phone width: no sideways scroll', over2 <= 0, over2);
      await o2.ctx.close();
    }
  } catch (e) {
    check('test run finished', false, e.stack);
  }
  await browser.close();
  console.log(`\n${passed} passed, ${failed.length} failed`);
  process.exit(failed.length ? 1 : 0);
})();
