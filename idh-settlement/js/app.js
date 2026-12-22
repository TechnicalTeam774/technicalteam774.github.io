/*!
 * IDH Settlement - page logic.
 * The only check: the BM sheet and the Finance breakdown are equal (per lab and in total), to the last decimal.
 */
(function () {
'use strict';
var E = window.IDHEngine, SH = window.IDHSheets;
var $ = function (s) { return document.querySelector(s); };
var S = { files: [], res: null, payout: '', payoutTouched: false, cfg: {}, auth: null, client: null, store: null,
  sheetTitle: '', runs: null, runsErr: '', month: '', busy: false, autoKey: '', savedKey: '' };

function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function lsGet(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }
function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode */ } }
function plural(n, w) { return n + ' ' + w + (n === 1 ? '' : 's'); }
var toastTimer;
function toast(msg, kind) {
  var t = $('#toast'); t.textContent = msg; t.className = 'toast' + (kind ? ' ' + kind : ''); t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.hidden = true; }, kind === 'bad' ? 6000 : 3200);
}
function copy(text, what) {
  var done = function () { toast((what || 'Text') + ' copied', 'ok'); };
  if (navigator.clipboard) navigator.clipboard.writeText(text).then(done, function () { fallback(); });
  else fallback();
  function fallback() { var ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); done(); }
}
function download(bytes, name) {
  var a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  a.download = name; document.body.appendChild(a); a.click();
  setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
}
function fileName(kind, payout) { var d = E.bmDate(payout) || 'date'; return 'IDH_Settlement_BM_' + d + (kind === 'bd' ? '_BD' : '') + '.xlsx'; }

