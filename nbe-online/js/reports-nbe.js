/* NBE Reconciliation · Finance and Risk emails, read from the reconciliation
   After step 2 the tool already knows, for each statement day:
     Not matched  Kashier's NOT_MATCHED rows (count of MIDs and transactions)
     Chargebacks  bank statement debits whose description has a part that
                  starts with "CB", "Refund request" or "Visa Credit USD", less those already in the uploaded sheet (e.g. "Debit Batch EOD File-CB Master …",
                  "Misc Customer Debit-CB Master …"). They carry no MID.
   From that it prepares these emails, saved as Gmail drafts or sent from the
   user's Gmail after Send → Confirm send:
     Finance  "NBE POS|Online Reconciliation - DD Mon YYYY", the REC file
              attached exactly as it was uploaded, with the day's difference
              with the bank (MIDs not settled / settled less), the not
              matched MIDs and on the chargebacks still missing their MIDs.
     Risk     "Request for MIDs - POS|Online Chargeback Transactions DD Mon-YY"
              with "Request CB DD Mon YYYY POS|Online NBE.xlsx": Transaction
              Date, Value Date, Transaction Reference No., Description,
              Currency, Amount, MID (N/A). Plain cells, no formatting.
   Recipients are team data in the database (shared nbe-online/bank-contacts,
   keys finance and risk; own: true = use their cc only, not kashierCc). Owner/Admin can save them.
   Uses window.NBE, window.NBEMail (Gmail drafts), ../sheet.js, ../kit.js. */
