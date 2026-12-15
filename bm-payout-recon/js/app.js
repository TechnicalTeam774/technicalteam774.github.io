/* BM Payout Recon — the page. The logic is in recon.js. */
(function () {
'use strict';
var $ = function (id) { return document.getElementById(id); };
var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
var M = BPR.money;
var NAMES = 'bmpr.names.v1';   // MID → store name, learned from every file read here
var files = { stmt: [], base: null, audit: [], ret: [] }, books = { stmt: [], base: null, audit: [], ret: [] }, res = null, dayTouched = false, busy = 0;

function names() { try { return JSON.parse(localStorage.getItem(NAMES)) || {}; } catch (e) { return {}; } }
function saveNames(n) { var o = names(), add = 0; for (var k in n) if (!o[k]) { o[k] = n[k]; add++; } if (add) localStorage.setItem(NAMES, JSON.stringify(o)); }

async function load(key, list) {
  var arr = Array.prototype.slice.call(list || []);
  var info = $('i' + key.charAt(0).toUpperCase() + key.slice(1));
  info.textContent = arr.length ? 'Reading…' : '';
  busy++; calc();
  try {
    var read = await Promise.all(arr.map(function (f) { return SHEET.read(f).then(function (b) { b.file = f; return b; }); }));
    if (key === 'base') {
      files.base = arr[0] || null; books.base = read[0] || null;
      if (files.base) files.baseBuf = await files.base.arrayBuffer();
      if (books.base && !dayTouched) { var d = BPR.dayOfBase(books.base); if (d) $('day').value = d; }
    } else { files[key] = arr; books[key] = read; }
    info.textContent = arr.map(function (f) { return f.name; }).join(' · ');
  } catch (e) {
    info.textContent = 'Could not read: ' + (e.message || e);
    if (key === 'base') { files.base = null; books.base = null; } else books[key] = [];
  }
  busy--; calc();
}

function calc() {
  var notes = [], day = $('day').value;
  res = null;
  if (!books.stmt.length) notes.push('Add the bank statement.');
  if (!books.base) notes.push('Add the transfers file of the day.');
  if (!books.audit.length) notes.push('Add the Audit Logs.');
  if (!day) notes.push('Pick the transaction date.');
  if (busy) notes = ['Reading the files…'];
  if (!notes.length) {
    res = BPR.run({ day: day, statements: books.stmt, base: books.base, audit: books.audit, returns: books.ret, names: names() });
    saveNames(res.names);
  }
  $('notes').innerHTML = notes.length ? '<div class="k-note">' + esc(notes.join(' ')) + '</div>'
    : res.warn.map(function (w) { return '<div class="k-note warn">' + esc(w.text) + '</div>'; }).join('');
  $('download').disabled = !res;
  $('outName').textContent = res ? BPR.fileName(day) : '';
  draw();
}

function grid(rows, cols) {
  if (!rows.length) return '<div class="k-card-b k-sm k-faint">None</div>';
  return '<table class="k-table"><thead><tr>' + cols.map(function (c) { return '<th' + (c.n ? ' class="k-n"' : '') + '>' + esc(c.h) + '</th>'; }).join('') + '</tr></thead><tbody>' +
    rows.map(function (r) { return '<tr>' + cols.map(function (c) { var v = c.f(r); return '<td' + (c.n ? ' class="k-n"' : c.d ? ' class="bp-desc"' : '') + '>' + v + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table>';
}
var midCell = function (r) { return r.mid === 'Missing MID' ? '<span class="k-badge k-badge-warn">Missing MID</span>' : esc(r.mid) + (r.twin ? ' <span class="k-badge k-badge-warn">check</span>' : ''); };
var COLS = [
  { h: 'MID', f: midCell }, { h: 'Store Name', f: function (r) { return esc(r.store); } }, { h: 'Amount', n: 1, f: function (r) { return M(r.amt); } },
  { h: 'Bank line', d: 1, f: function (r) { return esc(r.line.when + ' · ' + r.line.desc); } }
];

function draw() {
  $('result').hidden = !res;
  if (!res) return;
  var s = res.sums, diff = res.total - s.rtn - s.credited - s.out;
  $('sum').innerHTML = [
    ['Credits on ' + res.day, M(res.total), ''],
    ['RTN', M(s.rtn), res.rtn.length + ' lines'],
    ['Credited Amounts', M(s.credited), res.credited.length + ' lines'],
    ['Left out', M(s.out), res.out.length + ' lines'],
    ['Difference', M(diff), diff === 0 ? 'Ties out' : 'Does not tie']
  ].map(function (k) { return '<div><div class="k-eyebrow">' + esc(k[0]) + '</div><div class="v">' + k[1] + '</div><div class="k-sm k-faint">' + esc(k[2]) + '</div></div>'; }).join('');
  $('cRtn').textContent = res.rtn.length; $('cCr').textContent = res.credited.length; $('cEx').textContent = res.out.length;
  $('tRtn').innerHTML = grid(res.rtn, COLS);
  $('tCr').innerHTML = grid(res.credited, COLS);
  $('tEx').innerHTML = grid(res.out, [{ h: 'Why', f: function (r) { return esc(r.why); } }, { h: 'Amount', n: 1, f: function (r) { return M(r.amt); } }, COLS[3]]);
}

async function download() {
  if (!res || !files.baseBuf) return;
  var btn = $('download'); btn.disabled = true;
  try {
    var out = await BPR.append(files.baseBuf, BPR.tabsOf(res)), name = BPR.fileName(res.day);
    var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
    KFO.log('Download', name + ': RTN ' + res.rtn.length + ' = ' + M(res.sums.rtn) + ' · Credited ' + res.credited.length + ' = ' + M(res.sums.credited));
    KFO.toast('Downloaded ' + name);
  } catch (e) { KFO.toast(e.message || String(e)); }
  btn.disabled = false;
}

$('fStmt').addEventListener('change', function (e) { load('stmt', e.target.files); });
$('fBase').addEventListener('change', function (e) { load('base', e.target.files); });
$('fAudit').addEventListener('change', function (e) { load('audit', e.target.files); });
$('fRet').addEventListener('change', function (e) { load('ret', e.target.files); });
$('day').addEventListener('change', function () { dayTouched = true; calc(); });
$('download').addEventListener('click', download);
KFO.mountToggles('#toggles', { lang: false });
calc();
})();