/* ------------------------------------------------------------------ */
/*  Team records setup (same Google client as Event Settlement)         */
/* ------------------------------------------------------------------ */
function readConfig() {
  var cfg = lsGet('idh.cfg') || {}, es = lsGet('es.cfg') || {};
  if (!cfg.clientId && es.clientId) { cfg.clientId = es.clientId; if (!cfg.hd && es.hd) cfg.hd = es.hd; }
  var p = new URLSearchParams(location.hash.slice(1)), got = false;
  var next = Object.assign({}, cfg), had = false, bad = false;
  [['c', 'clientId', /^[\w.-]+\.apps\.googleusercontent\.com$/], ['s', 'sheetId', /^[\w-]{20,100}$/], ['h', 'hd', /^[\w.-]+$/]].forEach(function (x) {
    var v = (p.get(x[0]) || '').trim(); if (!v) return;
    had = true; if (!x[2].test(v)) bad = true; else if (v !== cfg[x[1]]) { next[x[1]] = v; got = true; }
  });
  if (had) history.replaceState(null, '', location.pathname + location.search);
  /* a link never swaps a working setup by itself: the records would go to someone else's sheet */
  if (got && !bad && (!(cfg.clientId || cfg.sheetId) || confirm('This link changes the team records sheet this page writes to.\nAgree only if the portal owner sent it.\n\nNew sheet: ' + (next.sheetId || '-')))) { cfg = next; lsSet('idh.cfg', cfg); }
  return cfg;
}
function teamLink() {
  var c = S.cfg;
  return location.origin + location.pathname + '#c=' + encodeURIComponent(c.clientId || '') + '&s=' + encodeURIComponent(c.sheetId || '') +
    (c.hd ? '&h=' + encodeURIComponent(c.hd) : '');
}
function wire() {                                   // keeps a valid sign-in when the Google client stays the same
  var keep = S.auth && S.cfg.clientId && S.auth.clientId === S.cfg.clientId ? S.auth : null;
  S.auth = S.cfg.clientId ? keep || new SH.GoogleAuth(S.cfg.clientId, S.cfg.hd) : null;
  S.client = S.auth ? new SH.SheetsClient({ getToken: function () { return S.auth.token; } }) : null;
  S.store = S.client && S.cfg.sheetId ? new SH.Records(S.client, S.cfg.sheetId, function () { return S.auth.email; }) : null;
  S.runs = null; S.runsErr = ''; S.sheetTitle = '';
}
var signedIn = function () { return !!(S.auth && S.auth.valid()); };
function signIn(choose) {
  if (!S.auth) { openSetup(); return Promise.resolve(); }
  return S.auth.signIn(choose).then(function () { return S.store ? S.store.ensure() : null; })
    .then(function (title) { S.sheetTitle = title || ''; return loadRuns(); })
    .then(function () { maybeAutoSave(); })
    .catch(function (e) { S.runsErr = e.message; toast(e.message, 'bad'); }).then(render);
}
function loadRuns() {
  if (!S.store || !signedIn()) return Promise.resolve();
  return S.store.load().then(function (rows) { S.runs = S.store.runs(rows); S.runsErr = ''; },
    function (e) { S.runsErr = e.message; if (e.status === 401 && S.auth) S.auth.token = null; }).then(render);
}
function openSetup(msg) {
  $('#cfClient').value = S.cfg.clientId || ''; $('#cfSheet').value = S.cfg.sheetId || '';
  $('#setupMsg').innerHTML = msg ? '<div class="err">' + esc(msg) + '</div>' : '';
  $('#cfLink').hidden = !(S.cfg.clientId && S.cfg.sheetId);
  $('#setup').hidden = false;
}
function saveSetup() {
  var c = $('#cfClient').value.trim(), s = SH.idFrom($('#cfSheet').value);
  if (!c || !s) { openSetup('Fill both fields, or create a new records sheet.'); return; }
  S.cfg = { clientId: c, sheetId: s, hd: S.cfg.hd || '' }; lsSet('idh.cfg', S.cfg); wire();
  $('#setup').hidden = true; render();
  if (!signedIn()) { signIn(false); return; }
  S.store.ensure().then(function (t) { S.sheetTitle = t || ''; return loadRuns(); }).then(function () { maybeAutoSave(); })
    .catch(function (e) { S.runsErr = e.message; toast(e.message, 'bad'); }).then(render);
}
function createSheet() {
  var c = $('#cfClient').value.trim();
  if (!c) { openSetup('Paste the Google client ID first (it is in the Event Settlement team link after #c=).'); return; }
  if (c !== S.cfg.clientId) { S.cfg = { clientId: c, sheetId: '', hd: S.cfg.hd || '' }; wire(); }
  var go = signedIn() ? Promise.resolve() : S.auth.signIn(true);
  go.then(function () { return S.client.createRecordsSheet('IDH Settlement Records'); }).then(function (id) {
    S.cfg.sheetId = id; lsSet('idh.cfg', S.cfg);
    S.store = new SH.Records(S.client, id, function () { return S.auth.email; });
    $('#cfSheet').value = 'https://docs.google.com/spreadsheets/d/' + id + '/edit';
    $('#cfLink').hidden = false;
    $('#setupMsg').innerHTML = '<div class="note" style="margin-top:10px">Created <b>IDH Settlement Records</b> in your Drive. Share it with the team as Editor, then send them the team link. ' +
      '<a href="https://docs.google.com/spreadsheets/d/' + esc(id) + '/edit" target="_blank" rel="noopener">Open the sheet</a></div>';
    return S.store.ensure().then(function (t) { S.sheetTitle = t || ''; return loadRuns(); });
  }).then(render).catch(function (e) { openSetup(e.message); });
}

