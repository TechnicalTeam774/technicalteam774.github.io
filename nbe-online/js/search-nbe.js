/* NBE Reconciliation · Search the merchant statements
   One flag at a time, by hand: type the card, auth (approval) code, MID or
   amount and see whether that transaction is in NBE's merchant statements
   saved for the team — in the database, or in the Drive archive once moved.
   Every filled box must match. NBE statements carry no RRN, so there is no
   RRN box here (the RRN search is in Flags Check for Banque Misr).
   Shown at the top of the Flags tab. Uses window.NBE, KVault, KDB and NV. */
(function () {
  'use strict';
  if (!window.NBE || !document.getElementById('pFlags')) return;
  var TOOL = 'nbe-online', $ = function (i) { return document.getElementById(i); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var dg = function (v) { return String(v == null ? '' : v).replace(/\D/g, ''); };
  var an = function (v) { return String(v == null ? '' : v).toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^0+/, ''); };
  var on = function () { return !!(window.KVault && KVault.on()); };
  var plus = function (iso, n) { var t = new Date(iso + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
  var CACHE = new Map(), HAVE = {}, busy = false, MAX = 300;

  var card = document.createElement('div');
  card.className = 'k-card'; card.id = 'mssCard0'; card.style.marginBottom = '14px';
  card.innerHTML = '<div class="k-card-h"><h3 style="margin:0">Search the merchant statements</h3><span class="k-spacer"></span><span class="k-sm k-faint">Is this transaction in NBE\'s statement? Every filled box must match.</span></div>' +
    '<div class="k-card-b"><div class="k-filters">' +
    '<div class="k-field"><label for="mssCard">Card</label><input type="text" id="mssCard" inputmode="numeric" autocomplete="off" placeholder="First 6, last 4 or both"></div>' +
    '<div class="k-field"><label for="mssAuth">Auth code</label><input type="text" id="mssAuth" autocomplete="off" placeholder="e.g. 100005 or 1G30NP"></div>' +
    '<div class="k-field"><label for="mssMid">MID</label><input type="text" id="mssMid" autocomplete="off" placeholder="e.g. 1555026004"></div>' +
    '<div class="k-field"><label for="mssAmt">Amount (optional)</label><input type="text" id="mssAmt" inputmode="decimal" autocomplete="off" placeholder="e.g. 1250.50"></div>' +
    '<div class="k-field"><label for="mssCh">Channel</label><select id="mssCh"><option value="both">Online + POS</option><option value="online">Online</option><option value="pos">POS</option></select></div>' +
    '<div class="k-field"><label for="mssFrom">Statement date from</label><input type="date" id="mssFrom"></div>' +
    '<div class="k-field"><label for="mssTo">to</label><input type="date" id="mssTo"></div>' +
    '</div><div class="k-row" style="gap:10px;margin-top:14px;flex-wrap:wrap"><button class="k-btn k-btn-primary" type="button" id="mssGo">Search</button><button class="k-btn k-btn-ghost" type="button" id="mssClr">Clear</button>' +
    '<span class="k-sm k-faint" id="mssInfo"></span></div>' +
    '<div class="k-note" id="mssMsg" style="margin-top:12px" hidden></div><div id="mssOut"></div></div>';
  var sec = $('pFlags'); sec.insertBefore(card, sec.firstChild);
  var say = function (t, cls) { var m = $('mssMsg'); m.hidden = !t; m.className = 'k-note' + (cls ? ' ' + cls : ''); m.innerHTML = t || ''; };

  /** saved statement dates for a channel: { 'YYYY-MM-DD': 'db' | 'arc' } */
  async function dates(ch) {
    var db = await KDB.select('statements', { select: 'sdate', tool: 'eq.' + TOOL, channel: 'eq.' + ch, limit: 1000 });
    var arc = (window.NV ? ((await NV.days()) || {})[ch] : null) || {}, o = {};
    db.forEach(function (r) { o[r.sdate] = 'db'; }); Object.keys(arc).forEach(function (d) { if (!o[d]) o[d] = 'arc'; });
    return o;
  }
  async function refreshDates() {
    if (!on()) { $('mssInfo').textContent = 'Open NBE Reconciliation from the portal to search the saved statements.'; return; }
    try { HAVE = { online: await dates('online'), pos: await dates('pos') }; } catch (e) { $('mssInfo').textContent = 'Could not read the saved dates: ' + (e.message || e); return; }
    var all = Object.keys(HAVE.online).concat(Object.keys(HAVE.pos)).sort();
    if (!all.length) { $('mssInfo').textContent = 'No NBE statements are saved yet.'; return; }
    var last = all[all.length - 1];
    if (!$('mssTo').value) $('mssTo').value = last;
    if (!$('mssFrom').value) $('mssFrom').value = plus(last, -13);
    $('mssInfo').textContent = 'Saved statements: ' + NBE.dd(all[0]) + ' – ' + NBE.dd(last) + '.';
  }

  /** one saved date → [{ mid, name, card, f6, l4, auth, amt (piasters), net, td }] */
  async function rowsOf(ch, sd) {
    var k = ch + '|' + sd, c0 = CACHE.get(k); if (c0 && Date.now() - c0.t < 6e5) return c0.rows;   /* kept 10 minutes */
    var raw;
    if (HAVE[ch][sd] === 'db') { var s = await KVault.loadStatement(TOOL, ch, sd); raw = s && s.rows; }
    else raw = (await NV.loadArchived(ch, sd)).rows;
    var t = raw && NBE.msTable([{ name: 'MS', rows: raw }]), out = [];
    if (t) {
      var m = t.m, mdy = NBE.colIsMdy(t.rows, t.hi + 1, m.tdate), g = function (x, f) { return m[f] === undefined ? '' : x[m[f]]; };
      for (var r = t.hi + 1; r < t.rows.length; r++) {
        var x = t.rows[r] || [], c = dg(g(x, 'card')), a = g(x, 'amt');
        if (!c || a === '' || a == null) continue;
        out.push({ mid: NBE.nmid(g(x, 'mid')), name: String(g(x, 'name') || '').trim(), card: String(g(x, 'card') || '').trim(), f6: c.slice(0, 6), l4: c.slice(-4),
          auth: String(g(x, 'appr') == null ? '' : g(x, 'appr')).trim(), amt: NBE.cents(a), net: m.net === undefined ? null : NBE.cents(g(x, 'net')), td: NBE.pdate(g(x, 'tdate'), mdy) });
      }
    }
    CACHE.set(k, { t: Date.now(), rows: out }); return out;
  }

  function want() {
    var w = {}, c = dg($('mssCard').value), a = $('mssAuth').value.trim(), m = $('mssMid').value.trim(), v = $('mssAmt').value.trim();
    if (c) {
      if (c.length >= 10) { w.f6 = c.slice(0, 6); w.l4 = c.slice(-4); }
      else if (c.length === 6) w.f6 = c;
      else if (c.length === 4) w.l4 = c;
      else return { err: 'Card: type the first 6 digits, the last 4, or the card as the flag shows it (e.g. 400000******0000).' };
    }
    if (a) w.auth = an(a) || '0';
    if (m) w.mid = NBE.nmid(m);
    if (v) { var n = parseFloat(v.replace(/,/g, '')); if (isNaN(n)) return { err: 'Amount: type a number, e.g. 1250.50.' }; w.amt = Math.round(Math.abs(n) * 100); }
    if (!Object.keys(w).length) return { err: 'Fill at least one box: card, auth code or MID.' };
    if (Object.keys(w).length === 1 && w.amt != null) return { err: 'An amount alone matches too much. Add the card, auth code or MID.' };
    return w;
  }
  function hit(x, w) {
    if (w.f6 && x.f6 !== w.f6) return false;
    if (w.l4 && x.l4 !== w.l4) return false;
    if (w.auth && (!x.auth || (an(x.auth) || '0') !== w.auth)) return false;
    if (w.mid && x.mid !== w.mid) return false;
    if (w.amt != null && Math.abs(x.amt) !== w.amt) return false;
    return true;
  }
  function said(w) {
    var p = [];
    if (w.f6 || w.l4) p.push('card ' + (w.f6 || '······') + '******' + (w.l4 || '····'));
    if (w.auth) p.push('auth ' + w.auth); if (w.mid) p.push('MID ' + w.mid);
    if (w.amt != null) p.push('EGP ' + KFO.money(w.amt / 100));
    return p.join(' · ');
  }

  async function go() {
    if (busy) return;
    var w = want(); $('mssOut').innerHTML = '';
    if (w.err) { say(esc(w.err), 'warn'); return; }
    if (!on()) { say('Open NBE Reconciliation from the portal to search the saved statements.', 'warn'); return; }
    busy = true; $('mssGo').disabled = true;
    try {
      await refreshDates();
      var from = $('mssFrom').value, to = $('mssTo').value;
      if (from && to && from > to) { var t = from; from = to; to = t; }
      var chans = $('mssCh').value === 'both' ? ['online', 'pos'] : [$('mssCh').value], list = [];
      chans.forEach(function (c) { Object.keys(HAVE[c] || {}).sort().forEach(function (d) { if ((!from || d >= from) && (!to || d <= to)) list.push([c, d]); }); });
      if (!list.length) { say('No saved ' + chans.map(function (c) { return NBE.CH[c].name; }).join(' or ') + ' statements between ' + (from ? NBE.dd(from) : 'the start') + ' and ' + (to ? NBE.dd(to) : 'today') + '. Widen the dates.', 'warn'); return; }
      var found = [], rows = 0, bad = [];
      for (var i = 0; i < list.length; i++) {
        say('Reading ' + NBE.CH[list[i][0]].name + ' statement ' + (i + 1) + ' of ' + list.length + ' (' + esc(NBE.dd(list[i][1])) + ')…');
        var rs; try { rs = await rowsOf(list[i][0], list[i][1]); } catch (e) { bad.push(NBE.dd(list[i][1])); continue; }
        rows += rs.length;
        rs.forEach(function (x) { if (hit(x, w)) found.push({ ch: list[i][0], sd: list[i][1], x: x }); });
      }
      found.sort(function (a, b) { return a.sd < b.sd ? 1 : a.sd > b.sd ? -1 : 0; });
      var tot = found.reduce(function (s, f) { return s + f.x.amt; }, 0);
      var ds = list.map(function (l) { return l[1]; }).sort();
      var scope = list.length + ' statement' + (list.length === 1 ? '' : 's') + ' (' + chans.map(function (c) { return NBE.CH[c].name; }).join(' + ') + ', dated ' + NBE.dd(ds[0]) + ' – ' + NBE.dd(ds[ds.length - 1]) + ', ' + KFO.num(rows) + ' rows)';
      say((found.length ? '<b>Found ' + KFO.num(found.length) + ' row' + (found.length === 1 ? '' : 's') + ' · EGP ' + KFO.money(tot / 100) + '</b>' : '<b>Not in the merchant statements</b>') +
        ' — ' + esc(said(w)) + ', searched ' + esc(scope) + '.' + (bad.length ? ' Could not read: ' + esc(bad.join(', ')) + '.' : '') + (found.length > MAX ? ' Showing the newest ' + MAX + '.' : ''), found.length ? 'ok' : 'bad');
      $('mssOut').innerHTML = found.length ? '<div class="k-tablewrap" style="margin-top:12px;max-height:420px"><table class="k-table"><thead><tr><th>Channel</th><th>Statement date</th><th>Txn date</th><th>MID</th><th>Merchant</th><th>Card</th><th>Auth</th><th style="text-align:end">Amount</th><th style="text-align:end">Net</th></tr></thead><tbody>' +
        found.slice(0, MAX).map(function (f) {
          var x = f.x;
          return '<tr><td>' + esc(NBE.CH[f.ch].name) + '</td><td class="k-num">' + esc(NBE.dd(f.sd)) + '</td><td class="k-num">' + esc(x.td ? NBE.dd(x.td) : '') + '</td><td class="k-num">' + esc(x.mid) + '</td><td>' + esc(x.name) + '</td><td class="k-num">' + esc(x.card) + '</td><td class="k-num">' + esc(x.auth) +
            '</td><td class="k-num" style="text-align:end">' + KFO.money(x.amt / 100) + '</td><td class="k-num" style="text-align:end">' + (x.net == null ? '' : KFO.money(x.net / 100)) + '</td></tr>';
        }).join('') + '</tbody></table></div>' : '';
    } catch (e) { say('The search stopped: ' + esc(e.message || e), 'bad'); }
    finally { busy = false; $('mssGo').disabled = false; }
  }
  function clear() { ['mssCard', 'mssAuth', 'mssMid', 'mssAmt'].forEach(function (i) { $(i).value = ''; }); say(''); $('mssOut').innerHTML = ''; $('mssCard').focus(); }
  $('mssGo').addEventListener('click', function () { go(); });
  $('mssClr').addEventListener('click', clear);
  ['mssCard', 'mssAuth', 'mssMid', 'mssAmt'].forEach(function (i) { $(i).addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); go(); } }); });
  $('tFlags').addEventListener('click', function () { if (!Object.keys(HAVE).length) refreshDates(); });
  window.NSQ = { search: go, want: want, cache: CACHE };
})();
