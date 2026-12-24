/* Flags Check · Search the merchant statements
   One flag at a time, by hand: type any of card, auth code, RRN, MID (and the
   amount if you like) and see whether that transaction is in the Banque Misr
   merchant statements loaded in this browser — POS (120) and E-Commerce (73).
   Every filled box must match. Reads the compact index each statement file
   keeps (rrncheck → ix), one file at a time, so nothing extra is held in memory.
   Uses app.js's globals ($, DB, CH, getIx, dig, money, plain, pretty). */
(function () {
  'use strict';
  if (typeof DB === 'undefined' || !$('res')) return;
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var nz = function (s) { return String(s || '').replace(/^0+/, ''); };
  var MAX = 300, busy = false;

  var box = document.createElement('section');
  box.className = 'srcbar open'; box.id = 'msq'; box.hidden = true;   /* opened by "Search statements" in the header (results-rrn.js) */
  box.innerHTML =
    '<div class="srchead" style="cursor:default"><h2>Search the merchant statements</h2>' +
    '<div class="srcsum">Is this transaction in the bank\'s statement? Fill any box — every filled box must match.</div></div>' +
    '<div class="srcbody" style="display:block">' +
    '<div class="sqrow">' +
    '<input type="text" id="sqCard" inputmode="numeric" autocomplete="off" placeholder="Card · first 6, last 4 or both" aria-label="Card number" style="flex:1;min-width:170px">' +
    '<input type="text" id="sqAuth" inputmode="numeric" autocomplete="off" placeholder="Auth code" aria-label="Auth code" style="width:120px">' +
    '<input type="text" id="sqRrn" inputmode="numeric" autocomplete="off" placeholder="RRN" aria-label="RRN" style="width:150px">' +
    '<input type="text" id="sqMid" inputmode="numeric" autocomplete="off" placeholder="MID (merchant number)" aria-label="MID" style="width:170px">' +
    '<input type="text" id="sqAmt" inputmode="decimal" autocomplete="off" placeholder="Amount (optional)" aria-label="Amount" style="width:130px">' +
    '<select id="sqCh" aria-label="Channel"><option value="both">POS + E-Commerce</option><option value="pos">POS only</option><option value="ecom">E-Commerce only</option></select>' +
    '<button class="btn pri" type="button" id="sqGo">Search</button>' +
    '<button class="btn quiet" type="button" id="sqClr">Clear</button>' +
    '</div>' +
    '<div class="hint" id="sqMsg"></div>' +
    '<div id="sqOut"></div></div>';
  var main = document.querySelector('main');
  main.insertBefore(box, main.firstChild);
  box.style.margin = '0 0 12px';

  /** the boxes → what to look for; null + a reason when a box can't be read */
  function want() {
    var w = {}, c = dig($('sqCard').value), a = dig($('sqAuth').value), r = dig($('sqRrn').value), m = dig($('sqMid').value), v = $('sqAmt').value.trim();
    if (c) {
      if (c.length >= 10) { w.f6 = c.slice(0, 6); w.l4 = c.slice(-4); }
      else if (c.length === 6) w.f6 = c;
      else if (c.length === 4) w.l4 = c;
      else return { err: 'Card: type the first 6 digits, the last 4, or the card as the flag shows it (e.g. 512345******1234).' };
    }
    if (a) w.auth = nz(a) || '0';
    if (r) w.rrn = nz(r) || '0';
    if (m) w.mid = nz(m) || '0';
    if (v) { var n = parseFloat(v.replace(/,/g, '')); if (isNaN(n)) return { err: 'Amount: type a number, e.g. 1250.50.' }; w.amt = Math.round(Math.abs(n) * 100); }
    if (!Object.keys(w).length) return { err: 'Fill at least one box: card, auth code, RRN or MID.' };
    if (Object.keys(w).length === 1 && w.amt != null) return { err: 'An amount alone matches too much. Add the card, auth code, RRN or MID.' };
    return w;
  }
  /* ix row: [mid, first6, last4, amount, auth(6), batch, terminal, name, txn date, net, statement date, rrn] */
  function hit(x, w) {
    if (w.f6 && x[1] !== w.f6) return false;
    if (w.l4 && x[2] !== w.l4) return false;
    if (w.auth && (!x[4] || (nz(x[4]) || '0') !== w.auth)) return false;
    if (w.rrn && (!x[11] || (nz(x[11]) || '0') !== w.rrn)) return false;
    if (w.mid && (nz(x[0]) || '0') !== w.mid) return false;
    if (w.amt != null && Math.round(Math.abs(x[3]) * 100) !== w.amt) return false;
    return true;
  }
  function said(w) {
    var p = [];
    if (w.f6 || w.l4) p.push('card ' + (w.f6 || '······') + '******' + (w.l4 || '····'));
    if (w.auth) p.push('auth ' + w.auth); if (w.rrn) p.push('RRN ' + w.rrn); if (w.mid) p.push('MID ' + w.mid);
    if (w.amt != null) p.push('EGP ' + money(w.amt / 100));
    return p.join(' · ');
  }

  async function go() {
    if (busy) return;
    var w = want(), out = $('sqOut'), msg = $('sqMsg');
    if (w.err) { msg.textContent = w.err; out.innerHTML = ''; return; }
    var chans = $('sqCh').value === 'both' ? ['pos', 'ecom'] : [$('sqCh').value];
    var files = []; chans.forEach(function (c) { Object.keys(DB[c].files).sort().forEach(function (n) { files.push([c, n]); }); });
    if (!files.length) { msg.textContent = 'No merchant statements are loaded for ' + chans.map(function (c) { return CH[c].name; }).join(' or ') + ' yet. Add them under Sources below.'; out.innerHTML = ''; return; }
    busy = true; $('sqGo').disabled = true;
    var found = [], from = '', to = '', rows = 0, bad = 0;
    try {
      for (var i = 0; i < files.length; i++) {
        var c = files[i][0], n = files[i][1], F = DB[c].files[n] || {};
        if (F.from && (!from || F.from < from)) from = F.from; if (F.to && (!to || F.to > to)) to = F.to;
        if (i % 20 === 0) { msg.textContent = 'Searching ' + (i + 1) + ' of ' + files.length + ' statement files…'; await new Promise(function (r) { setTimeout(r, 0); }); }
        var ix; try { ix = await getIx(c, n); } catch (e) { bad++; continue; }
        if (!ix) { bad++; continue; }
        rows += ix.length;
        for (var j = 0; j < ix.length; j++) if (hit(ix[j], w)) found.push([c, n, ix[j]]);
      }
    } finally { busy = false; $('sqGo').disabled = false; }
    found.sort(function (a, b) { return (b[2][8] || '').localeCompare(a[2][8] || ''); });
    var scope = plain(files.length) + ' statement file' + (files.length === 1 ? '' : 's') + ' (' + chans.map(function (c) { return CH[c].name; }).join(' + ') + ', ' + plain(rows) + ' rows' + (from ? ', transactions ' + pretty(from) + ' – ' + pretty(to) : '') + ')';
    var tot = found.reduce(function (s, f) { return s + (f[2][3] || 0); }, 0);
    msg.innerHTML = (found.length
      ? '<span class="stat ok"><i></i>Found ' + plain(found.length) + ' row' + (found.length === 1 ? '' : 's') + ' · EGP ' + money(tot) + '</span>'
      : '<span class="stat bad"><i></i>Not in the merchant statements</span>') +
      ' &nbsp;' + esc(said(w)) + ' — searched ' + esc(scope) + '.' + (bad ? ' ' + bad + ' file' + (bad === 1 ? '' : 's') + ' could not be read.' : '') +
      (found.length > MAX ? ' Showing the newest ' + MAX + '; narrow the search to see the rest.' : '');
    out.innerHTML = found.length ? '<div class="tw" style="border-top:1px solid var(--rule);border-radius:var(--r);margin-top:10px;max-height:420px"><table><thead><tr>' +
      '<th>Channel</th><th>Settled on</th><th>Txn date</th><th>Merchant no.</th><th>Merchant</th><th>Card</th><th>Auth</th><th>RRN</th>' +
      '<th class="r">Amount</th><th class="r">Net</th><th>Batch</th><th>Terminal</th><th>Statement file</th></tr></thead><tbody>' +
      found.slice(0, MAX).map(function (f) {
        var x = f[2];
        return '<tr><td>' + esc(CH[f[0]].name) + '</td><td class="num">' + esc(pretty(x[10])) + '</td><td class="num">' + esc(pretty(x[8])) + '</td><td class="num">' + esc(x[0]) + '</td><td class="nm2">' + esc(x[7]) + '</td>' +
          '<td class="num">' + esc(x[1] + '******' + x[2]) + '</td><td class="num">' + esc(x[4]) + '</td><td class="num">' + esc(x[11]) + '</td>' +
          '<td class="num r">' + money(x[3]) + '</td><td class="num r">' + money(x[9]) + '</td><td class="num">' + esc(x[5]) + '</td><td class="num">' + esc(x[6]) + '</td><td class="nm2" title="' + esc(f[1]) + '">' + esc(f[1]) + '</td></tr>';
      }).join('') + '</tbody></table></div>' : '';
  }
  function clear() { ['sqCard', 'sqAuth', 'sqRrn', 'sqMid', 'sqAmt'].forEach(function (i) { $(i).value = ''; }); $('sqMsg').textContent = ''; $('sqOut').innerHTML = ''; $('sqCard').focus(); }
  $('sqGo').addEventListener('click', function () { go().catch(function (e) { busy = false; $('sqGo').disabled = false; $('sqMsg').textContent = 'The search stopped: ' + (e && e.message || e); }); });
  $('sqClr').addEventListener('click', clear);
  ['sqCard', 'sqAuth', 'sqRrn', 'sqMid', 'sqAmt'].forEach(function (i) { $(i).addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); $('sqGo').click(); } }); });
  window.MSQ = { search: go, want: want };
})();
