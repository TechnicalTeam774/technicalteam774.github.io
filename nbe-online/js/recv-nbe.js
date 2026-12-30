/* NBE Recon · is it really missing? (Jimy, 2026-12-30)
   A difference used to be shown as a merchant statement the bank did not send,
   even when the row was in the bank's file and had been left out on our side
   (two refunds that look the same, paid as one debit).
   So every MID where the bank has something Kashier's export does not is looked
   up in the merchant statements already received, in this order:
     1. the bank's own files in the Bank Statements Drive folder,
     2. the Merchant Statement Processor sheet, when it holds that date,
     3. the copy the team kept (database or Drive archive).
   When the received rows explain the bank's amount to the piaster, the MID gets
   the state 'ours': no bank follow-up, and the missing rows are offered as a
   file for Kashier's recon tool. Otherwise the MID says what was checked.
   Also answers step 1: do two rows that look alike have different ARNs in the
   bank's file? (the Google Sheet has no ARN column). Read only. */
(function () {
  'use strict';
  if (!window.NBE) return;
  var S = NBE.state, CH = NBE.CH, dd = NBE.dd, MAX = 60;
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (m) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m]; }); };
  var fm = function (c) { return KFO.money(c / 100); };
  var pl = function (n, w) { return n + ' ' + w + (n === 1 ? '' : 's'); };
  var D = function () { try { return window.parent !== window && parent.Portal && parent.Portal.drive ? parent.Portal.drive : null; } catch (e) { return null; } };
  var cache = {};                          /* ch|sd|mid → { src, items } — only what was found */

  /** the rows of these files for the wanted MIDs, read with the same rules as step 1 */
  function rowsOf(ch, box, src, sd, mids, got) {
    NBE.build(ch, box).items.forEach(function (it) {
      if (it.sd !== sd || mids.indexOf(it.nm) < 0) return;
      (got[it.nm] = got[it.nm] || { src: src, items: [] }).items.push(it);
    });
  }
  async function fromDrive(ch, sd, mids, got) {
    var d = D(); if (!d || !(await d.ready())) return false;
    /* POS files hold the MIDs that end with the same three digits: …_001555007_mer3.csv → every MID ending 007 */
    var ends = mids.map(function (m) { return ch === 'pos' ? m.slice(-3) : m.replace(/[^A-Z0-9]/g, ''); }).filter(function (x, i, a) { return a.indexOf(x) === i; }).join('|');
    var plan = ch === 'pos'
      ? [['ms', 'nbe-pos', new RegExp('(?:' + ends + ')_mer3\\.[a-z]+$', 'i')], ['tk', 'nbe-tkst', new RegExp('(?:' + ends + ')_mer3\\.[a-z]+$', 'i')]]
      : [['ms', 'nbe-online', null], ['tk', 'nbe-tkst', new RegExp('(?:' + ends + ')_mer4\\.[a-z]+$', 'i')]];
    var box = { ms: [], tk: [] };
    for (var i = 0; i < plan.length; i++) {
      var fs = await d.open(sd, plan[i][1], plan[i][2]);
      for (var j = 0; j < fs.length; j++) {
        if (!/\.(csv|xlsx|xls)$/i.test(fs[j].name)) continue;
        box[plan[i][0]].push({ id: 'recv' + i + '.' + j, name: fs[j].name, data: await NBE.readFile(new File([fs[j].data], fs[j].name)) });
      }
    }
    if (!box.ms.length && !box.tk.length) return (await d.files(sd, plan[0][1])).some(function (f) { return /\.(csv|xlsx|xls)$/i.test(f.name); });   /* the day is there, these MIDs have no file in it */
    rowsOf(ch, box, 'Drive', sd, mids, got);
    return true;
  }
  var asBox = function (ch, rows) { return { ms: [{ id: 'recv', name: 'sheet', data: { sheets: [{ name: CH[ch].tab, rows: rows }] } }], tk: [] }; };
  async function fromSheet(ch, sd, mids, got) {
    var p = await NBE.readProcessor(ch, false);
    if (p.sd !== sd || p.rows.length < 2) return false;
    rowsOf(ch, asBox(ch, p.rows), 'the Google Sheet', sd, mids, got); return true;
  }
  async function fromSaved(ch, sd, mids, got) {
    var r = await NBE.readSaved(ch, sd); if (!r) return false;
    rowsOf(ch, asBox(ch, r.rows), 'the saved statement', sd, mids, got); return true;
  }
  /** received rows of these MIDs on one statement date: { got: {mid: {src, items}}, read: [sources that hold that date] } */
  async function received(ch, sd, mids) {
    var got = {}, read = [], left = [];
    mids.forEach(function (m) { var c = cache[ch + '|' + sd + '|' + m]; if (c) { got[m] = c; if (read.indexOf(c.src) < 0) read.push(c.src); } else left.push(m); });
    var src = [['Drive', fromDrive], ['the Google Sheet', fromSheet], ['the saved statement', fromSaved]];
    for (var i = 0; i < src.length && left.length; i++) {
      try { if (await src[i][1](ch, sd, left, got) && read.indexOf(src[i][0]) < 0) read.push(src[i][0]); }
      catch (e) { console.warn('received statements: ' + src[i][0], e); }
      left = left.filter(function (m) { return !got[m]; });
    }
    mids.forEach(function (m) { if (got[m]) cache[ch + '|' + sd + '|' + m] = got[m]; });
    return { got: got, read: read };
  }

  /** received rows that Kashier's export does not have. Kashier may write its own approval code on a row, so the code is only a first choice */
  function missing(items, tx) {
    var left = items.slice(), rest = tx.slice();
    var norm = function (s) { return String(s || '').trim().replace(/^0+(?=.)/, ''); }, card = function (s) { return String(s || '').replace(/\s+/g, ''); };
    [function (a, t) { return norm(a.out[8]) === norm(t.appr); }, function () { return true; }].forEach(function (same) {
      rest = rest.filter(function (t) {
        for (var i = 0; i < left.length; i++) if (left[i].net === t.net && card(left[i].out[6]) === card(t.card) && same(left[i], t)) { left.splice(i, 1); return false; }
        return true;
      });
    });
    return left;
  }
  var total = function (a) { return a.reduce(function (s, x) { return s + x.net; }, 0); };
  function judge(l, sd, got, read) {
    var g = got[l.mid], was = l.hint;
    if (!read.length) return;
    if (!g) { l.recv = { found: false }; l.hint = was + ' Checked ' + read.join(' and ') + ': the MID is not in the statement of ' + dd(sd) + '.'; return; }
    var miss = missing(g.items, l.tx), once = miss.filter(function (x) { return !x.dup; }), have = l.ms || 0;
    var use = have + total(miss) === l.bank ? miss : have + total(once) === l.bank ? once : null;
    l.recv = { found: true, src: g.src, rows: use || [] };
    if (use && use.length) {
      l.st = 'ours';
      l.hint = pl(use.length, 'row') + ' (' + fm(total(use)) + ') ' + (use.length > 1 ? 'are' : 'is') + ' in the merchant statement we received (' + g.src + ') but not in Kashier’s export. With ' + (use.length > 1 ? 'them' : 'it') + ' the MID equals the bank. Nothing to ask the bank.';
    } else l.hint = was + (miss.length ? ' The statement we received (' + g.src + ') has ' + pl(miss.length, 'row') + ' more than Kashier’s export (' + fm(total(miss)) + '), which does not explain the difference.' : ' Checked ' + g.src + ': the statement we received has the same rows as Kashier’s export.');
  }

  /** look at every MID where the bank and the export disagree; L = the page's reconciliation (NBE.reconcile()) */
  async function check(L, ask) {
    if (!L || !L.res || (L.res.recv && !(ask && L.res.recv.state === 'off'))) return;
    var todo = [], n = 0;
    L.res.forEach(function (R) { var ls = R.lines.filter(function (l) { return l.st === 'diff' || l.st === 'bank'; }).slice(0, Math.max(0, MAX - n)); n += ls.length; if (ls.length) todo.push({ R: R, ls: ls }); });
    var all = L.res.reduce(function (a, R) { return a + R.count.diff + R.count.bank; }, 0);
    var st = L.res.recv = { state: n ? 'busy' : 'none', n: n, more: all - n };
    if (!n) return;
    if (ask) repaint(L);
    var any = false;
    try {
      if (ask && D() && !(await D().ready())) await D().connect();
      for (var i = 0; i < todo.length; i++) {
        var t = todo[i], r = await received(L.ch, t.R.sd, t.ls.map(function (l) { return l.mid; }));
        if (r.read.length) any = true;
        t.ls.forEach(function (l) { judge(l, t.R.sd, r.got, r.read); });
        t.R.count = { ok: 0, unpaid: 0, bank: 0, diff: 0, nocover: 0, ours: 0 };
        t.R.lines.forEach(function (l) { t.R.count[l.st]++; });
      }
      st.state = any ? 'done' : 'off';
    } catch (e) { console.error('received statements', e); st.state = 'off'; st.why = e.message || String(e); }
    if (!S.last || S.last.res !== L.res) return;          /* other files were added meanwhile */
    if (any) NBE.saveRuns(L.ch, L.res);
    var o = ours(L); if (o.length) KFO.log('Difference explained', CH[L.ch].name + ' · ' + o.map(function (x) { return dd(x.sd) + ' ' + x.l.raw + ' ' + fm(total(x.l.recv.rows)); }).join(' · ') + ' · in the statement received, not in Kashier’s export');
    repaint(L);
  }
  function repaint(L) { if (S.tab === 'rec' && S.last && S.last.res === L.res) NBE.renderRec(); }
  function ours(L) { var o = []; L.res.forEach(function (R) { R.lines.forEach(function (l) { if (l.st === 'ours') o.push({ sd: R.sd, l: l }); }); }); return o; }

  function html(L) {
    var st = L && L.res && L.res.recv; if (!st || st.state === 'none') return '';
    if (st.state === 'busy') return '<div class="k-note" id="nbRecv" style="margin-bottom:16px">Checking ' + pl(st.n, 'MID') + ' against the merchant statements already received (Drive, then the sheet)…</div>';
    if (st.state === 'off') return '<div class="k-note warn" id="nbRecv" style="margin-bottom:16px;display:flex;gap:10px;align-items:center;flex-wrap:wrap"><span>' + pl(st.n, 'MID') + ' not checked against the statements already received' + (st.why ? ': ' + esc(st.why) : ': Drive and the sheet could not be read, or hold nothing for the day') + '. Check before writing to the bank.</span><span class="k-spacer"></span><button class="k-btn k-btn-sm" type="button" data-recvgo>Check now</button></div>';
    var o = ours(L), tail = st.more > 0 ? ' ' + pl(st.more, 'more MID') + ' not checked (only the first ' + MAX + ' are).' : '';
    if (!o.length) return '<div class="k-note" id="nbRecv" style="margin-bottom:16px">' + pl(st.n, 'MID') + ' checked against the merchant statements already received: none of the differences is a row left out on our side.' + tail + '</div>';
    var rows = []; o.forEach(function (x) { x.l.recv.rows.forEach(function (it) { rows.push({ x: x, it: it }); }); });
    return '<div class="k-card" id="nbRecv"><div class="k-card-h"><div><div class="k-eyebrow">Not a missing statement</div><h2 style="margin-top:2px;font-size:15px">Received, but not in Kashier’s export</h2></div><span class="k-badge k-badge-warn">' + pl(rows.length, 'row') + ' · ' + fm(total(rows.map(function (r) { return r.it; }))) + '</span><span class="k-spacer"></span>' +
      '<button class="k-btn k-btn-sm k-btn-primary" type="button" data-recvdl>Download the missing rows</button></div>' +
      '<div class="k-card-b k-sm k-faint">The bank sent these rows and counted them. Upload the file to Kashier’s recon tool; nothing to ask the bank.' + tail + '</div>' +
      '<div class="k-tablewrap"><table class="k-table"><thead><tr><th>Statement date</th><th>MID</th><th>Merchant</th><th>Card</th><th>Trans. date</th><th>Approval</th><th class="k-n">Net</th><th class="k-n">MID in export</th><th class="k-n">Bank</th><th>Found in</th></tr></thead><tbody>' +
      rows.map(function (r) { var a = r.it.out, l = r.x.l; return '<tr><td>' + dd(r.x.sd) + '</td><td class="k-num">' + esc(a[4]) + '</td><td>' + esc(a[0]) + '</td><td class="k-num">' + esc(a[6]) + '</td><td>' + esc(a[7]) + '</td><td class="k-num">' + esc(a[8]) + '</td><td class="k-n">' + fm(r.it.net) + '</td><td class="k-n">' + (l.ms === null ? '—' : fm(l.ms)) + '</td><td class="k-n">' + fm(l.bank) + '</td><td>' + esc(l.recv.src) + '</td></tr>'; }).join('') + '</tbody></table></div></div>';
  }
  /** the missing rows in the layout of the Tool file */
  async function download(L) {
    var o = ours(L), rows = [], sds = []; o.forEach(function (x) { if (sds.indexOf(x.sd) < 0) sds.push(x.sd); x.l.recv.rows.forEach(function (it) { rows.push(it.out); }); });
    if (!rows.length) return;
    await SHEET.writeZ([{ name: 'Sheet1', head: NBE.OUT_HDR, rows: NBE.xlsxRows(rows), plain: true }], 'Tool_' + (L.ch === 'pos' ? 'POS' : 'Online') + '_NBE_missing_rows_' + NBE.toolDays(sds.sort()) + '.xlsx');
    KFO.log('Missing rows file', CH[L.ch].name + ' · ' + sds.map(dd).join(', ') + ' · ' + pl(rows.length, 'row'));
  }
  function wire(box) {
    var g = box.querySelector('[data-recvgo]'), b = box.querySelector('[data-recvdl]'), L = S.last;
    if (g) g.addEventListener('click', function () { check(L, true); });
    if (b) b.addEventListener('click', function () { download(L); });
  }

  /** step 1: repeats with no ARN → ask the bank's file in Drive how many separate transactions there are */
  var asked = {};
  async function repeats(b) {
    var by = {};
    b.ask.forEach(function (it) { if (asked[it.ck] || !it.sd) return; (by[it.sd] = by[it.sd] || []).push(it); });
    var days = Object.keys(by); if (!days.length) return;
    var d = D(); try { if (!d || !(await d.ready())) return; } catch (e) { return; }
    var changed = false;
    for (var i = 0; i < days.length; i++) {
      var its = by[days[i]].filter(function (it) { return !asked[it.ck]; }), got = {}, ch = b.ch;
      its.forEach(function (it) { asked[it.ck] = 1; });
      try { await fromDrive(ch, days[i], its.map(function (it) { return it.nm; }), got); } catch (e) { its.forEach(function (it) { delete asked[it.ck]; }); console.warn('repeats', e); continue; }
      its.forEach(function (it) {
        var arns = {}; ((got[it.nm] || {}).items || []).forEach(function (x) { if (x.ck === it.ck && x.arn) arns[x.arn] = 1; });
        var n = Object.keys(arns).length; if (n > 1) { (S.twice = S.twice || {})[it.ck] = n; changed = true; }
      });
    }
    if (changed && S.tab === 'build') NBE.render();
  }

  window.NBRECV = { check: check, html: html, wire: wire, repeats: repeats, missing: missing, ours: function () { return S.last ? ours(S.last) : []; } };
})();