/* ------------------------------------------------------------------ */
/*  Files and the check                                                 */
/* ------------------------------------------------------------------ */
function readOne(f) {
  return (/\.csv$/i.test(f.name) ? f.text().then(function (t) { return XLSX.read(t, { type: 'string', raw: true }); })
    : f.arrayBuffer().then(function (b) { return XLSX.read(b, { type: 'array' }); }))
    .then(function (wb) { return E.tablesFromWorkbook(XLSX, wb, f.name); });
}
function addFiles(list) {
  if (!window.XLSX) { toast('The Excel reader did not load. Reload the page.', 'bad'); return; }
  var todo = Array.prototype.slice.call(list).filter(function (f) {
    var dup = S.files.some(function (x) { return x.name === f.name && x.size === f.size; });
    if (dup) toast(f.name + ' is already loaded');
    return !dup;
  });
  Promise.all(todo.map(function (f) {
    return readOne(f).then(function (tables) { return { name: f.name, size: f.size, tables: tables }; },
      function () { toast('Could not read ' + f.name, 'bad'); return null; });
  })).then(function (got) { got.forEach(function (x) { if (x) S.files.push(x); }); recompute(); });
}
function recompute() {
  var tables = [];
  S.files.forEach(function (f) { tables = tables.concat(f.tables); });
  S.res = tables.some(function (t) { return t.kind; }) ? E.run(tables) : null;
  if (!S.payoutTouched) S.payout = S.res ? S.res.payout : '';
  render(); maybeAutoSave();
}
function resultKey() {
  var r = S.res; if (!r) return '';
  return S.payout + '|' + r.labs.map(function (l) { return l.lab + ':' + l.bm + '/' + l.lines; }).join('|');
}
/** Saves on its own when the two are equal and the date came from the files; a date you typed needs the button. */
function maybeAutoSave() {
  var r = S.res;
  if (!r || !r.equal || !S.payout || S.payoutTouched || !r.payoutFrom || !S.store || !signedIn() || S.busy) return;
  var key = resultKey();
  if (S.autoKey === key) return;
  S.autoKey = key; save();
}
function save() {
  if (!S.res || !S.res.equal) return;
  if (!S.store) { openSetup(); return; }
  if (!signedIn()) { signIn(false); return; }
  var key = resultKey();
  S.busy = true; render();
  S.store.save(S.res, S.payout).then(function (out) {
    S.savedKey = key;
    toast(out.skipped ? 'Already in the team records' : out.replaced ? 'Saved — replaces the earlier save of ' + E.dmy(S.payout) : 'Saved to the team records', out.skipped ? '' : 'ok');
    return loadRuns();
  }).catch(function (e) { toast(e.message, 'bad'); if (e.status === 401 && S.auth) S.auth.token = null; })
    .then(function () { S.busy = false; render(); });
}
function runFiles(run, kind) {
  S.store.lines(run).then(function (lines) {
    var ok = Object.keys(run.labs).every(function (k) {                    // the lines must add up to the saved totals
      var mine = lines.filter(function (l) { return l.lab === k; });
      return mine.length === run.labs[k].lines && mine.reduce(function (s, l) { return s + l.amt; }, 0) === run.labs[k].bm;
    });
    if (!ok || !lines.length) throw new Error('The saved lines of ' + E.dmy(run.payout) + ' do not add up to its record. Check the Lines tab.');
    if (kind === 'bm') download(E.bmXlsx(lines), fileName('bm', run.payout));
    else download(E.bdXlsx(E.LAB_KEYS.filter(function (k) { return run.labs[k]; }).map(function (k) {
      return { MerchantID: E.LABS[k].mid, StoreName: E.LABS[k].store, amount: run.labs[k].bd };
    })), fileName('bd', run.payout));
  }).catch(function (e) { toast(e.message, 'bad'); });
}

