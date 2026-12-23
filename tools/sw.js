/* =====================================================================
   tools/sw.js — the service worker that makes the portal an app
   (Add to Home screen on Android/iPhone, and the Android APK).
   · Network first, always: every page and script comes fresh from the
     site, so a fix that goes live reaches the app at once. A saved copy
     is used only when there is no network, to show the portal shell.
   · Only the portal's own files are saved: /tools/ and the shared
     kit/sheet/db/vault scripts it loads from the site root. Google, the
     database and the team sheet are never touched or cached here, and no
     tool data or statement passes through this file.
   ===================================================================== */
'use strict';
var CACHE = 'kfo-shell-v3';
var ROOT_FILES = ['/kit.css', '/kit.js', '/sheet.js', '/db.js', '/vault.js'];
var SHELL = ['./', 'portal.css', 'home.js', 'look.js', 'portal.js', 'archive.js', 'flags.js', 'invite.js', 'security.js', 'frames.js', 'drive.js', 'app/pwa.js', 'app/icon-192.png']
  .concat(ROOT_FILES.map(function (f) { return '..' + f; }));

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(SHELL); }).catch(function () {}).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k.indexOf('kfo-shell-') === 0 && k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

var OFFLINE = '<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
  '<title>Kashier · Financial Ops</title><body style="margin:0;font-family:system-ui,sans-serif;background:#0B3B2C;color:#fff;display:grid;place-items:center;min-height:100vh;text-align:center">' +
  '<div><p style="font-size:20px;margin:0 0 8px">مفيش إنترنت</p><p style="opacity:.8;margin:0">البوابة محتاجة اتصال عشان تدخل وتشوف الداتا. جرّب تاني لما النت يرجع.</p></div></body></html>';

self.addEventListener('fetch', function (e) {
  var req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;     // Google, Supabase, Sheets: straight to the network
  e.respondWith(fetch(req).then(function (res) {
    if (res && res.ok && res.type === 'basic' && (url.pathname.indexOf('/tools/') === 0 || ROOT_FILES.indexOf(url.pathname) >= 0)) {
      var copy = res.clone();
      caches.open(CACHE).then(function (c) { c.put(req, copy); });
    }
    return res;
  }).catch(function () {
    return caches.match(req, { ignoreSearch: true }).then(function (hit) {
      if (hit) return hit;
      if (req.mode === 'navigate') return new Response(OFFLINE, { headers: { 'content-type': 'text/html; charset=utf-8' } });
      return Response.error();
    });
  }));
});
