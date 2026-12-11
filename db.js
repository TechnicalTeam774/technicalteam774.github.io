/* =====================================================================
   db.js — the suite's link to the team database (Supabase "kashier-finops")
   Served from the site root. No library: plain fetch to Supabase's REST
   and Auth endpoints.

   · Sign-in: Google gives the portal an ID token; Supabase swaps it for a
     session (access token 1 h + refresh token). The session is kept in
     localStorage under kfo.auth and renewed before it runs out.
   · Who may read or change what is decided in the database by Row Level
     Security (members table). This file only carries the request.
   · The key below is Supabase's publishable key: public by design. It can
     do nothing on its own; every table is closed to anyone not signed in.
   ===================================================================== */
(function (root) {
  'use strict';
  var URL_ = 'https://mvgwmahckoajxzkveary.supabase.co';
  var KEY = 'sb_publishable_L75QAbjD-jnc258BA_YSKQ_v52glbnk';
  var STORE = 'kfo.auth';
  var LOCK = 'kfo-auth-refresh';

  function read() { try { var s = JSON.parse(localStorage.getItem(STORE) || 'null'); return s && s.access_token && s.refresh_token ? s : null; } catch (e) { return null; } }
  function write(s) {
    try {
      if (s) localStorage.setItem(STORE, JSON.stringify(s)); else localStorage.removeItem(STORE);
    } catch (e) {}
  }
  function keep(j) {
    var s = { access_token: j.access_token, refresh_token: j.refresh_token,
              expires_at: j.expires_at ? j.expires_at * 1000 : Date.now() + (Number(j.expires_in) || 3600) * 1000,
              email: String((j.user && j.user.email) || '').toLowerCase(), uid: (j.user && j.user.id) || '' };
    write(s); return s;
  }

  function fail(status, body) {
    var msg = (body && (body.message || body.msg || body.error_description || body.error)) || ('HTTP ' + status);
    var e = new Error(msg); e.status = status; e.code = (body && (body.code || body.error_code)) || ''; e.details = body && body.details;
    return e;
  }
  function parse(r) {
    return r.text().then(function (t) {
      var j = null; if (t) { try { j = JSON.parse(t); } catch (e) { j = { message: t.slice(0, 300) }; } }
      if (!r.ok) throw fail(r.status, j);
      return j;
    });
  }
  function authCall(path, body, token) {
    var h = { apikey: KEY, 'Content-Type': 'application/json' };
    if (token) h.Authorization = 'Bearer ' + token;
    return fetch(URL_ + '/auth/v1/' + path, { method: 'POST', headers: h, body: JSON.stringify(body || {}) }).then(parse);
  }

  /* ----------------------------- sign-in ----------------------------- */
  /** A fresh nonce: [raw for Supabase, SHA-256 hex for Google]. */
  function nonce() {
    var b = new Uint8Array(32); crypto.getRandomValues(b);
    var raw = btoa(String.fromCharCode.apply(null, b));
    return crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw)).then(function (h) {
      return [raw, Array.prototype.map.call(new Uint8Array(h), function (x) { return ('0' + x.toString(16)).slice(-2); }).join('')];
    });
  }
  function signInWithGoogle(idToken, rawNonce) {
    return authCall('token?grant_type=id_token', { provider: 'google', id_token: idToken, nonce: rawNonce }).then(keep);
  }
  var refreshing = null;
  function refresh() {
    if (refreshing) return refreshing;
    var run = function () {
      var s = read(); if (!s) return Promise.reject(fail(401, { message: 'Not signed in' }));
      if (s.expires_at - Date.now() > 90000) return Promise.resolve(s);     // another tab already renewed it
      return authCall('token?grant_type=refresh_token', { refresh_token: s.refresh_token }).then(keep, function (e) {
        if (e.status === 400 || e.status === 401 || e.status === 403) write(null);   // the session is over
        throw e;
      });
    };
    refreshing = (navigator.locks && navigator.locks.request ? navigator.locks.request(LOCK, run) : run())
      .then(function (s) { refreshing = null; return s; }, function (e) { refreshing = null; throw e; });
    return refreshing;
  }
  /** a valid access token, renewed first if it is about to run out */
  function token() {
    var s = read(); if (!s) return Promise.reject(fail(401, { message: 'Not signed in' }));
    if (s.expires_at - Date.now() > 90000) return Promise.resolve(s.access_token);
    return refresh().then(function (n) { return n.access_token; });
  }
  function signOut() {
    var s = read(); write(null);
    if (!s) return Promise.resolve();
    return authCall('logout?scope=local', {}, s.access_token).catch(function () {});
  }

  /* ------------------------------ REST ------------------------------ */
  function qs(q) {
    return Object.keys(q || {}).filter(function (k) { return q[k] !== undefined && q[k] !== null; })
      .map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(q[k]); }).join('&');
  }
  /** one call to /rest/v1; retries once after renewing the session on a 401 */
  function rest(method, path, opt, again) {
    opt = opt || {};
    return token().then(function (t) {
      var h = { apikey: KEY, Authorization: 'Bearer ' + t, Accept: 'application/json' };
      if (opt.body !== undefined) h['Content-Type'] = 'application/json';
      if (opt.prefer) h.Prefer = opt.prefer;
      if (opt.range) { h['Range-Unit'] = 'items'; h.Range = opt.range; }
      var q = qs(opt.query);
      return fetch(URL_ + '/rest/v1/' + path + (q ? '?' + q : ''), { method: method, headers: h, body: opt.body === undefined ? undefined : JSON.stringify(opt.body) });
    }).then(function (r) {
      if (r.status === 401 && !again) {
        var s = read(); if (s) { s.expires_at = 0; write(s); }
        return rest(method, path, opt, true);
      }
      return parse(r);
    });
  }
  var KDB = {
    url: URL_, key: KEY,
    session: read, nonce: nonce, signInWithGoogle: signInWithGoogle, token: token, refresh: refresh, signOut: signOut, rest: rest,
    email: function () { var s = read(); return s ? s.email : ''; },
    select: function (table, query, range) { return rest('GET', table, { query: query, range: range }); },
    /** insert rows; ignore: rows whose key is already there are skipped, not an error */
    insert: function (table, rows, ignore, onConflict) {
      return rest('POST', table, { query: onConflict ? { on_conflict: onConflict } : null, body: rows,
        prefer: 'return=minimal' + (ignore ? ',resolution=ignore-duplicates' : '') });
    },
    upsert: function (table, rows, onConflict) {
      return rest('POST', table, { query: onConflict ? { on_conflict: onConflict } : null, body: rows, prefer: 'return=minimal,resolution=merge-duplicates' });
    },
    /** how many rows match (only the rows the signed-in person may read) */
    count: function (table, query) {
      var q = {}; Object.keys(query || {}).forEach(function (k) { q[k] = query[k]; }); q.select = q.select || '*';
      return token().then(function (t) {
        return fetch(URL_ + '/rest/v1/' + table + '?' + qs(q), { method: 'HEAD', headers: { apikey: KEY, Authorization: 'Bearer ' + t, Prefer: 'count=exact' } });
      }).then(function (r) {
        if (!r.ok) throw fail(r.status, null);
        var m = /\/(\d+)$/.exec(r.headers.get('Content-Range') || ''); if (!m) throw fail(500, { message: 'No count' });
        return Number(m[1]);
      });
    },
    update: function (table, query, patch) { return rest('PATCH', table, { query: query, body: patch, prefer: 'return=representation' }); },
    remove: function (table, query) { return rest('DELETE', table, { query: query, prefer: 'return=representation' }); },
    STORE: STORE
  };
  root.KDB = KDB;
})(window);
