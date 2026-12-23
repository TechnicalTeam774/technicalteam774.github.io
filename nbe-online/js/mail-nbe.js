/* NBE Reconciliation · Gmail drafts to the bank
   For one statement day and channel it prepares the same emails the team
   sends NBE by hand, each with its sheet attached, and saves them as Gmail
   DRAFTS in the signed-in user's mailbox, or sends them from that mailbox
   once the user presses Send and then Confirm send (nothing goes out before).
     missing from merchant statement (bank paid, no MS line)
       Online → "Add Merchants to online daily statement - DD Mon YYYY"
       POS    → "POS Missing Merchant statement - DD Mon YYYY"
     not paid by the bank (in the MS, no settlement)
       POS    → "Urgent: Unreceived Funds - Request for Settlement DD Mon YYYY"
       Online → "Unsettled NBE Online Transactions Up to DD Mon YYYY"
   Recipients are team data, kept off the public site: the database's shared
   table (tool nbe-online, key bank-contacts). Owner/Admin can save them here.
   Sheets are plain: no colors, no bold, no fills.
   Uses window.NBE, ../db.js, ../sheet.js and the portal's Google sign-in. */
(function () {
  'use strict';
  var TOOL = 'nbe-online', KEY = 'bank-contacts', SCOPE = 'https://www.googleapis.com/auth/gmail.compose';
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var $ = function (id) { return document.getElementById(id); };
  var M = { contacts: null, loaded: false, plan: [], busy: false };

  /* ---------- dates and amounts ---------- */
  var p3 = function (iso) { return String(iso || '').split('-'); };
  /* one day, or several days in one email as the team writes them: "01,02,03 Jul 2026" (month and year once) */
  function days(x, sep) {
    var a = Array.isArray(x) ? x : [x], P = a.map(p3), tail = function (p) { return MON[+p[1] - 1] + sep + (sep === '-' ? p[0].slice(2) : p[0]); };
    if (P.every(function (p) { return p[0] === P[0][0] && p[1] === P[0][1]; })) return P.map(function (p) { return p[2]; }).join(',') + ' ' + tail(P[0]);
    return P.map(function (p) { return p[2] + ' ' + tail(p); }).join(', ');
  }
  var long = function (iso) { return days(iso, ' '); };    // 01 Dec 2026 · 01,02 Dec 2026
  var short = function (iso) { return days(iso, '-'); };   // 01 Dec-26 · 01,02 Dec-26
  var last = function (x) { return Array.isArray(x) ? x[x.length - 1] : x; };
  var asDate = function (iso) { if (!iso) return ''; var p = p3(iso); return new Date(+p[0], +p[1] - 1, +p[2]); };
  var egp = function (c) { return c == null ? '' : Math.round(c) / 100; };
  /* NBE POS sub-MID 001555080017 belongs to the parent 001555017 (first 6 + last 3) */
  var parentMid = function (raw) { var d = String(raw || '').replace(/\D/g, ''); return d.length === 12 ? d.slice(0, 6) + d.slice(9) : String(raw || ''); };

  /* ---------- the emails, worded as the team writes them ---------- */
  /* the sender's own signature, as it ends their emails (team data: bank-contacts.signatures[email]) */
  var SIGN = function () {
    var s = (window.KFO && KFO.session()) || {}, sig = ((M.contacts || {}).signatures || {})[String(s.email || '').toLowerCase()];
    return sig || 'Regards,\n' + (s.name || s.email || '');
  };
  var KINDS = {
    'online|bank': {
      title: 'Missing from merchant statement', subject: function (sd) { return 'Add Merchants to online daily statement - ' + long(sd); },
      file: function (sd, lines) { return allInst(lines) ? 'Missing TKST MID ' + long(sd) + '.xlsx' : 'Missing St. NBE Online ' + short(sd) + '.xlsx'; },
      body: function () {
        return 'Dears,\nGood day,\n\nCould you please provide the missing statements for the attached transactions.\n\n' +
          'Additionally, we have noticed that statements for the MIDs listed in the attached file have been consistently missing on a daily basis. ' +
          'We would appreciate it if you could update your database to include these MIDs to help prevent this issue from recurring.\n\n' +
          'Thank you in advance for your support.\n\n' + SIGN();
      },
      tabs: function (sd, vd, lines) { return [{ name: 'Sheet1', rows: bankRows(vd, lines) }]; }
    },
    'pos|bank': {
      title: 'Missing from merchant statement', subject: function (sd) { return 'POS Missing Merchant statement - ' + long(sd); },
      file: function (sd) { return 'Missing NBE POS ' + short(sd) + '.xlsx'; },
      body: function (sd, vd, lines) {
        var par = uniq(lines.map(function (L) { return parentMid(L.raw); }));
        return 'Dears,\nGood day,\n\nWe have not yet received the merchant statements for the attached transactions. We would appreciate your support in providing the outstanding statements.\n\n' +
          'In addition, we kindly request that you review the associated Merchant IDs ' + par.map(function (m) { return '"' + m + '"'; }).join(', ') +
          ' and ensure they are added to your database. This will help minimise missing merchant statements on a daily basis.\n\n' +
          'Thank you for your support and cooperation. We look forward to your prompt response.\n\n' + SIGN();
      },
      tabs: function (sd, vd, lines) { return [{ name: 'Sheet1', rows: bankRows(vd, lines) }]; }
    },
    'pos|unpaid': {
      title: 'Not paid by the bank', subject: function (sd) { return 'Urgent: Unreceived Funds - Request for Settlement ' + long(sd); },
      file: function (sd) { return 'Unsettled NBE POS ' + short(sd) + '.xlsx'; },
      body: function () {
        return 'Dears,\n\nWe appreciate your support. After reviewing the bank statement and the funds received, we noticed that the funds related to the attached transaction have not yet been received.\n\n' +
          'Could you please look into this matter and arrange for the settlement of the transaction as soon as possible.\n\n' +
          'Please note that the transaction has been received in the merchant statement.\n\nThank you for your prompt assistance.\n\n' + SIGN();
      },
      tabs: function (sd, vd, lines) { return [{ name: 'Sheet1', rows: msRows(sd, lines) }]; }
    },
    'online|unpaid': {
      title: 'Not paid by the bank', subject: function (sd) { return 'Unsettled NBE Online Transactions Up to ' + long(last(sd)); },
      file: function (sd) { return 'Unsettled NBE Online Up to ' + short(last(sd)) + '.xlsx'; },
      body: function () {
        return 'Dear Team,\nGreetings,\n\nKindly find attached the list of transactions that remain unsettled on your side. ' +
          'We would appreciate your support in arranging the settlement of the outstanding funds at your earliest convenience.\n\n' +
          'Thank you for your cooperation and support.\n\n' + SIGN();
      },
      tabs: function (sd, vd, lines) { return [{ name: 'Sheet1', rows: msRows(sd, lines) }]; }
    }
  };
  function allInst(lines) { return lines.length > 0 && lines.every(function (L) { return /^IN[A-Z]/i.test(String(L.raw || L.mid)); }); }
  /* bank lines the merchant statement lacks, in the bank statement's own layout */
  function bankRows(vd, lines) {
    var rows = [['Transaction Date', 'Value Date', 'Transaction Reference No.', 'Description', 'Currency', 'Amount', 'Debit/Credit']];
    lines.forEach(function (L) {
      if (L.credits && L.credits.length) L.credits.forEach(function (c) { rows.push([asDate(c.td), asDate(c.vd), String(c.ref || ''), c.desc, c.cur || 'EGP', egp(Math.abs(c.amt)), c.dc || (c.amt < 0 ? 'Dr' : 'Cr')]); });
      else rows.push(['', asDate(L._vd || vd), '', 'Credit Batch EOD File-' + (L.bname ? L.bname + '  ' : '') + L.raw, 'EGP', egp(Math.abs(L.bank || 0)), (L.bank || 0) < 0 ? 'Dr' : 'Cr']);
    });
    return rows;
  }
  function uniq(a) { var s = {}, o = []; a.forEach(function (x) { if (x && !s[x]) { s[x] = 1; o.push(x); } }); return o; }
  /* merchant-statement lines the bank did not pay, in the statement's own columns */
  var KCOL = { kid: 1, kmid: 1, ktx: 1, status: 1 };
  function msRows(sd, lines) {
    /* the bank's own statement file was used: its lines for these MIDs, as they came (all columns, total lines too) */
    var W = lines.map(function (L) { return L.whole || (window.NBE.asCame ? window.NBE.asCame(L) : null); });
    if (W.length && W.every(function (w) { return w; })) return [W[0].head].concat.apply([W[0].head], W.map(function (w) { return w.rows; }));
    var first = null; lines.some(function (L) { return (L.tx || []).some(function (t) { if (t.row && t.head && t.m) { first = t; return true; } }); });
    if (first) {
      var ms = Object.keys(first.m).filter(function (k) { return !KCOL[k]; }).map(function (k) { return first.m[k]; });
      var ks = Object.keys(first.m).filter(function (k) { return KCOL[k]; }).map(function (k) { return first.m[k]; });
      var last = Math.max.apply(null, ms), cols = [];
      for (var i = 0; i <= last; i++) if (ks.indexOf(i) < 0) cols.push(i);
      var out = [cols.map(function (i) { return first.head[i] == null ? '' : first.head[i]; })];
      lines.forEach(function (L) { (L.tx || []).forEach(function (t) { if (t.row) out.push(cols.map(function (i) { var v = t.row[i]; return v == null ? '' : v; })); }); });
      return out;
    }
    var rows = [['Merchant Name', 'Statement Date', 'Merchant Number', 'Currency', 'Card Holder No.', 'Trans. Date', 'Trans. Approval No.', 'Trans. Amount', 'Trans. Net Value']];
    lines.forEach(function (L) {
      if (L.tx && L.tx.length) L.tx.forEach(function (t) { rows.push([t.bname || L.bname || '', asDate(t.sd || sd), t.midRaw || L.raw, t.cur || 'EGP', t.card, asDate(t.td), t.appr, egp(t.amt), egp(t.net)]); });
      else rows.push([L.bname || '', asDate(L._sd || sd), L.raw, 'EGP', '', '', '', egp(L.ms), egp(L.ms)]);
    });
    return rows;
  }

  /* ---------- recipients: team data in the database ---------- */
  var dbOn = function () { return !!(window.KDB && KDB.session()); };
  var canSave = function () { var s = window.KFO && KFO.session(); return !!s && (s.role === 'Owner' || s.role === 'Admin'); };
  async function loadContacts(force) {   /* force: read again (the Finance/Risk card, after another tab saved them) */
    if (M.loaded && !force) return M.contacts;
    M.loaded = true;
    if (!dbOn()) return null;
    try { var r = await KDB.select('shared', { select: 'value', tool: 'eq.' + TOOL, key: 'eq.' + KEY }); M.contacts = r && r[0] ? r[0].value : null; }
    catch (e) { M.contacts = null; }
    return M.contacts;
  }
  var list = function (s) { return uniq(String(s || '').split(/[\s,;]+/).map(function (x) { return x.trim(); }).filter(function (x) { return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x); })); };
  function contactsFor(ch, kind) {
    var c = M.contacts || {}, k = (c[ch] || {})[kind] || {};
    return { to: (k.to || []).slice(), cc: uniq((k.cc || []).concat(c.kashierCc || [])) };
  }

  /* ---------- the plan for the day: one draft per kind that has MIDs ---------- */
  /* a follow-up from an earlier day: its saved bank lines or statement rows */
  function fromCase(c) {
    var d = {}; try { d = JSON.parse(c.det || '{}') || {}; } catch (e) {}
    return { mid: c.mid, raw: c.raw, bname: c.name, ms: c.ms, bank: c.bank, credits: d.credits || [], whole: d.whole || null,
      tx: (d.rows || []).map(function (r) { return { row: r, head: d.head, m: d.m }; }) };
  }
  function planFor(cases) {
    var st = window.NBE.state, res = st.memo && st.memo.res ? st.memo.res : [];
    /* every day selected (a weekend too) goes in one email per channel and kind, its rows under each other, oldest day first */
    var groups = {}, ORD = { bank: 0, unpaid: 1 };
    cases.slice().sort(function (a, b) { return a.sd < b.sd ? -1 : a.sd > b.sd ? 1 : 0; }).forEach(function (c) {
      if (c.type !== 'bank' && c.type !== 'unpaid') return;
      var ch = c.ch || cases[0].ch;
      var R = res.filter(function (r) { return r.ch === ch && r.sd === c.sd; })[0];
      var L = c.line || (R ? R.lines.filter(function (l) { return l.mid === c.mid; })[0] : null);
      var g = groups[ch + '|' + c.type] || (groups[ch + '|' + c.type] = { ch: ch, sds: [], type: c.type, lines: [], keys: [] });
      if (g.sds.indexOf(c.sd) < 0) g.sds.push(c.sd);
      g.sd = c.sd; g.vd = c.vd;
      g.lines.push(Object.assign({}, L || fromCase(c), { _sd: c.sd, _vd: c.vd }));
      g.keys.push(c.key || (ch + '|' + c.sd + '|' + c.mid));
    });
    return Object.keys(groups).sort(function (a, b) { var x = groups[a], y = groups[b]; return x.ch < y.ch ? -1 : x.ch > y.ch ? 1 : ORD[x.type] - ORD[y.type]; }).map(function (k) {
      var g = groups[k], K = KINDS[g.ch + '|' + g.type], who = contactsFor(g.ch, g.type);
      g.kind = K; g.subject = K.subject(g.sds); g.file = K.file(g.sds, g.lines); g.body = K.body(g.sds, g.vd, g.lines);
      g.to = who.to; g.cc = who.cc;
      g.total = g.lines.reduce(function (a, L) { return a + ((g.type === 'bank' ? L.bank : L.ms) || 0); }, 0);
      return g;
    });
  }

  function paint() {
    var box = $('mailGm'); if (!box) return;
    var diff = M.diffN ? '<div class="k-sm k-faint">' + M.diffN + ' MID' + (M.diffN > 1 ? 's' : '') + ' with an amount difference ' + (M.diffN > 1 ? 'are' : 'is') + ' not in these emails (the team has no email for that case).</div>' : '';
    if (!M.plan.length) { box.innerHTML = diff || '<div class="k-sm k-faint">Nothing missing or unpaid on this day.</div>'; return; }
    var left = M.plan.filter(function (g) { return !g.sentAt; });
    var h = '<div class="k-row"><b style="font-size:13.5px">Emails to the bank, as the team sends them</b><span class="k-spacer"></span><span class="k-sm k-faint">Sent from your Gmail only after Confirm send.</span></div>';
    M.plan.forEach(function (g, i) {
      h += '<div class="nb-gm"><div class="k-row"><span class="k-badge k-badge-' + (g.type === 'bank' ? 'warn' : 'bad') + '">' + esc(g.kind.title) + '</span><b class="k-sm">' + esc(g.subject) + '</b></div>' +
        '<div class="k-sm k-faint">' + g.lines.length + ' MID' + (g.lines.length > 1 ? 's' : '') + ' · EGP ' + KFO.money(g.total / 100) + ' · attached: ' + esc(g.file) + '</div>' +
        '<div class="k-field"><label for="gmTo' + i + '">To</label><input id="gmTo' + i + '" data-gm="to" data-i="' + i + '" value="' + esc(g.to.join(', ')) + '" autocomplete="off"' + (g.sentAt ? ' disabled' : '') + '></div>' +
        '<div class="k-field"><label for="gmCc' + i + '">Cc</label><input id="gmCc' + i + '" data-gm="cc" data-i="' + i + '" value="' + esc(g.cc.join(', ')) + '" autocomplete="off"' + (g.sentAt ? ' disabled' : '') + '></div>' +
        '<div class="k-field"><label for="gmBody' + i + '">Message</label><textarea id="gmBody' + i + '" data-gm="body" data-i="' + i + '" spellcheck="false" rows="9"' + (g.sentAt ? ' disabled' : '') + '>' + esc(g.body) + '</textarea></div>' +
        '<div class="nb-actions"><button class="k-btn k-btn-sm" type="button" data-gmcopy="s" data-i="' + i + '">Copy subject</button><button class="k-btn k-btn-sm" type="button" data-gmcopy="b" data-i="' + i + '">Copy message</button>' +
        '<button class="k-btn k-btn-sm" type="button" data-gmdl="' + i + '">Download ' + esc(g.file) + '</button></div>' +
        (g.sentAt ? '<div class="k-sm"><span class="k-badge k-badge-ok">Sent</span> ' + esc(KFO.cairo(g.sentAt)) + ' · <a href="' + esc(g.link) + '" target="_blank" rel="noopener">Open in Gmail</a></div>'
          : g.link ? '<div class="k-sm">Draft saved · <a href="' + esc(g.link) + '" target="_blank" rel="noopener">Open in Gmail</a></div>' : '') + '</div>';
    });
    h += diff;
    if (M.ask && left.length) h += confirmHtml('gmSend', left.map(function (g) { return { subject: g.subject, to: g.to, cc: g.cc, attach: g.file }; }));
    else h += '<div class="nb-actions">' + (canSave() && dbOn() ? '<button class="k-btn k-btn-sm" type="button" id="gmSave">Save recipients for the team</button>' : '') +
      '<span class="k-spacer"></span>' + (left.length ? '<button class="k-btn" type="button" id="gmGo"' + (M.busy ? ' disabled' : '') + '>' + (M.busy === 'draft' ? 'Saving drafts…' : 'Save as draft' + (left.length > 1 ? 's' : '')) + '</button>' +
      '<button class="k-btn k-btn-primary" type="button" id="gmSend"' + (M.busy ? ' disabled' : '') + '>' + (M.busy === 'send' ? 'Sending…' : 'Send' + (left.length > 1 ? ' ' + left.length + ' emails' : '')) + '</button>' : '<span class="k-sm">All sent.</span>') + '</div>';
    box.innerHTML = h;
    box.querySelectorAll('[data-gm]').forEach(function (inp) {
      inp.addEventListener('change', function () { var g = M.plan[+inp.getAttribute('data-i')], k = inp.getAttribute('data-gm'); g[k] = k === 'body' ? inp.value : list(inp.value); });
    });
    box.querySelectorAll('[data-gmcopy]').forEach(function (b) {
      b.addEventListener('click', function () {
        var g = M.plan[+b.getAttribute('data-i')], t = b.getAttribute('data-gmcopy') === 's' ? g.subject : g.body;
        navigator.clipboard.writeText(t).then(function () { KFO.toast('Copied'); }, function () { KFO.toast('Could not copy — select the text and copy it', 'warn'); });
      });
    });
    box.querySelectorAll('[data-gmdl]').forEach(function (b) { b.addEventListener('click', function () { sheetOf(M.plan[+b.getAttribute('data-gmdl')]); }); });
    if ($('gmGo')) $('gmGo').addEventListener('click', createAll);
    if ($('gmSave')) $('gmSave').addEventListener('click', saveContacts);
    if ($('gmSend')) $('gmSend').addEventListener('click', function () {
      var bad = left.filter(function (g) { return !g.to.length; });
      if (bad.length) { KFO.toast('Add the bank contacts (To) for: ' + bad.map(function (g) { return g.subject; }).join(' · '), 'warn'); return; }
      M.ask = true; paint();
    });
    if ($('gmSendNo')) $('gmSendNo').addEventListener('click', function () { M.ask = false; paint(); });
    if ($('gmSendYes')) $('gmSendYes').addEventListener('click', sendAll);
  }

  async function plan(cases) {
    var box = $('mailGm'); if (!box) return;
    M.plan = []; M.ask = false; M.diffN = cases.filter(function (c) { return c.type === 'diff'; }).length;
    box.innerHTML = '<div class="k-sm k-faint">Loading the bank contacts…</div>';
    await loadContacts();
    M.plan = planFor(cases);
    paint();
  }

  async function saveContacts() {
    var c = JSON.parse(JSON.stringify(M.contacts || {})), kc = c.kashierCc || [];
    M.plan.forEach(function (g) {
      c[g.ch] = c[g.ch] || {};
      c[g.ch][g.type] = { to: g.to, cc: g.cc.filter(function (x) { return kc.indexOf(x) < 0; }) };
    });
    try { await KDB.upsert('shared', [{ tool: TOOL, key: KEY, value: c }], 'tool,key'); M.contacts = c; KFO.toast('Recipients saved for the team'); KFO.log('Bank contacts saved', M.plan.map(function (g) { return g.ch + ' ' + g.type; }).join(' · ')); }
    catch (e) { KFO.toast('Could not save: ' + e.message, 'bad'); }
  }

  /* ---------- Gmail ---------- */
  async function gmailToken() {
    try { var t = JSON.parse(sessionStorage.getItem('kfo.portal.tok') || 'null'); if (t && t.token && t.exp > Date.now() + 60000 && String(t.scope || '').split(' ').indexOf(SCOPE) >= 0) return t.token; } catch (e) {}
    var P = null; try { P = window.parent !== window ? window.parent.Portal : null; } catch (e) {}
    if (P && P.gmailToken) return P.gmailToken(true);
    throw new Error('Open NBE Reconciliation from the portal (signed in with Google) to save Gmail drafts.');
  }
  var b64 = function (u8) { var s = ''; for (var i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
  var utf8b64 = function (s) { return b64(new TextEncoder().encode(s)); };
  var hdr = function (s) { return /^[\x20-\x7e]*$/.test(s) ? s : '=?UTF-8?B?' + utf8b64(s) + '?='; };
  var wrap = function (s) { return s.replace(/.{1,76}/g, '$&\r\n'); };
  async function mime(g) {
    var bd = 'kfo' + Math.random().toString(36).slice(2) + Date.now().toString(36);
    var files = (g.files || []).slice();   /* [{ name, u8 }]: files attached as they are (the REC file as uploaded) */
    if (g.kind && g.kind.tabs) {
      var blob = SHEET.write(g.kind.tabs(g.sd, g.vd, g.lines).map(function (t) { return { name: t.name, head: [], rows: t.rows, freeze: false, autofilter: false, plain: true }; }));
      files.unshift({ name: g.file, u8: new Uint8Array(await blob.arrayBuffer()) });
    }
    var me = (window.KFO && KFO.session() || {}).email || '';
    var head = ['MIME-Version: 1.0'];
    if (me) head.push('From: ' + me);
    head.push('To: ' + g.to.join(', '));
    if (g.cc.length) head.push('Cc: ' + g.cc.join(', '));
    head.push('Subject: ' + hdr(g.subject), 'Content-Type: multipart/mixed; boundary="' + bd + '"');
    var parts = ['', '--' + bd, 'Content-Type: text/plain; charset="UTF-8"', 'Content-Transfer-Encoding: base64', '', wrap(utf8b64(g.body.replace(/\r?\n/g, '\r\n')))];
    files.forEach(function (f) {
      var nm = String(f.name).replace(/["\r\n]/g, ''), type = /\.xls$/i.test(nm) ? 'application/vnd.ms-excel' : /\.csv$/i.test(nm) ? 'text/csv' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
      parts.push('--' + bd, 'Content-Type: ' + type + '; name="' + nm + '"', 'Content-Disposition: attachment; filename="' + nm + '"', 'Content-Transfer-Encoding: base64', '', wrap(b64(f.u8)));
    });
    parts.push('--' + bd + '--', '');
    return head.concat(parts).join('\r\n');
  }
  /* Gmail takes a simple upload up to 5 MB; a bigger message (the REC file attached) goes
     as a resumable upload, which takes up to 35 MB. what: 'drafts' (kept in Gmail) or
     'messages/send' (sent from the signed-in user's own Gmail, when they pressed Confirm send). */
  var UPB = 'https://www.googleapis.com/upload/gmail/v1/users/me/';
  var BIG = 4 * 1024 * 1024;
  var me = function () { return ((window.KFO && KFO.session()) || {}).email || ''; };
  var gLink = function (path) { return 'https://mail.google.com/mail/u/' + encodeURIComponent(me() || '0') + '/' + path; };
  /* A message under 4 MB goes to Gmail's JSON endpoint, which answers errors (expired sign-in,
     missing permission, Gmail API off) in a way the browser can read. The upload endpoint does
     not (no CORS headers on its errors, so the browser only says "Failed to fetch"); it is used
     only for a bigger message, and if it fails Gmail is asked once more to say why. */
  var API = 'https://www.googleapis.com/gmail/v1/users/me/';
  var b64url = function (u8) { return b64(u8).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
  async function why(tok) {
    try {
      var r = await fetch(API + 'profile', { headers: { Authorization: 'Bearer ' + tok } });
      if (r.ok) return '';
      var j = await r.json().catch(function () { return {}; });
      return gErr(r.status, j);
    } catch (e) { return ''; }
  }
  function gErr(status, j) {
    var m = (j && j.error && j.error.message) || ('Gmail answered ' + status);
    if (status === 401) return 'Your Google sign-in for Gmail expired. Press the button again and allow Gmail in Google’s window. (' + m + ')';
    if (status === 403 && /has not been used|is disabled|SERVICE_DISABLED|accessNotConfigured/i.test(m)) return 'The Gmail API is switched off in the portal’s Google Cloud project. The Owner turns it on in Google Cloud → APIs & Services → Gmail API → Enable. (' + m + ')';
    if (status === 403 && /scope/i.test(m)) return 'Google did not give the Gmail permission. Press the button again and tick Gmail in Google’s window. (' + m + ')';
    return m;
  }
  async function upload(tok, g, what) {
    var raw = new TextEncoder().encode(await mime(g)), mb = (raw.length / 1048576).toFixed(1), r, UP = UPB + what;
    var small = raw.length <= (window.NBEMail && NBEMail.big || BIG);
    try {
      if (small) {
        var body = what === 'drafts' ? { message: { raw: b64url(raw) } } : { raw: b64url(raw) };
        r = await fetch(API + what, { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json; charset=UTF-8' }, body: JSON.stringify(body) });
      } else {
        if (raw.length > 35 * 1048576) throw new Error('The email is ' + mb + ' MB with its attachment; Gmail takes up to 35 MB.');
        var s0 = await fetch(UP + '?uploadType=resumable', { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': 'message/rfc822', 'X-Upload-Content-Length': String(raw.length) }, body: '{}' });
        var loc = s0.headers.get('Location');
        if (!s0.ok || !loc) { var e0 = await s0.json().catch(function () { return {}; }); throw new Error(gErr(s0.status, e0)); }
        r = await fetch(loc, { method: 'PUT', headers: { 'Content-Type': 'message/rfc822' }, body: raw });
      }
    } catch (e) {
      if (/fetch|network/i.test(e.message)) {
        var w = await why(tok);
        throw new Error(w || 'Gmail could not be reached (' + mb + ' MB). Check the connection and try again.');
      }
      throw e;
    }
    var j = await r.json().catch(function () { return {}; });
    if (!r.ok) throw new Error(gErr(r.status, j));
    return j;
  }
  async function saveDraft(tok, g) {
    var j = await upload(tok, g, 'drafts');
    g.draftId = j.id; g.link = gLink('#drafts?compose=' + encodeURIComponent((j.message && j.message.id) || ''));
    return g;
  }
  /* send: a draft already saved for it is sent as it is in Gmail (so no draft is left behind); otherwise a new message */
  async function sendMail(tok, g) {
    var j;
    if (g.draftId) {
      var r = await fetch('https://www.googleapis.com/gmail/v1/users/me/drafts/send', { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: JSON.stringify({ id: g.draftId }) })
        .catch(function () { throw new Error('Gmail could not be reached. Check the connection and try again.'); });
      j = await r.json().catch(function () { return {}; });
      if (!r.ok) throw new Error(r.status === 404 ? 'The Gmail draft is gone (sent or deleted in Gmail already?). Check Sent in Gmail.' : gErr(r.status, j));
    } else j = await upload(tok, g, 'messages/send');
    g.sentAt = Date.now(); g.sentId = j.id || ''; g.link = gLink('#sent/' + encodeURIComponent(j.threadId || j.id || ''));
    return g;
  }
  /* the line that asks before anything is sent: who it goes to, from whom, with what */
  function confirmHtml(id, items) {
    return '<div class="k-note warn nb-confirm" role="alert"><b>Send ' + (items.length > 1 ? 'these ' + items.length + ' emails' : 'this email') + ' now from ' + esc(me() || 'your Gmail') + '?</b>' +
      items.map(function (g) {
        return '<div class="k-sm" style="margin-top:6px;overflow-wrap:anywhere"><b>' + esc(g.subject) + '</b><br>To: ' + esc(g.to.join(', ')) + (g.cc.length ? '<br>Cc: ' + esc(g.cc.join(', ')) : '') + (g.attach ? '<br>Attached: ' + esc(g.attach) : '') + '</div>';
      }).join('') +
      '<div class="nb-actions" style="margin-top:10px"><span class="k-spacer"></span><button class="k-btn k-btn-sm" type="button" id="' + id + 'No">Cancel</button><button class="k-btn k-btn-sm k-btn-primary" type="button" id="' + id + 'Yes">Confirm send</button></div></div>';
  }
  async function createAll() {
    if (M.busy) return;
    var tokP = gmailToken(); tokP.catch(function () {});   /* asked inside the click, so Google's window is not blocked */
    var todo = M.plan.filter(function (g) { return !g.link && !g.sentAt; });
    var bad = todo.filter(function (g) { return !g.to.length; });
    if (bad.length) { KFO.toast('Add the bank contacts (To) for: ' + bad.map(function (g) { return g.subject; }).join(' · '), 'warn'); return; }
    M.busy = 'draft'; paint();
    try {
      var tok = await tokP;
      for (var i = 0; i < todo.length; i++) {
        var g = todo[i];
        await saveDraft(tok, g);
        KFO.log('Bank draft created', window.NBE.CH[g.ch].name + ' ' + long(g.sds) + ' · ' + g.subject + ' · ' + g.lines.length + ' MID' + (g.lines.length > 1 ? 's' : '') + ' · EGP ' + KFO.money(g.total / 100));
      }
      KFO.toast('Draft' + (todo.length > 1 ? 's' : '') + ' saved in Gmail. Send from here or from Gmail.');
    } catch (e) { KFO.toast(e.message, 'bad'); }
    M.busy = false; paint();
  }
  async function sendAll() {
    if (M.busy) return;
    var tokP = gmailToken(); tokP.catch(function () {});
    var todo = M.plan.filter(function (g) { return !g.sentAt; }), n = 0;
    M.ask = false; M.busy = 'send'; paint();
    try {
      var tok = await tokP;
      for (var i = 0; i < todo.length; i++) {
        var g = todo[i];
        await sendMail(tok, g); n++;
        if (window.NBE.markSent) window.NBE.markSent(g.keys);
        KFO.log('Bank email sent', window.NBE.CH[g.ch].name + ' ' + long(g.sds) + ' · ' + g.subject + ' · to ' + g.to.join(', ') + ' · ' + g.lines.length + ' MID' + (g.lines.length > 1 ? 's' : '') + ' · EGP ' + KFO.money(g.total / 100));
      }
      KFO.toast(n + ' email' + (n > 1 ? 's' : '') + ' sent to the bank from your Gmail. The MIDs are marked as sent.');
    } catch (e) { KFO.toast((n ? n + ' sent, then: ' : 'Not sent: ') + e.message, 'bad'); }
    M.busy = false; paint();
    if (n && window.NBE.refresh) window.NBE.refresh();
  }

  /* ---------- a merchant statement that did not arrive ----------
     Recorded per channel and statement date (this browser + the team's
     copy of it), closed by itself once that day's statement is loaded. */
  var NOST = 'nbe.nostmt';
  var NOKIND = {
    pos: { file: 'VST3', subject: function (sd) { return 'Urgent: Missing VST3 Statements ' + short(sd); } },
    online: { file: 'MIGS', subject: function (sd) { return 'Urgent: Missing MIGS Statements ' + short(sd); } }
  };
  var dashed = function (iso) { var p = p3(iso); return p[2] + '-' + p[1] + '-' + p[0]; };          // 10-12-2026
  var noBody = function (ch, sd) {
    return 'Dear Dina,\nGood day,\n\nKindly need your support in reviewing and processing the files related to the ' + NOKIND[ch].file + ' statement dated ' + dashed(sd) +
      ', as we have not yet received the statement.\n\nThank you for your support and cooperation.\n\n' + SIGN();
  };
  var nsGet = function () { try { return JSON.parse(localStorage.getItem(NOST) || '{}') || {}; } catch (e) { return {}; } };
  var nsSet = function (o) { try { localStorage.setItem(NOST, JSON.stringify(o)); } catch (e) {} };
  var cairoToday = function () { var d = new Date(Date.now() + 2 * 3600e3); return d.toISOString().slice(0, 10); };
  /* statement dates the page has: saved in the database, or in the files now loaded */
  function arrived(ch) {
    var N = window.NBE, have = {};
    ((N.saved && N.saved(ch)) || []).forEach(function (r) { if (r.sdate) have[r.sdate] = 1; });
    ((N.state.f[ch] || {}).ms || []).forEach(function (fe) { if (fe.meta && fe.meta.sd) have[fe.meta.sd] = 1; });
    var b = N.state.lastBuild; if (b && b.ch === ch) Object.keys(b.sdates || {}).forEach(function (d) { have[d] = 1; });   /* a statement file added by hand */
    return have;
  }
  function closeArrived(ch) {
    var o = nsGet(), have = arrived(ch), changed = false;
    Object.keys(o).forEach(function (k) {
      var x = o[k]; if (x.ch !== ch || x.state !== 'missing' || !have[x.sd]) return;
      x.state = 'arrived'; x.arrivedAt = Date.now(); x.how = 'loaded'; changed = true;
      KFO.log('Merchant statement arrived', window.NBE.CH[ch].name + ' ' + long(x.sd) + ' (recorded missing ' + KFO.cairo(x.at) + ')');
    });
    if (changed) nsSet(o);
    return o;
  }
  /* by hand: the statement came (by email from the bank, say), or undo that */
  function markArrived(ch, sd, back) {
    var o = nsGet(), x = o[ch + '|' + sd]; if (!x) return;
    var nm = window.NBE.CH[ch].name + ' ' + long(sd);
    if (back) { x.state = 'missing'; delete x.arrivedAt; delete x.arrivedBy; delete x.how; KFO.log('Merchant statement reopened', nm); }
    else { x.state = 'arrived'; x.arrivedAt = Date.now(); x.arrivedBy = me(); x.how = 'manual'; KFO.log('Merchant statement arrived', nm + ' · marked by hand'); }
    nsSet(o); paintMissing();
    KFO.toast(back ? nm + ' is open again.' : nm + ' marked as arrived.');
  }
  function nsMail(ch, sd) { var who = contactsFor(ch, 'nostmt'); return { ch: ch, sd: sd, kind: {}, to: who.to, cc: who.cc, subject: NOKIND[ch].subject(sd), body: noBody(ch, sd) }; }
  function paintMissing() {
    var box = $('noStmt'); if (!box || !window.NBE) return;
    var ch = window.NBE.state.ch, name = window.NBE.CH[ch].name, o = closeArrived(ch);
    var all = Object.keys(o).map(function (k) { return o[k]; }).filter(function (x) { return x.ch === ch; }).sort(function (a, b) { return a.sd < b.sd ? 1 : -1; });
    var nArr = all.filter(function (x) { return x.state === 'arrived'; }).length;
    var rows = all.filter(function (x) { return M.nsAll || x.state !== 'arrived'; }).slice(0, 15);
    var h = '<div class="k-card-h"><div><div class="k-eyebrow">NBE ' + esc(name) + '</div><b style="font-size:13.5px">Merchant statement didn’t arrive</b></div><span class="k-spacer"></span>' +
      '<div class="nb-pick"><input type="date" id="nsDate" aria-label="Statement date" value="' + esc(M.nsDate || cairoToday()) + '">' +
      '<button class="k-btn k-btn-sm" type="button" id="nsGo"' + (M.nsBusy ? ' disabled' : '') + '>' + (M.nsBusy === 'draft' ? 'Saving draft…' : 'Record + Gmail draft') + '</button>' +
      '<button class="k-btn k-btn-sm k-btn-primary" type="button" id="nsSend"' + (M.nsBusy ? ' disabled' : '') + '>' + (M.nsBusy === 'send' ? 'Sending…' : 'Record + send to NBE') + '</button></div></div>';
    if (M.nsAsk) { var g = nsMail(M.nsAsk.ch, M.nsAsk.sd); h += '<div class="k-card-b">' + confirmHtml('nsC', [g]) + '</div>'; }
    if (all.length) h += '<div class="k-card-b k-row" style="padding-top:0;padding-bottom:0"><span class="k-sm k-faint">' + (all.length - nArr) + ' not arrived</span><span class="k-spacer"></span>' +
      (nArr ? '<button class="k-btn k-btn-sm" type="button" id="nsAll" aria-pressed="' + (M.nsAll ? 'true' : 'false') + '">' + (M.nsAll ? 'Hide arrived' : 'Show arrived (' + nArr + ')') + '</button>' : '') + '</div>';
    if (rows.length) h += '<div class="k-tablewrap"><table class="k-table"><thead><tr><th>Statement date</th><th>Status</th><th>Recorded</th><th>Email to NBE</th><th></th></tr></thead><tbody>' + rows.map(function (x) {
      var got = x.state === 'arrived', d = esc(x.sd);
      var st = '<span class="k-badge k-badge-' + (got ? 'ok">Arrived' : 'warn">Not arrived') + '</span>' +
        (got && x.arrivedAt ? '<div class="k-sm k-faint">' + esc((x.how === 'manual' ? 'marked by ' + (x.arrivedBy || 'hand') : 'statement loaded') + ' · ' + KFO.cairo(x.arrivedAt)) + '</div>' : '');
      var mail = x.sentAt ? '<span class="k-badge k-badge-ok">Sent</span> <span class="k-sm k-faint">' + esc(KFO.cairo(x.sentAt)) + '</span> · <a href="' + esc(x.link) + '" target="_blank" rel="noopener">Open in Gmail</a>'
        : x.link ? 'Draft · <a href="' + esc(x.link) + '" target="_blank" rel="noopener">Open in Gmail</a>' : x.err ? '<span class="k-sm" style="color:var(--k-bad);overflow-wrap:anywhere">Not saved: ' + esc(x.err) + '</span>' : '—';
      var act = got ? (x.how === 'manual' ? '<button class="k-btn k-btn-sm" type="button" data-nsback="' + d + '">Undo</button>' : '')
        : (!x.sentAt ? '<button class="k-btn k-btn-sm" type="button" data-nssend="' + d + '">' + (x.link ? 'Send draft' : 'Send') + '</button>' + (!x.link ? '<button class="k-btn k-btn-sm" type="button" data-nsdraft="' + d + '">Draft</button>' : '') : '') +
          '<button class="k-btn k-btn-sm k-btn-primary" type="button" data-nsok="' + d + '">Mark arrived</button>';
      return '<tr><td>' + esc(long(x.sd)) + '</td><td>' + st + '</td><td class="k-sm">' + esc(KFO.cairo(x.at) + (x.by ? ' · ' + x.by : '')) + '</td><td class="k-sm">' + mail + '</td><td><div class="nb-actions" style="justify-content:flex-end">' + act + '</div></td></tr>';
    }).join('') + '</tbody></table></div>';
    else if (all.length) h += '<div class="k-card-b k-sm k-faint">Every recorded statement has arrived.</div>';
    box.innerHTML = h;
    $('nsDate').addEventListener('change', function () { M.nsDate = $('nsDate').value; });
    $('nsGo').addEventListener('click', function () { noStatement(ch, $('nsDate').value); });
    $('nsSend').addEventListener('click', function () { askSend(ch, $('nsDate').value); });
    if ($('nsAll')) $('nsAll').addEventListener('click', function () { M.nsAll = !M.nsAll; paintMissing(); });
    if ($('nsCNo')) $('nsCNo').addEventListener('click', function () { M.nsAsk = null; paintMissing(); });
    if ($('nsCYes')) $('nsCYes').addEventListener('click', function () { var a = M.nsAsk; M.nsAsk = null; noStatement(a.ch, a.sd, true); });
    box.querySelectorAll('[data-nsok]').forEach(function (b) { b.addEventListener('click', function () { markArrived(ch, b.getAttribute('data-nsok')); }); });
    box.querySelectorAll('[data-nsback]').forEach(function (b) { b.addEventListener('click', function () { markArrived(ch, b.getAttribute('data-nsback'), true); }); });
    box.querySelectorAll('[data-nssend]').forEach(function (b) { b.addEventListener('click', function () { askSend(ch, b.getAttribute('data-nssend')); }); });
    box.querySelectorAll('[data-nsdraft]').forEach(function (b) { b.addEventListener('click', function () { noStatement(ch, b.getAttribute('data-nsdraft')); }); });
  }
  /* checks first, then shows who it goes to; nothing leaves until Confirm send */
  async function askSend(ch, sd) {
    if (M.nsBusy) return;
    var why = await nsCheck(ch, sd, true); if (why) { KFO.toast(why, 'warn'); return; }
    M.nsAsk = { ch: ch, sd: sd }; paintMissing();
  }
  async function nsCheck(ch, sd, send) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(sd || '')) return 'Pick the statement date';
    var x = nsGet()[ch + '|' + sd];
    if (x && x.state === 'arrived') return 'The ' + window.NBE.CH[ch].name + ' statement of ' + long(sd) + ' is marked as arrived.';
    if (!x && arrived(ch)[sd]) return 'The ' + window.NBE.CH[ch].name + ' statement of ' + long(sd) + ' is already here.';
    if (x && x.sentAt) return 'Already sent to NBE on ' + KFO.cairo(x.sentAt) + '.';
    if (x && x.link && !send) return 'Already recorded, and its draft is in Gmail.';
    await loadContacts();
    if (!contactsFor(ch, 'nostmt').to.length) { M.loaded = false; await loadContacts(); }   /* saved since the page opened */
    if (!contactsFor(ch, 'nostmt').to.length) return 'No NBE contacts saved for a missing ' + window.NBE.CH[ch].name + ' statement. Owner/Admin: add them to bank-contacts.';
    return '';
  }
  /* record the day and save a draft, or (send) send it: Gmail permission is asked first, inside the click */
  async function noStatement(ch, sd, send) {
    if (M.nsBusy) return;
    var tokP = gmailToken(); tokP.catch(function () {});
    var why = await nsCheck(ch, sd, send); if (why) { KFO.toast(why, 'warn'); return; }
    var o = nsGet(), key = ch + '|' + sd, x = o[key], nm = window.NBE.CH[ch].name + ' ' + long(sd);
    if (!x) { x = o[key] = { ch: ch, sd: sd, at: Date.now(), by: me(), state: 'missing' }; nsSet(o); KFO.log('Merchant statement missing', nm); }
    M.nsBusy = send ? 'send' : 'draft'; paintMissing();
    try {
      var g = nsMail(ch, sd); if (x.draftId) g.draftId = x.draftId;
      var tok = await tokP;
      if (send) await sendMail(tok, g); else await saveDraft(tok, g);
      o = nsGet(); var y = o[key]; delete y.err; y.link = g.link;
      if (send) { y.sentAt = g.sentAt; y.sentBy = me(); delete y.draftId; } else { y.draftId = g.draftId; y.draftAt = Date.now(); }
      nsSet(o);
      KFO.log(send ? 'Bank email sent' : 'Bank draft created', nm + ' · ' + g.subject + (send ? ' · to ' + g.to.join(', ') : ''));
      KFO.toast(send ? 'Sent to NBE from your Gmail. Mark the day as arrived when the statement comes.' : 'Recorded. The draft to NBE is in Gmail.');
    } catch (e) {
      o = nsGet(); if (o[key]) { o[key].err = e.message; nsSet(o); }
      KFO.log(send ? 'Bank email failed' : 'Bank draft failed', nm + ' · ' + e.message);
      KFO.toast('Recorded as missing. ' + (send ? 'Not sent: ' : 'Draft not saved: ') + e.message, 'bad');
    }
    M.nsBusy = false; paintMissing();
  }

  /* one email's sheet, downloaded as it is attached: the bank statement lines (or statement rows) as they came */
  function sheetOf(g) {
    SHEET.write(g.kind.tabs(g.sd, g.vd, g.lines).map(function (t) { return { name: t.name, head: [], rows: t.rows, freeze: false, autofilter: false, plain: true }; }), g.file);
    KFO.log('Bank sheet downloaded', window.NBE.CH[g.ch].name + ' ' + long(g.sds) + ' · ' + g.file + ' · ' + g.lines.length + ' MID' + (g.lines.length > 1 ? 's' : ''));
  }
  /* the same sheets as the email attachments, downloaded: one file per kind */
  function download(cases) {
    var plan = planFor(cases), diffN = cases.filter(function (c) { return c.type === 'diff'; }).length;
    if (!plan.length) { KFO.toast(diffN ? 'Amount differences have no bank sheet — use Email the bank → Copy message.' : 'Nothing missing or unpaid selected.', 'warn'); return; }
    plan.forEach(function (g) {
      SHEET.write(g.kind.tabs(g.sd, g.vd, g.lines).map(function (t) { return { name: t.name, head: [], rows: t.rows, freeze: false, autofilter: false, plain: true }; }), g.file);
      KFO.log('Bank sheet downloaded', window.NBE.CH[g.ch].name + ' ' + long(g.sds) + ' · ' + g.file + ' · ' + g.lines.length + ' MID' + (g.lines.length > 1 ? 's' : ''));
    });
    KFO.toast(plan.length + ' file' + (plan.length > 1 ? 's' : '') + ' downloaded' + (diffN ? ' · ' + diffN + ' amount difference' + (diffN > 1 ? 's' : '') + ' not included' : ''));
    return plan.map(function (g) { return g.file; });
  }
  /* Online + POS missing-from-statement lines in one sheet, one header, rows under each other (same bank layout for both) */
  function downloadBoth(cases) {
    var plan = planFor(cases).filter(function (g) { return g.type === 'bank'; });
    if (!plan.length) { KFO.toast('Nothing missing from the merchant statements in Online or POS.', 'warn'); return; }
    var rows = [], sds = [], n = 0;
    plan.forEach(function (g) { var r = bankRows(g.vd, g.lines); rows = rows.length ? rows.concat(r.slice(1)) : r; g.sds.forEach(function (d) { if (sds.indexOf(d) < 0) sds.push(d); }); n += g.lines.length; });
    sds.sort();
    var chs = plan.map(function (g) { return window.NBE.CH[g.ch].name; }).join(' & '), file = 'Missing NBE ' + chs + ' ' + short(sds) + '.xlsx';
    SHEET.write([{ name: 'Sheet1', head: [], rows: rows, freeze: false, autofilter: false, plain: true }], file);
    KFO.log('Bank sheet downloaded', chs + ' ' + long(sds) + ' · ' + file + ' · ' + n + ' MID' + (n > 1 ? 's' : ''));
    KFO.toast('One sheet: ' + (rows.length - 1) + ' bank line' + (rows.length > 2 ? 's' : '') + ' from ' + chs);
    return file;
  }

  window.NBEMail = { loadContacts: loadContacts, contacts: function () { return M.contacts; }, sign: SIGN, saveDraft: saveDraft, sendMail: sendMail, confirmHtml: confirmHtml, markArrived: markArrived, gmailToken: gmailToken, canSave: canSave, dbOn: dbOn, list: list, download: download, downloadBoth: downloadBoth, fromCase: fromCase,  paintMissing: paintMissing, noStatement: noStatement,  plan: plan, parentMid: parentMid, kinds: KINDS, planFor: planFor, mime: mime, _m: M, _setContacts: function (c) { M.contacts = c; M.loaded = true; } };
})();
