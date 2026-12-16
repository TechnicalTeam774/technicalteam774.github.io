/* The team's "Bank Statements" Drive folder → the tools.
   The bank files land there by themselves, one folder per day
   (YYYY-MM-DD), with one sub-folder per source:
     Daily statement (Kasheir_10120) → Banque Misr POS (account 120), a .zip
     Daily statement (KASHEIR_4773)  → Banque Misr Online (account 73), a .zip
     MIGS1 → NBE Online merchant statement · VST3 → NBE POS merchant statements
     TKST  → NBE installments (…_mer3 = POS, …_mer4 = Online)
   The portal reads them with the person's own Google sign-in (read-only
   Drive permission) and hands the bytes to a tool. Nothing is stored here
   and nothing goes to the repo. Tools call parent.Portal.drive.* */
(function () {
  'use strict';
  var ROOT = '1kKQWJ3LcuaU_Sds5V-ZvKyFB-CcgwEu7';
  var API = 'https://www.googleapis.com/drive/v3/files';
  var FOLDER = 'application/vnd.google-apps.folder';
  var SRC = {
    'bm-pos': /kasheir_10120/i, 'bm-online': /kasheir_4773/i,
    'nbe-online': /^\s*migs1\s*$/i, 'nbe-pos': /^\s*vst3\s*$/i, 'nbe-tkst': /^\s*tkst\s*$/i
  };
  var cache = {};                       // key → { t, v }
  var TTL = 5 * 60 * 1000;
  function cached(k, fn) {
    var c = cache[k]; if (c && Date.now() - c.t < TTL) return c.v;
    var v = fn(); cache[k] = { t: Date.now(), v: v };
    v.catch(function () { delete cache[k]; });
    return v;
  }
  function token(interactive) {
    var P = window.Portal;
    if (!P || !P.driveToken) return Promise.reject(new Error('Open this from the portal.'));
    return P.driveToken(!!interactive);
  }
  async function call(url, raw) {
    var t = await token(false), r = await fetch(url, { headers: { Authorization: 'Bearer ' + t } });
    if (!r.ok) {
      var e = new Error(r.status === 401 ? 'Google sign-in expired. Press “Connect Google Drive”.'
        : r.status === 403 || r.status === 404 ? 'Your Google account cannot open the Bank Statements folder. Ask for access to it.'
        : 'Google Drive answered ' + r.status + '.');
      e.status = r.status; throw e;
    }
    return raw ? r.arrayBuffer() : r.json();
  }
  async function list(q) {
    var out = [], page = '';
    do {
      var u = API + '?q=' + encodeURIComponent(q + ' and trashed=false') + '&fields=' + encodeURIComponent('nextPageToken,files(id,name,mimeType,size,modifiedTime)') +
        '&pageSize=1000&supportsAllDrives=true&includeItemsFromAllDrives=true' + (page ? '&pageToken=' + encodeURIComponent(page) : '');
      var j = await call(u); out = out.concat(j.files || []); page = j.nextPageToken || '';
    } while (page);
    return out;
  }
  /** every day folder, oldest first: [{ day: 'YYYY-MM-DD', id }] */
  function days() {
    return cached('days', function () {
      return list("'" + ROOT + "' in parents and mimeType='" + FOLDER + "'").then(function (fs) {
        return fs.filter(function (f) { return /^\d{4}-\d{2}-\d{2}$/.test(f.name.trim()); })
          .map(function (f) { return { day: f.name.trim(), id: f.id }; })
          .sort(function (a, b) { return a.day < b.day ? -1 : a.day > b.day ? 1 : 0; });
      });
    });
  }
  async function dayId(day) {
    var d = (await days()).filter(function (x) { return x.day === day; })[0];
    if (d) return d.id;
    delete cache.days;                  // a folder made after the last look
    d = (await days()).filter(function (x) { return x.day === day; })[0];
    return d ? d.id : null;
  }
  /** the files of one source on one day (no folders): [{ id, name, size }] */
  async function files(day, src) {
    if (!SRC[src]) throw new Error('Unknown source ' + src);
    var id = await dayId(day); if (!id) return [];
    var subs = await cached('sub|' + id, function () { return list("'" + id + "' in parents and mimeType='" + FOLDER + "'"); });
    var mine = subs.filter(function (f) { return SRC[src].test(f.name); });
    var out = [];
    for (var i = 0; i < mine.length; i++) out = out.concat(await list("'" + mine[i].id + "' in parents and mimeType!='" + FOLDER + "'"));
    return out.sort(function (a, b) { return a.name < b.name ? -1 : 1; });
  }
  /* ---- .zip (the Banque Misr files): stored or deflated entries ---- */
  function u16(b, o) { return b[o] | (b[o + 1] << 8); }
  function u32(b, o) { return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0; }
  async function inflate(data) {
    var s = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(s).arrayBuffer());
  }
  async function unzip(buf) {
    var b = new Uint8Array(buf), e = -1;
    for (var i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) if (u32(b, i) === 0x06054b50) { e = i; break; }
    if (e < 0) throw new Error('This .zip could not be opened.');
    var n = u16(b, e + 10), p = u32(b, e + 16), out = [];
    for (var k = 0; k < n; k++) {
      if (u32(b, p) !== 0x02014b50) throw new Error('This .zip is damaged.');
      var method = u16(b, p + 10), csize = u32(b, p + 20), nl = u16(b, p + 28), xl = u16(b, p + 30), cl = u16(b, p + 32), lo = u32(b, p + 42);
      var name = new TextDecoder().decode(b.subarray(p + 46, p + 46 + nl));
      p += 46 + nl + xl + cl;
      if (/\/$/.test(name)) continue;
      var start = lo + 30 + u16(b, lo + 26) + u16(b, lo + 28), raw = b.subarray(start, start + csize);
      if (method !== 0 && method !== 8) throw new Error(name + ': this .zip packing is not supported.');
      out.push({ name: name.split('/').pop(), data: method === 8 ? await inflate(raw) : raw.slice() });
    }
    return out;
  }
  /** one source on one day, ready to read: [{ name, data: Uint8Array, from }] — .zip opened, .pdf skipped */
  async function open(day, src, filter) {
    var fs = (await files(day, src)).filter(function (f) { return /\.(csv|xlsx|xls|zip)$/i.test(f.name) && (!filter || filter.test(f.name)); });
    var out = [];
    for (var i = 0; i < fs.length; i++) {
      var buf = await call(API + '/' + encodeURIComponent(fs[i].id) + '?alt=media&supportsAllDrives=true', true);
      if (/\.zip$/i.test(fs[i].name)) {
        (await unzip(buf)).forEach(function (x) { if (/\.(csv|xlsx|xls)$/i.test(x.name)) out.push({ name: x.name, data: x.data, from: fs[i].name }); });
      } else out.push({ name: fs[i].name, data: new Uint8Array(buf), from: fs[i].name });
    }
    return out;
  }
  function ready() { return token(false).then(function () { return true; }, function () { return false; }); }
  function connect() { return token(true); }
  function attach() {
    if (!window.Portal) { setTimeout(attach, 50); return; }
    window.Portal.drive = { days: days, files: files, open: open, unzip: unzip, ready: ready, connect: connect, folder: ROOT,
      forget: function () { cache = {}; } };
  }
  attach();
})();
