/* Flags Check ← the team's Bank Statements Drive folder (tools/drive.js).
   Banque Misr statements arrive there by themselves, one folder per day:
     POS → "Daily statement (Kasheir_10120)", E-Commerce → "Daily statement (KASHEIR_4773)".
   When the tool opens (and every 15 minutes while it stays open) every day
   that is not here yet is read and added exactly like a dropped file, so the
   flags are checked again on their own and the team archive gets the rows.
   A day whose rows are already here (loaded by hand before) is not added
   twice: if 90% or more of its transactions are already in the loaded files
   it is marked "already here" and skipped.
   Uses app.js's globals (DB, ch, read, compact, getIx, addMS, save, …). */
(function () {
  'use strict';
  var SRC = { pos: 'bm-pos', ecom: 'bm-online' };
  var LABEL = { pos: 'BM POS 120', ecom: 'BM Online 73' };
  var FIRST = 14, MAX_RUN = 31, EVERY = 15 * 60 * 1000;
  var busy = false, need = false, last = { pos: null, ecom: null }, err = { pos: '', ecom: '' };
  var D = function () { try { return window.parent !== window && parent.Portal && parent.Portal.drive ? parent.Portal.drive : null; } catch (e) { return null; } };
  var rec = function (c) { var r = DB[c].drive; if (!r || typeof r !== 'object') r = DB[c].drive = { from: '', days: {} }; if (!r.days) r.days = {}; return r; };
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
    if (r.from) return r.from;
    var hi = '';
    for (var n in DB[c].files) { var t = (DB[c].files[n] || {}).to || ''; if (t > hi) hi = t; }
    r.from = hi || addDays(cairo(), -FIRST);    /* first time: from the newest loaded date (repeats are caught by seen()) */
    return r.from;
  }
  async function sync(c, opts) {
    opts = opts || {};
    var d = D(); if (!d) { paint(); return; }
    if (busy) { need = true; return; }
    if (!(await d.ready())) { if (!opts.ask) { err[c] = 'connect'; paint(); return; } try { await d.connect(); } catch (e) { err[c] = e.message || String(e); paint(); return; } }
    busy = true; err[c] = ''; paint('Checking Google Drive …');
    try {
      if (opts.fresh) d.forget();
      var r = rec(c), from = start(c), today = cairo(), all = (await d.days()).map(function (x) { return x.day; });
      var todo = all.filter(function (x) {
        if (x < from) return false;
        var s = r.days[x];
        return !s || (s === 'none' && x >= addDays(today, -7));      /* a late file can still land in the last week */
      });
      var more = todo.length > MAX_RUN; todo = todo.slice(0, MAX_RUN);
      var files = [], had = 0, none = 0;
      for (var i = 0; i < todo.length; i++) {
        var day = todo[i];
        paint('Reading ' + LABEL[c] + ' · ' + pretty(day) + ' from Google Drive · ' + (i + 1) + ' of ' + todo.length);
        var items = await d.open(day, SRC[c]);
        if (!items.length) { r.days[day] = 'none'; none++; continue; }
        var dayFiles = [], dup = 0;
        for (var k = 0; k < items.length; k++) {
          var ext = (/\.[a-z]+$/i.exec(items[k].name) || ['.xlsx'])[0];
          var name = LABEL[c] + ' · ' + day + (items.length > 1 ? ' · ' + (k + 1) : '') + ext;
          if (DB[c].files[name]) { dup++; continue; }
          var f = new File([items[k].data], name);
          var got = await read(f), ix = compact(got.rows);
          if (ix.length && (await seen(c, ix)) >= 0.9) { dup++; continue; }
          dayFiles.push(f);
        }
        if (dayFiles.length) { files = files.concat(dayFiles); r.days[day] = 'added'; } else { r.days[day] = 'had'; had++; }
      }
      last[c] = { t: Date.now(), added: files.length, had: had, none: none, more: more };
      if (files.length && c === ch) await addMS(files);
      else if (files.length) { files.forEach(function (f) { r.days[f.name.split(' · ')[1]] = undefined; }); }   /* other tab: read again when it opens */
      await save();
    } catch (e) { console.error('drive', e); err[c] = e.message || String(e); }
    finally { busy = false; paint(); if (need) { need = false; setTimeout(function () { sync(ch); }, 50); } else if (last[c] && last[c].more) setTimeout(function () { sync(c); }, 500); }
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
      h += l ? 'Checked at ' + new Date(l.t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) + ' · ' + (l.added ? plain(l.added) + ' new statement' + (l.added === 1 ? '' : 's') + ' added' : 'nothing new') + (l.had ? ' · ' + plain(l.had) + ' day' + (l.had === 1 ? ' was' : 's were') + ' already here' : '') : 'Not checked yet.';
      var miss = Object.keys(r.days).filter(function (x) { return r.days[x] === 'none'; }).sort().slice(-5);
      if (miss.length) h += '<br>Not in Drive yet: ' + miss.map(pretty).join(', ');
      h += '<br>Reading from ' + (r.from ? pretty(r.from) : '—') + '. ';
      h += '<button class="btn" type="button" data-drv="now">Check Drive now</button> ';
      h += '<label>Older days from <input type="date" id="drvFrom" value="' + esc(r.from || '') + '" style="font:inherit"></label> <button class="btn" type="button" data-drv="older">Read them</button>';
    }
    box.innerHTML = h;
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (m) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m]; }); }
  box.addEventListener('click', function (e) {
    var b = e.target.closest('[data-drv]'); if (!b) return;
    var a = b.getAttribute('data-drv');
    if (a === 'connect') sync(ch, { ask: true, fresh: true });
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
