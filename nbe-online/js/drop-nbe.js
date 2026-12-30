/* NBE Reconciliation · rows that are not real "not matched" work (Jimy, 2026-12-21)
   Kashier's NOT_MATCHED export carries two kinds of rows nobody should chase:
   1. Duplicates: the same statement line uploaded to Kashier twice, so it comes
      back under a second Kashier row ID (same statement date, MID, card, trans.
      date, approval, amount and net). One copy is kept; the others are left out.
   2. PSP: rows of a MID in the PSP list (Settings) — that MID is not reconciled.
   A Kashier export with a "Comments" column teaches the page too: a row marked
   "Duplicated…" or "PSP" is remembered by its Kashier row ID for the whole team
   (shared nbe-online/ignored-rows; Owner/Admin write it, everyone reads it).
   Left-out rows get state 'dropped' (why: dup | psp) and leave the follow-up,
   the Not Matched sheet and the counts; in the team database the flag is closed. */
(function () {
  'use strict';
  var TOOL = 'nbe-online', KEY = 'ignored-rows', LS = 'nbe.ignored';
  var B = function () { return window.NBE; };
  var list = function () { var v = B().lsGet(LS, null); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; };

  /** the statement line itself, whatever Kashier row ID it got; '' when too little to tell */
  function lineKey(t) {
    var card = String(t.card || '').trim(), appr = String(t.appr || '').trim();
    if (!card || !appr || !t.sd) return '';
    return [t.sd, B().nmid(t.mid || t.raw || ''), card, t.td || '', appr, t.amt, t.net].join('~');
  }
  /** what a Kashier comment says about the row */
  function fromComment(c) {
    var s = String(c == null ? '' : c).trim();
    if (/duplicat/i.test(s)) return 'dup';
    if (/^psp\b/i.test(s)) return 'psp';
    return '';
  }
  /** why a NOT_MATCHED row from the file is left out, or '' */
  function why(kid, comment) {
    var c = fromComment(comment); if (c) return c;
    var x = kid ? list()[String(kid)] : null;
    return x ? x.why : '';
  }
  /** a NOT_MATCHED row whose line is already in the file (matched, or an earlier copy) is a duplicate */
  function fileDups(tx) {
    var seen = {}, out = [], keep = [];
    tx.forEach(function (t) { if (!t.nm) { var k = lineKey(t); if (k) seen[k] = t.kid || t.ktx || 'matched'; } });
    tx.forEach(function (t) {
      if (!t.nm) { keep.push(t); return; }
      var k = lineKey(t);
      if (k && seen[k] !== undefined) { t.dropWhy = 'dup'; t.dupOf = seen[k]; out.push(t); return; }
      if (k) seen[k] = t.kid;
      keep.push(t);
    });
    return { keep: keep, dropped: out };
  }

  /** a row left out as a duplicate, while the bank paid (or debited) its MID that day for both copies: put it back (Jimy 2026-12-30) */
  function paidTwice(ms, bk, vdOf) {
    var by = {}, n = 0;
    (ms.dups || []).forEach(function (t) { var k = t.sd + '|' + t.mid; (by[k] = by[k] || []).push(t); });
    Object.keys(by).forEach(function (k) {
      var g = by[k], sd = g[0].sd, mid = g[0].mid, vd = vdOf(sd), seen = false, bank = 0, net = 0, add = 0;
      bk.lines.forEach(function (l) { if (l.mid === mid && l.vd === vd) { seen = true; bank += l.amt; } });
      ms.tx.forEach(function (t) { if (t.sd === sd && t.mid === mid) net += t.net; });
      g.forEach(function (t) { add += t.net; });
      if (!seen || !add || net + add !== bank) return;
      g.forEach(function (t) { t.twice = 1; delete t.dropWhy; ms.tx.push(t); n++; });
      ms.dups = ms.dups.filter(function (t) { return !t.twice; });
    });
    if (n) ms.notes.push(['ok', n + ' of the rows left out as duplicates ' + (n > 1 ? 'were' : 'was') + ' put back: the bank’s total for the MID counts both copies.']);
    return n;
  }

  /** remember row IDs from the file's comments: this browser always, the team list when Owner/Admin */
  function learn(rows) {
    var cur = list(), add = 0, now = Date.now(), me = (KFO.session() || {}).email || '';
    rows.forEach(function (r) { if (!r.kid || (cur[r.kid] && cur[r.kid].why === r.why)) return; cur[r.kid] = { why: r.why, mid: r.mid, sd: r.sd, net: r.net, at: now, by: me }; add++; });
    if (!add) return 0;
    B().lsSet(LS, cur);
    KFO.log('Not matched → left out', add + ' Kashier row' + (add > 1 ? 's' : '') + ' marked duplicate / PSP from the file’s Comments');
    var ses = KFO.session();
    if (ses && (ses.role === 'Owner' || ses.role === 'Admin') && window.KDB && KDB.session())
      KDB.upsert('shared', [{ tool: TOOL, key: KEY, value: cur }], 'tool,key').catch(function (e) { KFO.toast('Left-out rows saved in this browser only: ' + e.message, 'warn'); });
    return add;
  }
  async function load() {
    if (!(window.KDB && KDB.session())) return;
    try {
      var r = await KDB.select('shared', { select: 'value', tool: 'eq.' + TOOL, key: 'eq.' + KEY });
      if (r && r[0] && r[0].value && typeof r[0].value === 'object') { var mine = list(), team = r[0].value; Object.keys(mine).forEach(function (k) { if (!team[k]) team[k] = mine[k]; }); B().lsSet(LS, team); }
    } catch (e) {}
  }

  /** go over the saved not-matched list: PSP MIDs, listed row IDs and duplicate copies become 'dropped' */
  function clean() {
    var nb = B(); if (!nb) return 0;
    var reg = nb.lsGet(nb.NM, {}) || {}, ex = nb.exclSet(), ign = list(), now = Date.now(), n = { dup: 0, psp: 0 }, chs = {};
    var drop = function (k, w, of) { var x = reg[k]; x.state = 'dropped'; x.dropWhy = w; x.droppedAt = now; if (of) x.dupOf = of; n[w]++; chs[x.ch] = 1; };
    var keys = Object.keys(reg).filter(function (k) { return reg[k] && reg[k].state === 'open'; });
    keys.forEach(function (k) {
      var x = reg[k], w = ex[nb.nmid(x.raw || x.mid)] ? 'psp' : (x.id && ign[String(x.id)] ? ign[String(x.id)].why : '');
      if (w) drop(k, w);
    });
    /* duplicate copies: keep one that is already worked on (matched / sent to Finance), else the lowest row ID */
    var groups = {};
    Object.keys(reg).forEach(function (k) { var x = reg[k]; if (!x || x.state === 'dropped' || x.twice) return; var g = lineKey(x); if (g) (groups[x.ch + '|' + g] = groups[x.ch + '|' + g] || []).push(k); });
    Object.keys(groups).forEach(function (g) {
      var ks = groups[g]; if (ks.length < 2) return;
      var worked = ks.filter(function (k) { return reg[k].state !== 'open'; });
      var keep = worked[0] || ks.slice().sort(function (a, b) { var p = Number(reg[a].id), q = Number(reg[b].id); return (p - q) || (a < b ? -1 : 1); })[0];
      ks.forEach(function (k) { if (k !== keep && reg[k].state === 'open') drop(k, 'dup', reg[keep].id || keep); });
    });
    if (!n.dup && !n.psp) return 0;
    nb.lsSet(nb.NM, reg);
    KFO.log('Not matched → left out', (n.dup ? n.dup + ' duplicate' + (n.dup > 1 ? 's' : '') : '') + (n.dup && n.psp ? ' · ' : '') + (n.psp ? n.psp + ' PSP' : ''));
    if (window.NV) Object.keys(chs).forEach(function (c) { NV.sync(c); });
    if (nb.refresh) nb.refresh();
    return n.dup + n.psp;
  }
  /** for the Follow-up card */
  function summary(ch) {
    var reg = B().lsGet(B().NM, {}) || {}, s = { dup: { n: 0, t: 0 }, psp: { n: 0, t: 0 } };
    Object.keys(reg).forEach(function (k) { var x = reg[k]; if (x.ch !== ch || x.state !== 'dropped') return; var b = s[x.dropWhy === 'psp' ? 'psp' : 'dup']; b.n++; b.t += x.net || 0; });
    return s;
  }

  window.NBDROP = { lineKey: lineKey, fromComment: fromComment, why: why, fileDups: fileDups, paidTwice: paidTwice, learn: learn, load: load, clean: clean, summary: summary, list: list };
  load().then(clean, clean);
})();
