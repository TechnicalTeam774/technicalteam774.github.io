/* =====================================================================
   tests/follow.js — the portal's Follow-up page (tools/follow.js)
   Run:  node tests/follow.js
   A stand-in page loads kit.js + tools/follow.js with made-up follow-ups
   in localStorage (no real bank, merchant or MID). Exit code 0 = passed.
   ===================================================================== */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css' };
let passed = 0; const failed = [];
const check = (name, ok, info) => { if (ok) { passed++; console.log('  ✓ ' + name); } else { failed.push(name); console.log('  ✗ ' + name + (info !== undefined ? '  → ' + JSON.stringify(info).slice(0, 600) : '')); } };

const PAGE = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/kit.css"><link rel="stylesheet" href="/tools/portal.css"><script src="/kit.js"></script></head>' +
  '<body><nav id="nav"><a class="p-item" href="#follow"><span>Follow-up</span></a></nav><div id="fuAlert"></div><div id="fuBody"></div><script src="/tools/follow.js"></script></body></html>';

const Hh = 3600000;
/* every kind of follow-up the tools save, at known ages */
const seed = (now) => ({
  'nbe.cases': {
    a: { ch: 'online', sd: '2030-11-01', mid: '111', name: 'TEST SHOP', type: 'unpaid', diff: 12345, state: 'open', found: now - 30 * Hh },      // not sent, late (>24h)
    b: { ch: 'online', sd: '2030-11-02', mid: '112', type: 'diff', diff: -500, state: 'sent', found: now - 90 * Hh, sentAt: now - 10 * Hh },  // sent, fine
    c: { ch: 'pos', sd: '2030-11-02', mid: '113', type: 'bank', ms: 1000, state: 'resolved', found: now - 99 * Hh },                          // closed: hidden
    d: { ch: 'pos', sd: '2030-11-03', mid: '114', type: 'unpaid', diff: 700, state: 'void', found: now - 99 * Hh }                            // cleared: hidden
  },
  'nbe.nostmt': {
    'pos|2030-11-04': { ch: 'pos', sd: '2030-11-04', state: 'missing', at: now - 80 * Hh, sentAt: now - 76 * Hh },  // sent, late (>72h)
    'online|2030-11-05': { ch: 'online', sd: '2030-11-05', state: 'arrived', at: now - 80 * Hh }                    // arrived: hidden
  },
  'rd.cases': {
    r1: { id: 'r1', acct: '120', date: '2030-11-01', amount: 250.5, status: 'open', opened: '2030-11-01' },
    r2: { id: 'r2', acct: '73', date: '2030-11-02', amount: 99, status: 'resolved', opened: '2030-11-02' },
    r3: { id: 'r3', acct: '074', date: '2030-11-02', amount: 5, status: 'open', opened: '2030-11-02' }                // PSP commission: not a bank follow-up
  },
  'wallet-recon-log-v1': [
    { id: 'w1', provider: 'etisalat', tranDate: '2030-11-06', status: 'reported', missingCount: 3, residual: 40, createdAt: '2030-11-06', reportedOn: '2030-11-07' },
    { id: 'w2', provider: 'orange', tranDate: '2030-11-06', status: 'resolved', createdAt: '2030-11-06' }
  ]
});

