/* NBE Reconciliation · Clean bank statement
   The account statement as NBE's portal downloads it (Customer Id, Account
   Number, Opening/Closing Balance… above the table, one Amount column with
   Dr/Cr beside it) → the team's layout:
     Transaction Date · Value Date · Transaction Reference No. · Description ·
     Currency · Dr · Cr · Amount · Debit/Credit · Balance
   Rows stay in the bank's order. Nothing is added or dropped, and the file is
   plain (no colours, widths or number formats). The reference numbers are
   kept as text, so Excel cannot turn them into 7.82928E+15.
   Tie-out shown per file: Opening + Cr − Dr = Closing, and every row's
   balance follows from the row below it.
   Read in the browser only. Shown at the top of the Bank reconciliation tab. */
(function () {
  'use strict';
  var sec = document.getElementById('pRec');
  if (!sec || !window.SHEET) return;
  var $ = function (i) { return document.getElementById(i); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var ACCT = { '013': 'Online', '027': 'POS' };   /* last 3 digits of Kashier's NBE accounts */
  var nk = function (s) { return String(s == null ? '' : s).toLowerCase().replace(/[^a-z]/g, ''); };
  var two = function (n) { return (n < 10 ? '0' : '') + n; };
  var fm = function (c) { var s = c < 0 ? '-' : '', a = Math.abs(c), i = Math.floor(a / 100); return s + String(i).replace(/\B(?=(\d{3})+(?!\d))/g, ',') + '.' + two(a % 100); };
  var long = function (d) { return d ? two(d.getDate()) + ' ' + MON[d.getMonth()] + ' ' + d.getFullYear() : ''; };

  var card = document.createElement('div');
  card.className = 'k-card'; card.id = 'bsCard'; card.style.marginBottom = '16px';
  card.innerHTML = '<div class="k-card-h"><h3 style="margin:0">Clean bank statement</h3><span class="k-spacer"></span><span class="k-sm k-faint">NBE download → Dr / Cr layout · accounts 013 (Online) and 027 (POS)</span></div>' +
    '<div class="k-card-b"><label class="nb-drop" id="bsDrop"><input type="file" id="bsFile" multiple accept=".csv,.xlsx,.xls" aria-label="NBE account statement as downloaded">' +
    '<b>Add the statement as NBE downloads it</b><span class="k-sm k-faint">One or more files. Each comes back as one plain .xlsx named like BS 013 Online 17 Dec 2026.</span></label>' +
    '<div id="bsOut"></div></div>';
  sec.insertBefore(card, sec.firstChild);

  /* CSV as text: no number casting, so a reference like 0001… or 7829390263510010 stays exactly as the bank wrote it */
  function csvRows(text) {
    text = text.replace(/^\uFEFF/, '');
    var first = text.split('\n')[0], sep = first.split(';').length > first.split(',').length ? ';' : ',';
    var rows = [], row = [], cur = '', q = false;
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (q) { if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
      else if (ch === '"') q = true;
      else if (ch === sep) { row.push(cur.trim()); cur = ''; }
      else if (ch === '\n') { row.push(cur.trim()); rows.push(row); row = []; cur = ''; }
      else if (ch !== '\r') cur += ch;
    }
    if (cur !== '' || row.length) { row.push(cur.trim()); rows.push(row); }
    return rows;
  }
  async function rowsOf(file) {
    var buf = new Uint8Array(await file.arrayBuffer());
    if ((buf[0] === 0x50 && buf[1] === 0x4B) || (buf[0] === 0xD0 && buf[1] === 0xCF)) {
      var d = await SHEET.read(file), s = d.sheets[0];
      return (s ? s.rows : []).map(function (r) { return (r || []).map(function (v) { return v instanceof Date ? v : v == null ? '' : typeof v === 'number' ? v : String(v).trim(); }); });
    }
    return csvRows(new TextDecoder('utf-8').decode(buf));
  }

  /* 17 Dec 2026 · 17-Dec-26 · 17/12/2026 · 2026-12-17 · a Date · an Excel serial → local Date */
  function pdate(v) {
    if (v instanceof Date) return new Date(v.getFullYear(), v.getMonth(), v.getDate());
    if (typeof v === 'number') { if (v > 20000 && v < 80000) { var t = new Date(Math.round((v - 25569) * 864e5)); return new Date(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate()); } return null; }
    var s = String(v || '').trim(), m;
    if ((m = /^(\d{1,2})[\s\-\/.]+([A-Za-z]{3})[A-Za-z]*[\s\-\/.,]+(\d{2,4})$/.exec(s))) {
      var mo = MON.map(nk).indexOf(nk(m[2])); if (mo < 0) return null;
      var y = +m[3]; if (y < 100) y += 2000; return new Date(y, mo, +m[1]);
    }
    if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s))) return new Date(+m[1], +m[2] - 1, +m[3]);
    if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s))) return new Date(+m[3], +m[2] - 1, +m[1]);
    return null;
  }
  /* amount → integer piasters; '' → null */
  function cents(v) {
    if (typeof v === 'number') return Math.round(v * 100);
    var s = String(v == null ? '' : v).replace(/[^\d.\-]/g, '');
    if (s === '' || s === '-' || s === '.') return null;
    var n = Number(s); return isFinite(n) ? Math.round(n * 100) : null;
  }
  var refText = function (v) { return String(v == null ? "" : v).trim(); };

  function convert(name, rows) {
    var hi = -1;
    for (var i = 0; i < Math.min(rows.length, 40); i++) {
      var k = rows[i].map(nk);
      if (k.indexOf('transactiondate') >= 0 && k.indexOf('valuedate') >= 0) { hi = i; break; }
    }
    if (hi < 0) return { name: name, err: 'No “Transaction Date / Value Date” header in it. Is this the NBE account statement?' };
    var meta = {};
    rows.slice(0, hi).forEach(function (r) { var key = nk(r[0]); if (key) meta[key] = r[1] == null ? '' : r[1]; });
    var H = rows[hi].map(nk), col = function () { for (var j = 0; j < arguments.length; j++) { var x = H.indexOf(arguments[j]); if (x >= 0) return x; } return -1; };
    var c = { td: col('transactiondate'), vd: col('valuedate'), ref: col('transactionreferenceno', 'transactionreference', 'referenceno', 'reference'), desc: col('description'),
      cur: col('currency'), amt: col('amount'), dc: col('debitcredit'), dr: col('dr', 'debit'), cr: col('cr', 'credit'), bal: col('balance') };
    if (c.amt < 0 && (c.dr < 0 || c.cr < 0)) return { name: name, err: 'No Amount column (or Dr and Cr columns) in it.' };
    var out = [], bad = 0, sumCr = 0, sumDr = 0, bals = [];
    for (var r = hi + 1; r < rows.length; r++) {
      var row = rows[r]; if (!row || !row.some(function (v) { return v !== '' && v != null; })) continue;
      var td = pdate(row[c.td]), vd = pdate(row[c.vd]);
      var dcRaw = c.dc >= 0 ? String(row[c.dc] || '').trim() : '', amt, isCr;
      if (c.amt >= 0 && /^(c|d)/i.test(dcRaw)) { amt = Math.abs(cents(row[c.amt]) || 0); isCr = /^c/i.test(dcRaw); }
      else if (c.dr >= 0 && c.cr >= 0) { var a1 = cents(row[c.cr]), a2 = cents(row[c.dr]); isCr = !!a1; amt = Math.abs(isCr ? a1 : (a2 || 0)); }
      else { var a = cents(row[c.amt]); isCr = a > 0; amt = Math.abs(a || 0); }
      if (!td && !vd) { bad++; continue; }
      var bal = c.bal >= 0 ? cents(row[c.bal]) : null;
      if (isCr) sumCr += amt; else sumDr += amt;
      bals.push({ s: isCr ? amt : -amt, b: bal });
      out.push([td || vd, vd || td, refText(row[c.ref]), String(row[c.desc] == null ? '' : row[c.desc]), c.cur >= 0 ? String(row[c.cur] || '') : 'EGP',
        isCr ? null : amt / 100, isCr ? amt / 100 : null, amt / 100, isCr ? 'Cr' : 'Dr', bal == null ? null : bal / 100]);
    }
    /* the balance chain: each row's balance = the row below it + this row (the bank lists newest first) */
    var breaks = 0;
    for (var b = 0; b < bals.length - 1; b++) if (bals[b].b != null && bals[b + 1].b != null && bals[b + 1].b + bals[b].s !== bals[b].b) breaks++;
    var cents2 = function (v) { return cents(String(v || '').replace(/[A-Za-z]/g, '')); };
    var open = cents2(meta.openingbalance), close = cents2(meta.closingbalance);
    var acct = String(meta.accountnumber || '').replace(/\D/g, ''), l3 = acct.slice(-3), ch = ACCT[l3] || '';
    var to = pdate(meta.todate) || out.reduce(function (m, x) { return !m || x[0] > m ? x[0] : m; }, null), from = pdate(meta.fromdate);
    var file = 'BS ' + (l3 || 'NBE') + (ch ? ' ' + ch : '') + (to ? ' ' + long(to) : '') + '.xlsx';
    return { name: name, file: file, acct: acct, ch: ch, from: from, to: to, rows: out, cr: sumCr, dr: sumDr, open: open, close: close, breaks: breaks, bad: bad };
  }

  var DONE = [];
  function head() { return ['Transaction Date', 'Value Date', 'Transaction Reference No.', 'Description', 'Currency', 'Dr', 'Cr', 'Amount', 'Debit/Credit', 'Balance']; }
  function paint() {
    $('bsOut').innerHTML = DONE.map(function (x, i) {
      if (x.err) return '<div class="k-note bad" style="margin-top:12px">' + esc(x.name) + ': ' + esc(x.err) + '</div>';
      var tie = x.open != null && x.close != null ? x.open + x.cr - x.dr === x.close : null;
      var nCr = x.rows.filter(function (r) { return r[8] === 'Cr'; }).length;
      return '<div class="k-note' + (tie === false || x.breaks ? ' bad' : ' ok') + '" style="margin-top:12px;display:flex;gap:12px;align-items:center;flex-wrap:wrap">' +
        '<div style="min-width:0;flex:1 1 260px;overflow-wrap:anywhere"><b>' + esc(x.file) + '</b><br><span class="k-sm">' +
        (x.acct ? 'Account ending ' + esc(x.acct.slice(-4)) + (x.ch ? ' · ' + x.ch : '') + ' · ' : '') + (x.from ? long(x.from) + ' – ' : '') + long(x.to) + ' · ' + x.rows.length + ' rows (' + nCr + ' Cr, ' + (x.rows.length - nCr) + ' Dr)<br>' +
        (x.open != null ? 'Opening ' + fm(x.open) + ' + Cr ' + fm(x.cr) + ' − Dr ' + fm(x.dr) + ' = ' + fm(x.open + x.cr - x.dr) + (x.close != null ? (tie ? ' = Closing ✓' : ' ≠ Closing ' + fm(x.close) + ' ✗') : '') : 'Cr ' + fm(x.cr) + ' · Dr ' + fm(x.dr)) +
        ' · ' + (x.breaks ? x.breaks + ' row balance(s) do not follow ✗' : 'every row balance follows ✓') +
        (x.bad ? ' · ' + x.bad + ' row(s) without a date left out' : '') + '</span></div>' +
        '<button class="k-btn k-btn-primary" type="button" data-bs="' + i + '">Download</button></div>';
    }).join('');
  }
  $('bsOut').addEventListener('click', function (e) {
    var b = e.target.closest('[data-bs]'); if (!b) return;
    var x = DONE[+b.getAttribute('data-bs')]; if (!x || x.err) return;
    SHEET.write([{ name: 'Statement', head: head(), rows: x.rows, plain: true }], x.file);
    if (window.KFO && KFO.log) KFO.log('Clean bank statement', x.file + ' · ' + x.rows.length + ' rows · Cr ' + fm(x.cr) + ' · Dr ' + fm(x.dr));
  });
  async function take(files) {
    DONE = [];
    for (var i = 0; i < files.length; i++) {
      try { DONE.push(convert(files[i].name, await rowsOf(files[i]))); }
      catch (e) { DONE.push({ name: files[i].name, err: 'Could not read it (' + (e.message || e) + ').' }); }
    }
    paint();
  }
  $('bsFile').addEventListener('change', function () { var f = [].slice.call(this.files || []); this.value = ''; if (f.length) take(f); });
  var drop = $('bsDrop');
  drop.addEventListener('dragover', function (e) { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', function () { drop.classList.remove('over'); });
  drop.addEventListener('drop', function (e) { e.preventDefault(); drop.classList.remove('over'); var f = [].slice.call((e.dataTransfer && e.dataTransfer.files) || []); if (f.length) take(f); });

  window.NBEBS = { convert: convert, csvRows: csvRows, head: head };
})();
