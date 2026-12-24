/* =====================================================================
   tests/flags-dates.js — Flags Check reads the day that is in the file
   Run:  node tests/flags-dates.js
   An Excel date cell, a month-name date and a slash date for 17 Dec must
   all be 17 Dec, in Cairo (summer and winter) and in UTC.
   ===================================================================== */
'use strict';
const fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const ROOT = path.resolve(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css' };
let passed = 0, failed = 0;
const check = (name, ok, info) => { if (ok) { passed++; console.log('  ✓ ' + name); } else { failed++; console.log('  ✗ ' + name + '  → ' + JSON.stringify(info)); } };
(async () => {
  const b = await chromium.launch();
  for (const timezoneId of ['Africa/Cairo', 'UTC']) {
    const ctx = await b.newContext({ timezoneId });
    await ctx.route('**/*', (r) => {
      const u = new URL(r.request().url()); if (u.host !== 'portal.test') return r.abort();
      let f = path.join(ROOT, decodeURIComponent(u.pathname)); if (f.endsWith('/')) f += 'index.html';
      if (!fs.existsSync(f)) return r.fulfill({ status: 404, body: '' });
      r.fulfill({ status: 200, headers: { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }, body: fs.readFileSync(f) });
    });
    await ctx.addInitScript(() => localStorage.setItem('kfo.session', JSON.stringify({ v: 2, email: 'editor@example.com', name: 'Ed', role: 'Editor', via: 'google', at: Date.now(), exp: Date.now() + 3600000, tools: ['rrn-check'] })));
    const p = await ctx.newPage(); await p.goto('https://portal.test/rrn-check/'); await p.waitForFunction(() => IX.pos && IX.ecom);
    const got = await p.evaluate(async () => {
      const cell = (v) => ({ t: 'n', v, z: 'dd/mm/yyyy hh:mm' }), s = (v) => ({ t: 's', v });
      const col = [s('Date'), cell(46373), cell(46373 + 1 / 24), cell(46373 + 23.98 / 24), cell(46220), s('17/12/2026'), s('17-Dec-2026'), s('2026-12-17')];
      const ws = { '!ref': 'A1:A' + col.length }; col.forEach((c, i) => { ws['A' + (i + 1)] = c; });
      const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'S');
      const d = await read(new File([XLSX.write(wb, { type: 'array', bookType: 'xlsx' })], 'x.xlsx'));
      return d.rows.map((r) => isoC(r.Date));
    });
    const D = '2026-12-17', names = ['date cell at midnight', 'date cell at 1 am', 'date cell late at night', 'summer date cell', 'text 17/12/2026', 'text 17-Dec-2026', 'text 2026-12-17'];
    names.forEach((n, i) => check(timezoneId + ': ' + n, got[i] === (i === 3 ? '2026-07-17' : D), got[i]));
    await ctx.close();
  }
  await b.close();
  console.log('\n' + passed + ' passed · ' + failed + ' failed'); process.exit(failed ? 1 : 0);
})();
