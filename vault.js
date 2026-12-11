/* Kashier · Financial Ops — vault.js
   The team database's statements and flags (database/004, 005), for the tools.
   - statements: one merchant statement per tool, channel and statement date,
     gzip-compressed. The Owner/Admin portal copies each one to the year's
     Drive archive and then deletes it here.
   - flags: every flag ever uploaded, one row per tool, channel and key.
     A re-upload adds only the new ones; each keeps its status.
   Needs db.js (window.KDB) and a signed-in portal session. No customer data
   ever leaves the browser except to the team database. */
(function () {
  'use strict';
  var on = function () { return !!(window.KDB && KDB.session()); };

  /* ---------- gzip + base64 ---------- */
  async function gz(text) {
    var buf = await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
    var u8 = new Uint8Array(buf), out = '';
    for (var i = 0; i < u8.length; i += 0x8000) out += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return btoa(out);
  }
  async function ungz(b64) {
    var bin = atob(b64), u8 = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return new Response(new Blob([u8]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
  }
  /* FNV-1a of a string, base 36 + length */
  function sig(s) { var h = 2166136261 >>> 0; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h.toString(36) + ':' + s.length; }

  /* ---------- statements ---------- */
  /** rows: [header, ...data]. mode 'replace' (a whole day, NBE) or 'merge' (BM files can hold part of a day). */
  async function saveStatement(o) {
    if (!on()) throw new Error('Open this tool from the portal to save to the team database.');
    var rows = o.rows, merged = false;
    if (o.mode === 'merge') {
      var old = await KDB.select('statements', { select: 'body', tool: 'eq.' + o.tool, channel: 'eq.' + o.channel, sdate: 'eq.' + o.sdate });
      if (old[0] && old[0].body) {
        var prev = JSON.parse(await ungz(old[0].body)), seen = new Set(), out = [rows[0]];
        var kc = o.keyCols || undefined;                       // BM: every column but the file name, so a transaction in two files counts once
        prev.slice(1).concat(rows.slice(1)).forEach(function (r) { var k = JSON.stringify(r.slice(0, kc)); if (!seen.has(k)) { seen.add(k); out.push(r); } });
        merged = out.length - 1 > rows.length - 1; rows = out;
      }
    }
    var text = JSON.stringify(rows);
    await KDB.upsert('statements', [{ tool: o.tool, channel: o.channel, sdate: o.sdate, rows_n: rows.length - 1, net_cents: o.netCents == null ? null : o.netCents(rows),
      sig: sig(text), body: await gz(text), source: String(o.source || '').slice(0, 300) }], 'tool,channel,sdate');
    return { rows: rows.length - 1, merged: merged };
  }
  function listStatements(tool, channel) {
    return KDB.select('statements', { select: 'channel,sdate,rows_n,net_cents,saved_by,saved_at,archived_at', tool: 'eq.' + tool, channel: channel ? 'eq.' + channel : undefined, order: 'sdate.desc', limit: 1000 });
  }
  async function loadStatement(tool, channel, sdate) {
    var r = (await KDB.select('statements', { select: '*', tool: 'eq.' + tool, channel: 'eq.' + channel, sdate: 'eq.' + sdate }))[0];
    if (!r) return null;
    r.rows = r.body ? JSON.parse(await ungz(r.body)) : null; delete r.body;
    return r;
  }

  /* ---------- flags ---------- */
  /** every flag of a tool and channel (paged) */
  async function listFlags(tool, channel) {
    var out = [], page = 0, got;
    do {
      got = await KDB.select('flags', { select: 'fkey,fdate,amount,merchant,row,status,result,note,first_seen,checked_at,archived_at', tool: 'eq.' + tool, channel: 'eq.' + channel, order: 'fkey.asc', limit: 1000, offset: page * 1000 });
      out = out.concat(got); page++;
    } while (got.length === 1000);
    return out;
  }
  /** adds only flags whose key is not there yet; returns how many were new */
  async function addFlags(tool, channel, list) {
    if (!on() || !list.length) return 0;
    var have = new Set((await listFlags(tool, channel)).map(function (f) { return f.fkey; }));
    var fresh = list.filter(function (f) { if (have.has(f.fkey)) return false; have.add(f.fkey); return true; });
    for (var i = 0; i < fresh.length; i += 500) {
      await KDB.insert('flags', fresh.slice(i, i + 500).map(function (f) {
        return { tool: tool, channel: channel, fkey: f.fkey, fdate: f.fdate || null, amount: f.amount == null ? null : f.amount, merchant: String(f.merchant || '').slice(0, 200), row: f.row || {}, status: 'open' };
      }), true, 'tool,channel,fkey');
    }
    return fresh.length;
  }
  /** status/result changes after a check; sends only rows that changed */
  async function setFlags(tool, channel, changes) {
    if (!on() || !changes.length) return 0;
    var now = new Date().toISOString();
    for (var i = 0; i < changes.length; i += 500) {
      await KDB.upsert('flags', changes.slice(i, i + 500).map(function (c) {
        var r = { tool: tool, channel: channel, fkey: c.fkey, status: c.status, result: c.result || {}, checked_at: now };
        if (c.note !== undefined) r.note = String(c.note).slice(0, 500);
        return r;
      }), 'tool,channel,fkey');
    }
    return changes.length;
  }

  window.KVault = { on: on, gz: gz, ungz: ungz, sig: sig, saveStatement: saveStatement, listStatements: listStatements, loadStatement: loadStatement, listFlags: listFlags, addFlags: addFlags, setFlags: setFlags };
})();
