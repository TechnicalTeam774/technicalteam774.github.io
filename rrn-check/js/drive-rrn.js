/* Flags Check ← the team's Bank Statements Drive folder (tools/drive.js).
   Banque Misr statements arrive there by themselves, one folder per day:
     POS → "Daily statement (Kasheir_10120)", E-Commerce → "Daily statement (KASHEIR_4773)".
   When the tool opens (and every 15 minutes while it stays open) every day
   since 1 Jan 2026 that is not here yet is read and added, POS and
   E-Commerce both, so the flags are checked again on their own. Days the
   team's Drive archive already holds are not sent to it again.
   A day whose rows are already here (loaded by hand before) is not added
   twice: if 90% or more of its transactions are already in the loaded files
   it is marked "already here" and skipped.
   Uses app.js's globals (DB, ch, read, compact, getIx, addMS, save, …). */
(function () {
  'use strict';
  var SRC = { pos: 'bm-pos', ecom: 'bm-online' };
  var LABEL = { pos: 'BM POS 120', ecom: 'BM Online 73' };
  var BACKFILL = '2026-01-01', MAX_RUN = 31, EVERY = 15 * 60 * 1000;   /* Jimy 2026-12-18: everything from the start of the year */
  var busy = false, need = false, last = { pos: null, ecom: null }, err = { pos: '', ecom: '' };
  var D = function () { try { return window.parent !== window && parent.Portal && parent.Portal.drive ? parent.Portal.drive : null; } catch (e) { return null; } };
  var rec = function (c) { var r = DB[c].drive; if (!r || typeof r !== 'object') r = DB[c].drive = { from: '', days: {} }; if (!r.days) r.days = {}; if (!r.had) r.had = {}; if (!r.errs) r.errs = {}; return r; };
  /* the transaction date most rows of a file carry, and how many */
  var mainDate = function (ix) { var n = {}, best = '', bn = 0; ix.forEach(function (r) { var d = r[8]; if (d) { n[d] = (n[d] || 0) + 1; if (n[d] > bn) { bn = n[d]; best = d; } } }); return { d: best, n: bn }; };
  /* a day once found "already here" is read again when those rows are no longer loaded
     (the files that held them were removed) — and once for marks made before this was kept */
  /* the Drive files of one day that are loaded and hold rows */
  function dayLoaded(c, day) {
    var pre = LABEL[c] + ' · ' + day;
    return Object.keys(DB[c].files).some(function (n) { return n.indexOf(pre) === 0 && (DB[c].files[n].cnt || 0) > 0; });
  }
  function stillHere(c, day) {
    var h = rec(c).had[day]; if (!h || !h.d) return false;
    var X = IX[c] || index(c), have = (X.dates || {})[h.d] || 0;
    return have >= h.n * 0.9;
  }
  var cairo = function (ms) { return new Date((ms || Date.now()) + 2 * 3600e3).toISOString().slice(0, 10); };
  var addDays = function (d, n) { var t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
  var key = function (r) { return r[0] + '|' + r[2] + '|' + r[3] + '|' + r[4] + '|' + r[8]; };   /* MID | last 4 | amount | auth | date */

  /* share of these rows that already sit in the loaded files of the same dates */
  async function seen(c, ix) {
    if (!ix.length) return 0;
    var lo = '', hi = '';
    ix.forEach(function (r) { var d = r[8]; if (d) { if (!lo || d < lo) lo = d; if (!hi || d > hi) hi = d; } });
    var have = new Set();
    for (var n in DB[c].files) {
      var F = DB[c].files[n] || {};
      if (F.to && lo && F.to < lo) continue;
      if (F.from && hi && F.from > hi) continue;
      var x; try { x = await getIx(c, n); } catch (e) { x = null; }
      (x || []).forEach(function (r) { have.add(key(r)); });
    }
    var hit = 0; ix.forEach(function (r) { if (have.has(key(r))) hit++; });
    return hit / ix.length;
  }
  function start(c) {
    var r = rec(c);
    if (!r.from || r.from > BACKFILL) r.from = BACKFILL;     /* an earlier date picked under "Older days" is kept */
    return r.from;
  }
  /* statement dates the Drive archive already holds (shared · rrn-check · archive-days) */
  async function archived(c) {
    try {
      if (!(window.KDB && KDB.session())) return {};
      var x = await KDB.select('shared', { select: 'value', tool: 'eq.rrn-check', key: 'eq.archive-days' });
      return ((x[0] && x[0].value) || {})[c === 'ecom' ? 'online' : 'pos'] || {};
    } catch (e) { console.warn('archive days', e); return {}; }
  }
  /* add files to one channel, the same way a dropped file is added, without touching the other tab's screen */
  async function addTo(c, files) {
    var names = [];
    for (var i = 0; i < files.length; i++) {
      var f = files[i]; if (DB[c].files[f.file.name]) continue;
      var ix = f.ix, noRaw = false;
      try { await putRaw(c, f.file.name, f.rows); } catch (e) { console.warn('raw not kept', f.file.name, e); noRaw = true; }
      await putIx(c, f.file.name, ix);
      DB[c].files[f.file.name] = Object.assign(fmeta(ix, f.hdr, f.rows.length, noRaw), { at: Date.now() });
      names.push(f.file.name);
    }
    if (!names.length) return 0;
    index(c);
    if (c === ch) { paintA(); paintTabs(); if (FL[ch]) run(); } else paintTabs();
    await save();
    if (window.RV && RV.on()) {
      var have = await archived(c), send = [];
      for (var k = 0; k < names.length; k++) {
        var raw = null; try { raw = await getRaw(c, names[k]); } catch (e) {}
        var ds = raw ? Object.keys(RV.byDate(raw, names[k])) : [];
        if (ds.length && ds.every(function (d) { return have[d]; })) DB[c].files[names[k]].vault = Date.now();   /* already in the Drive archive */
        else send.push(names[k]);
      }
      await save();
      if (send.length) {
        await RV.statementsAdded(c, send);
      }
    }
    return names.length;
  }
  async function sync(c, opts) {
    opts = opts || {};
    var d = D(); if (!d) { paint(); return; }
    if (busy) { need = true; return; }
    if (!(await d.ready())) { if (!opts.ask) { err[c] = 'connect'; paint(); return; } try { await d.connect(); } catch (e) { err[c] = e.message || String(e); paint(); return; } }
    busy = true; paint('Checking Google Drive …');
    var cs = [c, c === 'pos' ? 'ecom' : 'pos'], again = false;
    try {
      if (opts.fresh) d.forget();
      var all = (await d.days()).map(function (x) { return x.day; }), today = cairo();
      for (var q = 0; q < cs.length; q++) {
        var cc = cs[q], r = rec(cc), from = start(cc); err[cc] = '';
        try {
          var todo = all.filter(function (x) {
            if (x < from) return false;
            var st = r.days[x];
            if (st === 'had' && !stillHere(cc, x)) return true;            /* its rows are gone from here: read it again */
            if (st === 'error') return true;
            if (st === 'added' && !dayLoaded(cc, x)) return true;           /* marked added, but nothing of it is here now */
            return !st || (st === 'none' && (opts.fresh || x >= addDays(today, -7)));   /* "Check Drive now" looks again at every empty day */
          }).sort().reverse();                                               /* newest first: today's work before history */
          var more = todo.length > MAX_RUN; todo = todo.slice(0, MAX_RUN);
          var added = 0, had = 0, none = 0;
          for (var i = 0; i < todo.length; i++) {
            var day = todo[i];
            paint('Reading ' + LABEL[cc] + ' · ' + pretty(day) + ' from Google Drive · ' + (i + 1) + ' of ' + todo.length + (more ? ' (more after these)' : ''));
            /* one bad day never stops the older ones: it is noted and tried again next time */
            try {
              var items = await d.open(day, SRC[cc]);
              if (!items.length) { r.days[day] = 'none'; delete r.errs[day]; none++; continue; }
              var dayFiles = [], dayKeys = new Set(), main = { d: '', n: 0 }, loaded = false;
              for (var k = 0; k < items.length; k++) {
                var ext = (/\.[a-z]+$/i.exec(items[k].name) || ['.xlsx'])[0];
                var name = LABEL[cc] + ' · ' + day + (items.length > 1 ? ' · ' + (k + 1) : '') + ext;
                if (DB[cc].files[name] && (DB[cc].files[name].cnt || 0) > 0) { loaded = true; continue; }    /* came from Drive before and is still here */
                if (DB[cc].files[name]) { delete DB[cc].files[name]; try { await dropIx(cc, name); await dropRaw(cc, name); } catch (e0) {} }   /* an empty copy: read it again */
                var f = new File([items[k].data], name), got = await read(f), ix = compact(got.rows);
                var m = mainDate(ix); if (m.n > main.n) main = m;
                /* the same file twice in one day's folder (it happens): only once */
                var dup = 0; ix.forEach(function (x) { if (dayKeys.has(key(x))) dup++; });
                if (ix.length && dup / ix.length >= 0.9) continue;
                if (ix.length && (await seen(cc, ix)) >= 0.9) continue;
                ix.forEach(function (x) { dayKeys.add(key(x)); });
                dayFiles.push({ file: f, rows: got.rows, hdr: got.hdr, ix: ix });
              }
              if (dayFiles.length) { added += await addTo(cc, dayFiles); r.days[day] = 'added'; delete r.had[day]; }
              else if (loaded) { r.days[day] = 'added'; delete r.had[day]; }
              else { r.days[day] = 'had'; r.had[day] = main; had++; }
              delete r.errs[day];
            } catch (e1) { console.error('drive day', cc, day, e1); r.days[day] = 'error'; r.errs[day] = String(e1 && e1.message || e1).slice(0, 160); }
            if (i % 5 === 4) await save();
          }
          last[cc] = { t: Date.now(), added: added, had: had, none: none, more: more };
          if (more) again = true;
        } catch (e) { console.error('drive', cc, e); err[cc] = e.message || String(e); }
        await save();
      }
    } catch (e) { console.error('drive', e); err[c] = e.message || String(e); }
    finally { busy = false; paint(); if (need || again) { need = false; setTimeout(function () { sync(ch); }, again ? 500 : 50); } }
  }
  /* ---------------------------- the line under "Merchant statements" ---------------------------- */
  var box = document.createElement('div'); box.id = 'drv'; box.className = 'hint';
  box.style.cssText = 'border:1px solid var(--line,#ddd);border-radius:10px;padding:10px 12px;margin-top:10px';
  var anchor = $('addmsg'); if (anchor) anchor.parentNode.insertBefore(box, anchor.nextSibling);
  function paint(working) {
    if (!D()) { box.textContent = 'Open Flags Check from the portal to read the Bank Statements folder on Google Drive by itself.'; return; }
    var r = rec(ch), l = last[ch], h = '<b>Google Drive · Bank Statements</b> · ' + LABEL[ch] + '<br>';
    if (working) h += esc(working);
    else if (err[ch] === 'connect') h += 'The portal needs permission to read Google Drive (once). <button class="btn" type="button" data-drv="connect">Connect Google Drive</button>';
    else if (err[ch]) h += 'Could not read Drive: ' + esc(err[ch]) + ' <button class="btn" type="button" data-drv="now">Try again</button>';
    else {
      h += l ? 'Checked at ' + new Date(l.t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) + ' · ' + (l.added ? plain(l.added) + ' new statement' + (l.added === 1 ? '' : 's') + ' added' : 'nothing new') + (l.had ? ' · ' + plain(l.had) + ' day' + (l.had === 1 ? ' was' : 's were') + ' already here' : '') + (l.more ? ' · still reading older days …' : '') : 'Not checked yet.';
      var miss = Object.keys(r.days).filter(function (x) { return r.days[x] === 'none'; }).sort().slice(-5);
      if (miss.length) h += '<br>Not in Drive yet: ' + miss.map(pretty).join(', ');
      var bad = Object.keys(r.errs || {}).sort();
      if (bad.length) h += '<br><b>Could not read</b> ' + bad.slice(-5).map(function (x) { return pretty(x) + ' (' + esc(r.errs[x]) + ')'; }).join(', ') + (bad.length > 5 ? ' and ' + (bad.length - 5) + ' more' : '') + '. Tried again on the next check.';
      h += '<br>Reading from ' + (r.from ? pretty(r.from) : '—') + '. ';
      var last14 = Object.keys(r.days).filter(function (x) { return x >= addDays(cairo(), -14); }).sort();
      var WORD = { added: 'loaded', had: 'already here', none: 'no file', error: 'error' };
      if (last14.length) h += '<br>Last 14 Drive days: ' + last14.map(function (x) { return pretty(x).slice(0, 6) + ' ' + (WORD[r.days[x]] || r.days[x]); }).join(' · ');
      h += '<br><button class="btn" type="button" data-drv="now">Check Drive now</button> ';
      h += '<button class="btn" type="button" data-drv="reset">Read every Drive day again</button> ';
      h += '<label>Older days from <input type="date" id="drvFrom" value="' + esc(r.from || '') + '" style="font:inherit"></label> <button class="btn" type="button" data-drv="older">Read them</button>';
    }
    box.innerHTML = h;
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (m) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m]; }); }
  box.addEventListener('click', function (e) {
    var b = e.target.closest('[data-drv]'); if (!b) return;
    var a = b.getAttribute('data-drv');
    if (a === 'connect') sync(ch, { ask: true, fresh: true });
    else if (a === 'reset') {                                    /* forget every mark on this tab: each day is read again; rows already here are not added twice */
      var rr = rec(ch); rr.days = {}; rr.had = {}; rr.errs = {}; last[ch] = null;
      save().then(function () { sync(ch, { ask: true, fresh: true }); });
    }
    else if (a === 'now') sync(ch, { ask: true, fresh: true });
    else if (a === 'older') {
      var v = ($('drvFrom') || {}).value || ''; if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) { alert('Pick a date first.'); return; }
      var r = rec(ch); if (!r.from || v < r.from) r.from = v;
      sync(ch, { ask: true, fresh: true });
    }
  });
  document.querySelectorAll('.tab').forEach(function (t) { t.addEventListener('click', function () { paint(); setTimeout(function () { sync(ch); }, 60); }); });
  /* start once app.js has opened the saved statements */
  (function wait(n) {
    if (typeof IX !== 'undefined' && IX.pos && IX.ecom) { paint(); sync(ch); setInterval(function () { sync(ch, { fresh: true }); }, EVERY); return; }
    if (n < 600) setTimeout(function () { wait(n + 1); }, 100);
  })(0);
  window.RD = { sync: sync, paint: paint };
})();
