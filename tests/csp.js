/* =====================================================================
   tests/csp.js — every tool page under its Content-Security-Policy
   Run:  node tests/csp.js [folder-of-the-previous-version]
   For each tool: the page loads signed in, nothing is refused by the CSP,
   no script error, no inline script or on…= handler is left. Given the
   previous version's folder, it also loads both versions, feeds each the
   same Excel file through every file box, and checks they show the same
   text — the move to separate files changed nothing a person sees.
   ===================================================================== */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const NEW = path.resolve(__dirname, '..');
const OLD = process.argv[2] ? path.resolve(process.argv[2]) : null;
const TOOLS = ['recondesk', 'wallet-reconciliation', 'ipn-splitter', 'rrn-check', 'axispay', 'morning-settlement', 'midlink', 'nbe-online', 'idh-settlement', 'bm-payout-recon'];
const STRICT = ['recondesk', 'wallet-reconciliation', 'ipn-splitter', 'rrn-check', 'axispay', 'morning-settlement', 'bm-payout-recon'];   // no 'unsafe-inline' for scripts
const TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };

let passed = 0; const failed = [];
const check = (name, ok, info) => { if (ok) { passed++; console.log('  ✓ ' + name); } else { failed.push(name); console.log('  ✗ ' + name + (info !== undefined ? '  → ' + JSON.stringify(info).slice(0, 500) : '')); } };

function server(root) {
  return async (r) => {
    const u = new URL(r.request().url());
    if (u.origin === 'https://portal.test') {
      let f = path.join(root, decodeURIComponent(u.pathname)); if (u.pathname.endsWith('/')) f = path.join(f, 'index.html');
      if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return r.fulfill({ status: 404, body: 'nf' });
      return r.fulfill({ status: 200, headers: { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }, body: fs.readFileSync(f) });
    }
    if (/fonts\.(googleapis|gstatic)\.com/.test(u.host)) return r.fulfill({ status: 200, headers: { 'content-type': u.host.startsWith('fonts.g') && u.pathname.includes('css') ? 'text/css' : 'font/woff2' }, body: '' });
    return r.fulfill({ status: 599, body: '' });
  };
}
async function open(browser, root, tool, sheet) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, locale: 'en-US', timezoneId: 'Africa/Cairo' });
  await ctx.route('**/*', server(root));
  await ctx.addInitScript(() => {
    const s = { v: 2, email: 'owner@example.com', name: 'Owner', picture: '', domain: 'example.com', role: 'Owner', via: 'google', at: Date.now(), exp: Date.now() + 3600000,
      tools: ['recondesk', 'wallet-reconciliation', 'rrn-check', 'midlink', 'event-settlement', 'ipn-splitter', 'idh-settlement', 'axispay', 'nbe-online', 'bm-payout-recon'] };
    if (!localStorage.getItem('kfo.session')) localStorage.setItem('kfo.session', JSON.stringify(s));
    localStorage.setItem('kfo.ui', JSON.stringify({ theme: 'light', lang: 'en' }));
    window.__csp = [];
    document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(e.violatedDirective + ' ' + (e.blockedURI || '') + ' ' + (e.sourceFile || '') + ':' + e.lineNumber));
    Date.now = ((n) => () => n)(Date.UTC(2026, 11, 11, 8, 0, 0));    // the same clock for both versions
    Math.random = (() => { let x = 7; return () => (x = (x * 9301 + 49297) % 233280) / 233280; })();
  });
  const page = await ctx.newPage();
  page.errs = [];
  page.on('pageerror', (e) => page.errs.push(e.message));
  page.on('console', (m) => { if (/Refused to|Content Security Policy/i.test(m.text())) page.errs.push('CSP: ' + m.text()); });
  await page.goto('https://portal.test/' + tool + '/', { waitUntil: 'load' });
  await page.waitForTimeout(800);
  return { ctx, page };
}
/* #drv: the Google Drive line (rrn-check/js/drive-rrn.js) is new on purpose, so it is left out of the comparison */
const textOf = (page) => page.evaluate(() => { if (!document.body) return ''; const d = document.getElementById('drv'), v = d && d.style.display; if (d) d.style.display = 'none'; const t = document.body.innerText.replace(/\s+/g, ' ').trim(); if (d) d.style.display = v; return t; });

