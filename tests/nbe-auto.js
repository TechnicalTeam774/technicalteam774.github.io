/* =====================================================================
   tests/nbe-auto.js — NBE Recon closes what is settled by itself
   (nbe-online/js/auto-nbe.js) and ticks reconciled days (js/days-nbe.js).
   Run:  node tests/nbe-auto.js
   The page is opened on its own; Gmail is faked, nothing else is reached.
   Every row is made up here: no real merchant, card or approval.
   Exit code 0 = every check passed.
   ===================================================================== */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json' };
let passed = 0; const failed = [];
const check = (name, ok, info) => { if (ok) { passed++; console.log('  ✓ ' + name); } else { failed.push(name); console.log('  ✗ ' + name + (info !== undefined ? '  → ' + JSON.stringify(info).slice(0, 900) : '')); } };
const until = async (fn, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await fn()) return true; } catch (e) {} await new Promise((r) => setTimeout(r, 100)); } return false; };

const HEAD = ['ID', 'Transaction Settlement Type', 'Merchant Name', 'Merchant Address 1', 'Merchant Address 2', 'Statement Date', 'Merchant Number', 'Currency', 'Card Holder No', 'Transaction Date', 'Transaction Batch No', 'Transaction Amount', 'Transaction Commission', 'Transaction Net Value', 'Merchant ID', 'Store Name', 'Kashier Transaction ID', 'Transaction Type', 'Bank', 'Status', 'Upload Date'];
const row = (id, sd, mid, card, appr, net, ok = true) => [id, 'pf', 'SHOP ' + mid.slice(-3), '', '', sd + ' 12 2030', 'MER' + mid, 'EGP', '400000******' + card, (sd - 1) + ' 12 2030', appr, net + 1, 1, net, ok ? 'MID-' + id : '', '', ok ? 'TX-' + id : '', 'pos', 'nbe', ok ? 'MATCHED' : 'NOT_MATCHED', ''];
const csv = (rows) => Buffer.from(rows.map((r) => r.join(',')).join('\n') + '\n');
const BH = 'Transaction Date,Value Date,Transaction Reference No.,Description,Currency,Amount,Debit/Credit\n';
let bn = 0;
const bl = (vd, mid, amt) => '2030-12-' + vd + ',2030-12-' + vd + ',R' + (++bn) + ',Credit Batch EOD File-SHOP ' + mid.slice(-3) + ' ' + mid + ',EGP,' + amt.toFixed(2) + ',Cr\n';
const bank = (...l) => Buffer.from(BH + l.join(''));
const f = (name, buffer) => ({ name, mimeType: 'text/csv', buffer });
const A = '001555000101', B = '001555000102', C = '001555000103', O = '001116000201';

