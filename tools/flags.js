/* =====================================================================
   Kashier Financial Ops — the Flags page of the portal (#flags)
   Every flag the team uploaded, from the database (database/005, flags):
   Banque Misr (Flags Check) and NBE (NBE Reconciliation), POS and Online.
   Read-only here; the tools set the status when they check a flag.
   A flag that was settled and copied to the year's "Flags" sheet keeps only
   its key in the database (status Closed); its details are in that sheet.
   ===================================================================== */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var BANK = { 'rrn-check': 'Banque Misr', 'nbe-online': 'NBE' }, CHAN = { pos: 'POS', online: 'Online' };
  var STATUS = { open: ['Open', 'info'], missing: ['Owed', 'bad'], found: ['Settled', 'ok'], settled: ['Settled', 'ok'], wrong_tx: ['Wrong transaction ID', 'warn'], closed: ['Closed', ''] };
  var ALL = null, busy = false, wired = false;

  async function load() {
    if (busy) return; busy = true;
    $('fCount').textContent = 'Loading…';
    try {
      var out = [], page = 0, got;
      do {
        got = await KDB.select('flags', { select: 'tool,channel,fkey,fdate,amount,merchant,row,status,result,note,first_seen,checked_at,archived_at', order: 'fdate.desc', limit: 1000, offset: page * 1000 });
        out = out.concat(got); page++;
      } while (got.length === 1000 && page < 50);
      ALL = out;
    } catch (e) { ALL = []; $('fCount').textContent = e && (e.status === 404 || e.code === 'PGRST205') ? 'The flags table is not in the database yet.' : 'The database did not answer' + (e && e.status ? ' (' + e.status + ')' : '') + '.'; busy = false; return; }
    busy = false; paint();
  }
  function shown() {
    var b = $('fBank').value, c = $('fChan').value, s = $('fStat').value, q = $('fQ').value.trim().toLowerCase();
    return (ALL || []).filter(function (f) {
      if (b && f.tool !== b) return false;
      if (c && f.channel !== c) return false;
      if (s === 'live' ? ['open', 'missing', 'wrong_tx'].indexOf(f.status) < 0 : s && f.status !== s && !(s === 'found' && f.status === 'settled')) return false;
      if (q && (f.fkey + ' ' + (f.merchant || '') + ' ' + (f.amount == null ? '' : f.amount) + ' ' + JSON.stringify(f.row || {})).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
  }
  var where = function (f) { var r = f.result || {}; return r.sdate ? r.sdate + (r.how ? ' · ' + r.how : '') : r.correct_tx ? 'Right ID: ' + r.correct_tx : r.ktx ? 'Kashier ' + r.ktx : ''; };
  function paint() {
    var list = shown(), all = ALL || [];
    var n = function (st) { return all.filter(function (f) { return st.indexOf(f.status) >= 0; }).length; };
    var owed = all.filter(function (f) { return f.status === 'missing'; }).reduce(function (a, f) { return a + Number(f.amount || 0); }, 0);
    $('fStats').innerHTML = [['Open', n(['open'])], ['Owed by the bank', n(['missing']), KFO.money(owed) + ' EGP'], ['Wrong transaction ID', n(['wrong_tx'])], ['Settled / closed', n(['found', 'settled', 'closed'])]]
      .map(function (x) { return '<div class="k-stat"><div class="k-k">' + x[0] + '</div><div class="k-v">' + KFO.num(x[1]) + '</div>' + (x[2] ? '<div class="k-m">' + esc(x[2]) + '</div>' : '') + '</div>'; }).join('');
    $('fStats').style.marginBottom = '14px';
    $('fCount').textContent = KFO.num(list.length) + ' flag' + (list.length === 1 ? '' : 's') + (list.length > 500 ? ' · first 500 shown (CSV has all)' : '');
    $('fTable').innerHTML = list.length ? '<table class="k-table"><thead><tr><th>Date</th><th>Bank</th><th>Key</th><th>Merchant</th><th style="text-align:end">Amount</th><th>Status</th><th>Found in</th></tr></thead><tbody>' +
      list.slice(0, 500).map(function (f) {
        var st = STATUS[f.status] || [f.status, ''];
        return '<tr><td class="k-num">' + esc(f.fdate || '') + '</td><td>' + esc(BANK[f.tool] + ' ' + CHAN[f.channel]) + '</td><td class="k-num" style="word-break:break-all">' + esc(f.fkey) + '</td><td>' + esc(f.merchant || '') +
          '</td><td class="k-num" style="text-align:end">' + (f.amount == null ? '' : KFO.money(Number(f.amount))) + '</td><td><span class="k-dot ' + st[1] + '"></span> ' + esc(st[0]) + '</td><td>' + esc(where(f)) + '</td></tr>';
      }).join('') + '</tbody></table>' : '<div class="k-empty">No flags here yet. Flags uploaded in Flags Check or NBE Reconciliation show up here.</div>';
  }
  function csv() {
    var q = function (v) { v = v == null ? '' : String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    var lines = [['Date', 'Bank', 'Channel', 'Key', 'Merchant', 'Amount', 'Status', 'Found in', 'Note', 'First seen', 'Last checked'].join(',')].concat(shown().map(function (f) {
      return [f.fdate, BANK[f.tool], CHAN[f.channel], f.fkey, f.merchant, f.amount, (STATUS[f.status] || [f.status])[0], where(f), f.note, f.first_seen, f.checked_at].map(q).join(',');
    }));
    var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv' }));
    a.download = 'flags-' + KFO.cairo().slice(0, 10) + '.csv'; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  function render() {
    if (!wired) {
      wired = true;
      ['fBank', 'fChan', 'fStat'].forEach(function (id) { $(id).addEventListener('change', paint); });
      $('fQ').addEventListener('input', paint);
      $('fReload').addEventListener('click', load);
      $('fCsv').addEventListener('click', csv);
    }
    if (ALL === null) load(); else paint();
  }
  window.KFlags = { render: render, reload: load };
})();
