/* BM Payout Recon — the page. The logic is in recon.js. */
(function () {
'use strict';
var $ = function (id) { return document.getElementById(id); };
var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
var M = BPR.money;
var NAMES = 'bmpr.names.v1';   // MID → store name, learned from every file read here
var files = { stmt: [], base: [], audit: [], ret: [] }, books = { stmt: [], base: null, audit: [], ret: [] }, res = null, busy = 0;

function names() { try { return JSON.parse(localStorage.getItem(NAMES)) || {}; } catch (e) { return {}; } }
function saveNames(n) { var o = names(), add = 0; for (var k in n) if (!o[k]) { o[k] = n[k]; add++; } if (add) localStorage.setItem(NAMES, JSON.stringify(o)); }

/** one box: the files that are read stay until removed; the transfers file is one, a new one takes its place */
var MULTI = { stmt: 1, ret: 1 }, SLOT = {}, uid = 0;
async function load(key, list) {
  var arr = Array.prototype.slice.call(list || []); if (!MULTI[key]) arr = arr.slice(-1);
  var slot = SLOT[key]; slot.queue(arr); busy++; calc();
  await Promise.all(arr.map(async function (f) {
    var x = { id: ++uid, file: f, name: f.name, size: f.size };
    try {
      x.book = await slot.read(f); x.book.file = f;
      if (key === 'base') x.buf = await f.arrayBuffer();
    } catch (e) { if (e.code === 'cancelled') return; x.err = UP.why(e); }
    var same = files[key].filter(function (y) { return y.name === f.name && y.size === f.size; });
    files[key] = MULTI[key] ? files[key].filter(function (y) { return same.indexOf(y) < 0; }).concat(x) : [x];
  }));
  busy--; sync(key);
  if (key === 'base' && books.base) BPDAYS.suggest(BPR.daysOfBase(books.base));
  await READER.breathe(); calc();
}
function sync(key) {
  var ok = files[key].filter(function (x) { return !x.err; }), b = ok.map(function (x) { return x.book; });
  if (key === 'base') { books.base = b[0] || null; files.baseBuf = ok[0] ? ok[0].buf : null; } else books[key] = b;
  SLOT[key].paint(files[key]);
}
[['stmt', 'Bank statement', 'Statement .xls, one or more'], ['base', 'Transfers file', 'transfers_….xlsx. The output keeps it as it is.'],
 ['audit', 'Audit Logs', 'Manual Operations .xlsx'], ['ret', 'Return transfers (optional)', 'TRANSFERS export, older REC or transfers files']].forEach(function (x) {
  var k = x[0], K = k.charAt(0).toUpperCase() + k.slice(1);
  SLOT[k] = UP.slot($('d' + K), { title: x[1], sub: x[2], listId: 'i' + K, onFiles: function (l) { load(k, l); },
    onRemove: function (id) { files[k] = files[k].filter(function (y) { return y.id !== id; }); sync(k); calc(); } });
});
/** the headers say which box a file belongs to; of the files with transfers, transfers_… is the one that goes out */
async function whichBox(f) {
  var d = await READER.read(f, { max: 40 }), has = function (need) { return d.sheets.some(function (s) { return s.rows.some(function (r) {
    var h = (r || []).map(function (c) { return String(c == null ? '' : c).trim().toLowerCase(); });
    return need.every(function (n) { return n.some(function (a) { return h.indexOf(a) >= 0; }); }); }); }); };
  if (has([['transfer id'], ['mid', 'merchant id']])) return /^transfers_.*\.xlsx$/.test(f.name) ? 'base' : 'ret';
  if (has([['description'], ['credit'], ['transaction date/time', 'transaction date']])) return 'stmt';
  if (has([['mid', 'merchant id'], ['amount'], ['value date']])) return 'audit';
  return null;
}
UP.sorter({ button: $('upAll'), slots: SLOT, detect: whichBox });

function calc() {
  var notes = [], days = BPDAYS.days();
  res = null;
  if (!books.stmt.length) notes.push('Add the bank statement.');
  if (!books.base) notes.push('Add the transfers file.');
  if (!books.audit.length) notes.push('Add the Audit Logs.');
  if (!days.length) notes.push('Pick the days.');
  if (busy) notes = ['Reading the files…'];
  if (!notes.length) {
    res = BPR.run({ days: days, statements: books.stmt, base: books.base, audit: books.audit, returns: books.ret, names: names() });
    saveNames(res.names);
  }
  $('notes').innerHTML = notes.length ? '<div class="k-note">' + esc(notes.join(' ')) + '</div>'
    : fileDays(days).concat(res.warn).map(function (w) { return '<div class="k-note warn">' + esc(w.text) + '</div>'; }).join('');
  $('download').disabled = !res;
  $('outName').textContent = res ? BPR.fileName(days) : '';
  draw();
}

/** the transfers file and the picked days must be the same period */
function fileDays(days) {
  var f = BPR.daysOfBase(books.base), more = f.filter(function (d) { return days.indexOf(d) < 0; }), out = [];
  if (more.length) out.push({ text: 'The transfers file also has ' + BPR.daysText(more) + ', not picked above.' });
  var less = days.filter(function (d) { return f.indexOf(d) < 0; });
  if (f.length && less.length) out.push({ text: 'The transfers file has no transfers for ' + BPR.daysText(less) + '.' });
  return out;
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
    ['Credits on ' + BPR.daysText(res.days), M(res.total), ''],
    ['RTN', M(s.rtn), res.rtn.length + ' lines'],
    ['Credited Amounts', M(s.credited), res.credited.length + ' lines'],
    ['Left out', M(s.out), res.out.length + ' lines'],
    ['Difference', M(diff), diff === 0 ? 'Ties out' : 'Does not tie']
  ].map(function (k) { return '<div><div class="k-eyebrow">' + esc(k[0]) + '</div><div class="v">' + k[1] + '</div><div class="k-sm k-faint">' + esc(k[2]) + '</div></div>'; }).join('');
  var D = function (k) { return function (r) { return M(r[k]); }; };
  $('byDay').hidden = res.days.length < 2;
  $('tDay').innerHTML = res.days.length < 2 ? '' : grid(res.byDay, [{ h: 'Day', f: function (r) { return esc(BPDAYS.name(r.day)); } }, { h: 'Credits', n: 1, f: D('total') }, { h: 'RTN', n: 1, f: D('rtn') },
    { h: 'Credited Amounts', n: 1, f: D('credited') }, { h: 'Left out', n: 1, f: D('out') }, { h: 'Difference', n: 1, f: function (r) { return M(r.total - r.rtn - r.credited - r.out); } }]);
  $('cRtn').textContent = res.rtn.length; $('cCr').textContent = res.credited.length; $('cEx').textContent = res.out.length;
  $('tRtn').innerHTML = grid(res.rtn, COLS);
  $('tCr').innerHTML = grid(res.credited, COLS);
  $('tEx').innerHTML = grid(res.out, [{ h: 'Why', f: function (r) { return esc(r.why); } }, { h: 'Amount', n: 1, f: function (r) { return M(r.amt); } }, COLS[3]]);
}

async function download() {
  if (!res || !files.baseBuf) return;
  var btn = $('download'); btn.disabled = true;
  try {
    var out = await BPR.append(files.baseBuf, BPR.tabsOf(res)), name = BPR.fileName(res.days);
    var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
    KFO.log('Download', name + ': RTN ' + res.rtn.length + ' = ' + M(res.sums.rtn) + ' · Credited ' + res.credited.length + ' = ' + M(res.sums.credited));
    BPDAYS.done(res);
    KFO.toast('Downloaded ' + name);
  } catch (e) { KFO.toast(e.message || String(e)); }
  btn.disabled = false;
}

BPDAYS.mount(calc);
$('download').addEventListener('click', download);
KFO.mountToggles('#toggles', { lang: false });
calc();
})();
