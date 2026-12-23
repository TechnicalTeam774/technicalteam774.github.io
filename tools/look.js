/* =====================================================================
   Kashier Financial Ops — the look dialog
   Light or dark, and the colour of the portal and the tools: a ready theme
   or the person's own colour. kit.js keeps the choice in this browser and
   paints it on every open page; nothing is sent anywhere.
   ===================================================================== */
(function () {
  'use strict';
  var L = function (ar, en) { return KFO.lang === 'ar' ? ar : en; };
  var NAMES = { green: ['أخضر', 'Green'], navy: ['كحلي', 'Navy'], plum: ['برقوقي', 'Plum'], copper: ['نحاسي', 'Copper'], graphite: ['رمادي', 'Graphite'] };
  var own = function () { return KFO.look.charAt(0) === '#' ? KFO.look : ''; };
  var lastOwn = own() || '#8A5A12';

  var dlg = document.createElement('dialog');
  dlg.className = 'lk k'; dlg.setAttribute('aria-labelledby', 'lkT');
  document.body.appendChild(dlg);

  /* a small portal in that colour */
  function mini(to) {
    var dark = KFO.effectiveTheme() === 'dark', c = function (light, night) { var h = dark ? night : light; return to ? KFO.turn(h, to) : h; };
    return '<svg viewBox="0 0 120 58" aria-hidden="true"><rect width="120" height="58" fill="' + c('#F4F6F5', '#0D1512') + '"/><rect width="32" height="58" fill="' + c('#0A2F24', '#0A2019') + '"/>' +
      '<rect x="5" y="9" width="22" height="7" rx="2" fill="' + c('#E9F5F0', '#E9F5F0') + '"/><rect x="5" y="22" width="16" height="3" rx="1.5" fill="' + c('#8FA89D', '#8FA89D') + '"/><rect x="5" y="31" width="19" height="3" rx="1.5" fill="' + c('#8FA89D', '#8FA89D') + '"/>' +
      '<rect x="40" y="9" width="72" height="40" rx="4" fill="' + c('#FFFFFF', '#141E1A') + '"/><rect x="47" y="17" width="40" height="3" rx="1.5" fill="' + c('#C3CDC8', '#35463E') + '"/><rect x="47" y="25" width="54" height="3" rx="1.5" fill="' + c('#C3CDC8', '#35463E') + '"/>' +
      '<rect x="47" y="34" width="26" height="9" rx="2.5" fill="' + c('#0C7A58', '#3FC694') + '"/></svg>';
  }
  function draw() {
    var at = document.activeElement && dlg.contains(document.activeElement) ? document.activeElement.getAttribute('data-k') : '';
    dlg.innerHTML = '<div class="lk-b"><h2 id="lkT">' + L('شكل البوابة', 'Portal look') + '</h2>' +
      '<div><h3>' + L('الإضاءة', 'Brightness') + '</h3><div class="lk-seg">' + ['auto', 'light', 'dark'].map(function (m) {
        return '<button type="button" data-k="m-' + m + '" data-mode="' + m + '" aria-pressed="' + (KFO.theme === m) + '">' + KFO.t('theme_' + m) + '</button>';
      }).join('') + '</div></div>' +
      '<div><h3>' + L('اللون', 'Colour') + '</h3><div class="lk-g">' + Object.keys(KFO.looks).map(function (id) {
        return '<button type="button" class="lk-c" data-k="' + id + '" data-look="' + id + '" aria-pressed="' + (KFO.look === id) + '">' + mini(KFO.looks[id]) + '<span>' + L(NAMES[id][0], NAMES[id][1]) + '</span></button>';
      }).join('') + '<label class="lk-c" aria-pressed="' + !!own() + '">' + mini(lastOwn) + '<span>' + L('لون من اختيارك', 'Your colour') + '</span><input type="color" id="lkOwn" data-k="own" value="' + lastOwn + '"></label></div></div>' +
      '<div class="lk-f"><span class="k-sm k-dim" style="flex:1">' + L('الاختيار ليك لوحدك، ومحفوظ على الجهاز ده.', 'Only you see this. It is saved on this device.') + '</span><button type="button" class="k-btn k-btn-primary" data-k="done" data-done>' + L('تم', 'Done') + '</button></div></div>';
    if (at) { var el = dlg.querySelector('[data-k="' + at + '"]'); if (el) el.focus(); }
  }
  dlg.addEventListener('click', function (e) {
    if (e.target === dlg) { dlg.close(); return; }
    var b = e.target.closest('button'); if (!b) return;
    if (b.hasAttribute('data-done')) dlg.close();
    else if (b.hasAttribute('data-mode')) KFO.setTheme(b.getAttribute('data-mode'));
    else if (b.hasAttribute('data-look')) KFO.setLook(b.getAttribute('data-look'));
  });
  /* while the colour picker is open the dialog is not redrawn, or the picker would close */
  var picking = false;
  dlg.addEventListener('input', function (e) { if (e.target.id !== 'lkOwn') return; picking = true; lastOwn = e.target.value.toLowerCase(); KFO.setLook(lastOwn); });
  dlg.addEventListener('change', function (e) { if (e.target.id !== 'lkOwn') return; picking = false; lastOwn = e.target.value.toLowerCase(); KFO.setLook(lastOwn); draw(); });

  var btns = ['toggles', 'gToggles'].map(function (id) {
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'k-iconbtn'; b.setAttribute('data-lookbtn', '');
    b.addEventListener('click', function () { draw(); dlg.showModal(); });
    var host = document.getElementById(id); host.insertBefore(b, host.firstChild); return b;
  });
  function label() { btns.forEach(function (b) { b.innerHTML = '<svg aria-hidden="true" stroke="currentColor"><use href="#i-paint"/></svg><span>' + L('الشكل', 'Look') + '</span>'; b.title = L('ألوان البوابة', 'Portal colours'); }); }
  KFO.onChange(function () { label(); if (dlg.open && !picking) draw(); });
  label();
})();