(async () => {
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'en-US', timezoneId: 'Africa/Cairo' });
    let MAILS = [];
    const json = (b, status = 200) => ({ status, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' }, body: JSON.stringify(b) });
    const asked = [];
    await ctx.route('**/*', (r) => {
      const u = new URL(r.request().url());
      if (u.host === 'www.googleapis.com' && u.pathname.startsWith('/gmail/')) {
        if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } });
        asked.push(r.request().method() + ' ' + u.pathname + u.search);
        const m = /messages(?:\/([^/]+))?(?:\/attachments\/(.+))?$/.exec(u.pathname);
        if (!m[1]) return r.fulfill(json({ messages: MAILS.map((x) => ({ id: x.id })) }));
        const x = MAILS.find((y) => y.id === m[1]);
        if (m[2]) return r.fulfill(json({ data: Buffer.from(x.sheet).toString('base64url') }));
        return r.fulfill(json({ id: x.id, internalDate: String(x.at), payload: { headers: [{ name: 'Subject', value: x.subject }], parts: [{ mimeType: 'text/plain', filename: '', body: { data: Buffer.from('Dear team').toString('base64url') } }, { filename: 'sheet.csv', mimeType: 'text/csv', body: { attachmentId: 'a1' } }] } }));
      }
      if (u.origin !== 'https://portal.test') return r.fulfill({ status: 200, body: '' });
      let p = path.join(ROOT, decodeURIComponent(u.pathname)); if (u.pathname.endsWith('/')) p = path.join(p, 'index.html');
      if (!p.startsWith(ROOT) || !fs.existsSync(p)) return r.fulfill({ status: 404, body: 'nf' });
      return r.fulfill({ status: 200, headers: { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' }, body: fs.readFileSync(p) });
    });
    await ctx.addInitScript(() => {
      if (sessionStorage.getItem('__seeded')) return; sessionStorage.setItem('__seeded', '1');
      localStorage.setItem('kfo.session', JSON.stringify({ v: 2, email: 'editor@example.com', name: 'Ed', role: 'Editor', via: 'google', at: Date.parse('2030-12-20T09:00:00Z'), exp: Date.parse('2030-12-20T18:00:00Z'), tools: ['nbe-online'] }));
      localStorage.setItem('kfo.ui', JSON.stringify({ theme: 'light', lang: 'en' }));
    });
    const page = await ctx.newPage(); const errs = []; page.on('pageerror', (e) => errs.push(e.message));
    await page.clock.setFixedTime(new Date('2030-12-20T10:00:00Z'));
    await page.goto('https://portal.test/nbe-online/');
    if (!(await until(() => page.evaluate(() => !!(window.NBE && window.NBAUTO && window.NBDAYS))))) throw new Error('the page did not start: ' + errs.join(' · '));
    await page.evaluate(() => { NMS.sync = async () => 0; NBE.setCh('pos'); NBE.setTab('rec'); });
    const get = (k) => page.evaluate((x) => JSON.parse(localStorage.getItem(x) || '{}'), k);
    const step2 = async (rm, bk) => {
      await page.evaluate(() => { NBE.state.f.pos.rm = []; NBE.state.f.pos.bk = []; NBE.state.memo = null; NBE.setTab('rec'); });
      await page.setInputFiles('#fRm', rm.map((b, i) => f('rec' + i + '.csv', b))); await until(() => page.evaluate((n) => NBE.state.f.pos.rm.length === n, rm.length));
      await page.setInputFiles('#fBk', f('bank.csv', bk)); await until(() => page.evaluate(() => !!NBE.state.last));
    };

    console.log('Not matched, then matched under a new Kashier row');
    await step2([csv([HEAD, row('1', 11, A, '0001', '111111', 100), row('2', 11, A, '0002', '093812', 50, false), row('3', 11, A, '0003', '333333', 60, false), row('4', 11, A, '0004', '444444', 70, false)])], bank(bl(10, A, 280)));
    let nm = await get('nbe.nm');
    check('three not-matched rows are open', Object.values(nm).filter((x) => x.state === 'open').length === 3, nm);
    await page.evaluate(() => { const r = JSON.parse(localStorage.getItem('nbe.nm')); r['pos|2'].appr = '9.38E+04'; localStorage.setItem('nbe.nm', JSON.stringify(r)); });
    await step2([csv([HEAD, row('1', 11, A, '0001', '111111', 100), row('92', 11, A, '0002', '093812', 50), row('3', 11, A, '0003', '333333', 60), row('94', 11, A, '0004', '999999', 70)])], bank(bl(10, A, 280)));
    nm = await get('nbe.nm');
    check('the same Kashier row, now matched, closes', nm['pos|3'].state === 'matched' && nm['pos|3'].ktx === 'TX-3', nm['pos|3']);
    check('the same line under a new Kashier row closes, even when Excel had cut its approval to 9.38E+04', nm['pos|2'].state === 'matched' && nm['pos|2'].ktx === 'TX-92', nm['pos|2']);
    check('a line with another approval code stays open', nm['pos|4'].state === 'open', nm['pos|4']);
    check('two candidates for a cut approval: left for a person', await page.evaluate(() => { const l = { ch: 'pos', state: 'open', sd: '2030-12-01', mid: '1555', card: '4***1', td: '2030-11-30', amt: 1, net: 1, appr: '9.38E+04' }; const t = (a) => Object.assign({}, l, { appr: a, ktx: 'T' + a }); return NBAUTO.sameLine('pos', [t('93811'), t('93812')], { k: l }).length === 0 && NBAUTO.sameLine('pos', [t('93811')], { k: l }).length === 1; }));

    console.log('Paid on another day');
    await step2([csv([HEAD, row('10', 12, A, '0010', '1010', 100), row('11', 12, B, '0011', '1011', 40)])], bank(bl(11, A, 100)));
    let cs = await get('nbe.cases');
    check('a MID the bank did not pay is a follow-up', cs['pos|2030-12-12|1555000102'] && cs['pos|2030-12-12|1555000102'].state === 'open', cs);
    await page.evaluate(() => NBE.markSent(['pos|2030-12-12|1555000102']));
    await step2([csv([HEAD, row('20', 14, A, '0020', '1020', 100), row('21', 14, C, '0021', '1021', 25)])], bank(bl(13, A, 100), bl(13, B, 40)));
    cs = await get('nbe.cases');
    const p1 = cs['pos|2030-12-12|1555000102'], p2 = cs['pos|2030-12-14|1555000102'];
    check('paid two days later, same amount: both days close, and say why', p1.state === 'resolved' && /value date 13 Dec 2030/.test(p1.how) && p2.state === 'resolved' && /12 Dec 2030/.test(p2.how), [p1, p2]);
    check('another MID still unpaid stays open', cs['pos|2030-12-14|1555000103'].state === 'open');
    await step2([csv([HEAD, row('20', 14, A, '0020', '1020', 100), row('21', 14, C, '0021', '1021', 25)])], bank(bl(13, A, 100), bl(13, B, 40)));
    cs = await get('nbe.cases');
    check('running the same day again keeps them closed', cs['pos|2030-12-12|1555000102'].state === 'resolved' && cs['pos|2030-12-14|1555000102'].state === 'resolved', cs);
    await step2([csv([HEAD, row('20', 14, A, '0020', '1020', 100), row('22', 14, B, '0022', '1022', 40)])], bank(bl(13, A, 100), bl(13, B, 40)));
    cs = await get('nbe.cases');
    check('when that payment turns out to belong to its own day, the first one opens again as sent', cs['pos|2030-12-12|1555000102'].state === 'sent' && !cs['pos|2030-12-12|1555000102'].pair, cs['pos|2030-12-12|1555000102']);
    check('one payment settles one day only, the nearest', await page.evaluate(() => { const i = (sd, d) => ({ key: sd, mid: 'M', sd, d }); const p = NBAUTO.pairs([i('2030-12-01', 5), i('2030-12-09', 5), i('2030-12-10', -5)]); return p.length === 1 && p[0][0].sd === '2030-12-09'; }));
    check('different amounts never pair', await page.evaluate(() => NBAUTO.pairs([{ key: 1, mid: 'M', sd: '2030-12-01', d: 5 }, { key: 2, mid: 'M', sd: '2030-12-02', d: -4 }]).length === 0));

    console.log('Emails sent from Gmail');
    const dd = (s) => page.evaluate((x) => NBAUTO.daysIn(x).join(), s);
    check('days in a subject: one, a list, two months, short year', await dd('x - 16 Dec 2026') === '2026-12-16' && await dd('x - 17,18,19 Dec 2026') === '2026-12-17,2026-12-18,2026-12-19' && await dd('30 Nov 2026, 01 Dec 2026') === '2026-11-30,2026-12-01' && await dd('18 & 19 Dec-26') === '2026-12-18,2026-12-19');
    const t0 = new Date('2030-12-20T10:00:00Z').getTime();
    await page.evaluate((t0) => {
      const c = (mid, type, sd) => ({ ch: 'pos', sd, vd: sd, mid, raw: '00' + mid, type, ms: 100, bank: null, found: t0 - 3600000, state: 'open' });
      localStorage.setItem('nbe.cases', JSON.stringify({ a: c('1555000301', 'unpaid', '2030-12-18'), b: c('1555000302', 'unpaid', '2030-12-18'), c: c('1555000301', 'unpaid', '2030-12-19'), d: Object.assign(c('1555000303', 'unpaid', '2030-12-18'), { found: t0 }) }));
      sessionStorage.setItem('kfo.portal.tok', JSON.stringify({ token: 't', exp: t0 + 3600000, scope: 'https://www.googleapis.com/auth/gmail.compose' }));
      NBE.setTab('follow');
    }, t0);
    await new Promise((r) => setTimeout(r, 500));
    check('nothing is read from Gmail before it is allowed', asked.length === 0, asked);
    MAILS = [{ id: 'm1', at: t0 - 1800000, subject: 'Urgent: Unreceived Funds - Request for Settlement 18 Dec 2030', sheet: 'Merchant,MID\nX,MER001555000301\nY,MER001555000303\n' }, { id: 'm2', at: t0 - 1000, subject: 'Lunch 18 Dec 2030', sheet: '1555000302' }];
    await page.evaluate((t0) => { sessionStorage.setItem('kfo.portal.tok', JSON.stringify({ token: 't', exp: t0 + 3600000, scope: 'https://www.googleapis.com/auth/gmail.readonly' })); NBE.setTab('hist'); NBE.setTab('follow'); }, t0);
    check('once allowed it looks by itself, and the emailed MID becomes sent with the email’s time', await until(async () => { const x = (await get('nbe.cases')).a; return x.state === 'sent' && x.sentAt === t0 - 1800000; }), await get('nbe.cases'));
    cs = await get('nbe.cases');
    check('a MID not in the sheet, another day, and a case found after the email stay not sent', cs.b.state === 'open' && cs.c.state === 'open' && cs.d.state === 'open', cs);
    check('Gmail is only read, never written', asked.every((x) => /^GET /.test(x)), asked);

    console.log('Month files');
    await page.evaluate((t0) => {
      const n = (id, card, appr, net) => ({ ch: 'pos', id, sd: '2030-12-05', mid: '1555000101', raw: 'MER001555000101', name: 'S', card: '400000******' + card, td: '2030-12-04', appr, amt: (net + 1) * 100, net: net * 100, found: 1, state: 'open', by: 'x' });
      localStorage.setItem('nbe.nm', JSON.stringify({ 'pos|501': n('501', '0501', '5501', 10), 'pos|502': n('502', '0502', '5502', 20), 'pos|503': n('503', '0503', '5503', 30), 'pos|504': n('504', '0504', '5504', 40) }));
      const c = (sd, mid, ms, bank, type) => ({ ch: 'pos', sd, vd: sd, mid, raw: '00' + mid, type, ms, bank, found: 1, state: 'sent', sentAt: 2 });
      localStorage.setItem('nbe.cases', JSON.stringify({
        'pos|2030-12-05|1555000102': c('2030-12-05', '1555000102', 5000, null, 'unpaid'),         // matches in the month files
        'pos|2030-12-06|1555000103': c('2030-12-06', '1555000103', 7000, null, 'unpaid'),         // paid with value date 6 Dec
        'pos|2030-11-20|1555000102': c('2030-11-20', '1555000102', 8800, null, 'unpaid') }));      // not in the files
      localStorage.setItem('nbe.runs', '{}'); NBE.setTab('follow');
    }, t0);
    const m1 = csv([HEAD, row('501', 5, A, '0501', '5501', 10), row('902', 5, A, '0502', '5502', 20), row('503', 5, A, '0503', '5503', 30, false), row('601', 5, B, '0601', '5601', 50)]);
    const m2 = csv([HEAD, row('501', 5, A, '0501', '5501', 10), row('602', 6, A, '0602', '5602', 15), row('603', 6, C, '0603', '5603', 70), row('604', 7, A, '0604', '5604', 16), row('605', 8, A, '0605', '5605', 17), row('606', 8, B, '0606', '5606', 9)]);
    const on = csv([HEAD, row('701', 5, O, '0701', '5701', 33)]);
    const b1 = bank(bl('04', A, 60), bl('04', B, 50), bl('04', O, 33), bl('05', A, 15), bl('06', A, 16), bl('06', C, 70), bl('07', A, 17));
    await page.setInputFiles('#auFiles', [f('m1.csv', m1), f('m2.csv', m2), f('on.csv', on), f('bank.csv', b1), f('junk.csv', Buffer.from('a,b\n1,2\n'))]);
    check('the card shows a result per channel', await until(async () => (await page.$$('[data-mores]')).length === 2), await page.textContent('#auCard'));
    nm = await get('nbe.nm'); cs = await get('nbe.cases');
    const txt = await page.textContent('#auCard'), runs = await get('nbe.runs');
    check('matched ones close (same row, and same line under a new row)', nm['pos|501'].state === 'matched' && nm['pos|502'].state === 'matched', nm);
    check('still not matched, or not in the files: they stay', nm['pos|503'].state === 'open' && nm['pos|504'].state === 'open', nm);
    check('a follow-up that matches now closes', cs['pos|2030-12-05|1555000102'].state === 'resolved', cs);
    check('one paid on another value date closes', cs['pos|2030-12-06|1555000103'].state === 'resolved' && /06 Dec 2030/.test(cs['pos|2030-12-06|1555000103'].how), cs);
    check('one from outside the files stays as sent', cs['pos|2030-11-20|1555000102'].state === 'sent');
    check('no new bank follow-up is opened; the days with differences are listed', Object.keys(cs).length === 3 && /step 2: 08 Dec 2030 \(1 MID\)\./.test(txt), [Object.keys(cs), txt]);
    check('a row that is in two files counts once: 5 Dec ties to the bank (110.00)', runs['pos|2030-12-05'] && runs['pos|2030-12-05'].ms === 11000 && runs['pos|2030-12-05'].bank === 11000, runs);
    check('settled days are ticked, POS and Online (6 and 7 Dec settle each other); a day with a difference left is not', !!runs['online|2030-12-05'] && !!runs['pos|2030-12-06'] && !!runs['pos|2030-12-07'] && !runs['pos|2030-12-08'], Object.keys(runs));
    check('a file that is neither is named', /junk\.csv/.test(txt), txt);

    console.log('A check mark per day');
    const cell = (k) => page.getAttribute('[data-day="' + k + '"]', 'class');
    check('5 Dec is ticked for POS and Online', /done/.test(await cell('pos|2030-12-05')) && /done/.test(await cell('online|2030-12-05')));
    check('a past day with no reconciliation shows as missing, today as today, tomorrow is disabled', /miss/.test(await cell('pos|2030-12-10')) && /today/.test(await cell('pos|2030-12-20')) && await page.isDisabled('[data-day="pos|2030-12-21"]'));
    check('today says not yet for both', /Today 20 Dec 2030\s*POS not yet · Online not yet/.test(await page.textContent('#nbDays')), await page.textContent('#nbDays'));
    await page.click('[data-day="pos|2030-12-20"]');
    check('pressing a day ticks it by hand', /done/.test(await cell('pos|2030-12-20')) && /POS ✓ done · Online not yet/.test(await page.textContent('#nbDays')));
    check('…and it counts as reconciled when that day is loaded', await page.evaluate(() => /ticked by hand/.test(NBDONE.html('pos', ['2030-12-20']))));
    await page.click('[data-day="pos|2030-12-20"]');
    check('pressing again takes the tick off', !/done/.test(await cell('pos|2030-12-20')));
    await page.click('[data-day="pos|2030-12-05"]');
    check('pressing a reconciled day opens it in History', await page.evaluate(() => NBE.state.tab === 'hist' && !!document.querySelector('tr.nb-x.open')));

    const shots = process.env.SHOTS;
    if (shots) { await page.evaluate(() => { const r = JSON.parse(localStorage.getItem('nbe.runs')); for (let i = 6; i < 20; i++) if (i % 5) ['pos', 'online'].forEach((c) => { if (i !== 13 || c === 'pos') r[c + '|2030-12-' + String(i).padStart(2, '0')] = { ch: c, sd: '2030-12-' + String(i).padStart(2, '0'), ok: 9, mids: 9 }; }); localStorage.setItem('nbe.runs', JSON.stringify(r)); NBE.setTab('follow'); }); await page.screenshot({ path: shots + '/wide.png' }); await page.setViewportSize({ width: 390, height: 844 }); await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark')); await page.screenshot({ path: shots + '/phone.png' }); }
    await page.setViewportSize({ width: 390, height: 844 });
    check('no sideways scroll on a phone', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), await page.evaluate(() => document.documentElement.scrollWidth));
    check('no page errors', errs.length === 0, errs);
  } finally { await browser.close(); }
  console.log('\n' + passed + ' passed, ' + failed.length + ' failed');
  if (failed.length) { failed.forEach((x) => console.log('  ✗ ' + x)); process.exit(1); }
})().catch((e) => { console.error(e); process.exit(1); });
