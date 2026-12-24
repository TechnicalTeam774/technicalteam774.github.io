/* NBE Recon · an open page that is older than the site (Jimy, 2026-12-24)
   A tab opened in the morning keeps running the morning's code: on 23 Dec the
   POS file for Kashier was made at 16:53 by a page opened at 11:02, before the
   PSP fix went live at 14:52, so PSP rows went into it again.
   This file remembers the page's own scripts as they were when it opened and,
   before the Tool file is downloaded (and when the tab comes back into view,
   at most every 5 minutes), asks the site for them again. If any changed, the
   page says so, offers Reload, and the download waits for the reload.
   Same-origin files only; nothing is sent anywhere. */
(function () {
  'use strict';
  var list = function () {
    var out = [location.pathname];
    document.querySelectorAll('script[src]').forEach(function (s) { var u = new URL(s.src, location.href); if (u.origin === location.origin) out.push(u.pathname); });
    return out;
  };
  var sig = function (t) { var h = 2166136261 >>> 0; for (var i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h.toString(36) + ':' + t.length; };
  var get = function (p, fresh) { return fetch(p, fresh ? { cache: 'no-store' } : {}).then(function (r) { return r.ok ? r.text() : null; }).then(function (t) { return t === null ? null : sig(t); }, function () { return null; }); };
  var base = {}, ready = null, last = 0, isStale = false;

  /* what the page runs: the copies the browser loaded it from */
  ready = Promise.all(list().map(function (p) { return get(p, false).then(function (s) { base[p] = s; }); }));

  /** true when the site has a newer copy of any of the page's files (a failed check never blocks) */
  async function stale() {
    if (isStale) return true;
    await ready;
    var ps = Object.keys(base).filter(function (p) { return base[p]; });
    var now = await Promise.all(ps.map(function (p) { return get(p, true); }));
    last = Date.now();
    isStale = now.some(function (s, i) { return s && s !== base[ps[i]]; });
    if (isStale) banner();
    return isStale;
  }
  function banner() {
    if (document.getElementById('nbFresh')) return;
    var d = document.createElement('div');
    d.id = 'nbFresh'; d.className = 'k-note warn'; d.setAttribute('role', 'alert');
    d.style.cssText = 'display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin:0 0 14px';
    var t = document.createElement('span');
    t.textContent = 'A newer version of NBE Recon went live after this page was opened. Reload the page before you download the file for Kashier, so the latest rules (PSP MIDs, repeated rows) are used.';
    var b = document.createElement('button'); b.type = 'button'; b.className = 'k-btn k-btn-sm k-btn-primary'; b.textContent = 'Reload'; b.id = 'nbFreshGo';
    b.addEventListener('click', function () { location.reload(); });
    d.appendChild(t); d.appendChild(b);
    var at = document.querySelector('main') || document.body; at.insertBefore(d, at.firstChild);
  }
  document.addEventListener('visibilitychange', function () { if (!document.hidden && Date.now() - last > 300000) stale(); });

  window.NBFRESH = { stale: stale, _base: base };
})();