(function () {
  'use strict';
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var $ = function (id) { return document.getElementById(id); };
  var R = { key: '', plan: [], busy: false };

  /* ---------- reading the reconciliation ---------- */
  /* a chargeback: a debit whose description, or a part of it after "-", starts with CB */
  /* also "Misc Customer Debit-Refund request 1282280879" (Jimy, 2026-12-15) */
  /* also "Visa Credit USD-161.98": a USD Visa chargeback debited in EGP (Jimy, 2026-12-21) */
  var CB = /(^|-)\s*(CB(?![A-Za-z])|Refund\s+request\b|Visa\s+Credit\s+USD\b)/i;
  var isCb = function (l) { return CB.test(String(l.desc || '')); };
  function read(last) {
    var days = (last && last.res) || [], out = { ch: last ? last.ch : '', sds: [], gaps: [], nmTx: 0, nmMids: [], nmTot: 0, cb: [], cbCr: 0 };
    var mids = {};
    days.forEach(function (D) {
      out.sds.push(D.sd);
      /* the day's difference (statement − bank) and the MIDs behind it, for the Finance email */
      if (D.covered) {
        var ex = (D.lines || []).filter(function (l) { return l.st === 'unpaid' || l.st === 'diff' || l.st === 'bank'; });
        var dif = (D.msNet || 0) - (D.bankNet || 0) - (D.lines || []).reduce(function (a, l) { return a + (l.st === 'ours' ? l.diff : 0); }, 0);   /* rows we left out are not Finance's difference (js/recv-nbe.js) */
        if (dif || ex.length) out.gaps.push({ sd: D.sd, vd: D.vd, dif: dif, lines: ex });
      }
      (D.nm || []).forEach(function (t) { out.nmTx++; out.nmTot += t.net || 0; var m = String(t.midRaw || t.mid || ''); if (m && !mids[m]) { mids[m] = 1; out.nmMids.push(m); } });
      (D.off || []).forEach(function (l) { if (!isCb(l)) return; if (l.amt < 0) out.cb.push({ sd: D.sd, line: l }); else out.cbCr++; });
    });
    /* chargebacks whose MIDs were already found and added to the reconciliation sheet are not asked for again */
    var found = cbInRec(out.ch, out.cb);
    out.cbFound = out.cb.filter(function (c, i) { return found[i]; });
    out.cb = out.cb.filter(function (c, i) { return !found[i]; });
    out.cbTot = out.cb.reduce(function (a, x) { return a - x.line.amt; }, 0);
    out.cbFoundTot = out.cbFound.reduce(function (a, x) { return a - x.line.amt; }, 0);
    return out;
  }
  /* A CB line ("…-CB Master 01112026 - AUTH (111111) - 1111") is found in the uploaded
     reconciliation sheet when one row there has a Kashier MID (MID-…), the same amount
     (sign ignored), and the card ending in the same 4 digits, the same AUTH code or the
     same refund request number.
     Each sheet row is used for one CB line only. */
  var KMID = /^MID-\d+-\d+$/i;
  function cbInRec(ch, cbs) {
    var hit = cbs.map(function () { return false; });
    if (!cbs.length || !window.NBE || !NBE.state.f[ch]) return hit;
    var rows = [];
    (NBE.state.f[ch].rm || []).forEach(function (fe) { ((fe.data && fe.data.sheets) || []).forEach(function (sh) { (sh.rows || []).forEach(function (r) {
      var cells = (r || []).map(function (v) { return v == null ? '' : v instanceof Date ? '' : String(v).trim(); });
      if (cells.some(function (v) { return KMID.test(v); })) rows.push(cells);
    }); }); });
    var used = {};
    cbs.forEach(function (c, i) {
      var d = String(c.line.desc || ''), amt = Math.abs(c.line.amt);
      var l4 = (/-\s*(\d{4})\s*$/.exec(d) || [])[1], auth = (/AUTH\s*\(\s*(\d+)\s*\)/i.exec(d) || [])[1], rq = (/Refund\s+request\s*(\d+)/i.exec(d) || [])[1];
      if (!l4 && !auth && !rq) return;
      for (var k = 0; k < rows.length; k++) {
        if (used[k]) continue;
        var r = rows[k];
        var sameAmt = r.some(function (v) { return /^-?[\d,]+(\.\d+)?( ?CR)?$/i.test(v) && Math.abs(NBE.cents(v)) === amt; });
        if (!sameAmt) continue;
        var key = r.some(function (v) { return (l4 && /\d{4}$/.test(v) && /[*xX]/.test(v) && v.slice(-4) === l4) || (auth && v.replace(/^0+/, '') === auth.replace(/^0+/, '')) || (rq && v === rq); });
        if (key) { used[k] = 1; hit[i] = true; return; }
      }
    });
    return hit;
  }

  /* ---------- wording, as the team writes it ---------- */
  var p3 = function (iso) { return String(iso || '').split('-'); };
  /* 09 Dec 2026 · 06 & 07 Dec 2026 · 30 Nov 2026 & 01 Dec 2026 (short: 09 Dec-26 · 06 & 07 Dec-26) */
  function days(sds, short) {
    var p = sds.map(p3), tail = function (x) { return MON[+x[1] - 1] + (short ? '-' + x[0].slice(2) : ' ' + x[0]); };
    if (!p.length) return '';
    var same = p.every(function (x) { return x[0] === p[0][0] && x[1] === p[0][1]; });
    return same ? p.map(function (x) { return x[2]; }).join(' & ') + ' ' + tail(p[0]) : p.map(function (x) { return x[2] + ' ' + tail(x); }).join(' & ');
  }
  var money = function (c) { return KFO.money(c / 100); };
  var plural = function (n, one, many) { return n + ' ' + (n === 1 ? one : many || one + 's'); };
  var SIGN = function () { return NBEMail.sign(); };   /* the sender's own signature */
  var chName = function (ch) { return ch === 'pos' ? 'POS' : 'Online'; };

  function financeBody(x) {
    var L = ['Dear Team,', '', 'Please find attached the merchant statement for the ' + (x.ch === 'pos' ? 'POS' : 'online') + ' transactions.'];
    if (x.nmMids.length) L.push('', 'Kindly note that there ' + (x.nmMids.length === 1 ? 'is 1 Not Matched MID' : 'are ' + x.nmMids.length + ' Not Matched MIDs') + ' (' + plural(x.nmTx, 'transaction') + ', EGP ' + money(x.nmTot) +
      ') on the merchant statement. We are working on them and will provide them once available.');
    x.gaps.forEach(function (G) {
      if (!G.dif) return;
      var when = (x.gaps.length > 1 ? 'for the merchant statement of ' + days([G.sd], false) + ' ' : '') + '(bank value date ' + days([G.vd], false) + ')';
      L.push('', G.dif > 0
        ? 'Kindly note that there is a difference of EGP ' + money(G.dif) + ' that has not been settled in the bank statement ' + when + '. We are following up with the bank and will update you.'
        : 'Kindly note that the bank statement ' + when + ' shows EGP ' + money(-G.dif) + ' more than the merchant statement. We are following up with the bank and will update you.');
    });
    if (x.cb.length) L.push('', (x.nmMids.length || x.gaps.some(function (G) { return G.dif; }) ? 'Additionally, ' : 'Kindly note that ') + plural(x.cb.length, 'chargeback transaction') + ' on the bank statement (EGP ' + money(x.cbTot) + ') ' + (x.cb.length === 1 ? 'is' : 'are') +
      ' missing MIDs. We have requested them from the Risk team and will share them once received.');
    L.push('', SIGN());
    return L.join('\n');
  }
  var riskBody = function () { return 'Hello Team,\nGreetings,\n\nWe kindly request your assistance in providing the MIDs for the attached chargeback transactions.\n\n' + SIGN(); };
  var asDate = function (iso) { if (!iso) return ''; var p = p3(iso); return new Date(+p[0], +p[1] - 1, +p[2]); };
  /* the sheet Risk gets: the bank statement lines as they are, MID "N/A" */
  function cbRows(x) {
    var rows = [['Transaction Date', 'Value Date', 'Transaction Reference No.', 'Description', 'Currency', 'Amount', 'MID']];
    x.cb.forEach(function (c) { var l = c.line; rows.push([asDate(l.td), asDate(l.vd), String(l.ref || ''), l.desc, l.cur || 'EGP', Math.round(-l.amt) / 100, 'N/A']); });
    return rows;
  }
  var cbFile = function (x) { return 'Request CB ' + days(x.sds, false) + ' ' + chName(x.ch) + ' NBE.xlsx'; };
  var cbTab = function (x) { return [{ name: 'Sheet1', head: [], rows: cbRows(x), freeze: false, autofilter: false, plain: true }]; };

  /* the REC file(s) as uploaded, renamed as the team names them */
  async function recFiles(x) {
    var fz = window.NBE.state.f[x.ch], list = (fz.rm || []).filter(function (fe) { return fe.file; }), out = [];
    for (var i = 0; i < list.length; i++) {
      var fe = list[i], ext = (/\.[A-Za-z0-9]+$/.exec(fe.name) || ['.xlsx'])[0];
      out.push({ name: list.length === 1 ? 'REC NBE ' + chName(x.ch) + ' MS ' + days(x.sds, false) + ext : fe.name, u8: new Uint8Array(await fe.file.arrayBuffer()) });
    }
    return out;
  }

  /* ---------- recipients ---------- */
  function who(kind) {
    var c = (window.NBEMail && NBEMail.contacts()) || {}, k = c[kind] || {}, me = String(((window.KFO && KFO.session()) || {}).email || '').toLowerCase();
    var to = (k.to || []).slice(), seen = {};
    to.forEach(function (a) { seen[a.toLowerCase()] = 1; });
    var cc = (k.cc || []).concat(k.own ? [] : c.kashierCc || []).filter(function (a) { var l = String(a).toLowerCase(); if (seen[l] || l === me) return false; seen[l] = 1; return true; });
    return { to: to, cc: cc };
  }

  function planFor(x) {
    var p = [], f = who('finance');
    var gapTot = x.gaps.reduce(function (a, G) { return a + G.dif; }, 0);
    p.push({ id: 'finance', kind: {}, title: 'Finance', ch: x.ch, subject: 'NBE ' + chName(x.ch) + ' Reconciliation - ' + days(x.sds, false), body: financeBody(x), to: f.to, cc: f.cc, recs: true,
      note: (gapTot ? 'difference EGP ' + money(Math.abs(gapTot)) + ' with the bank · ' : '') + (x.nmMids.length ? plural(x.nmMids.length, 'Not Matched MID') + ' · ' : '') + (x.cb.length ? plural(x.cb.length, 'chargeback') + ' missing MIDs · ' : '') + 'attached: the REC file as uploaded' });
    if (x.cb.length) {
      var r = who('risk');
      p.push({ id: 'risk', kind: {}, title: 'Risk', ch: x.ch, subject: 'Request for MIDs - ' + chName(x.ch) + ' Chargeback Transactions ' + days(x.sds, true), body: riskBody(), to: r.to, cc: r.cc, file: cbFile(x),
        note: plural(x.cb.length, 'chargeback') + ' · EGP ' + money(x.cbTot) + ' · attached: ' + cbFile(x) });
    }
    return p;
  }

  /* ---------- the card under the day cards ---------- */
  function paint(last) {
    var box = $('nbRep'); if (!box || !last || !window.NBEMail) return;
    var x = read(last), key = x.ch + '|' + x.sds.join() + '|' + x.nmTx + '|' + x.cb.length + '|' + x.cbFound.length + '|' + x.gaps.map(function (G) { return G.vd + ':' + G.dif; }).join();
    R.x = x; R.last = last;
    if (R.key !== key) { R.key = key; R.plan = []; R.loading = true; NBEMail.loadContacts(true).then(function () { R.loading = false; R.plan = planFor(x); draw(); }); }
    draw();
  }
  function draw() {
    var box = $('nbRep'), x = R.x; if (!box || !x) return;
    var h = '<div class="k-card"><div class="k-card-h"><div><div class="k-eyebrow">Read from this reconciliation</div><b style="font-size:13.5px">Emails to Finance and Risk</b></div><span class="k-spacer"></span><span class="k-sm k-faint">Sent from your Gmail only after Confirm send.</span></div><div class="k-card-b">';
    h += '<div class="k-stats">' +
      stat('Not Matched MIDs', String(x.nmMids.length), x.nmTx ? plural(x.nmTx, 'transaction') + ' · EGP ' + money(x.nmTot) : 'none in Kashier’s export') +
      stat('Chargebacks missing MIDs', String(x.cb.length), x.cb.length ? 'EGP ' + money(x.cbTot) + (x.cbFound.length ? ' · ' + x.cbFound.length + ' already found' : '') : x.cbFound.length ? 'all ' + x.cbFound.length + ' already in the sheet' : 'none in the bank statement') + '</div>';
    if (x.cbFound.length) h += '<div class="k-note">' + plural(x.cbFound.length, 'chargeback') + ' (EGP ' + money(x.cbFoundTot) + ') already ' + (x.cbFound.length === 1 ? 'has its MID' : 'have their MIDs') + ' in the reconciliation sheet, so ' + (x.cbFound.length === 1 ? 'it is' : 'they are') + ' not asked for again.</div>';
    if (x.cbCr) h += '<div class="k-note">' + plural(x.cbCr, 'CB credit line') + ' on the bank statement ' + (x.cbCr === 1 ? 'is' : 'are') + ' not a chargeback debit and ' + (x.cbCr === 1 ? 'is' : 'are') + ' left out of the Risk sheet.</div>';
    if (R.loading) h += '<div class="k-sm k-faint">Loading the recipients…</div>';
    R.plan.forEach(function (g, i) {
      h += '<div class="nb-gm"><div class="k-row"><span class="k-badge k-badge-' + (g.id === 'risk' ? 'warn' : 'info') + '">' + esc(g.title) + '</span><b class="k-sm">' + esc(g.subject) + '</b></div>' +
        '<div class="k-sm k-faint">' + esc(g.note) + '</div>' +
        '<div class="k-field"><label for="rpTo' + i + '">To</label><input id="rpTo' + i + '" data-rp="to" data-i="' + i + '" value="' + esc(g.to.join(', ')) + '" autocomplete="off"></div>' +
        '<div class="k-field"><label for="rpCc' + i + '">Cc</label><input id="rpCc' + i + '" data-rp="cc" data-i="' + i + '" value="' + esc(g.cc.join(', ')) + '" autocomplete="off"></div>' +
        '<details class="nb-more"><summary>Message</summary><pre class="k-sm" style="white-space:pre-wrap;overflow-wrap:anywhere;margin:8px 0 0">' + esc(g.body) + '</pre></details>' +
        (g.sentAt ? '<div class="k-sm"><span class="k-badge k-badge-ok">Sent</span> ' + esc(KFO.cairo(g.sentAt)) + ' · <a href="' + esc(g.link) + '" target="_blank" rel="noopener">Open in Gmail</a></div>'
          : (g.link ? '<div class="k-sm">Draft saved · <a href="' + esc(g.link) + '" target="_blank" rel="noopener">Open in Gmail</a></div>' : '') +
            '<label class="k-sm k-row" style="gap:6px"><input type="checkbox" data-rpinc="' + i + '"' + (g.skip ? '' : ' checked') + '> Include in Send / drafts</label>') + '</div>';
    });
    var left = todo();
    if (R.plan.length && R.ask && left.length) h += NBEMail.confirmHtml('rpSend', left.map(function (g) { return { subject: g.subject, to: g.to, cc: g.cc, attach: g.recs ? 'the REC file as uploaded' : g.file }; }));
    else if (R.plan.length) h += '<div class="nb-actions">' + (NBEMail.canSave() && NBEMail.dbOn() ? '<button class="k-btn k-btn-sm" type="button" id="rpSave">Save recipients for the team</button>' : '') +
      (x.cb.length ? '<button class="k-btn k-btn-sm" type="button" id="rpCb">Download CB sheet</button>' : '') +
      '<span class="k-spacer"></span>' + (left.length ? '<button class="k-btn" type="button" id="rpGo"' + (R.busy ? ' disabled' : '') + '>' + (R.busy === 'draft' ? 'Saving drafts…' : 'Save as draft' + (left.length > 1 ? 's' : '')) + '</button>' +
      '<button class="k-btn k-btn-primary" type="button" id="rpSend"' + (R.busy ? ' disabled' : '') + '>' + (R.busy === 'send' ? 'Sending…' : 'Send' + (left.length > 1 ? ' ' + left.length + ' emails' : '')) + '</button>'
        : '<span class="k-sm">' + (R.plan.some(function (g) { return !g.sentAt; }) ? 'Tick an email to send it.' : 'All sent.') + '</span>') + '</div>';
    box.innerHTML = h + '</div></div>';
    box.querySelectorAll('[data-rpinc]').forEach(function (c) { c.addEventListener('change', function () { R.plan[+c.getAttribute('data-rpinc')].skip = !c.checked; draw(); }); });
    if ($('rpSend')) $('rpSend').addEventListener('click', function () {
      var bad = todo().filter(function (g) { return !g.to.length; });
      if (bad.length) { KFO.toast('Add the To address for: ' + bad.map(function (g) { return g.title; }).join(' · '), 'warn'); return; }
      R.ask = true; draw();
    });
    if ($('rpSendNo')) $('rpSendNo').addEventListener('click', function () { R.ask = false; draw(); });
    if ($('rpSendYes')) $('rpSendYes').addEventListener('click', sendAll);
    box.querySelectorAll('[data-rp]').forEach(function (inp) {
      inp.addEventListener('change', function () { var g = R.plan[+inp.getAttribute('data-i')]; g[inp.getAttribute('data-rp')] = NBEMail.list(inp.value); });
    });
    if ($('rpGo')) $('rpGo').addEventListener('click', createAll);
    if ($('rpSave')) $('rpSave').addEventListener('click', saveContacts);
    if ($('rpCb')) $('rpCb').addEventListener('click', downloadCb);
  }
  var todo = function () { return R.plan.filter(function (g) { return !g.sentAt && !g.skip; }); };
  function stat(k, v, m) { return '<div class="k-stat"><div class="k-k">' + esc(k) + '</div><div class="k-v">' + esc(v) + '</div><div class="k-m">' + esc(m || '') + '</div></div>'; }

  function downloadCb() {
    var x = R.x; if (!x || !x.cb.length) return;
    SHEET.write(cbTab(x), cbFile(x));
    KFO.log('CB sheet downloaded', 'NBE ' + chName(x.ch) + ' ' + days(x.sds, false) + ' · ' + plural(x.cb.length, 'chargeback') + ' · EGP ' + money(x.cbTot));
  }
  async function saveContacts() {
    var c = JSON.parse(JSON.stringify(NBEMail.contacts() || {})), kc = (c.kashierCc || []).map(function (a) { return a.toLowerCase(); });
    R.plan.forEach(function (g) { var own = !!(c[g.id] && c[g.id].own); c[g.id] = { to: g.to, cc: own ? g.cc : g.cc.filter(function (a) { return kc.indexOf(a.toLowerCase()) < 0; }), own: own || undefined }; });
    try { await KDB.upsert('shared', [{ tool: 'nbe-online', key: 'bank-contacts', value: c }], 'tool,key'); NBEMail._setContacts(c); KFO.toast('Recipients saved for the team'); KFO.log('Finance/Risk contacts saved', R.plan.map(function (g) { return g.title; }).join(' · ')); }
    catch (e) { KFO.toast('Could not save: ' + e.message, 'bad'); }
  }
  /* the attachments, made just before a draft or a send */
  async function attach(g, x) {
    if (g.recs) { g.files = await recFiles(x); if (!g.files.length) throw new Error('The REC file is not in this page any more. Add it again, then try again.'); }
    if (g.id === 'risk') { var blob = SHEET.write(cbTab(x)); g.files = [{ name: g.file, u8: new Uint8Array(await blob.arrayBuffer()) }]; }
  }
  var what = function (g, x) { return 'NBE ' + chName(x.ch) + ' ' + days(x.sds, false) + ' · ' + g.subject + (g.id === 'risk' ? ' · ' + plural(x.cb.length, 'chargeback') : ' · ' + plural(x.nmMids.length, 'Not Matched MID')); };
  async function createAll() {
    if (R.busy) return;
    var tokP = NBEMail.gmailToken(); tokP.catch(function () {});   /* asked inside the click */
    var list = todo().filter(function (g) { return !g.link; });
    var bad = list.filter(function (g) { return !g.to.length; });
    if (bad.length) { KFO.toast('Add the To address for: ' + bad.map(function (g) { return g.title; }).join(' · '), 'warn'); return; }
    var x = R.x;
    R.busy = 'draft'; draw();
    try {
      var tok = await tokP;
      for (var i = 0; i < list.length; i++) {
        var g = list[i];
        await attach(g, x);
        await NBEMail.saveDraft(tok, g);
        KFO.log(g.title + ' draft created', what(g, x));
      }
      if (list.length) KFO.toast('Draft' + (list.length > 1 ? 's' : '') + ' saved in Gmail. Send from here or from Gmail.');
    } catch (e) { KFO.toast(e.message, 'bad'); }
    R.busy = false; draw();
  }
  async function sendAll() {
    if (R.busy) return;
    var tokP = NBEMail.gmailToken(); tokP.catch(function () {});
    var list = todo(), x = R.x, n = 0;
    R.ask = false; R.busy = 'send'; draw();
    try {
      var tok = await tokP;
      for (var i = 0; i < list.length; i++) {
        var g = list[i];
        if (!g.draftId) await attach(g, x);
        await NBEMail.sendMail(tok, g); n++;
        KFO.log(g.title + ' email sent', what(g, x) + ' · to ' + g.to.join(', '));
      }
      KFO.toast(n + ' email' + (n > 1 ? 's' : '') + ' sent from your Gmail.');
    } catch (e) { KFO.toast((n ? n + ' sent, then: ' : 'Not sent: ') + e.message, 'bad'); }
    R.busy = false; draw();
  }

  window.NBR = { paint: paint, read: read, planFor: planFor, cbRows: cbRows, isCb: isCb, days: days, _r: R };
})();
