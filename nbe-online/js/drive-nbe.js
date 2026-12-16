/* NBE Recon ← the team's Bank Statements Drive folder (tools/drive.js).
   One folder per day; for NBE:
     Online → MIGS1 (merchant statement) + TKST files ending _mer4 (installments)
     POS    → VST3 (one merchant statement file per MID)
   "Load from Drive" puts that day's files in the boxes below exactly as if
   they were dropped there. When the tool opens with empty boxes, the newest
   day is loaded by itself. PDFs are skipped. Uses window.NBE (state, CH,
   files, addFiles). */
(function () {
  'use strict';
  if (!window.NBE) return;
  var S = NBE.state, CH = NBE.CH, F = NBE.files, addFiles = NBE.addFiles;
  var $ = function (i) { return document.getElementById(i); };
  var PLAN = {
    online: [{ src: 'nbe-online', zone: 'ms' }, { src: 'nbe-tkst', zone: 'tk', only: /_mer4\.[a-z]+$/i }],
    pos: [{ src: 'nbe-pos', zone: 'ms' }]
  };
  var D = function () { try { return window.parent !== window && parent.Portal && parent.Portal.drive ? parent.Portal.drive : null; } catch (e) { return null; } };
  var loaded = { online: '', pos: '' }, busy = false, DAYS = [];
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (m) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m]; }); };
  var nice = function (d) { var p = d.split('-'); return p[2] + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+p[1] - 1] + ' ' + p[0]; };

  var card = document.createElement('div'); card.className = 'k-card'; card.style.marginBottom = '14px';
  card.innerHTML = '<div class="k-card-b nb-src"><div style="min-width:0"><div class="k-eyebrow">Google Drive</div><b>Bank Statements folder · <span id="drvCh"></span></b>' +
    '<div class="k-sm k-faint" id="drvInfo">The bank files of the day, with no download and no upload.</div></div><span class="k-spacer"></span>' +
    '<div class="nb-pick"><select id="drvDay" aria-label="Day in Drive"></select><button class="k-btn" type="button" id="drvGo">Load from Drive</button></div></div>';
  var at = $('noStmt'); if (at) at.parentNode.insertBefore(card, at);
  var info = function (t) { $('drvInfo').textContent = t; };

  async function fillDays() {
    var d = D(); if (!d) return;
    DAYS = (await d.days()).map(function (x) { return x.day; }).reverse().slice(0, 800);   /* the folder goes back to May 2025 */
    var sel = $('drvDay'), cur = sel.value;
    sel.innerHTML = DAYS.map(function (x) { return '<option value="' + x + '">' + nice(x) + '</option>'; }).join('');
    if (cur && DAYS.indexOf(cur) >= 0) sel.value = cur;
  }
  async function load(day, auto) {
    var d = D(); if (!d || busy) return false;
    var c = S.ch;
    busy = true; $('drvGo').disabled = true;
    try {
      if (!(await d.ready())) { if (auto) { info('Press “Load from Drive” once to allow the portal to read Google Drive.'); return false; } await d.connect(); }
      if (!DAYS.length) await fillDays();
      day = day || DAYS[0]; if (!day) { info('No day folders were found in the Bank Statements folder.'); return false; }
      info('Reading ' + CH[c].name + ' · ' + nice(day) + ' from Google Drive …');
      var got = { ms: [], tk: [] };
      for (var i = 0; i < PLAN[c].length; i++) {
        var p = PLAN[c][i], items = await d.open(day, p.src, p.only);
        items.forEach(function (x) { if (/\.(csv|xlsx|xls)$/i.test(x.name)) got[p.zone].push(new File([x.data], x.name)); });
      }
      if (!got.ms.length && !got.tk.length) { info('No ' + CH[c].name + ' files in Drive for ' + nice(day) + ' yet.'); return false; }
      if (S.ch !== c) return false;                         /* switched channel while reading */
      var fz = F(); fz.ms = []; fz.tk = [];                  /* a day replaces the boxes, so two days never mix */
      if (got.ms.length) await addFiles('ms', got.ms);
      if (got.tk.length) await addFiles('tk', got.tk);
      loaded[c] = day; $('drvDay').value = day;
      info('Loaded ' + nice(day) + ': ' + got.ms.length + ' statement file' + (got.ms.length === 1 ? '' : 's') + (PLAN[c].length > 1 ? ', ' + got.tk.length + ' installment file' + (got.tk.length === 1 ? '' : 's') : '') + ' (' + (auto ? 'by itself' : 'from Drive') + ').');
      if (window.KFO && KFO.log) KFO.log('Loaded from Drive', CH[c].name + ' · ' + day + ' · ' + (got.ms.length + got.tk.length) + ' files');
      return true;
    } catch (e) { console.error('drive', e); info('Could not read Drive: ' + (e.message || e)); return false; }
    finally { busy = false; $('drvGo').disabled = false; }
  }
  function paint() {
    $('drvCh').textContent = CH[S.ch].name;
    if (!D()) { info('Open NBE Recon from the portal to read the Bank Statements folder.'); $('drvGo').disabled = true; return; }
    if (loaded[S.ch]) info('Loaded ' + nice(loaded[S.ch]) + ' from Drive.');
  }
  function auto() {
    var fz = F(); if (!D() || fz.ms.length || fz.tk.length) { paint(); return; }
    paint(); load('', true);
  }
  $('drvGo').addEventListener('click', function () { load($('drvDay').value, false); });
  document.querySelectorAll('.nb-seg [data-ch]').forEach(function (b) { b.addEventListener('click', function () { setTimeout(auto, 30); }); });
  paint();
  D() && D().ready().then(function (ok) { if (ok) fillDays().then(auto, function (e) { info('Could not read Drive: ' + (e.message || e)); }); else auto(); });
  window.NDrive = { load: load };
})();
