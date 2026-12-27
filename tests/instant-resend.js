/* =====================================================================
   tests/instant-resend.js — Instant: the one-screen layout, the batch
   number that counts by itself, the two-week log, and sending one
   rejected transfer again.
   Run:  node tests/instant-resend.js
   Made-up data; nothing leaves the test. Exit code 0 = all passed.
   ===================================================================== */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const ROOT = path.resolve(__dirname, '..');
const XLSX = require(path.join(ROOT, 'ipn-splitter/vendor/xlsx.full.min.js'));
const TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css' };
const LEDGER = 'kashier_ipn_splitter_ledger_v1', SAVED = 'kfo.ipn.transfers.v1';

let passed = 0; const failed = [];
const check = (name, ok, info) => { if (ok) { passed++; console.log('  ✓ ' + name); } else { failed.push(name); console.log('  ✗ ' + name + (info !== undefined ? '  → ' + JSON.stringify(info).slice(0, 500) : '')); } };
const until = async (fn, ms) => { const end = Date.now() + (ms || 4000); while (Date.now() < end) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 60)); } return false; };

/* [MID, store, amount, holder, account] */
const A = [['MID-1-1', 'Women Shoe', 98659.5, 'Women Shoe LLC', '1234567890123'], ['MID-2-2', 'El Rahaf', 7420502.35, 'El Rahaf Co', '9876543210987'],
  ['MID-3-3', 'SNG', 4121.46, 'SNG Hosting', '5555555555555'], ['MID-4-4', 'Cairo Books', 152300, 'Cairo Books Co', '4444555566667'], ['MID-5-5', 'Cairo Kids', 1000, 'Cairo Books Co', '4444555566667']];
const B = [['MID-6-6', 'Nile Coffee', 45100, 'Nile Coffee', '2222333344445']];
function book(rows, name) {
  const ri = [['MID', 'Store Name', 'Count of TRX', 'Amount', 'Settled amount', 'Extra fees (Instant settlement fees)', 'Transfer fees (ACH)', 'Vat', 'Transferred amount',
    'Account Holder Name', 'Account Number', 'Bank Name', 'Bank Abbreviation', 'Payout Method']], bd = [['Merchant ID', 'Transaction ID', 'Transferred amount']];
  rows.forEach((r) => { ri.push([r[0], r[1], 1, r[2], r[2], 0, 0, 0, r[2], r[3], r[4], 'National Bank of Egypt', 'NBE', 'bankAccount']); bd.push([r[0], 'TX-' + r[0], r[2]]); });
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(ri), 'Request Info'); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(bd), 'Breakdown');
  return { name, mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' })) };
}
function serve(route) {
  const u = new URL(route.request().url());
  if (u.origin !== 'https://portal.test') return route.fulfill({ status: 200, body: '' });
  let f = path.join(ROOT, decodeURIComponent(u.pathname)); if (u.pathname.endsWith('/')) f = path.join(f, 'index.html');
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) return route.fulfill({ status: 404, body: '' });
  return route.fulfill({ status: 200, headers: { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }, body: fs.readFileSync(f) });
}
async function open(browser, o) {
  o = o || {};
  const ctx = await browser.newContext({ viewport: { width: o.w || 1440, height: o.h || 900 }, locale: 'en-US', timezoneId: 'Africa/Cairo', acceptDownloads: true });
  await ctx.route('**/*', serve);
  await ctx.addInitScript((o) => {
    localStorage.setItem('kfo.session', JSON.stringify({ v: 2, email: 'owner@example.com', name: 'Jimy S', role: 'Owner', via: 'google', at: Date.now(), exp: Date.now() + 3600000, tools: ['ipn-splitter'] }));
    localStorage.setItem('kfo.ui', JSON.stringify({ theme: o.theme || 'light', lang: 'en' }));
    for (const k in o.ls || {}) if (!localStorage.getItem(k)) localStorage.setItem(k, o.ls[k]);
    window.__csp = []; document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(e.violatedDirective + ' ' + e.blockedURI));
  }, o);
  const page = await ctx.newPage(); page.errs = [];
  page.on('pageerror', (e) => page.errs.push(e.message));
  await page.goto('https://portal.test/ipn-splitter/', { waitUntil: 'load' });
  await page.waitForFunction(() => window.Tracker && state.ledger);
  return page;
}
const load = async (p, f) => { await p.setInputFiles('#picker', f); await until(() => p.evaluate((n) => state.files.some((x) => x.name === n), f.name)); await p.waitForTimeout(60); };
const bank = async (p) => {                                            // the real downloaded bank file, read back
  const [d] = await Promise.all([p.waitForEvent('download'), p.click('#dl-bank')]);
  const wb = XLSX.read(fs.readFileSync(await d.path())), rows = XLSX.utils.sheet_to_json(wb.Sheets['Instant Bulk Payment'], { header: 1 });
  return { name: d.suggestedFilename(), rows: rows.slice(1).filter((r) => r[6] != null).map((r) => [r[0], r[1], r[6]]) };
};
const bd = async (p) => {
  const [d] = await Promise.all([p.waitForEvent('download'), p.click('#dl-bd')]);
  return XLSX.utils.sheet_to_json(XLSX.read(fs.readFileSync(await d.path())).Sheets.Sheet1, { header: 1 }).slice(1);
};
const ledger = (p) => p.evaluate((k) => JSON.parse(localStorage.getItem(k) || '{"batches":[]}').batches, LEDGER);
const pickIt = async (p, q, why) => { await p.click(await p.isVisible('#rs-more') ? '#rs-more' : '#rs-open'); await p.fill('#rs-q', q); await p.click('.rs-row[data-i="0"]'); if (why) await p.check(`[name=rs-why][value=${why}]`); };

