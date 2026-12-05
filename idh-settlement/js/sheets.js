/*!
 * IDH Settlement - Google sign-in and the team records sheet.
 * Records live in a Google Sheet the team shares (tabs "Records" and "Lines"), read and written with each
 * person's own Google account. Access is controlled by Google Sheets sharing. Nothing is stored on GitHub.
 */
(function (root) {
'use strict';
var E = root.IDHEngine || (typeof require === 'function' ? require('./engine.js') : null);

var SCOPES = 'https://www.googleapis.com/auth/spreadsheets openid email profile';
var TABS = {
  Records: ['Run ID', 'Payout date', 'Lab', 'MID', 'BM lines', 'BM sheet amount', 'Breakdown amount', 'Difference',
    'Saved by', 'Saved at', 'Files', 'Lines range'],
  Lines: ['Run ID', 'Payout date', 'Lab', 'Row', 'CreditorName', 'CreditorAccountNumber', 'CreditorBank', 'TransactionAmount', 'Comments']
};

function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
function randomId() {
  var a = new Uint8Array(6); (root.crypto || require('crypto').webcrypto).getRandomValues(a);
  return Array.prototype.map.call(a, function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
}
/** Cairo wall-clock time as text, e.g. "2026-12-06 14:05" - same text for everyone who reads the sheet. */
function nowCairo() {
  var p = {};
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date()).forEach(function (x) { p[x.type] = x.value; });
    return p.year + '-' + p.month + '-' + p.day + ' ' + ('0' + (+p.hour % 24)).slice(-2) + ':' + p.minute;
  } catch (e) { return new Date().toISOString().slice(0, 16).replace('T', ' '); }
}
function idFrom(v) { var m = /\/d\/([A-Za-z0-9_-]{20,})/.exec(v || ''); return m ? m[1] : String(v || '').trim(); }

/* ------------------------------------------------------------------ */
/*  Google sign-in (Google Identity Services, token model)              */
/* ------------------------------------------------------------------ */
function GoogleAuth(clientId, hostedDomain) {
  this.clientId = clientId; this.hd = hostedDomain || '';
  this.token = null; this.expiresAt = 0; this.email = ''; this.name = '';
  this._tc = null; this._pending = null;
}
GoogleAuth.prototype.ready = function () { return !!(root.google && root.google.accounts && root.google.accounts.oauth2); };
GoogleAuth.prototype.valid = function () { return !!this.token && Date.now() < this.expiresAt - 60000; };
GoogleAuth.prototype._client = function () {
  var self = this;
  if (!this._tc) {
    var opts = {
      client_id: this.clientId, scope: SCOPES,
      callback: function (resp) {
        var p = self._pending; self._pending = null; if (!p) return;
        if (resp.error) { p.reject(new Error(resp.error_description || resp.error)); return; }
        self.token = resp.access_token;
        self.expiresAt = Date.now() + (Number(resp.expires_in) || 3600) * 1000;
        p.resolve(self.token);
      },
      error_callback: function (err) {
        var p = self._pending; self._pending = null; if (!p) return;
        p.reject(new Error(err && err.type === 'popup_closed' ? 'The sign-in window was closed before finishing.'
          : err && err.type === 'popup_failed_to_open' ? 'The browser blocked the sign-in window. Allow pop-ups for this site.'
          : (err && err.message) || 'Sign-in failed.'));
      }
    };
    if (this.hd) opts.hd = this.hd;
    this._tc = root.google.accounts.oauth2.initTokenClient(opts);
  }
  return this._tc;
};
/** Must run inside a click handler (it opens Google's window). */
GoogleAuth.prototype.signIn = function (chooseAccount) {
  var self = this;
  return new Promise(function (resolve, reject) {
    if (!self.ready()) { reject(new Error('Google sign-in did not load. Check the connection and reload the page.')); return; }
    self._pending = { resolve: resolve, reject: reject };
    self._client().requestAccessToken({ prompt: chooseAccount ? 'select_account' : '' });
  }).then(function () { return self.loadProfile(); });
};
GoogleAuth.prototype.loadProfile = function () {
  var self = this;
  return root.fetch('https://www.googleapis.com/oauth2/v3/userinfo', { headers: { Authorization: 'Bearer ' + this.token } })
    .then(function (r) { return r.ok ? r.json() : {}; }, function () { return {}; })
    .then(function (u) { self.email = u.email || ''; self.name = u.name || ''; return self; });
};
GoogleAuth.prototype.signOut = function () {
  try { if (this.token && this.ready()) root.google.accounts.oauth2.revoke(this.token, function () {}); } catch (e) { /* ignore */ }
  this.token = null; this.expiresAt = 0; this.email = ''; this.name = '';
};

/* ------------------------------------------------------------------ */
/*  Google Sheets API                                                   */
/* ------------------------------------------------------------------ */
function SheetsError(status, message, detail) { var e = new Error(message); e.status = status; e.detail = detail; return e; }
function friendly(status, msg) {
  if (status === 401) return 'Your Google sign-in expired. Sign in again.';
  if (status === 403) return 'Your Google account cannot open or edit the records sheet. Ask its owner to share it with you as Editor.';
  if (status === 404) return 'Records sheet not found. Check the sheet link in Settings.';
  if (status === 429) return 'Google is limiting requests right now. Wait a minute and try again.';
  return 'Google Sheets error (' + status + '): ' + msg;
}
function SheetsClient(opts) {
  this.fetch = opts.fetch || root.fetch.bind(root);
  this.getToken = opts.getToken;
  this.base = 'https://sheets.googleapis.com/v4/spreadsheets';
}
SheetsClient.prototype.call = function (method, path, query, body, attempt) {
  var self = this, qs = [];
  attempt = attempt || 0;
  Object.keys(query || {}).forEach(function (k) {
    (Array.isArray(query[k]) ? query[k] : [query[k]]).forEach(function (x) { qs.push(encodeURIComponent(k) + '=' + encodeURIComponent(x)); });
  });
  var url = this.base + (path ? '/' + path : '') + (qs.length ? '?' + qs.join('&') : '');
  var headers = { Authorization: 'Bearer ' + this.getToken() }, isRead = method === 'GET';
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  return this.fetch(url, { method: method, headers: headers, body: body === undefined ? undefined : JSON.stringify(body) })
    .then(function (res) {
      if (res.ok) return res.json();
      return res.text().then(function (txt) {
        var msg = txt;
        try { var j = JSON.parse(txt); msg = (j.error && j.error.message) || txt; } catch (e) { /* not JSON */ }
        if ((res.status === 429 || (isRead && res.status >= 500)) && attempt < 3) {   // writes retried only on 429 (not applied)
          return wait(800 * Math.pow(2, attempt)).then(function () { return self.call(method, path, query, body, attempt + 1); });
        }
        throw SheetsError(res.status, friendly(res.status, msg), msg);
      });
    }, function (netErr) {
      if (isRead && attempt < 2) return wait(1200).then(function () { return self.call(method, path, query, body, attempt + 1); });
      throw SheetsError(0, isRead ? 'No connection to Google. Check the internet and try again.'
        : 'The connection dropped while saving. Refresh the records before saving again.', String(netErr));
    });
};
SheetsClient.prototype.meta = function (id) {
  return this.call('GET', encodeURIComponent(id), { fields: 'spreadsheetId,properties.title,sheets.properties(sheetId,title)' });
};
SheetsClient.prototype.batchGet = function (id, ranges) {
  return this.call('GET', encodeURIComponent(id) + '/values:batchGet', { ranges: ranges, valueRenderOption: 'UNFORMATTED_VALUE' })
    .then(function (j) { return j.valueRanges || []; });
};
SheetsClient.prototype.update = function (id, data) {
  return this.call('POST', encodeURIComponent(id) + '/values:batchUpdate', null, { valueInputOption: 'RAW', data: data });
};
SheetsClient.prototype.append = function (id, range, values) {
  return this.call('POST', encodeURIComponent(id) + '/values/' + encodeURIComponent(range) + ':append',
    { valueInputOption: 'RAW', insertDataOption: 'INSERT_ROWS' }, { values: values });
};
SheetsClient.prototype.batchUpdate = function (id, requests) {
  return this.call('POST', encodeURIComponent(id) + ':batchUpdate', null, { requests: requests });
};
/** A new records sheet in the signed-in person's Drive, with both tabs and their headers. */
SheetsClient.prototype.createRecordsSheet = function (title) {
  var self = this;
  return this.call('POST', '', null, {
    properties: { title: title || 'IDH Settlement Records' },
    sheets: Object.keys(TABS).map(function (t) { return { properties: { title: t, gridProperties: { frozenRowCount: 1 } } }; })
  }).then(function (s) {
    return self.update(s.spreadsheetId, Object.keys(TABS).map(function (t) { return { range: t + '!A1', values: [TABS[t]] }; }))
      .then(function () { return s.spreadsheetId; });
  });
};

/* ------------------------------------------------------------------ */
/*  Records store                                                       */
/* ------------------------------------------------------------------ */
function Records(client, sheetId, userFn) {
  this.client = client; this.id = sheetId; this.user = userFn || function () { return ''; };
}
/** Adds a missing tab or header row, so a blank sheet the team created by hand works too. */
Records.prototype.ensure = function () {
  var self = this;
  return this.client.meta(this.id).then(function (m) {
    var have = (m.sheets || []).map(function (s) { return s.properties.title; });
    var add = Object.keys(TABS).filter(function (t) { return have.indexOf(t) < 0; });
    var step = add.length ? self.client.batchUpdate(self.id, add.map(function (t) { return { addSheet: { properties: { title: t, gridProperties: { frozenRowCount: 1 } } } }; })) : Promise.resolve();
    return step.then(function () { return self.client.batchGet(self.id, Object.keys(TABS).map(function (t) { return t + '!A1:L1'; })); })
      .then(function (vr) {
        var fix = [];
        Object.keys(TABS).forEach(function (t, i) { var r = (vr[i] && vr[i].values && vr[i].values[0]) || []; if (!r.length) fix.push({ range: t + '!A1', values: [TABS[t]] }); });
        return fix.length ? self.client.update(self.id, fix) : null;
      }).then(function () { return m.properties && m.properties.title; });
  });
};
Records.prototype.load = function () {
  return this.client.batchGet(this.id, ['Records!A2:L']).then(function (vr) {
    return ((vr[0] && vr[0].values) || []).map(function (r, i) {
      return { row: i + 2, runId: String(r[0] || ''), payout: String(r[1] || ''), lab: E.labOf(r[3]) || E.labOf(r[2]), mid: String(r[3] || ''),
        lines: Number(r[4]) || 0, bm: E.toU(r[5]), bd: E.toU(r[6]), diff: E.toU(r[7]), by: String(r[8] || ''), at: String(r[9] || ''),
        files: String(r[10] || ''), range: String(r[11] || '') };
    }).filter(function (x) { return x.runId && x.payout && x.lab; });
  });
};
/** Latest saved run per payout date (a later save of the same date wins; older ones stay in the sheet). */
Records.prototype.runs = function (rows) {
  var by = {}, order = [];
  rows.forEach(function (r) {
    if (!by[r.runId]) { by[r.runId] = { runId: r.runId, payout: r.payout, by: r.by, at: r.at, files: r.files, range: r.range, labs: {} }; order.push(r.runId); }
    by[r.runId].labs[r.lab] = r;
  });
  var latest = {};
  order.forEach(function (id) { latest[by[id].payout] = by[id]; });
  return Object.keys(latest).sort().reverse().map(function (d) { return latest[d]; });
};
/** Saves one equal result: its BM lines first, then one Records row per lab pointing at them. */
Records.prototype.save = function (res, payout) {
  var self = this;
  if (!res.equal) return Promise.reject(new Error('The BM sheet and the breakdown are not equal - nothing saved.'));
  if (!payout) return Promise.reject(new Error('Pick the payout date first.'));
  return this.load().then(function (rows) {
    var prev = self.runs(rows).filter(function (r) { return r.payout === payout; })[0];
    if (prev && res.labs.every(function (l) { var p = prev.labs[l.lab]; return p && p.bm === l.bm && p.lines === l.lines; }) &&
        Object.keys(prev.labs).length === res.labs.length) return { skipped: true, run: prev };
    var runId = randomId(), at = nowCairo(), who = self.user();
    var lines = res.bm.map(function (l, i) {
      return [runId, payout, E.LABS[l.lab].label, i + 1, l.creditor, l.account, l.bic, l.amt / E.SCALE, l.comments];
    });
    return self.client.append(self.id, 'Lines!A:I', lines).then(function (r) {
      var u = r.updates || {};
      if (u.updatedRows !== lines.length) throw new Error('Google saved ' + (u.updatedRows || 0) + ' of ' + lines.length + ' BM lines. Refresh the records before saving again.');
      var range = u.updatedRange || '';
      return self.client.append(self.id, 'Records!A:L', res.labs.map(function (l) {
        return [runId, payout, l.label, l.mid, l.lines, l.bm / E.SCALE, l.bd / E.SCALE, l.diff / E.SCALE, who, at, res.files.join(', '), range];
      }));
    }).then(function () { return self.load(); }).then(function (after) {
      var mine = after.filter(function (r) { return r.runId === runId; });
      if (mine.length !== res.labs.length) throw new Error('The records sheet did not keep this save. Refresh and check before saving again.');
      return { saved: true, runId: runId, replaced: !!prev };
    });
  });
};
/** The BM lines of one saved run, to download its BM sheet and breakdown again. */
Records.prototype.lines = function (run) {
  return this.client.batchGet(this.id, [run.range || 'Lines!A2:I']).then(function (vr) {
    return ((vr[0] && vr[0].values) || []).filter(function (r) { return String(r[0]) === run.runId; }).map(function (r) {
      return { lab: E.labOf(r[2]) || E.labOf(r[5]), creditor: String(r[4] || ''), account: String(r[5] || ''), bic: String(r[6] || ''),
        amt: E.toU(r[7]), comments: String(r[8] == null ? '' : r[8]), natid: '', bbranch: '', email: '' };
    });
  });
};

var API = { SCOPES: SCOPES, TABS: TABS, GoogleAuth: GoogleAuth, SheetsClient: SheetsClient, Records: Records, idFrom: idFrom, nowCairo: nowCairo };
if (typeof module === 'object' && module.exports) module.exports = API;
root.IDHSheets = API;
})(typeof window !== 'undefined' ? window : globalThis);
