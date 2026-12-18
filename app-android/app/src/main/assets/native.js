/* =====================================================================
   native.js — runs at the start of every portal page inside the Android
   app (the portal and each tool frame). It stands in for what a web page
   can't do inside an app, through the app's bridge KFONative:
   · Google sign-in and Google access tokens: window.google.accounts.id and
     .oauth2 are answered by the phone's own Google accounts. Google's web
     script is not loaded in the app.
   · Files the page saves (a[download] with blob:/data:) go to Downloads.
   · Links to other sites open in the phone's browser.
   ===================================================================== */
(function () {
  'use strict';
  if (window.__kfoApp || typeof KFONative === 'undefined') return;
  window.__kfoApp = true;
  try { document.documentElement.classList.add('kfo-app'); } catch (e) {}

  var seq = 0, wait = {};
  KFONative.onmessage = function (e) {
    var m; try { m = JSON.parse(e.data); } catch (x) { return; }
    var w = wait[m.id]; if (!w) return; delete wait[m.id];
    if (m.ok) w.res(m.data || {}); else w.rej(new Error(m.error || 'failed'));
  };
  function call(op, args) {
    return new Promise(function (res, rej) {
      var id = ++seq; wait[id] = { res: res, rej: rej };
      var msg = { id: id, op: op }; for (var k in args) msg[k] = args[k];
      KFONative.postMessage(JSON.stringify(msg));
    });
  }
  var AR = function () { return (document.documentElement.getAttribute('lang') || 'ar') !== 'en'; };
  var friendly = function (err) {
    var m = String(err && err.message || err);
    if (m === 'cancelled') return AR() ? 'اتلغى اختيار الحساب.' : 'Account choice cancelled.';
    if (/NoCredential/.test(m)) return AR() ? 'مفيش حساب Google على الموبايل. ضيف حساب من الإعدادات وجرّب تاني.' : 'No Google account on this phone. Add one in Settings and try again.';
    if (/Google: 10|DEVELOPER_ERROR|developer console/i.test(m)) return AR() ? 'الأبليكيشن لسه مش متسجل في Google Cloud (Android client).' : 'The app is not registered in Google Cloud yet (Android client).';
    return (AR() ? 'الدخول ما نجحش: ' : 'Sign-in failed: ') + m;
  };

  /* ---------------- Google: sign-in and access tokens ---------------- */
  var idCfg = null;
  var G = '<svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>';
  var google = {
    accounts: {
      id: {
        initialize: function (c) { idCfg = c || {}; },
        renderButton: function (host, o) {
          if (!host) return;
          var b = document.createElement('button');
          b.type = 'button'; b.className = 'kfo-gbtn';
          b.style.cssText = 'display:flex;align-items:center;justify-content:center;gap:10px;width:100%;max-width:400px;min-height:50px;border-radius:999px;' +
            'border:1px solid rgba(127,127,127,.35);background:#fff;color:#1f1f1f;font:600 15px system-ui,sans-serif;cursor:pointer;padding:0 18px';
          b.innerHTML = G + '<span>' + (AR() ? 'الدخول بحساب Google' : 'Sign in with Google') + '</span>';
          var note = document.createElement('div');
          note.style.cssText = 'margin-top:10px;font:500 13px system-ui,sans-serif;color:#c0392b;text-align:center';
          b.addEventListener('click', function () {
            if (!idCfg) return;
            b.disabled = true; b.style.opacity = '.6'; note.textContent = '';
            call('signin', { nonce: idCfg.nonce || '' }).then(function (r) {
              b.disabled = false; b.style.opacity = '';
              if (idCfg.callback) idCfg.callback({ credential: r.idToken, select_by: 'btn', clientId: idCfg.client_id });
            }, function (e) { b.disabled = false; b.style.opacity = ''; if (e.message !== 'cancelled') note.textContent = friendly(e); });
          });
          host.textContent = ''; host.style.flexDirection = 'column'; host.style.alignItems = 'center';
          host.appendChild(b); host.appendChild(note);
        },
        prompt: function () {}, cancel: function () {}, disableAutoSelect: function () {},
        revoke: function (h, cb) { if (cb) cb({ successful: true }); }
      },
      oauth2: {
        initTokenClient: function (o) {
          o = o || {};
          return {
            requestAccessToken: function (ov) {
              ov = ov || {};
              var scope = ov.scope || o.scope || '';
              var list = scope.split(/\s+/).filter(Boolean);
              call('token', { scopes: list, hint: ov.login_hint || o.login_hint || o.hint || '' }).then(function (r) {
                o.callback && o.callback({ access_token: r.token, expires_in: r.expiresIn || 3300, scope: scope, token_type: 'Bearer' });
              }, function (e) {
                var cancelled = e.message === 'cancelled';
                if (o.error_callback) o.error_callback({ type: cancelled ? 'popup_closed' : 'unknown', message: friendly(e) });
                else o.callback && o.callback({ error: cancelled ? 'access_denied' : 'unknown', error_description: friendly(e) });
              });
            }
          };
        },
        hasGrantedAllScopes: function () { return true; },
        hasGrantedAnyScope: function () { return true; },
        revoke: function (t, cb) { if (cb) cb({ successful: true }); }
      }
    }
  };
  try { Object.defineProperty(window, 'google', { value: google, writable: false, configurable: false }); } catch (e) { window.google = google; }

  /* ---------------- files the page saves → Downloads ---------------- */
  var blobs = {};
  var mk = URL.createObjectURL, rv = URL.revokeObjectURL;
  URL.createObjectURL = function (b) { var u = mk.call(URL, b); if (b instanceof Blob) blobs[u] = b; return u; };
  URL.revokeObjectURL = function (u) { setTimeout(function () { delete blobs[u]; rv.call(URL, u); }, 60000); };
  function save(a) {
    var href = a.href, name = a.getAttribute('download') || 'file';
    var p = blobs[href] ? Promise.resolve(blobs[href]) : fetch(href).then(function (r) { return r.blob(); });
    return p.then(function (b) {
      return new Promise(function (res, rej) { var fr = new FileReader(); fr.onload = function () { res({ b: b, d: fr.result }); }; fr.onerror = rej; fr.readAsDataURL(b); });
    }).then(function (x) {
      var d = String(x.d), i = d.indexOf(',');
      return call('save', { name: name, mime: x.b.type || 'application/octet-stream', b64: d.slice(i + 1) });
    })['catch'](function (e) { try { console.error('KFOApp save', e); } catch (x) {} });
  }
  var isFile = function (a) { return a && a.hasAttribute && a.hasAttribute('download') && /^(blob:|data:)/.test(a.href || ''); };
  var click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () { if (isFile(this)) { save(this); return; } return click.call(this); };
  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest ? e.target.closest('a') : null;
    if (isFile(a)) { e.preventDefault(); save(a); return; }
    if (a && a.target === '_blank' && a.href && !/^(javascript:|#)/.test(a.getAttribute('href') || '')) { e.preventDefault(); call('open', { url: a.href }); }
  }, true);

  /* ---------------- new windows → the phone's browser ---------------- */
  window.open = function (u) {
    if (!u) return null;
    try { call('open', { url: new URL(u, location.href).href }); } catch (e) {}
    return null;
  };
})();