(async () => {
  const browser = await chromium.launch();
  const T = {
    'Layout and batch number': async () => {
      const p = await open(browser);
      await load(p, book(A, 'a.xlsx'));
      const y = await p.evaluate(() => ['dl-bank', 'dl-bd', 'tr-send', 'cur-yes', 'cur-no', 'rs-open', 'batch', 'prev-bank'].map((i) => Math.round(document.getElementById(i).getBoundingClientRect().top)));
      check('files, buttons and marks are on the first screen', y.every((v) => v > 0 && v < 800), y);
      check('the four boxes are side by side', y[0] === y[1] && y[1] === y[2], y);
      check('one table at a time', await p.evaluate(() => [...document.querySelectorAll('.pane')].filter((x) => x.offsetParent).length) === 1);
      check('the rules open from the menu', !(await p.isVisible('#cap')) && (await p.click('#rulesBtn'), await p.isVisible('#cap')));
      await p.fill('#cap', '2000000'); await p.press('#cap', 'Tab'); await p.click('#rules-x');
      check('a rule still changes the split', await p.evaluate(() => state.bank.filter((r) => r.parts > 1).length) === 4);
      const one = await bank(p);
      check('first file of the day is B1', /^B1_IPN_.*_Batch_One\.xlsx$/.test(one.name), one.name);
      check('downloading it again keeps B1', /^B1_/.test((await bank(p)).name));
      await p.click('#cur-yes');
      check('marked: says so, and the file can not be downloaded again', /Marked transferred/.test(await p.textContent('#verdict')) && await p.isDisabled('#dl-bank'));
      await p.click('#new-batch'); if (await p.isVisible('#new-batch')) await p.click('#new-batch');
      check('New batch clears the screen', await p.evaluate(() => state.files.length === 0 && state.bank.length === 0));
      await load(p, book(B, 'b.xlsx'));
      check('the next upload is B2 by itself', await p.inputValue('#batch') === '2' && /^B2_/.test(await p.textContent('#fn-bank')));
      await p.fill('#batch', '7');
      check('a typed number is used at once, with no Enter', /^B7_.*_Batch_Seven/.test(await p.textContent('#fn-bank')), await p.textContent('#fn-bank'));
      await bank(p); await p.click('#new-batch'); if (await p.isVisible('#new-batch')) await p.click('#new-batch');
      check('and the count goes on from it', await p.inputValue('#batch') === '8');
      await p.fill('#tdate', '2027-01-05'); await p.dispatchEvent('#tdate', 'change');
      const gaps = await p.evaluate((src) => {
        const used = new Set([...src.matchAll(/\bt\(\s*"(\w+)"|errKey:"(\w+)"|"(m[A-Z]\w+)"/g)].map((m) => m[1] || m[2] || m[3]));
        document.querySelectorAll('[data-t],[data-ta],[data-tp]').forEach((n) => used.add(n.dataset.t || n.dataset.ta || n.dataset.tp));
        return ['en', 'ar'].flatMap((l) => [...used].filter((k) => k !== 'manual' && I18N[l][k] === undefined).map((k) => l + ':' + k));
      }, ['app', 'resend', 'deduct', 'amounts'].map((f) => fs.readFileSync(path.join(ROOT, 'ipn-splitter/js', f + '.js'), 'utf8')).join('\n'));
      check('every text exists in both languages', !gaps.length, gaps);
      check('a new date starts at 1', await p.inputValue('#batch') === '1');
      return p;
    },
    'Resend one transfer': async () => {
      const p = await open(browser);
      await load(p, book(A, 'a.xlsx')); await bank(p); await p.click('#cur-yes');
      await p.reload(); await p.waitForFunction(() => window.Tracker);
      await load(p, book(B, 'b.xlsx'));                                 // a new file is waiting on screen
      await pickIt(p, '4,121.46');
      check('found by its amount, alone', /SNG Hosting/.test(await p.textContent('#rs-sel')));
      await p.click('#rs-add');
      check('a reason is required', /Rejected or Returned/.test(await p.textContent('#rs-err')) && await p.evaluate(() => state.resend.length) === 0);
      await p.check('[name=rs-why][value=Rejected]'); await p.click('#rs-add');
      const f = await bank(p);
      check('the bank file holds that transfer only', JSON.stringify(f.rows) === JSON.stringify([['SNG Hosting', '5555555555555', 4121.46]]), f.rows);
      check('it is a batch of its own: B2', /^B2_/.test(f.name), f.name);
      check('the breakdown holds that MID only', JSON.stringify(await bd(p)) === JSON.stringify([['MID-3-3', 'SNG', 4121.46]]));
      check('the three totals agree', await p.evaluate(() => state.totals.join()) === '412146,412146,412146');
      check('no tracker row for a resend', await p.isDisabled('#tr-send') && /no tracker row/.test(await p.textContent('#tr-status')));
      await p.click('#cur-yes');
      let l = await ledger(p);
      check('the log keeps the reason', l.some((b) => b.resend === 'Rejected' && b.status === 'transferred' && b.files[0] === 'Resend Rejected · SNG Hosting'), l.map((b) => [b.resend, b.files]));
      check('the original batch is still transferred', l.some((b) => b.n === 5 && b.status === 'transferred'));
      await p.click('#new-batch');
      check('the waiting file is back', await p.evaluate(() => state.totals[0]) === 4510000);

      await pickIt(p, 'sng', 'Returned');
      check('picking it again says it was already resent', /already resent/.test(await p.textContent('#rs-warn')));
      await p.click('#rs-add');
      check('…and the checks repeat it', /already resent on/.test(await p.textContent('#checks')));
      check('a second return can still go out', !(await p.isDisabled('#dl-bank')));
      await p.click('#rs-stop'); l = await ledger(p);
      check('cancelled before download: nothing left in the log', l.filter((b) => b.resend).length === 1, l.map((b) => b.resend));

      await pickIt(p, 'MID-2-2', 'Rejected'); await p.click('#rs-add');
      const part = await p.evaluate(() => state.bank.map((r) => r.amountP));
      check('a part of a split transfer is resent as that part only', part.length === 1 && part[0] < 300000000 && part[0] > 247000000, part);
      await p.click('#rs-stop');
      await pickIt(p, '153300', 'Rejected'); await p.fill('#rs-acct', '4444555566668'); await p.click('#rs-add');
      const two = await bank(p);
      check('one transfer that paid two MIDs stays one, with the corrected account', JSON.stringify(two.rows) === JSON.stringify([['Cairo Books Co', '4444555566668', 153300]]), two.rows);
      check('…and its breakdown keeps both MIDs', JSON.stringify(await bd(p)) === JSON.stringify([['MID-4-4', 'Cairo Books', 152300], ['MID-5-5', 'Cairo Kids', 1000]]));
      return p;
    },
    'A transfer sent before this version': async () => {
      const old = { batches: [{ key: 'old', ids: A.map((r) => 'TX-' + r[0]), files: ['a.xlsx'], mids: [], totalP: 1, n: 5, status: 'transferred', session: 'x', seen: '2026-01-05T10:00:00Z', marked: '2026-01-05T10:00:00Z' }] };
      const p = await open(browser, { ls: { [LEDGER]: JSON.stringify(old) } });
      check('a paid row older than two weeks is off the list', !(await p.$('#prev-ledger tbody tr')));
      check('…but still in the ledger', (await ledger(p)).length === 1);
      await load(p, book(A, 'a.xlsx'));
      check('uploading it again is still stopped', await p.isDisabled('#dl-bank') && /second time/.test(await p.textContent('#checks')), await p.textContent('#checks'));
      check('…and the old row is back on the list', (await p.$$('#prev-ledger tbody tr')).length === 2);
      await pickIt(p, '98659.5', 'Returned'); await p.click('#rs-add');
      const f = await bank(p);
      check('one transfer from that file goes out alone', JSON.stringify(f.rows) === JSON.stringify([['Women Shoe LLC', '1234567890123', 98659.5]]), f.rows);
      check('the old file left the screen', await p.evaluate(() => state.files.length) === 0);
      await p.click('#rs-stop'); await load(p, book(A, 'a.xlsx'));
      check('the rest of the batch still can not be paid twice', await p.isDisabled('#dl-bank'));
      return p;
    },
    'A file never marked transferred': async () => {
      const p = await open(browser);
      await load(p, book(A, 'a.xlsx'));
      await pickIt(p, '4121.46', 'Rejected');
      check('it says the batch will be marked', /marks that batch transferred/.test(await p.textContent('#rs-warn')));
      await p.click('#rs-add');
      check('the batch is marked transferred', (await ledger(p)).some((b) => b.n === 5 && b.status === 'transferred'));
      check('only the picked one is in the file', JSON.stringify((await bank(p)).rows.map((r) => r[2])) === '[4121.46]');
      const p2 = await open(browser);
      await p2.setInputFiles('#picker', [book(A, 'a.xlsx'), book(B, 'b.xlsx')]); await until(() => p2.evaluate(() => state.files.length === 2));
      await pickIt(p2, '4121.46', 'Rejected'); await p2.click('#rs-add'); await p2.click('#rs-stop');
      const l = await ledger(p2);
      check('with a second, new file loaded: only the old file is marked', l.some((b) => b.n === 5 && b.status === 'transferred') && l.some((b) => b.n === 1 && b.status === 'pending') && l.length === 2, l.map((b) => [b.n, b.status, b.files]));
      check('…and the new one is ready to go', !(await p2.isDisabled('#dl-bank')) && await p2.evaluate(() => state.totals[0]) === 4510000);
      check('account numbers stay out of what the portal copies', !/5555555555555/.test(await p2.evaluate((k) => localStorage.getItem(k), LEDGER)) && /5555555555555/.test(await p2.evaluate((k) => localStorage.getItem(k), SAVED)));
      await p2.context().close();
      return p;
    },
    'Typed by hand, and a wallet': async () => {
      const p = await open(browser);
      await p.click('#m-open'); await p.selectOption('#m-kind', 'wallet');
      for (const [k, v] of [['m-name', 'Omar Ali'], ['m-account', '01012345678'], ['m-amount', '2500'], ['m-mid', 'MID-9-9']]) await p.fill('#' + k, v);
      await p.click('#m-add'); await bank(p); await p.click('#cur-yes');
      await pickIt(p, '2500', 'Rejected'); await p.click('#rs-add');
      check('a wallet transfer is resent to its wallet', await p.evaluate(() => state.bank.length === 1 && state.bank[0].wallet === '01012345678' && state.bank[0].swift === 'MDIGEGCX' && state.bank[0].account === ''));
      return p;
    },
    'Deduct from a MID': async () => {
      const p = await open(browser);
      const cut = async (sel, amt) => { await p.click(sel); await p.fill('#ded-amt', amt); await p.press('#ded-amt', 'Enter'); };
      const amounts = () => p.evaluate(() => ({ bank: state.bank.map((r) => r.amountP), bd: state.bd.map((r) => [r.mid, r.amountP]), t: state.totals }));
      check('nothing loaded: nothing to deduct from', await p.isDisabled('#ded-open'));
      await load(p, book(A, 'a.xlsx'));
      await p.click('#tab-bd'); await cut('#prev-bd tbody tr:nth-child(1) .ded', '8,659.50');
      let a = await amounts();
      check('deducted in the breakdown: the bank file follows', a.bank[0] === 9000000 && a.bd[0][1] === 9000000, a);
      await p.click('#tab-bank'); await cut('#prev-bank tbody tr:nth-child(5) .ded', '121.46');
      a = await amounts();
      check('deducted in the bank file: the breakdown follows', a.bd[2][1] === 400000 && a.bank[4] === 400000, a);
      await p.click('#prev-bank tbody tr:nth-child(2) .ded'); await p.fill('#ded-amt', '5000000'); await p.press('#ded-amt', 'Enter');
      a = await amounts();
      check('a split transfer is split again on what is left', a.bank.length === 4 && a.bank[1] === 242050235, a);
      await p.click('#prev-bank tbody tr:nth-child(4) .ded');
      check('a transfer that pays two MIDs asks which one', (await p.$$('#ded-mid option')).length === 3);
      await p.selectOption('#ded-mid', 'MID-5-5'); await p.fill('#ded-amt', '1000.01'); await p.press('#ded-amt', 'Enter');
      check('more than the MID has is refused', /1,000\.00/.test(await p.textContent('#ded-err')));
      await p.fill('#ded-amt', '400'); await p.press('#ded-amt', 'Enter');
      a = await amounts();
      const want = 9000000 + 242050235 + 400000 + 15230000 + 60000;
      check('the three totals agree after every deduction', a.t.every((x) => x === want), [a.t, want]);
      const f = await bank(p), d = await bd(p);
      check('both downloaded files carry the net amounts', JSON.stringify(f.rows.map((r) => r[2])) === '[90000,2420502.35,4000,152900]' && JSON.stringify(d.map((r) => r[2])) === '[90000,2420502.35,4000,152300,600]', [f.rows, d]);
      check('the breakdown file keeps its three columns', d.every((r) => r.length === 3));
      check('no fee or breakdown warning because of a deduction', !(await p.$('#checks .chk.warn')) && !(await p.$('#checks .chk.block')), await p.textContent('#checks'));
      await p.click('#rs-open'); await p.fill('#rs-q', 'sng'); await p.click('.rs-row'); await p.check('[name=rs-why][value=Rejected]');
      check('a resend of it sends the net amount', /4,000\.00/.test(await p.textContent('#rs-sel'))); await p.click('#rs-x');
      await p.click('#cur-yes');
      check('once transferred, deductions are closed', await p.isDisabled('#ded-open') && !(await p.$('.act.ded')));
      await p.click('#new-batch'); if (await p.isVisible('#new-batch')) await p.click('#new-batch');
      await load(p, book([['MID-1-1', 'Women Shoe', 77, 'Women Shoe LLC', '1234567890123']], 'c.xlsx'));
      check('a deduction does not follow the MID to the next batch', await p.evaluate(() => state.totals[0]) === 7700);
      return p;
    },
    'Type an amount': async () => {
      const p = await open(browser);
      const type = async (tab, n, v, key) => { await p.click('#tab-' + tab); await p.fill(`#prev-${tab} tbody tr:nth-child(${n}) .amt`, v); await p.press(`#prev-${tab} tbody tr:nth-child(${n}) .amt`, key || 'Enter'); };
      const now = () => p.evaluate(() => ({ bank: state.bank.map((r) => r.amountP), bd: state.bd.map((r) => r.amountP), t: state.totals }));
      const tied = (a) => a.t.every((x) => x === a.bank.reduce((s, x) => s + x, 0) && x === a.bd.reduce((s, x) => s + x, 0));
      await load(p, book(A, 'a.xlsx'));
      const first = await now(), log0 = await p.evaluate(() => logTSV());
      await type('bank', 5, '4,000.50'); let a = await now();
      check('typed in the bank file: the breakdown and totals follow', a.bank[4] === 400050 && a.bd[2] === 400050 && tied(a), a);
      await type('bd', 1, '90000'); a = await now();
      check('typed in the breakdown: the bank file follows', a.bank[0] === 9000000 && a.bd[0] === 9000000 && tied(a), a);
      await type('bank', 2, '2000000'); a = await now();
      check('one part of a split transfer: the other parts stay as they were', a.bank[1] === 200000000 && a.bank[2] === first.bank[2] && a.bank[3] === first.bank[3] && a.bank.length === first.bank.length && tied(a), a);
      await type('bank', 6, '152,900'); a = await now();
      check('a transfer for two MIDs: the larger one takes it', a.bd[3] === 15190000 && a.bd[4] === 100000 && tied(a), a);
      await type('bd', 5, '1,200'); a = await now();
      check('more than uploaded is allowed, with a note', a.bank[5] === 15310000 && /raised from 1,000\.00 to 1,200\.00/.test(await p.textContent('#checks .chk.warn')) && await p.isEnabled('#dl-bank'), a);
      check('the log keeps the uploaded amounts', await p.evaluate(() => logTSV()) === log0);
      for (const v of ['0', '', 'abc', '-5', '4,25', '1.000,50', '5.123']) { await type('bank', 1, v); if (JSON.stringify(await now()) !== JSON.stringify(a) || !(await p.$('#prev-bank .merr'))) check('refused: ' + v, false, await now()); }
      check('what is not an amount changes nothing and says so', JSON.stringify(await now()) === JSON.stringify(a));
      await type('bank', 1, '90000.01', 'Tab');
      check('Tab saves and goes to the next amount', (await now()).bank[0] === 9000001 && !(await p.$('#prev-bank .merr')) && await p.evaluate(() => document.activeElement.className === 'amt' && document.activeElement.dataset.i === '1'));
      await type('bank', 1, '7', 'Escape'); check('Escape leaves it as it was', (await now()).bank[0] === 9000001);
      await type('bank', 1, '٩٠٠٠٠'); check('Arabic digits are read', (await now()).bank[0] === 9000000);
      const cut = async (amt) => { await p.click('#prev-bank tbody tr:nth-child(1) .ded'); await p.fill('#ded-amt', amt); await p.press('#ded-amt', 'Enter'); };
      await cut('10,000'); check('a deduction comes off the typed amount', (await now()).bank[0] === 8000000);
      await type('bank', 1, '75000'); a = await now(); check('typing over a deducted amount is what goes out', a.bank[0] === 7500000 && a.bd[0] === 7500000 && tied(a), a);
      const f = await bank(p), d = await bd(p);
      check('both downloaded files carry the typed amounts', f.rows[0][2] === 75000 && f.rows[1][2] === 2000000 && f.rows[4][2] === 4000.5 && f.rows[5][2] === 153100 && d[0][2] === 75000 && d[2][2] === 4000.5, [f.rows, d]);
      await p.click('#prev-bank tbody tr:nth-child(2) .undo'); a = await now();
      check('undo puts a split transfer back', JSON.stringify(a.bank.slice(1, 4)) === JSON.stringify(first.bank.slice(1, 4)) && tied(a), a);
      await type('bank', 6, '900'); a = await now(); check('a cut bigger than one MID goes on to the other', a.bd.length === 4 && tied(a), a);
      await p.click('#prev-bank tbody tr:nth-child(6) .undo'); a = await now();
      check('…and undo brings both back', a.bd[3] === first.bd[3] && a.bd[4] === first.bd[4] && tied(a), a);
      await type('bank', 2, '3500000'); a = await now();
      check('a part above the bank limit is split again', a.bank.slice(1, -2).every((x) => x <= 300000000) && a.bd[1] === first.bd[1] + 350000000 - first.bank[1] && tied(a), a);
      await p.click('#cur-yes');
      check('once transferred, amounts are closed', !(await p.$('.amt')));
      await p.click('#new-batch'); if (await p.isVisible('#new-batch')) await p.click('#new-batch');
      await load(p, book([['MID-1-1', 'Women Shoe', 77, 'Women Shoe LLC', '1234567890123']], 'c.xlsx'));
      check('a typed amount does not follow the MID to the next batch', await p.evaluate(() => state.totals[0]) === 7700);
      await p.click('#new-batch'); if (await p.isVisible('#new-batch')) await p.click('#new-batch');
      await pickIt(p, 'sng', 'Rejected'); await p.click('#rs-add'); await type('bank', 1, '3000'); a = await now();
      check('a resend can be typed over too', a.bank.length === 1 && a.bank[0] === 300000 && tied(a), a);
      return p;
    },
    'Screens': async () => {
      let last;
      for (const [w, theme, ar] of [[390, 'light', true], [390, 'dark', false], [820, 'light', false], [1440, 'dark', true]]) {
        const p = await open(browser, { w, theme });
        if (ar) await p.evaluate(() => applyLang('ar'));
        await load(p, book(A, 'a.xlsx')); await pickIt(p, 'cairo', 'Rejected');
        const inDialog = await p.evaluate(() => { const d = document.getElementById('rs'); return d.scrollWidth - d.clientWidth; });
        await p.click('#rs-add');
        for (const tab of ['bank', 'bd', 'log', 'ledger']) await p.click('#tab-' + tab);
        const o = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        check(`${w}px ${theme}${ar ? ' Arabic' : ''}: no sideways scroll`, o <= 0 && inDialog <= 0, [o, inDialog]);
        if (last) await last.context().close(); last = p;
      }
      return last;
    }
  };
  await Promise.all(Object.keys(T).map(async (k) => {
    try { const p = await T[k](); const csp = await p.evaluate(() => window.__csp); check(k + ': no errors', !p.errs.length && !csp.length, p.errs.concat(csp)); }
    catch (e) { check(k + ': finished', false, e.stack); }
  }));
  await browser.close();
  console.log(`\n${passed} passed, ${failed.length} failed`);
  process.exit(failed.length ? 1 : 0);
})();