(async () => {
  const browser = await chromium.launch();
  /* one small workbook, made with the site's own SheetJS copy */
  const xlsxPath = path.join(require('os').tmpdir(), 'csp-test.xlsx');
  {
    const { ctx, page } = await open(browser, NEW, 'rrn-check');
    const b64 = await page.evaluate(() => {
      const ws = XLSX.utils.aoa_to_sheet([['Date', 'RRN', 'Amount', 'MID', 'Merchant', 'Terminal', 'Card', 'Status'],
        ['2026-12-10', '634412345678', 1250.5, '100100', 'Test Merchant', 'T001', '400000******0002', 'Approved'],
        ['2026-12-10', '634412345679', 99.99, '100100', 'Test Merchant', 'T001', '400000******0010', 'Approved']]);
      const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
      return XLSX.write(wb, { type: 'base64', bookType: 'xlsx' });
    });
    fs.writeFileSync(xlsxPath, Buffer.from(b64, 'base64'));
    await ctx.close();
  }
  try {
    for (const tool of TOOLS) {
      console.log(tool);
      const html = fs.readFileSync(path.join(NEW, tool, 'index.html'), 'utf8');
      const csp = (/http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html) || [])[1] || '';
      check('has a CSP', !!csp);
      if (STRICT.includes(tool)) {
        check("no 'unsafe-inline' for scripts", /script-src 'self'(;| https)/.test(csp) && !/script-src[^;]*unsafe-inline/.test(csp), csp);
        check('no inline script left', !/<script(?![^>]*\bsrc=)[^>]*>/i.test(html));
        check('no on…= handler left', !/\son[a-z]+\s*=\s*["']/i.test(html.replace(/<script[\s\S]*?<\/script>/g, '')));
        check('page under 135 KB (' + Math.round(Buffer.byteLength(html) / 1024) + ' KB)', Buffer.byteLength(html) < 135 * 1024);
      }
      const n = await open(browser, NEW, tool);
      const v = await n.page.evaluate(() => window.__csp);
      check('nothing refused by the CSP', v.length === 0 && !n.page.errs.some((e) => /^CSP/.test(e)), v.concat(n.page.errs));
      check('no script error on load', n.page.errs.length === 0, n.page.errs);
      const tNew = await textOf(n.page);
      check('the page draws its screen', tNew.length > 40, tNew.slice(0, 120));
      if (OLD && STRICT.includes(tool)) {
        const o = await open(browser, OLD, tool);
        const tOld = await textOf(o.page);
        check('same screen as before the change', tOld === tNew, { old: tOld.slice(0, 200), new: tNew.slice(0, 200) });
        /* the same Excel file through every file box, in both versions */
        const boxes = await n.page.$$('input[type=file]');
        let same = true, info = null;
        for (let i = 0; i < boxes.length; i++) {
          const nb = (await n.page.$$('input[type=file]'))[i], ob = (await o.page.$$('input[type=file]'))[i];
          if (!nb || !ob) { same = false; info = 'file box ' + i + ' missing'; break; }
          await nb.setInputFiles(xlsxPath).catch(() => {}); await ob.setInputFiles(xlsxPath).catch(() => {});
          await n.page.waitForTimeout(700); await o.page.waitForTimeout(700);
          const a = await textOf(n.page), b = await textOf(o.page);
          if (a !== b) { same = false; info = { box: i, old: b.slice(0, 300), new: a.slice(0, 300) }; break; }
        }
        check('same result after an Excel upload (' + boxes.length + ' file boxes)', same, info);
        check('no script error after the upload', n.page.errs.length === 0 && (await n.page.evaluate(() => window.__csp)).length === 0, n.page.errs);
        await o.ctx.close();
      }
      /* the suite chip still answers hover without the old inline handler */
      if (await n.page.$('#suiteNav')) {
        const op = await n.page.evaluate(() => { const a = document.getElementById('suiteNav'); return a.offsetParent ? getComputedStyle(a).opacity : 'hidden'; });
        await n.page.hover('#suiteNav').catch(() => {});
        const op2 = await n.page.evaluate(() => { const a = document.getElementById('suiteNav'); return a.offsetParent ? getComputedStyle(a).opacity : 'hidden'; });
        check('suite chip brightens on hover', op === 'hidden' || (Number(op2) === 1), [op, op2]);
      }
      await n.ctx.close();
    }
  } catch (e) { failed.push('crashed: ' + e.message); console.log(e); }
  finally { await browser.close(); }
  console.log('\n' + passed + ' passed · ' + failed.length + ' failed');
  process.exit(failed.length ? 1 : 0);
})();
