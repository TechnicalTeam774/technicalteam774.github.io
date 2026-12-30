/* NBE Recon · weekend (several days together)
   The team reconciles day by day, but Thursday, Friday and Saturday are
   reconciled together. When the merchant statement holds more than one
   statement date, this card adds up every MID over all those days (statement
   side) and over their bank value dates (bank side), so a MID the bank paid
   on another day of the same weekend is not left as a difference.
   It also says when the merchant name in the bank line is not the name in the
   merchant statement. The day-by-day cards stay below it, unchanged.
   Uses S.last from the page (window.NBE.reconcile()). */
(function () {
  'use strict';
  if (!window.NBE) return;
  var $ = function (i) { return document.getElementById(i); };
  var dd = NBE.dd, fm = function (c) { return c === null || c === undefined ? '—' : KFO.money(c / 100); };
  var signed = function (c) { return c > 0 ? '+' + fm(c) : c < 0 ? '−' + fm(-c) : fm(0); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (m) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m]; }); };
  var norm = function (s) { return String(s || '').toUpperCase().replace(/[^A-Z0-9\u0600-\u06FF]/g, ''); };
  var LAB = { ours: ['warn', 'Received, not in Kashier’s export'], ok: ['ok', 'Matched'], unpaid: ['bad', 'Not paid by the bank'], bank: ['warn', 'Missing from merchant statement'], diff: ['bad', 'Amount differs'], nocover: ['mute', 'Not in bank statement'] };
  var ORD = { ours: -1, unpaid: 0, diff: 1, bank: 2, nocover: 3, ok: 4 };
  var last = null;

  /** the bank cuts long names: two names are the same when one starts with the other */
  function sameName(a, b) { a = norm(a); b = norm(b); if (!a || !b) return true; var n = Math.min(a.length, b.length, 18); return a.slice(0, n) === b.slice(0, n); }

  function combine(L) {
    var res = L.res, by = {}, sds = [], vds = [], covered = res.filter(function (R) { return R.covered; }).length;
    res.forEach(function (R) {
      sds.push(R.sd); vds.push(R.vd);
      R.lines.forEach(function (l) {
        var g = by[l.mid] || (by[l.mid] = { mid: l.mid, raw: l.raw, ms: null, bank: null, cr: 0, n: 0, bnames: {}, mnames: {}, days: [], tx: [], credits: [], ours: 0 });
        if (l.ms !== null) g.ms = (g.ms || 0) + l.ms;
        if (l.bank !== null) g.bank = (g.bank || 0) + l.bank;
        if (l.st === 'ours') { g.ours += l.diff; g.oursHint = l.hint; }
        g.cr += l.cr; g.n += l.n;
        l.tx.forEach(function (t) { var nm = t.bname || t.kname; if (nm) g.mnames[nm] = 1; g.tx.push(t); });   /* Kashier's export: the matched merchant's name */
        l.credits.forEach(function (c) { if (c.name) g.bnames[c.name] = 1; g.credits.push(c); });
        g.days.push({ sd: R.sd, st: l.st });
      });
    });
    var lines = Object.keys(by).map(function (k) {
      var g = by[k], st;
      if (!covered) st = 'nocover';
      else if (g.ms !== null && g.bank !== null) st = g.ms === g.bank ? 'ok' : 'diff';
      else st = g.ms !== null ? 'unpaid' : 'bank';
      g.diff = (g.ms || 0) - (g.bank || 0);
      if (g.ours && g.diff === g.ours && (st === 'diff' || st === 'bank')) st = 'ours';   /* the whole difference is rows already received (js/recv-nbe.js) */
      g.st = st;
      var bn = Object.keys(g.bnames), mn = Object.keys(g.mnames);
      g.bname = bn[0] || mn[0] || '';
      g.nameOff = bn.length && mn.length && !bn.some(function (b) { return mn.some(function (m) { return sameName(b, m); }); }) ? { bank: bn.join(' · '), ms: mn.join(' · ') } : null;
      var off = g.days.filter(function (d) { return d.st !== 'ok' && d.st !== 'nocover'; });
      var h = '';
      if (st === 'ours') h = g.oursHint;
      else if (st === 'ok' && off.length) h = 'Matched over the ' + res.length + ' days: the bank paid it on another day of the same period (' + off.map(function (d) { return dd(d.sd); }).join(', ') + ').';
      else if (st === 'diff') h = g.cr && Math.abs(g.diff) === Math.abs(g.cr) ? 'The difference equals the refunds (negative lines) in the statements: ' + fm(Math.abs(g.cr)) + '.' : g.diff > 0 ? 'Over the ' + res.length + ' days the bank paid ' + fm(g.diff) + ' less than the statements.' : 'Over the ' + res.length + ' days the bank paid ' + fm(-g.diff) + ' more than the statements.';
      else if (st === 'unpaid') h = 'In the statements of ' + g.days.filter(function (d) { return d.st === 'unpaid' || d.st === 'diff'; }).map(function (d) { return dd(d.sd); }).join(', ') + ', no settlement on any of the value dates.';
      else if (st === 'bank') h = 'The bank settled it, but it is in none of the ' + res.length + ' merchant statements.';
      if (g.nameOff) h += (h ? ' ' : '') + 'Name differs: bank “' + g.nameOff.bank + '”, statement “' + g.nameOff.ms + '”.';
      g.hint = h;
      return g;
    });
    lines.sort(function (a, b) { return ORD[a.st] - ORD[b.st] || (a.raw < b.raw ? -1 : a.raw > b.raw ? 1 : 0); });
    var count = { ok: 0, unpaid: 0, bank: 0, diff: 0, nocover: 0, ours: 0 }; lines.forEach(function (l) { count[l.st]++; });
    var msNet = res.reduce(function (a, R) { return a + R.msNet; }, 0), bankNet = res.reduce(function (a, R) { return a + R.bankNet; }, 0);
    var tieMs = lines.reduce(function (a, l) { return a + (l.ms || 0); }, 0), tieBk = lines.reduce(function (a, l) { return a + (l.bank || 0); }, 0);
    return { ch: L.ch, sds: sds, vds: vds, lines: lines, count: count, msNet: msNet, bankNet: bankNet, tied: tieMs === msNet && tieBk === bankNet, covered: covered, days: res.length,
      names: lines.filter(function (l) { return l.nameOff; }).length };
  }

  function card(W) {
    var c = W.count, exc = c.unpaid + c.bank + c.diff, all = W.lines.length;
    var span = dd(W.sds[0]) + ' → ' + dd(W.sds[W.sds.length - 1]);
    var badge = !W.covered ? '<span class="k-badge k-badge-mute">Bank statement doesn’t cover these days</span>' : exc ? '<span class="k-badge k-badge-bad">' + exc + ' to follow up</span>' : c.ours ? '' : '<span class="k-badge k-badge-ok">All matched</span>';
    if (c.ours) badge += '<span class="k-badge k-badge-warn">' + c.ours + ' received, not in Kashier’s export</span>';
    if (W.covered && W.covered < W.days) badge += '<span class="k-badge k-badge-warn">Bank covers ' + W.covered + ' of ' + W.days + ' days</span>';
    var st = function (k, v, m) { return '<div class="k-stat"><div class="k-k">' + esc(k) + '</div><div class="k-v">' + esc(v) + '</div><div class="k-m">' + esc(m || '') + '</div></div>'; };
    var h = '<div class="k-card" id="nbWkCard"><div class="k-card-h"><div><div class="k-eyebrow">' + esc(NBE.CH[W.ch].name) + ' · ' + W.days + ' days together (weekend)</div><h2 style="margin-top:2px;font-size:15px">' + esc(span) + '</h2></div>' + badge +
      '<span class="k-spacer"></span><button class="k-btn k-btn-sm" type="button" id="wkXl">Download (Excel)</button></div>';
    h += '<div class="k-card-b"><div class="k-stats">' +
      st('Merchant statements', fm(W.msNet), W.sds.map(dd).join(' + ')) +
      st('Bank settlements', fm(W.bankNet), 'value dates ' + W.vds.map(dd).join(' + ')) +
      st('Difference', signed(W.msNet - W.bankNet), 'statements − bank') +
      st('MIDs matched', c.ok + ' / ' + all, exc ? c.unpaid + ' not paid · ' + c.diff + ' differ · ' + c.bank + ' missing from statement' : (W.covered ? 'nothing to follow up' : '')) + '</div>' +
      '<div class="k-sm k-faint" style="margin-top:10px">' + (W.tied ? 'Tie-out: the MID totals add up to the day cards below (' + fm(W.msNet) + ' and ' + fm(W.bankNet) + ').' : 'Tie-out does not add up to the day cards — tell the team.') +
      (W.names ? ' · ' + W.names + ' MID' + (W.names > 1 ? 's have' : ' has') + ' a different name in the bank line.' : '') + '</div></div>';
    /* the bank emails for the whole period, ready: one per kind, every day's lines in one sheet (js/mail-nbe.js) */
    var mc = mailCases(W);
    if (mc.length && window.NBEMail) {
      var plan = NBEMail.planFor(mc);
      h += '<div class="k-card-h" style="border-top:1px solid var(--k-line)"><b style="font-size:13.5px">Email to the bank · all ' + W.days + ' days</b><span class="k-spacer"></span>' +
        '<button class="k-btn k-btn-sm" type="button" id="wkDl">Download ' + (plan.length > 1 ? plan.length + ' sheets' : 'the sheet') + '</button>' +
        '<button class="k-btn k-btn-sm k-btn-primary" type="button" id="wkMail">Email the bank</button></div><div class="k-card-b" style="padding-top:0">' +
        plan.map(function (g) { return '<div class="k-sm"><span class="k-badge k-badge-' + (g.type === 'bank' ? 'warn' : 'bad') + '">' + esc(g.kind.title) + '</span> <b>' + esc(g.subject) + '</b> · ' + g.lines.length + ' line' + (g.lines.length > 1 ? 's' : '') + ' · attached: ' + esc(g.file) + '</div>'; }).join('') +
        (c.diff ? '<div class="k-sm k-faint">' + c.diff + ' MID' + (c.diff > 1 ? 's' : '') + ' with an amount difference ' + (c.diff > 1 ? 'are' : 'is') + ' not in these emails (the team has no email for that case).</div>' : '') + '</div>';
    }
    h += NBE.cbHtml((lastRes || []).reduce(function (a, R) { return a.concat(NBE.cbOf(R)); }, []));   /* POS chargebacks of all the days */
    var ex = W.lines.filter(function (l) { return l.st !== 'ok' || l.nameOff || /another day/.test(l.hint); });
    var tbl = function (list) {
      return '<div class="k-tablewrap"><table class="k-table"><thead><tr><th>MID</th><th>Merchant</th><th>Status</th><th class="k-n">Statements</th><th class="k-n">Bank</th><th class="k-n">Difference</th><th>What we found</th></tr></thead><tbody>' +
        list.map(function (l) { var b = LAB[l.st]; return '<tr><td class="k-num">' + esc(l.raw) + '</td><td>' + esc(l.bname || '—') + '</td><td><span class="k-badge k-badge-' + b[0] + '">' + b[1] + '</span></td><td class="k-n">' + fm(l.ms) + '</td><td class="k-n">' + fm(l.bank) + '</td><td class="k-n">' + (l.ms === null || l.bank === null ? '—' : signed(l.diff)) + '</td><td class="nb-hint">' + esc(l.hint) + '</td></tr>'; }).join('') + '</tbody></table></div>';
    };
    if (ex.length) h += '<div class="k-card-h" style="border-top:1px solid var(--k-line)"><b style="font-size:13.5px">To look at over the ' + W.days + ' days</b></div>' + tbl(ex);
    h += '<details class="nb-more"><summary>All MIDs over the ' + W.days + ' days (' + all + ')</summary>' + tbl(W.lines) + '</details></div>';
    h += '<div class="k-eyebrow" style="margin:18px 0 8px">Day by day</div>';
    return h;
  }

  /* one case per day for each MID still missing over the whole period (paid on another day of the period = not sent) */
  function mailCases(W) {
    var want = {}; W.lines.forEach(function (l) { if (l.st === 'bank' || l.st === 'unpaid') want[l.mid] = l.st; });
    var out = [];
    (lastRes || []).forEach(function (R) {
      R.lines.forEach(function (l) { if (want[l.mid] && l.st === want[l.mid]) out.push({ ch: W.ch, sd: R.sd, vd: R.vd, mid: l.mid, raw: l.raw, type: l.st, key: W.ch + '|' + R.sd + '|' + l.mid, line: l }); });
    });
    return out;
  }
  var lastRes = null;
  async function download() {
    var W = last; if (!W) return;
    var v = function (c) { return c === null ? '' : c / 100; };
    var span = W.sds.map(function (d) { return dd(d); }).join(' + ');
    var rows = W.lines.map(function (l) { return [span, LAB[l.st][1], l.raw, l.bname, l.nameOff ? l.nameOff.bank : '', l.nameOff ? l.nameOff.ms : '', v(l.ms), v(l.bank), l.ms === null || l.bank === null ? '' : l.diff / 100, l.n, l.hint]; });
    var name = 'NBE ' + NBE.CH[W.ch].name + ' weekend recon ' + W.sds[0] + ' to ' + W.sds[W.sds.length - 1] + '.xlsx';
    var cbt = NBE.cbTab(lastRes || []);
    await SHEET.writeZ([{ name: 'Weekend', head: ['Statement dates', 'Status', 'MID', 'Merchant', 'Name in bank line (if different)', 'Name in statement (if different)', 'Statements (EGP)', 'Bank (EGP)', 'Difference (EGP)', 'Transactions', 'What we found'], rows: rows, plain: true }].concat(cbt.rows.length ? [cbt] : []), name);
    KFO.log('Weekend recon file', NBE.CH[W.ch].name + ' · ' + span + ' · ' + W.lines.length + ' MIDs · statements ' + fm(W.msNet) + ' · bank ' + fm(W.bankNet));
  }

  window.NBWK = {
    combine: combine,
    /** html for the top of the results when there is more than one statement date */
    html: function (L) { last = null; lastRes = null; if (!L || !L.res || L.res.length < 2) return ''; lastRes = L.res; last = combine(L); return card(last); },
    wire: function () {
      var b = $('wkXl'); if (b) b.addEventListener('click', download);
      if ($('wkDl')) $('wkDl').addEventListener('click', function () { NBEMail.download(mailCases(last)); });
      if ($('wkMail')) $('wkMail').addEventListener('click', function () { NBE.openMail(mailCases(last)); });
    },
    mailCases: function () { return last ? mailCases(last) : []; },
    last: function () { return last; }
  };
})();
