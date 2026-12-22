/* NBE Recon · cases that close by themselves (Jimy, 2026-12-22)
   1. sameLine: a NOT_MATCHED transaction that comes back matched under a new
      Kashier row ID is still the same statement line, so it is closed.
   2. pairCases: a MID short on one day and over by exactly the same amount on
      another day (paid late, or the statement came in another day's file)
      closes both follow-ups, and each says which day settled it.
   3. Sent mail: follow-ups emailed to the bank straight from Gmail become
      "Sent". The email must be to the bank, have the team's subject for that
      kind and day, and name the MID in its sheet or text. Read-only.
   4. Month files: Kashier exports and bank statements of a whole month, both
      channels together, read one file at a time (a POS day is ~24,000 rows).
      It closes what is settled and never opens a new bank follow-up: days
      that still have differences are listed, to be opened in step 2.
   Uses window.NBE (js/app-nbe.js) and window.NBDROP (js/drop-nbe.js). */
(function () {
  'use strict';
  if (!window.NBE) return;
  var N = window.NBE, dd = N.dd, CH = N.CH, CASES = 'nbe.cases', RUNS = 'nbe.runs';
  var $ = function (i) { return document.getElementById(i); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (m) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]; }); };
  var fm = function (c) { return KFO.money(c / 100); };
  var pl = function (n, w) { return n + ' ' + w + (n === 1 ? '' : 's'); };
  var keysOf = function (o) { return Object.keys(o); };

  /* ---------- 1 · the same statement line ---------- */
  var loose = function (t) { return t.card && t.sd ? [t.sd, N.nmid(t.mid || t.raw || ''), String(t.card).trim(), t.td || '', t.amt, t.net].join('~') : ''; };
  var SCI = /^\d(\.(\d+))?E\+?\d+$/i;
  /** 1 = same approval, 2 = same as far as Excel's 9.38E+04 can tell, 0 = different */
  function sameAppr(a, b) {
    a = String(a == null ? '' : a).trim(); b = String(b == null ? '' : b).trim();
    if (!a || !b) return 0;
    if (a === b) return 1;
    if (/^\d+$/.test(a) && /^\d+$/.test(b)) return Number(a) === Number(b) ? 1 : 0;       // 093800 and 93800
    var s = SCI.test(a) ? a : SCI.test(b) ? b : '', o = s === a ? b : a;
    if (!s || !/^\d+$/.test(o)) return 0;
    return Number(Number(o).toExponential((SCI.exec(s)[2] || '').length)) === Number(s) ? 2 : 0;
  }
  function openLines(ch, reg) {
    var by = {}; keysOf(reg).forEach(function (k) { var x = reg[k]; if (!x || x.ch !== ch || x.state !== 'open') return; var g = loose(x); if (g) (by[g] = by[g] || []).push(k); });
    return by;
  }
  function sameLine(ch, txs, reg) {
    var by = openLines(ch, reg), out = [], exact = {}, near = {};
    if (!keysOf(by).length) return out;
    txs.forEach(function (t) {
      if (t.nm || !t.ktx) return;
      (by[loose(t)] || []).forEach(function (k) {
        var s = sameAppr(reg[k].appr, t.appr);
        if (s === 1) exact[k] = exact[k] || t; else if (s === 2) (near[k] = near[k] || []).push(t);
      });
    });
    keysOf(exact).forEach(function (k) { out.push({ key: k, tx: exact[k] }); });
    keysOf(near).forEach(function (k) { if (!exact[k] && near[k].length === 1) out.push({ key: k, tx: near[k][0] }); });   /* two candidates: a person decides */
    return out;
  }

  /* ---------- 2 · a difference settled on another day ---------- */
  var MAXD = 45, dayNo = function (iso) { return Math.round(Date.parse(iso + 'T12:00:00Z') / 86400000); };
  var dOf = function (c) { return (c.ms || 0) - (c.bank || 0); };
  /** items: {key, mid, sd, d}; the nearest days first, each used once */
  function pairs(items) {
    var by = {}, cand = [], used = {}, out = [];
    items.forEach(function (x) { if (x.d && x.sd) (by[x.mid] = by[x.mid] || []).push(x); });
    keysOf(by).forEach(function (m) {
      by[m].forEach(function (a) { if (a.d > 0) by[m].forEach(function (b) { var g = Math.abs(dayNo(a.sd) - dayNo(b.sd)); if (b.d === -a.d && g && g <= MAXD) cand.push({ a: a, b: b, g: g }); }); });
    });
    cand.sort(function (x, y) { return x.g - y.g || (x.a.sd < y.a.sd ? -1 : x.a.sd > y.a.sd ? 1 : 0); });
    cand.forEach(function (c) { if (used[c.a.key] || used[c.b.key]) return; used[c.a.key] = used[c.b.key] = 1; out.push([c.a, c.b]); });
    return out;
  }
  var howA = function (b) { return 'The bank paid it with value date ' + dd(b.vd) + '.'; };
  var howB = function (a) { return 'It settles the statement of ' + dd(a.sd) + '.'; };
  function closeCase(c, how, by, now) { c.state = 'resolved'; c.resolvedAt = now; c.resolvedBy = by; c.how = how; }
  var logLine = function (c) { return ['Follow-up resolved', CH[c.ch].name + ' ' + dd(c.sd) + ' · MID ' + N.bankMid(c.raw) + ' · ' + c.how]; };

  function pairCases(ch, cases, now) {
    var r = { dirty: false, logs: [] }, was = {};
    var mine = keysOf(cases).filter(function (k) { return cases[k].ch === ch; });
    /* a pair holds only while both sides still cancel out */
    mine.forEach(function (k) {
      var c = cases[k]; if (!c.pair) return;
      var p = cases[c.pair];
      if (p && p.pair === k && dOf(c) && dOf(c) === -dOf(p)) { if (c.state !== 'resolved') { closeCase(c, c.how, 'paired day', now); r.dirty = true; } return; }
      was[k] = c.pair; c._re = 1;
    });
    keysOf(was).forEach(function (k) { var c = cases[k]; delete c.pair; delete c.how; delete c._re; delete c.resolvedAt; delete c.resolvedBy; c.state = c.sentAt ? 'sent' : 'open'; r.dirty = true; });
    var items = mine.filter(function (k) { var c = cases[k]; return (c.state === 'open' || c.state === 'sent') && !c.noPair; })
      .map(function (k) { var c = cases[k]; return { key: k, mid: c.mid, sd: c.sd, vd: c.vd, d: dOf(c) }; });
    pairs(items).forEach(function (p) {
      var a = cases[p[0].key], b = cases[p[1].key];
      closeCase(a, howA(b), 'paired day', now); a.pair = p[1].key;
      closeCase(b, howB(a), 'paired day', now); b.pair = p[0].key;
      r.dirty = true; r.logs.push(logLine(a), logLine(b));
    });
    return r;
  }

  /* ---------- 3 · emails sent from Gmail ---------- */
  var RO = 'https://www.googleapis.com/auth/gmail.readonly', GM = 'https://www.googleapis.com/gmail/v1/users/me/messages';
  var G = { busy: false, at: 0, msg: '', seen: {} };
  var KIND = [
    [/Add Merchants to online daily statement|Missing TKST/i, 'online', 'bank'],
    [/POS Missing Merchant statement/i, 'pos', 'bank'],
    [/Unreceived Funds/i, 'pos', 'unpaid'],
    [/Unsettled NBE Online/i, 'online', 'unpaid']];
  var MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  /** "17,18,19 Dec 2026", "18 & 19 Dec 2026", "30 Nov 2026, 01 Dec 2026", "18 Dec-26" → ISO days */
  function daysIn(s) {
    var re = /((?:\d{1,2}\s*(?:,|&|and)\s*)*\d{1,2})\s+([A-Za-z]{3,9})[\s-]+(\d{4}|\d{2})\b/g, m, out = [];
    while ((m = re.exec(s))) {
      var mo = MON.indexOf(m[2].slice(0, 3).toLowerCase()); if (mo < 0) continue;
      var y = m[3].length === 2 ? '20' + m[3] : m[3];
      m[1].match(/\d{1,2}/g).forEach(function (d) { out.push(y + '-' + String(mo + 1).padStart(2, '0') + '-' + d.padStart(2, '0')); });
    }
    return out;
  }
  function readSubject(s) {
    var k = KIND.filter(function (x) { return x[0].test(s); })[0], days = daysIn(String(s || ''));
    return k && days.length ? { ch: k[1], type: k[2], days: days, upTo: /up to/i.test(s) } : null;
  }
  function hasMid(text, mid) {
    mid = String(mid).toUpperCase();
    return /^\d+$/.test(mid) ? new RegExp('(^|\\D)0*' + mid + '(\\D|$)').test(text) : text.indexOf(mid) >= 0;
  }
  var hasScope = function () { try { var t = JSON.parse(sessionStorage.getItem('kfo.portal.tok') || 'null'); return t && t.token && t.exp > Date.now() + 60000 && String(t.scope || '').split(' ').indexOf(RO) >= 0 ? t.token : ''; } catch (e) { return ''; } };
  async function token(ask) {
    var t = hasScope(); if (t) return t;
    var P = null; try { P = window.parent !== window ? window.parent.Portal : null; } catch (e) {}
    if (P && P.gmailReadToken) return P.gmailReadToken(ask);
    throw new Error('Open NBE Recon from the portal to read your Sent mail.');
  }
  async function gget(tok, url) {
    var r = await fetch(url, { headers: { Authorization: 'Bearer ' + tok } }), j = await r.json().catch(function () { return {}; });
    if (!r.ok) { var m = (j.error && j.error.message) || ''; throw new Error(/has not been used|disabled/i.test(m) ? 'The Gmail API is not turned on for the portal yet.' : 'Gmail answered ' + r.status + (m ? ': ' + m : '')); }
    return j;
  }
  var unb = function (d) { var b = atob(String(d || '').replace(/-/g, '+').replace(/_/g, '/')), u = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
  /** everything the email names: its text and the cells of its Excel / CSV sheets, upper case */
  async function mailText(tok, id, payload) {
    var out = [], parts = [];
    (function walk(p) { if (!p) return; parts.push(p); (p.parts || []).forEach(walk); })(payload);
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i], b = p.body || {};
      if (/\.(xlsx|xls|csv)$/i.test(p.filename || '')) {
        try {
          var data = b.data || (b.attachmentId ? (await gget(tok, GM + '/' + id + '/attachments/' + encodeURIComponent(b.attachmentId))).data : '');
          var f = await N.readFile(new File([unb(data)], p.filename));
          f.sheets.forEach(function (s) { s.rows.forEach(function (r) { out.push((r || []).join(' | ')); }); });
        } catch (e) { console.error('sent mail sheet', e); }
      } else if (/^text\/(plain|html)$/.test(p.mimeType || '') && b.data) out.push(new TextDecoder().decode(unb(b.data)));
    }
    return out.join('\n').toUpperCase();
  }
  async function checkSent(ask) {
    if (G.busy) return 0;
    var openOf = function (cs) { return keysOf(cs).filter(function (k) { return cs[k].state === 'open' && (cs[k].type === 'bank' || cs[k].type === 'unpaid'); }); };
    var cs0 = N.cases() || {}, ks = openOf(cs0);
    if (!ks.length && !ask) return 0;
    var tokP = token(ask); tokP.catch(function () {});       /* asked inside the click, so Google's window is not blocked */
    G.busy = true; G.msg = 'Reading your Sent mail…'; paintMail();
    var n = 0;
    try {
      var tok = await tokP;
      if (ks.length) {
        var from = new Date(Math.min.apply(null, ks.map(function (k) { return cs0[k].found || Date.now(); })) - 86400000), page = '', list = [];
        var q = 'in:sent to:nbe.com.eg after:' + from.getFullYear() + '/' + (from.getMonth() + 1) + '/' + from.getDate();
        do { var j = await gget(tok, GM + '?maxResults=100&q=' + encodeURIComponent(q) + (page ? '&pageToken=' + encodeURIComponent(page) : '')); list = list.concat(j.messages || []); page = j.nextPageToken || ''; } while (page && list.length < 500);
        for (var i = 0; i < list.length; i++) {
          var id = list[i].id; if (G.seen[id]) continue;
          var h = await gget(tok, GM + '/' + id + '?format=metadata&metadataHeaders=Subject');
          var sub = (((h.payload || {}).headers || []).filter(function (x) { return /^subject$/i.test(x.name); })[0] || {}).value || '', info = readSubject(sub);
          G.seen[id] = info ? Object.assign(info, { at: Number(h.internalDate) || 0, text: await mailText(tok, id, (await gget(tok, GM + '/' + id + '?format=full')).payload) }) : { skip: 1 };
        }
        var mails = keysOf(G.seen).map(function (k) { return G.seen[k]; }).filter(function (m) { return !m.skip; }).sort(function (a, b) { return a.at - b.at; });
        var cs = N.cases() || {};
        openOf(cs).forEach(function (k) {
          var c = cs[k], m = mails.filter(function (m) {
            return m.ch === c.ch && m.type === c.type && m.at >= (c.found || 0) && (m.days.indexOf(c.sd) >= 0 || (m.upTo && c.sd <= m.days[m.days.length - 1])) && hasMid(m.text, c.mid);
          })[0];
          if (!m) return;
          c.state = 'sent'; c.sentAt = m.at; c.sentBy = (KFO.session() || {}).email || ''; c.sentVia = 'found in Gmail'; n++;
        });
        if (n) { N.lsSet(CASES, cs); KFO.log('Bank follow-up', pl(n, 'MID') + ' marked sent: found in the Sent mail'); }
      }
      G.at = Date.now();
      G.msg = n ? pl(n, 'follow-up') + ' found in your Sent mail and marked as sent.' : ks.length ? 'None of the ' + ks.length + ' not-sent follow-ups is in your Sent mail.' : 'Nothing is waiting to be sent.';
    } catch (e) { G.msg = e.message; G.at = Date.now(); }
    G.busy = false; paintMail();
    if (n) N.refresh();
    return n;
  }
  function paintMail() { var m = $('auMailMsg'), b = $('auMail'); if (m) m.textContent = G.msg; if (b) b.disabled = G.busy; }
  /* once Gmail reading was allowed, it looks by itself: when Follow-up opens or the page is back in front */
  function autoMail() { if (N.state.tab === 'follow' && !G.busy && Date.now() - G.at > 300000 && hasScope()) checkSent(false); }

  /* ---------- 4 · a whole month at once ---------- */
  var M = { busy: false, msg: '', out: null };
  async function month(files) {
    if (M.busy) return null;
    M.busy = true; M.out = null;
    var chs = ['pos', 'online'], reg = N.nm() || {}, A = {}, bank = [], bad = [], names = {};
    chs.forEach(function (c) { A[c] = { seen: new Set(), lines: new Set(), agg: {}, nm: {}, keep: [], rows: 0, open: openLines(c, reg) }; });
    try {
      for (var i = 0; i < files.length; i++) {
        var f = files[i], d = null; say('Reading ' + (i + 1) + ' of ' + files.length + ': ' + f.name);
        await new Promise(function (r) { setTimeout(r, 0); });
        try { d = await N.readFile(f); } catch (e) { bad.push(f.name + ' (' + (e.message || 'could not read') + ')'); continue; }
        if (names[d.sig]) continue; names[d.sig] = 1;
        var fe = { id: f.name, name: f.name, data: d }, t = N.msTable(d.sheets);
        if (t && (t.m.ktx !== undefined || t.m.kmid !== undefined)) chs.forEach(function (c) { addMs(A[c], N.msTx(c, [fe]).tx, c, reg); });
        else if (!t && N.bankTable(d.sheets)) bank.push(fe);
        else bad.push(f.name + (t ? ' (not matched by Kashier yet: use Kashier’s export)' : ' (not a Kashier export or a bank statement)'));
      }
      say('Matching…'); await new Promise(function (r) { setTimeout(r, 0); });
      var out = { bad: bad, ch: {} };
      chs.forEach(function (c) { if (A[c].rows || bank.length) out.ch[c] = finish(c, A[c], bank); });
      M.out = out; M.msg = '';
    } catch (e) { console.error('month files', e); M.msg = 'Stopped: ' + (e.message || e); }
    M.busy = false; N.refresh(); if (window.NBDAYS) NBDAYS.paint();
    return M.out;
  }
  function say(t) { M.msg = t; var m = $('auMoMsg'); if (m) m.textContent = t; }
  /* one export's rows → a total per day and MID, the not-matched rows, and the matched rows an open one is waiting for */
  function addMs(a, tx, ch, reg) {
    tx.forEach(function (t) {
      var id = t.kid || t.ktx, lk = NBDROP.lineKey(t); a.rows++;
      if (t.nm) { if (!a.nm[id || lk]) a.nm[id || lk] = slim(t); return; }
      if (id) { if (a.seen.has(id)) return; a.seen.add(id); }
      if (lk) a.lines.add(lk);
      sum(a, t);
      var o = t.kid && reg[ch + '|' + t.kid];
      if ((o && o.state === 'open') || a.open[loose(t)]) a.keep.push(slim(t));
    });
  }
  function slim(t) { var o = {}; ['sd', 'mid', 'midRaw', 'bname', 'kname', 'kmid', 'ktx', 'kid', 'status', 'nm', 'card', 'td', 'appr', 'amt', 'net', 'cur'].forEach(function (k) { o[k] = t[k]; }); return o; }
  function sum(a, t) {
    var k = t.sd + '|' + t.mid + (t.net < 0 ? '|-' : ''), g = a.agg[k];
    if (!g) g = a.agg[k] = { sd: t.sd, mid: t.mid, midRaw: t.midRaw, net: 0, nm: false, kname: t.kname, bname: t.bname, kmid: t.kmid, ktx: '', kid: '', status: '' };
    g.net += t.net;
  }
  function finish(ch, a, bank) {
    var now = Date.now(), o = { rows: a.rows, days: 0, clean: 0, nobank: [], diff: [], nmClosed: 0, nmOpen: 0, nmNew: 0, caseClosed: 0, caseOpen: 0 };
    /* a not-matched row whose own ID, or whose line, is matched in another of the files is not open */
    var nm = keysOf(a.nm).filter(function (k) { return !a.seen.has(k); }).map(function (k) { return a.nm[k]; }).filter(function (t) { var k = NBDROP.lineKey(t); return !(k && a.lines.has(k)); });
    nm.forEach(function (t) { sum(a, t); });
    var before = N.nmRows(ch).length;
    o.nmClosed = N.saveNm(ch, { tx: nm.concat(a.keep) }) || 0;
    o.nmNew = Math.max(0, N.nmRows(ch).length - before);
    o.nmOpen = N.nmRows(ch).filter(function (x) { return x.state === 'open'; }).length;

    var bk = N.bankData(ch, bank), tx = keysOf(a.agg).map(function (k) { return a.agg[k]; }).concat(nm.map(function (t) { var z = slim(t); z.net = 0; return z; }));   /* the not-matched amounts are already in the totals */
    var res = tx.length && bk.lines.length ? N.match(ch, { tx: tx }, bk) : [];
    var cases = N.cases() || {}, runs = N.lsGet(RUNS, {}) || {}, logs = [], items = [], inRes = {}, left = {}, dirtyR = false, closed = {};
    o.days = uniqDays(tx).length;
    if (!bk.lines.length) o.nobank = uniqDays(tx);
    res.forEach(function (R) {
      if (!R.covered) { o.nobank.push(R.sd); return; }
      var ex = R.lines.filter(function (l) { return l.st !== 'ok'; });
      R.lines.forEach(function (l) {
        var k = ch + '|' + R.sd + '|' + l.mid, c = cases[k]; inRes[k] = 1;
        if (l.st === 'ok') { if (c && (c.state === 'open' || c.state === 'sent')) { closeCase(c, 'Matches in the month files.', 'reconciliation', now); closed[k] = 1; } }
        else items.push({ key: k, mid: l.mid, sd: R.sd, vd: R.vd, d: l.diff });
      });
      left[R.sd] = ex.length;
    });
    keysOf(cases).forEach(function (k) { var c = cases[k]; if (c.ch === ch && !inRes[k] && (c.state === 'open' || c.state === 'sent')) items.push({ key: k, mid: c.mid, sd: c.sd, vd: c.vd, d: dOf(c) }); });
    var live = function (c) { return c && (c.state === 'open' || c.state === 'sent') && !c.noPair; };
    pairs(items.filter(function (x) { return !(cases[x.key] && cases[x.key].noPair); })).forEach(function (p) {
      var x = cases[p[0].key], y = cases[p[1].key], both = live(x) && live(y) && dOf(x) === p[0].d && dOf(y) === p[1].d;   /* a day that has no follow-up here cannot be checked again later */
      if (live(x)) { closeCase(x, howA(p[1]), both ? 'paired day' : 'month files', now); closed[p[0].key] = 1; }
      if (live(y)) { closeCase(y, howB(p[0]), both ? 'paired day' : 'month files', now); closed[p[1].key] = 1; }
      if (both) { x.pair = p[1].key; y.pair = p[0].key; }
      p.forEach(function (z) { if (inRes[z.key]) left[z.sd]--; });
    });
    /* a day is ticked when nothing on it is left unexplained: it matches, or another day settles the difference */
    res.forEach(function (R) {
      if (!R.covered) return;
      if (left[R.sd] > 0) { o.diff.push({ sd: R.sd, n: left[R.sd] }); return; }
      o.clean++;
      var rk = ch + '|' + R.sd, old = runs[rk];
      if (!old || (old.unpaid || 0) + (old.diff || 0) + (old.bankOnly || 0)) {
        var run = N.runOf(ch, R); run.nmTot = nm.filter(function (t) { return t.sd === R.sd; }).reduce(function (s, t) { return s + t.net; }, 0);
        run.by = (KFO.session() || {}).email || ''; run.at = now; run.via = 'month files'; runs[rk] = run; dirtyR = true;
      }
    });
    keysOf(closed).forEach(function (k) { logs.push(logLine(cases[k])); });
    o.caseClosed = keysOf(closed).length;
    o.caseOpen = keysOf(cases).filter(function (k) { var c = cases[k]; return c.ch === ch && (c.state === 'open' || c.state === 'sent'); }).length;
    if (o.caseClosed) N.lsSet(CASES, cases);
    if (dirtyR) N.lsSet(RUNS, runs);
    logs.forEach(function (x) { KFO.log(x[0], x[1]); });
    KFO.log('Month files', CH[ch].name + ' · ' + KFO.num(o.rows) + ' rows · ' + pl(o.days, 'day') + ' · ' + o.nmClosed + ' not matched and ' + o.caseClosed + ' follow-ups closed');
    return o;
  }
  function uniqDays(tx) { var s = {}; tx.forEach(function (t) { s[t.sd] = 1; }); return keysOf(s).sort(); }

  /* ---------- the card above the follow-up list ---------- */
  function result() {
    if (!M.out) return '';
    var h = '';
    keysOf(M.out.ch).forEach(function (c) {
      var o = M.out.ch[c], p = [];
      if (!o.rows) p.push('no Kashier export for it in these files');
      else p.push(KFO.num(o.rows) + ' rows over ' + pl(o.days, 'day') + ', ' + o.clean + ' settled with the bank');
      p.push('closed ' + o.nmClosed + ' not matched and ' + pl(o.caseClosed, 'bank follow-up'));
      p.push('still open: ' + o.nmOpen + ' not matched' + (o.nmNew ? ' (' + o.nmNew + ' new from these files)' : '') + ', ' + pl(o.caseOpen, 'bank follow-up'));
      h += '<div class="k-note" data-mores="' + c + '"><b>' + esc(CH[c].name) + '</b>: ' + esc(p.join('; ')) + '.' +
        (o.diff.length ? '<div class="k-sm" style="margin-top:4px">Days with differences, not opened as follow-ups. Reconcile them in step 2: ' + esc(o.diff.map(function (x) { return dd(x.sd) + ' (' + pl(x.n, 'MID') + ')'; }).join(', ')) + '.</div>' : '') +
        (o.rows && o.nobank.length ? '<div class="k-sm" style="margin-top:4px">No bank statement for: ' + esc(o.nobank.map(dd).join(', ')) + '.</div>' : '') + '</div>';
    });
    if (M.out.bad.length) h += '<div class="k-note warn">Not used: ' + esc(M.out.bad.join(' · ')) + '</div>';
    return h;
  }
  function html() {
    return '<div class="k-card" id="auCard"><div class="k-card-b" style="display:grid;gap:12px">' +
      '<label class="nb-drop" id="auDrop"><input type="file" id="auFiles" multiple accept=".xlsx,.xls,.csv" aria-label="Month files"' + (M.busy ? ' disabled' : '') + '>' +
      '<b>Month files, POS and Online together</b><span class="k-sm k-faint">Kashier’s exports and the bank statements. What is matched closes by itself, the rest stays open.</span><span class="k-sm" id="auMoMsg" role="status">' + esc(M.msg) + '</span></label>' + result() +
      '<div class="nb-actions"><span class="k-sm k-faint" id="auMailMsg" role="status">' + esc(G.msg || 'Emails you sent to the bank from Gmail can be marked as sent by themselves.') + '</span><span class="k-spacer"></span><button class="k-btn k-btn-sm" type="button" id="auMail"' + (G.busy ? ' disabled' : '') + '>Check my Sent mail</button></div></div></div>';
  }
  function wire() {
    var f = $('auFiles'), z = $('auDrop'); if (!f) return;
    f.addEventListener('change', function () { var l = [].slice.call(f.files); if (l.length) month(l); });
    ['dragover', 'dragenter'].forEach(function (e) { z.addEventListener(e, function () { z.classList.add('over'); }); });
    ['dragleave', 'drop'].forEach(function (e) { z.addEventListener(e, function () { z.classList.remove('over'); }); });
    $('auMail').addEventListener('click', function () { checkSent(true); });
    setTimeout(autoMail, 0);
  }
  addEventListener('focus', autoMail);

  window.NBAUTO = { sameLine: sameLine, sameAppr: sameAppr, pairs: pairs, pairCases: pairCases, readSubject: readSubject, daysIn: daysIn, checkSent: checkSent, month: month, html: html, wire: wire, _g: G };
  if (N.state.tab === 'follow') N.refresh();
})();
