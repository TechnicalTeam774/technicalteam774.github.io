/* Registers tools/sw.js so the portal can be installed as an app.
   Runs only on the portal page itself, never inside a tool frame. */
(function () {
  'use strict';
  if (!('serviceWorker' in navigator) || window.self !== window.top) return;
  window.addEventListener('load', function () {
    navigator.serviceWorker.register('sw.js', { scope: './' }).catch(function () {});
  });
})();
