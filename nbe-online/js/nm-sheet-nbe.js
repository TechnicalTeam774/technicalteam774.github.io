/* NBE Reconciliation · Not matched → the team's Google Sheet
   Kashier's NOT_MATCHED transactions are worked on in one Google Sheet a
   year ("NBE Not Matched YYYY", tabs POS and Online). Each reconciliation
   adds the new ones; a row already in the sheet (same Kashier row ID, or the
   same key when there is no ID) is never added twice. The tool shows the
   totals and the rows still searching (Mark resolved takes them off). Values are written RAW: approval codes stay text, no format.
   The sheet's ID is team data in the database (shared: nbe-online/nm-sheet).
   Uses window.NBE (googleToken, nm, lsGet/lsSet, CH, dd), ../db.js, ../kit.js. */
(function () {
  'use strict';
  var TOOL = 'nbe-online', KEY = 'nm-sheet', API = 'https://sheets.googleapis.com/v4/spreadsheets';
  var HEAD = ['Statement date', 'MID', 'Merchant', 'Card', 'Trans. date', 'Approval', 'Amount (EGP)', 'Net (EGP)', 'Kashier row ID', 'Found (Cairo)', 'Found by', 'Key'];
  var TAB = { pos: 'POS', online: 'Online' };
  var S = { ids: null, busy: false, msg: '', sel: {} };
  var dbOn = function () { return !!(window.KDB && KDB.session()); };
  var canSave = function () { var s = window.KFO && KFO.session(); return !!s && (s.role === 'Owner' || s.role === 'Admin'); };
  var LOCAL = 'nbe.nmsheet';

  async function ids() {
    if (S.ids) return S.ids;
    var v = {};
    try { v = JSON.parse(localStorage.getItem(LOCAL) || '{}') || {}; } catch (e) {}
    if (dbOn()) { try { var r = await KDB.select('shared', { select: 'value', tool: 'eq.' + TOOL, key: 'eq.' + KEY }); if (r && r[0]) v = Object.assign(v, r[0].value || {}); } catch (e) {} }
    return (S.ids = v);
  }
  async function keepId(year, id) {
    S.ids[year] = id;
    try { localStorage.setItem(LOCAL, JSON.stringify(S.ids)); } catch (e) {}
    if (dbOn() && canSave()) { try { await KDB.upsert('shared', [{ tool: TOOL, key: KEY, value: S.ids }], 'tool,key'); } catch (e) {} }
  }
  async function call(tok, method, url, body) {
    var r = await fetch(url, { method: method, headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    var j = await r.json().catch(function () { return {}; });
    if (!r.ok) throw new Error((j.error && j.error.message) || ('Google Sheets answered ' + r.status));
    return j;
  }
  async function sheetFor(tok, year) {
    var all = await ids();
    if (all[year]) return all[year];
    var j = await call(tok, 'POST', API, { properties: { title: 'NBE Not Matched ' + year }, sheets: [{ properties: { title: 'POS' } }, { properties: { title: 'Online' } }] });
    await call(tok, 'POST', API + '/' + j.spreadsheetId + '/values:batchUpdate', { valueInputOption: 'RAW', data: [{ range: 'POS!A1', values: [HEAD] }, { range: 'Online!A1', values: [HEAD] }] });
    await keepId(year, j.spreadsheetId);
    KFO.log('Not matched sheet created', 'NBE Not Matched ' + year);
    return j.spreadsheetId;
  }
  var row = function (x) {
    return [window.NBE.dd(x.sd), String(x.raw || x.mid || ''), x.name || '', String(x.card || ''), window.NBE.dd(x.td), String(x.appr == null ? '' : x.appr),
      Math.round(x.amt || 0) / 100, Math.round(x.net || 0) / 100, String(x.id || ''), x.found ? KFO.cairo(x.found) : '', x.by || '', x.key];
  };
  var pending = function (ch) { return window.NBE.nmRows(ch).filter(function (x) { return x.state === 'open' && (!x.sheetAt || x.offSheet); }); };
  /* matched, resolved, duplicate or PSP: they leave the POS / Online tab (Jimy, 2026-12-22) */
  var leaving = function (ch) { var reg = window.NBE.nm() || {}; return Object.keys(reg).map(function (k) { var x = reg[k]; x.key = k; return x; }).filter(function (x) { return x.ch === ch && x.state !== 'open' && !x.offSheet; }); };
  var WHY = { matched: 'Matched', resolved: 'Resolved by hand', finance: 'Sent to Finance', dropped: 'Left out' }, DONE = 'Done';
  var DHEAD = HEAD.concat(['Channel', 'Result', 'Kashier transaction', 'Kashier MID', 'Moved (Cairo)', 'Notes that were on the row']);
  var yearOf = function (x) { return String(x.sd || '').slice(0, 4) || String(new Date().getFullYear()); };

  /* take the finished rows of one year off the POS / Online tab. The whole row, notes included, goes to the
     "Done" tab first and only then is deleted; a row is found by its Kashier row ID or key, never by position. */
  async function takeOff(tok, y, ch, list) {
    var id = (await ids())[y]; if (!id) return list.some(function (x) { return x.sheetAt; }) ? null : 0;   /* null: they are in a sheet we cannot name now, try again later */
    var tab = TAB[ch], by = {}; list.forEach(function (x) { if (x.id) by['id:' + x.id] = x; by['k:' + x.key] = x; });
    var hit = function (i, k) { return (i !== '' && i != null && by['id:' + i]) || (k && by['k:' + k]) || null; };
    var got = (await call(tok, 'GET', API + '/' + id + '/values/' + encodeURIComponent(tab + '!A2:ZZ') + '?valueRenderOption=UNFORMATTED_VALUE')).values || [];
    var rows = got.map(function (r) { return { r: r, x: hit(r[8], r[11]) }; }).filter(function (o) { return o.x; });
    if (!rows.length) return 0;
    var meta = ((await call(tok, 'GET', API + '/' + id + '?fields=sheets.properties')).sheets || []).map(function (s) { return s.properties; });
    var tid = (meta.filter(function (s) { return s.title === tab; })[0] || {}).sheetId;
    if (tid === undefined) throw new Error('The sheet has no "' + tab + '" tab.');
    if (!meta.some(function (s) { return s.title === DONE; })) {
      await call(tok, 'POST', API + '/' + id + ':batchUpdate', { requests: [{ addSheet: { properties: { title: DONE } } }] });
      await call(tok, 'POST', API + '/' + id + '/values:batchUpdate', { valueInputOption: 'RAW', data: [{ range: DONE + '!A1', values: [DHEAD] }] });
    }
    var have = {}; ((await call(tok, 'GET', API + '/' + id + '/values/' + encodeURIComponent(DONE + '!I2:L'))).values || []).forEach(function (r) { if (r[0]) have['id:' + r[0]] = 1; if (r[3]) have['k:' + r[3]] = 1; });
    var now = KFO.cairo(Date.now()), add = rows.filter(function (o) { return !(o.r[8] && have['id:' + o.r[8]]) && !(o.r[11] && have['k:' + o.r[11]]); }).map(function (o) {
      var x = o.x, base = o.r.slice(0, 12).map(function (v) { return v == null ? '' : v; }); while (base.length < 12) base.push('');
      return base.concat([window.NBE.CH[ch].name, WHY[x.state] + (x.state === 'dropped' ? ': ' + (x.dropWhy === 'psp' ? 'PSP' : 'duplicate') : ''), String(x.ktx || ''), String(x.kmid || ''), now],
        o.r.slice(12).filter(function (v) { return v !== '' && v != null; }).join(' · '));
    });
    if (add.length) await call(tok, 'POST', API + '/' + id + '/values/' + encodeURIComponent(DONE + '!A1') + ':append?valueInputOption=RAW&insertDataOption=INSERT_ROWS', { values: add });
    /* read the positions again right before deleting: someone may have sorted or edited meanwhile */
    var pos = []; ((await call(tok, 'GET', API + '/' + id + '/values/' + encodeURIComponent(tab + '!I2:L'))).values || []).forEach(function (r, i) { if (hit(r[0], r[3])) pos.push(i + 1); });
    if (pos.length) await call(tok, 'POST', API + '/' + id + ':batchUpdate', { requests: pos.reverse().map(function (i) { return { deleteDimension: { range: { sheetId: tid, dimension: 'ROWS', startIndex: i, endIndex: i + 1 } } }; }) });
    return pos.length;
  }

  /* add the rows the sheet does not have yet; interactive=false never opens a Google window */
  async function sync(ch, interactive) {
    if (S.busy) { S.again = ch; return; }
    var list = pending(ch), off = leaving(ch);
    if (!list.length && !off.length) return 0;
    S.busy = true; S.msg = ''; paint();
    var added = 0, gone = 0;
    try {
      var tok = await window.NBE.googleToken(!!interactive);
      var byYear = {}; list.forEach(function (x) { var y = String(x.sd || '').slice(0, 4) || String(new Date().getFullYear()); (byYear[y] = byYear[y] || []).push(x); });
      for (var y in byYear) {
        var id = await sheetFor(tok, y), tab = TAB[ch];
        var got = await call(tok, 'GET', API + '/' + id + '/values/' + encodeURIComponent(tab + '!I2:L'));
        var have = {}; (got.values || []).forEach(function (r) { if (r[0]) have['id:' + r[0]] = 1; if (r[3]) have['k:' + r[3]] = 1; });
        var add = byYear[y].filter(function (x) { return !(x.id && have['id:' + x.id]) && !have['k:' + x.key]; });
        if (add.length) await call(tok, 'POST', API + '/' + id + '/values/' + encodeURIComponent(tab + '!A1') + ':append?valueInputOption=RAW&insertDataOption=INSERT_ROWS', { values: add.map(row) });
        added += add.length;
        window.NBE.nmMark(byYear[y].map(function (x) { return x.key; }), y);
        if (add.length) KFO.log('Not matched → sheet', window.NBE.CH[ch].name + ' · ' + add.length + ' row' + (add.length > 1 ? 's' : '') + ' added to NBE Not Matched ' + y);
      }
      var offY = {}; off.forEach(function (x) { var y = yearOf(x); (offY[y] = offY[y] || []).push(x); });
      for (var oy in offY) {
        var g = await takeOff(tok, oy, ch, offY[oy]); if (g === null) continue;
        gone += g;
        window.NBE.nmOff(offY[oy].map(function (x) { return x.key; }));
        if (g) KFO.log('Not matched → off the sheet', window.NBE.CH[ch].name + ' · ' + g + ' finished row' + (g > 1 ? 's' : '') + ' moved to the Done tab of NBE Not Matched ' + oy);
      }
      var m = []; if (added) m.push(added + ' row' + (added > 1 ? 's' : '') + ' added to the sheet'); else if (list.length) m.push('The sheet already had them');
      if (gone) m.push(gone + ' finished row' + (gone > 1 ? 's' : '') + ' moved to its Done tab');
      S.msg = m.length ? m.join(' · ') + '.' : 'The sheet is up to date.';
    } catch (e) { S.msg = (interactive ? '' : 'Not sent yet — ') + e.message; }
    S.busy = false; window.NBE.refresh();
    if (S.again) { var c2 = S.again; S.again = ''; await sync(c2, false); }   /* asked for while this one was running */
    return added;
  }

  /* duplicates / PSP rows left out of the list (js/drop-nbe.js) */
  function dropLine(ch, fm) {
    if (!window.NBDROP) return '';
    var d = window.NBDROP.summary(ch), p = [];
    if (d.dup.n) p.push(d.dup.n + ' duplicate' + (d.dup.n > 1 ? 's' : '') + ' (' + fm(d.dup.t) + ')');
    if (d.psp.n) p.push(d.psp.n + ' PSP (' + fm(d.psp.t) + ')');
    return p.length ? '<div class="k-sm k-faint" style="margin-top:12px">Left out, not chased: ' + p.join(' · ') + '.</div>' : '';
  }
  /* the totals card in Follow-up */
  function card(ch) {
    var all = window.NBE.nmRows(ch), open = all.filter(function (x) { return x.state === 'open'; }), wait = pending(ch).length, off = leaving(ch).length;
    var byDay = {}; all.forEach(function (x) { var d = byDay[x.sd] || (byDay[x.sd] = { n: 0, t: 0, o: 0, ot: 0 }); d.n++; d.t += x.net; if (x.state === 'open') { d.o++; d.ot += x.net; } });
    var fm = function (c) { return KFO.money(c / 100); }, esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
    var years = Object.keys(S.ids || {}).sort().reverse();
    var h = '<div class="k-card"><div class="k-card-h"><div><div class="k-eyebrow">Kashier recon</div><h2 style="margin-top:2px;font-size:15px">Not matched transactions</h2></div><span class="k-spacer"></span>' +
      years.map(function (y) { return '<a class="k-btn k-btn-sm" href="https://docs.google.com/spreadsheets/d/' + encodeURIComponent(S.ids[y]) + '/edit" target="_blank" rel="noopener">Open NBE Not Matched ' + esc(y) + '</a>'; }).join('') + '</div>';
    if (!all.length) return h + '<div class="k-empty">No not-matched transactions yet. They are picked up from Kashier’s export in step 2.</div></div>';
    var tot = all.reduce(function (a, x) { return a + x.net; }, 0), ot = open.reduce(function (a, x) { return a + x.net; }, 0);
    h += '<div class="k-card-b"><div class="k-stats">' +
      '<div class="k-stat"><div class="k-k">All not matched</div><div class="k-v">' + all.length + '</div><div class="k-m">' + fm(tot) + '</div></div>' +
      '<div class="k-stat"><div class="k-k">Still searching</div><div class="k-v">' + open.length + '</div><div class="k-m">' + fm(ot) + '</div></div>' +
      '<div class="k-stat"><div class="k-k">Not in the sheet yet</div><div class="k-v">' + wait + '</div><div class="k-m">' + (wait ? 'press Send to the sheet' : 'all in the sheet') + (off ? ' · ' + off + ' finished to take off' : '') + '</div></div></div>' + dropLine(ch, fm) + '</div>';
    h += '<div class="k-tablewrap"><table class="k-table"><thead><tr><th>Statement</th><th class="k-n">Not matched</th><th class="k-n">Total (EGP)</th><th class="k-n">Still searching</th><th class="k-n">Searching total (EGP)</th></tr></thead><tbody>' +
      Object.keys(byDay).sort().reverse().map(function (d) { var b = byDay[d]; return '<tr><td>' + esc(window.NBE.dd(d)) + '</td><td class="k-n">' + b.n + '</td><td class="k-n">' + fm(b.t) + '</td><td class="k-n">' + b.o + '</td><td class="k-n">' + fm(b.ot) + '</td></tr>'; }).join('') +
      '</tbody></table></div>';
    /* the ones still searching, one by one; resolved and matched ones leave the list (Jimy, 2026-12-14) */
    if (open.length) {
      h += '<div class="k-tablewrap"><table class="k-table" id="nmOpen"><thead><tr><th class="nb-cb"><input type="checkbox" class="nb-ck" data-nmall aria-label="Select all"></th><th>Statement</th><th>MID</th><th>Merchant</th><th>Card</th><th>Trans. date</th><th>Approval</th><th class="k-n">Amount</th><th class="k-n">Net</th></tr></thead><tbody>' +
        open.slice().sort(function (a, b) { return a.sd < b.sd ? 1 : a.sd > b.sd ? -1 : 0; }).map(function (x) {
          return '<tr><td class="nb-cb"><input type="checkbox" class="nb-ck" data-nm="' + esc(x.key) + '"' + (S.sel[x.key] ? ' checked' : '') + ' aria-label="Select"></td><td>' + esc(window.NBE.dd(x.sd)) + '</td><td class="k-num">' + esc(x.raw || x.mid) + '</td><td>' + esc(x.name) + '</td><td class="k-num">' + esc(x.card) + '</td><td>' + esc(window.NBE.dd(x.td)) + '</td><td class="k-num">' + esc(x.appr) + '</td><td class="k-n">' + fm(x.amt) + '</td><td class="k-n">' + fm(x.net) + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    }
    var nsel = open.filter(function (x) { return S.sel[x.key]; }).length;
    h += '<div class="nb-bulk"><span class="k-sm k-faint" id="nmMsg">' + esc(S.busy ? 'Sending to the sheet…' : S.msg) + '</span><span class="k-spacer"></span>' +
      '<button class="k-btn k-btn-sm" type="button" id="nmRes"' + (nsel ? '' : ' disabled') + '>Mark resolved' + (nsel ? ' (' + nsel + ')' : '') + '</button>' +
      '<button class="k-btn k-btn-sm k-btn-primary" type="button" id="nmSync"' + (S.busy || !(wait || off) ? ' disabled' : '') + '>' + (wait || !off ? 'Send to the sheet' + (wait ? ' (' + wait + ')' : '') : 'Take ' + off + ' finished off the sheet') + '</button></div></div>';
    return h;
  }
  function wire(ch) {
    var b = document.getElementById('nmSync'); if (b) b.addEventListener('click', function () { sync(ch, true); });
    var t = document.getElementById('nmOpen'), re = function () { window.NBE.refresh(); };
    if (t) {
      t.querySelectorAll('[data-nm]').forEach(function (cb) { cb.addEventListener('change', function () { S.sel[cb.getAttribute('data-nm')] = cb.checked; re(); }); });
      var all = t.querySelector('[data-nmall]'), boxes = t.querySelectorAll('[data-nm]');
      if (all) { all.checked = boxes.length > 0 && Array.prototype.every.call(boxes, function (cb) { return cb.checked; }); all.addEventListener('change', function () { boxes.forEach(function (cb) { S.sel[cb.getAttribute('data-nm')] = all.checked; }); re(); }); }
    }
    var r = document.getElementById('nmRes');
    if (r) r.addEventListener('click', function () {
      var keys = Object.keys(S.sel).filter(function (k) { return S.sel[k]; });
      S.sel = {}; var n = window.NBE.nmResolve(keys);
      KFO.toast(n + ' not-matched transaction' + (n > 1 ? 's' : '') + ' marked resolved');
    });
  }
  function paint() { var m = document.getElementById('nmMsg'); if (m) m.textContent = S.busy ? 'Sending to the sheet…' : S.msg; var b = document.getElementById('nmSync'); if (b) b.disabled = S.busy; }

  window.NMS = { sync: sync, card: card, wire: wire, ids: ids, HEAD: HEAD, _s: S };
  ids().then(function () { if (window.NBE && window.NBE.state.tab === 'follow') window.NBE.refresh(); });
})();