(async () => {
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'en-US', timezoneId: 'Africa/Cairo' });
    await ctx.route('**/*', (r) => {
      const u = new URL(r.request().url());
      if (u.origin !== 'https://portal.test') return r.fulfill({ status: 200, body: '' });
      if (u.pathname === '/__fu.html') return r.fulfill({ status: 200, headers: { 'content-type': 'text/html' }, body: PAGE });
      const f = path.join(ROOT, decodeURIComponent(u.pathname));
      if (!f.startsWith(ROOT) || !fs.existsSync(f)) return r.fulfill({ status: 404, body: 'nf' });
      return r.fulfill({ status: 200, headers: { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }, body: fs.readFileSync(f) });
    });
    const NOW = Date.parse('2030-11-10T12:00:00+02:00');
    await ctx.addInitScript(([data, now]) => {
      const real = Date.now; const off = now - real(); Date.now = () => real() + off;   // the page's clock: 10 Nov 2030, 12:00 Cairo
      if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1');
      localStorage.setItem('kfo.session', JSON.stringify({ v: 2, email: 'owner@example.com', role: 'Owner', at: now, exp: now + 3600000, tools: ['nbe-online', 'recondesk', 'wallet-reconciliation'] }));
      localStorage.setItem('kfo.ui', JSON.stringify({ theme: 'light', lang: 'en' }));
      Object.keys(data).forEach((k) => localStorage.setItem(k, JSON.stringify(data[k])));
    }, [seed(NOW), NOW]);
    const page = await ctx.newPage(); const errs = [];
    page.on('pageerror', (e) => errs.push(e.message)); page.on('dialog', (d) => { errs.push('dialog: ' + d.message()); d.dismiss(); });
    await page.goto('https://portal.test/__fu.html#follow');
    await page.waitForFunction(() => window.KFollow);

    /* ---------------- what is open, and what is late ---------------- */
    const it = await page.evaluate(() => KFollow.items().map((x) => ({ bank: x.bank, sent: x.sent, late: x.late, amount: x.amount, h: Math.round(x.wait / 3600000) })));
    check('only open items: resolved, cleared, arrived and PSP left out', it.length === 5, it);
    const by = (b) => it.filter((x) => x.bank === b);
    check('NBE Online: one not sent (late), one sent (in time)', by('nbe-online').length === 2 && by('nbe-online').some((x) => !x.sent && x.late && x.h === 30) && by('nbe-online').some((x) => x.sent && !x.late && x.h === 10), by('nbe-online'));
    check('NBE POS: missing VST3 sent 76h ago is late (limit 72h)', by('nbe-pos').length === 1 && by('nbe-pos')[0].sent && by('nbe-pos')[0].late && by('nbe-pos')[0].h === 76, by('nbe-pos'));
    check('Banque Misr 120: open case since 1 Nov, late', by('bm-pos').length === 1 && !by('bm-pos')[0].sent && by('bm-pos')[0].late && by('bm-pos')[0].amount === 250.5, by('bm-pos'));
    check('Banque Misr 73: nothing open', by('bm-online').length === 0);
    check('Etisalat: reported on 7 Nov counts as sent, late', by('etisalat').length === 1 && by('etisalat')[0].sent && by('etisalat')[0].late && by('etisalat')[0].h === 84, by('etisalat'));
    check('NBE amounts come from cents', by('nbe-online').find((x) => !x.sent).amount === 123.45);
    check('the oldest wait is first', it[0].bank === 'bm-pos' && it.every((x, i) => !i || it[i - 1].h >= x.h), it.map((x) => x.h));

    /* ---------------- the page ---------------- */
    await page.evaluate(() => KFollow.render());
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + '-wide.png', fullPage: true });
    const body = await page.innerText('#fuBody');
    check('stats: 2 not sent · 3 sent · 4 late', /Not sent yet\s*2/.test(body) && /Sent, waiting\s*3/.test(body) && /Late\s*4/.test(body), body.slice(0, 300));
    check('the alert line on the page', /4 follow-ups are past the limit/.test(body));
    check('one card per bank and channel', (await page.$$('#fuBody [data-bank]')).length === 6);
    check('a late row is marked', (await page.$$('#fuBody .fu-row.fu-late')).length === 4);
    check('Orange shows nothing open', /Nothing open/.test(await page.innerText('#fuBody [data-bank="orange"]')));
    check('the card links to its tool', await page.getAttribute('#fuBody [data-bank="bm-pos"] a', 'href') === '#recondesk');
    check('the menu shows 4 late', (await page.textContent('#nav .p-tag')) === '4');
    await page.evaluate(() => KFollow.overview());
    check('the overview line says 4 are late', /4 bank follow-ups are late/.test(await page.innerText('#fuAlert')));

    await page.selectOption('#fuShow', 'late');
    check('filter: late only', (await page.$$('#fuBody .fu-row')).length === 4);
    await page.selectOption('#fuShow', 'notsent');
    check('filter: not sent', (await page.$$('#fuBody .fu-row')).length === 2);
    await page.selectOption('#fuShow', 'all');

    /* ---------------- the limits ---------------- */
    await page.fill('#fuNa', '100'); await page.dispatchEvent('#fuNa', 'change');
    check('a longer "no answer" limit: 2 late', await page.evaluate(() => KFollow.lateCount()) === 2);
    check('the limit is kept', await page.evaluate(() => JSON.parse(localStorage.getItem('fu.limits')).noAnswer) === 100);
    check('the menu follows the limit', (await page.textContent('#nav .p-tag')) === '2');
    await page.fill('#fuNs', '0'); await page.dispatchEvent('#fuNs', 'change');
    check('a zero limit is refused', await page.evaluate(() => JSON.parse(localStorage.getItem('fu.limits')).notSent === 24 && KFollow.items().length === 5));
    await page.evaluate(() => localStorage.removeItem('fu.limits'));

    /* ---------------- a tool saves in another window ---------------- */
    const p2 = await ctx.newPage(); await p2.goto('https://portal.test/__fu.html');
    await p2.evaluate(() => { const c = JSON.parse(localStorage.getItem('nbe.cases')); c.a.state = 'resolved'; localStorage.setItem('nbe.cases', JSON.stringify(c)); });
    await page.waitForFunction(() => document.querySelector('#nav .p-tag') && document.querySelector('#nav .p-tag').textContent === '3', null, { timeout: 5000 }).catch(() => {});
    check('resolved in the tool → the page and menu update by themselves', (await page.textContent('#nav .p-tag')) === '3' && !/MID 111/.test(await page.innerText('#fuBody')));
    await p2.close();

    /* ---------------- device alerts ---------------- */
    await ctx.grantPermissions(['notifications'], { origin: 'https://portal.test' });
    await page.evaluate(() => { window.__sent = []; window.Notification = function (t, o) { window.__sent.push(o.body); }; window.Notification.permission = 'granted'; window.Notification.requestPermission = () => Promise.resolve('granted'); });
    await page.click('#fuBell');
    await page.waitForFunction(() => window.__sent.length === 1);
    check('turning alerts on sends one at once', /3 bank follow-ups are late/.test(await page.evaluate(() => window.__sent[0])));
    await page.evaluate(() => KFollow.tick());
    check('no repeat the same day for the same count', await page.evaluate(() => window.__sent.length) === 1);
    await page.evaluate(() => { const c = JSON.parse(localStorage.getItem('nbe.cases')); c.b.sentAt = Date.now() - 80 * 3600000; localStorage.setItem('nbe.cases', JSON.stringify(c)); KFollow.tick(); });
    check('one more turns late → alert again', await page.evaluate(() => window.__sent.length) === 2);

    /* ---------------- who sees what ---------------- */
    await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('kfo.session')); s.tools = ['wallet-reconciliation']; localStorage.setItem('kfo.session', JSON.stringify(s)); KFollow.render(); });
    const banks = await page.$$eval('#fuBody [data-bank]', (e) => e.map((x) => x.getAttribute('data-bank')));
    check('only the banks of their own tools', JSON.stringify(banks) === JSON.stringify(['orange', 'etisalat']), banks);
    await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('kfo.session')); s.tools = ['nbe-online', 'recondesk', 'wallet-reconciliation']; localStorage.setItem('kfo.session', JSON.stringify(s)); });

    /* ---------------- Arabic, dark, Android width ---------------- */
    const ph = await browser.newContext({ viewport: { width: 360, height: 800 }, isMobile: true, colorScheme: 'dark', timezoneId: 'Africa/Cairo' });
    await ph.route('**/*', (r) => {
      const u = new URL(r.request().url());
      if (u.pathname === '/__fu.html') return r.fulfill({ status: 200, headers: { 'content-type': 'text/html' }, body: PAGE });
      const f = path.join(ROOT, decodeURIComponent(u.pathname));
      if (u.origin !== 'https://portal.test' || !fs.existsSync(f)) return r.fulfill({ status: 404, body: '' });
      return r.fulfill({ status: 200, headers: { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }, body: fs.readFileSync(f) });
    });
    await ph.addInitScript(([data, now]) => {
      const real = Date.now; const off = now - real(); Date.now = () => real() + off;
      localStorage.setItem('kfo.session', JSON.stringify({ v: 2, email: 'owner@example.com', role: 'Owner', at: now, exp: now + 3600000, tools: ['nbe-online', 'recondesk', 'wallet-reconciliation'] }));
      localStorage.setItem('kfo.ui', JSON.stringify({ theme: 'dark', lang: 'ar' }));
      Object.keys(data).forEach((k) => localStorage.setItem(k, JSON.stringify(data[k])));
    }, [seed(NOW), NOW]);
    const m = await ph.newPage(); const e3 = []; m.on('pageerror', (e) => e3.push(e.message));
    await m.goto('https://portal.test/__fu.html');
    await m.waitForFunction(() => window.KFollow); await m.evaluate(() => KFollow.render());
    const ar = await m.innerText('#fuBody');
    check('Arabic: the page reads in Arabic', /لسه ما اتبعتش/.test(ar) && /متأخر/.test(ar), ar.slice(0, 200));
    const over = await m.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check('Android width: no sideways overflow', over <= 1, over);
    if (process.env.SHOT) { await m.screenshot({ path: process.env.SHOT + '-phone.png', fullPage: true }); }
    check('no page errors or alerts', errs.length === 0 && e3.length === 0, errs.concat(e3));
  } finally { await browser.close(); }
  console.log('\n' + passed + ' passed, ' + failed.length + ' failed');
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