/* ------------------------------------------------------------------ */
/*  Render                                                              */
/* ------------------------------------------------------------------ */
var KIND = { TRX: 'Transactions tab', IDH: 'IDH tab', BANK: 'BM sheet', BD: 'Breakdown' };
function renderFiles() {
  $('#files').innerHTML = S.files.map(function (f, i) {
    var kinds = f.tables.filter(function (t) { return t.kind; }), main = kinds.filter(function (t) { return t.kind !== 'TRX'; })[0] || kinds[0];
    var g = !main ? '' : main.kind === 'BANK' ? 'bm' : main.kind === 'BD' ? 'bd' : 'st';
    var txt = kinds.length ? kinds.map(function (t) {
      var lab = t.kind === 'IDH' ? ' · ' + ((E.LABS[E.tableLab(t)] || {}).label || 'lab?') : '';
      return KIND[t.kind] + lab + ' · ' + t.rows.length.toLocaleString('en-US') + ' rows';
    }).join('  |  ') : 'Not recognised — no BM, breakdown or IDH columns found';
    return '<div class="file"><span class="glyph ' + g + '"></span><div class="fx"><b>' + esc(f.name) + '</b><span>' + esc(txt) + '</span></div>' +
      '<button type="button" data-act="remove" data-i="' + i + '" title="Remove" aria-label="Remove ' + esc(f.name) + '">×</button></div>';
  }).join('');
}
function cell(u) { return u === null || u === undefined ? '<td class="r num">—</td>' : '<td class="r num">' + E.fa(u) + '</td>'; }
function renderResult() {
  var r = S.res, box = $('#result');
  $('#meta').hidden = !S.files.length;
  if (!r) { box.hidden = true; return; }
  box.hidden = false;
  $('#payout').value = S.payout || '';
  $('#payoutFrom').textContent = S.payoutTouched ? 'set by you' : S.payout ? 'from the ' + r.payoutFrom : 'pick the date';
  $('#srcBm').innerHTML = r.bmSource ? 'BM sheet: <b>' + (r.bmSource === 'uploaded' ? 'your file' : 'built from the IDH tabs') + '</b>' : '';
  $('#srcBd').innerHTML = r.bdSource ? 'Breakdown: <b>' + (r.bdSource === 'uploaded' ? 'your file' : 'built from the BM sheet') + '</b>' : '';

  var v = $('#verdict');
  if (!r.ready) {
    v.className = 'verdict wait';
    v.innerHTML = '<div class="badge">…</div><div><div class="big">Add the BM sheet</div><p>Drop the BM sheet, or the Almokhtabar and Alborg settlement files to build it.</p></div>';
  } else if (r.equal) {
    v.className = 'verdict ok';
    v.innerHTML = '<div class="badge">=</div><div><div class="big">Equal — BM sheet <span class="num">' + E.fa(r.bmTotal) + '</span> = Breakdown <span class="num">' + E.fa(r.bdTotal) + '</span></div>' +
      '<p>' + r.labs.map(function (l) { return esc(l.label) + ' ' + E.fa(l.bm) + ' (' + plural(l.lines, 'line') + ')'; }).join(' · ') + '</p></div>';
  } else {
    v.className = 'verdict bad';
    v.innerHTML = '<div class="badge">≠</div><div><div class="big">Not equal — difference <span class="num">' + E.fa(Math.abs(r.diff || 0)) + '</span></div>' +
      '<p>BM sheet ' + E.fa(r.bmTotal) + ' · Breakdown ' + E.fa(r.bdTotal) + (r.issues.length ? ' · ' + plural(r.issues.length, 'problem') + ' below' : '') + '</p></div>';
  }
  $('#cmp').innerHTML = '<thead><tr><th>Lab</th><th class="sm-hide">MID</th><th class="r sm-hide">BM lines</th><th class="r">BM sheet</th><th class="r">Breakdown</th><th class="r">Difference</th></tr></thead><tbody>' +
    r.labs.map(function (l) {
      var d = l.diff, cls = d === null ? '' : d === 0 ? 'diff-ok' : 'diff-bad';
      return '<tr><td><b>' + esc(l.label) + '</b></td><td class="num sm-hide">' + esc(l.mid) + '</td><td class="r num sm-hide">' + l.lines + '</td>' + cell(l.bm) + cell(l.bd) +
        '<td class="r num ' + cls + '">' + (d === null ? '—' : E.fa(d)) + '</td></tr>';
    }).join('') +
    (r.labs.length > 1 || r.issues.length ? '<tr class="total"><td>Total</td><td class="sm-hide"></td><td class="r num sm-hide">' + r.bm.length + '</td>' + cell(r.bmTotal) + cell(r.bdTotal) +
      '<td class="r num ' + (r.diff === null ? '' : r.diff === 0 ? 'diff-ok' : 'diff-bad') + '">' + (r.diff === null ? '—' : E.fa(r.diff)) + '</td></tr>' : '') + '</tbody>';
  var iss = $('#issues');
  iss.hidden = !r.issues.length;
  iss.innerHTML = r.issues.map(function (i) { return '<li>' + esc(i.text) + (i.amount != null ? ' — ' + E.fa(i.amount) : '') + '</li>'; }).join('');

  var eq = r.equal;
  ['dl-bm', 'dl-bd', 'copy-bd'].forEach(function (a) { document.querySelector('[data-act="' + a + '"]').disabled = !eq; });
  var sb = $('#saveBtn'), state = $('#saveState'), saved = S.savedKey && S.savedKey === resultKey();
  sb.disabled = !eq || S.busy || !S.payout;
  sb.textContent = !S.store ? 'Set up team records' : !signedIn() ? 'Sign in to save' : S.busy ? 'Saving…' : saved ? 'Save again' : 'Save to team records';
  state.className = saved ? 'saved-tag' : 'note';
  state.textContent = !eq ? 'Nothing is saved while they differ' : saved ? 'Saved to the team records' : !S.payout ? 'Pick the payout date to save' : '';
}
function monthName(m) { return new Date(+m.slice(0, 4), +m.slice(5, 7) - 1, 1).toLocaleString('en-US', { month: 'short', year: 'numeric' }); }
function monthRuns() { return (S.runs || []).filter(function (r) { return !S.month || r.payout.slice(0, 7) === S.month; }); }
function renderRecords() {
  var box = $('#records'), on = signedIn() && !!S.store, months = [];
  (S.runs || []).forEach(function (r) { var m = r.payout.slice(0, 7); if (months.indexOf(m) < 0) months.push(m); });
  if (months.indexOf(S.month) < 0) S.month = months[0] || '';
  ['#month', '#cLines', '#cAmts', '#refresh'].forEach(function (s) { $(s).hidden = !on; });
  $('#month').innerHTML = months.map(function (m) { return '<option value="' + m + '"' + (m === S.month ? ' selected' : '') + '>' + monthName(m) + '</option>'; }).join('');
  $('#recSub').innerHTML = on ? 'Saved in <b>' + esc(S.sheetTitle || 'the records sheet') + '</b> · <a href="https://docs.google.com/spreadsheets/d/' + esc(S.cfg.sheetId) + '/edit" target="_blank" rel="noopener">open in Google Sheets</a> · signed in as ' + esc(S.auth.email || 'you') +
    ' · <a href="#" data-act="team-link">copy team link</a>' : 'Saved in a Google Sheet your team shares — everyone with the team link sees the same records. Nothing is saved on GitHub.';
  if (!S.store) {
    box.innerHTML = '<div class="empty">Team records are not set up in this browser yet.<br><br><button class="btn primary" type="button" data-act="setup">Set up team records</button></div>';
    return;
  }
  if (!signedIn()) {
    box.innerHTML = '<div class="empty">Sign in with your work Google account to see and save the team records.<br><br>' +
      '<button class="btn primary" type="button" data-act="signin">Sign in with Google</button> <button class="btn" type="button" data-act="signin-other">Use another account</button></div>';
    return;
  }
  if (S.runsErr) { box.innerHTML = '<div class="err">' + esc(S.runsErr) + '</div>'; return; }
  if (!S.runs) { box.innerHTML = '<div class="empty">Loading the records…</div>'; return; }
  var rows = monthRuns();
  if (!rows.length) { box.innerHTML = '<div class="empty">No records yet. An equal BM sheet and breakdown is saved here.</div>'; return; }
  var tot = function (r, k) { return r.labs[k] ? r.labs[k].bm : null; };
  box.innerHTML = '<div class="tbl"><table><thead><tr><th>Payout date</th><th class="r">Almokhtabar</th><th class="r">Alborg</th><th class="r">Total</th><th class="r">Lines</th><th>Saved by</th><th>Saved at</th><th></th></tr></thead><tbody>' +
    rows.map(function (r) {
      var lines = Object.keys(r.labs).reduce(function (s, k) { return s + r.labs[k].lines; }, 0);
      var total = Object.keys(r.labs).reduce(function (s, k) { return s + r.labs[k].bm; }, 0);
      return '<tr><td>' + E.dmy(r.payout) + '</td>' + cell(tot(r, 'MOK')) + cell(tot(r, 'BORG')) + cell(total) + '<td class="r num">' + lines + '</td>' +
        '<td>' + esc(r.by) + '</td><td class="num">' + esc(r.at) + '</td><td class="r"><button class="btn sm bm" type="button" data-act="run-bm" data-id="' + esc(r.runId) + '">BM</button> ' +
        '<button class="btn sm" type="button" data-act="run-bd" data-id="' + esc(r.runId) + '">BD</button></td></tr>';
    }).join('') + '</tbody></table></div>';
}
function renderHeader() {
  var on = signedIn();
  $('#acct').classList.toggle('on', on);
  $('#acctText').textContent = on ? (S.auth.email || 'Signed in') : S.store ? 'Sign in' : 'Team records';
}
function render() { renderFiles(); renderResult(); renderRecords(); renderHeader(); }
function tsv(f) {
  return monthRuns().slice().reverse().map(function (r) {
    return [E.dmy(r.payout), r.labs.MOK ? f(r.labs.MOK) : '', r.labs.BORG ? f(r.labs.BORG) : ''].join('\t');
  }).join('\n');
}
function toggleTheme() {
  var root = document.documentElement, cur = root.getAttribute('data-theme') ||
    (window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  var next = cur === 'dark' ? 'light' : 'dark', ui = lsGet('kfo.ui') || {};
  root.setAttribute('data-theme', next); ui.theme = next; lsSet('kfo.ui', ui);
}

/* ------------------------------------------------------------------ */
/*  Events                                                              */
/* ------------------------------------------------------------------ */
document.addEventListener('click', function (e) {
  var b = e.target.closest('[data-act]'); if (!b || b.disabled) return;
  var act = b.dataset.act, r = S.res;
  if (b.tagName === 'A') e.preventDefault();
  if (act === 'remove') { S.files.splice(+b.dataset.i, 1); if (!S.files.length) S.payoutTouched = false; recompute(); }
  else if (act === 'clear') { S.files = []; S.payoutTouched = false; recompute(); }
  else if (act === 'dl-bm' && r && r.equal) download(E.bmXlsx(r.bm), fileName('bm', S.payout));
  else if (act === 'dl-bd' && r && r.equal) download(E.bdXlsx(E.breakdownRows(r)), fileName('bd', S.payout));
  else if (act === 'copy-bd' && r && r.equal) copy(['MerchantID\tStoreName\tamount'].concat(E.breakdownRows(r).map(function (x) { return x.MerchantID + '\t' + x.StoreName + '\t' + E.plain(x.amount); })).join('\n'), 'Breakdown');
  else if (act === 'save') save();
  else if (act === 'setup' || act === 'account') { if (act === 'account' && S.store && !signedIn()) signIn(false); else openSetup(); }
  else if (act === 'setup-close') $('#setup').hidden = true;
  else if (act === 'setup-save') saveSetup();
  else if (act === 'setup-reset') { if (S.auth) S.auth.signOut(); S.cfg = {}; lsSet('idh.cfg', {}); wire(); $('#setup').hidden = true; render(); }
  else if (act === 'create-sheet') createSheet();
  else if (act === 'team-link') { if (S.cfg.clientId && S.cfg.sheetId) copy(teamLink(), 'Team link'); }
  else if (act === 'signin') signIn(false);
  else if (act === 'signin-other') signIn(true);
  else if (act === 'refresh') loadRuns();
  else if (act === 'copy-lines') copy(tsv(function (x) { return x.lines; }), 'Lines');
  else if (act === 'copy-amounts') copy(tsv(function (x) { return E.plain(x.bm); }), 'Amounts');
  else if (act === 'run-bm' || act === 'run-bd') {
    var run = (S.runs || []).filter(function (x) { return x.runId === b.dataset.id; })[0];
    if (run) runFiles(run, act === 'run-bm' ? 'bm' : 'bd');
  }
  else if (act === 'theme') toggleTheme();
});
$('#pick').addEventListener('change', function (e) { addFiles(e.target.files); e.target.value = ''; });
var drop = $('#drop');
['dragenter', 'dragover'].forEach(function (t) { drop.addEventListener(t, function (e) { e.preventDefault(); drop.classList.add('over'); }); });
['dragleave', 'drop'].forEach(function (t) { drop.addEventListener(t, function (e) { e.preventDefault(); drop.classList.remove('over'); }); });
drop.addEventListener('drop', function (e) { addFiles(e.dataTransfer.files); });
$('#payout').addEventListener('change', function (e) { S.payout = e.target.value; S.payoutTouched = true; render(); });
$('#month').addEventListener('change', function (e) { S.month = e.target.value; renderRecords(); });
$('#setup').addEventListener('click', function (e) { if (e.target.id === 'setup') $('#setup').hidden = true; });
document.addEventListener('keydown', function (e) { if (e.key === 'Escape') $('#setup').hidden = true; });

S.cfg = readConfig(); wire(); render();
})();
