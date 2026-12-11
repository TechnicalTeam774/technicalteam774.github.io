
(() => {
  'use strict';
  const SEED = window.__MS_SEED__;
  const MS = MSCore;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fm = MS.fmtMoney;
  const fmShort = (c) => fm(c).replace(/\.00$/, '');
  const plural = (n, w, p) => `${n.toLocaleString('en-US')} ${n === 1 ? w : (p || w + 's')}`;

  /* ================================================================== */
  /*  Storage (browser only: settings, today's choices, download log)    */
  /* ================================================================== */
  const KEY = 'morningSettlement.settings.v1', DAYKEY = 'morningSettlement.day.v1', HISTKEY = 'morningSettlement.history.v1';
  const HARAM = ['MID-24200-858', 'MID-25414-252', 'MID-25693-329', 'MID-25696-49', 'MID-28420-755', 'MID-28095-712'];
  const DEFAULTS = () => ({
    priority: SEED.priority.map(p => ({ mid: p.mid, name: p.name })),
    ipn: { mids: HARAM.slice(), extra: [], days: [0, 4], label: 'Haram Al Hamam', emailName: 'Haram El-Hamam' },
    v: 3, cardPrefixes: ['507'], holidays: [], weekend: [5, 6],
    forcedSwifts: ['NBEGEGCXXXX', 'BMISEGCXXXX'],
    nameSymbols: '-&()/[]', stripHidden: true,
    customSwift: {},
    axis: { name: 'AxisPay for Electronic Payments', account: '60010951645', swift: 'BCBIEGCXXXX', feeRate: 0.65 }
  });
  const read = (k, f) => { try { const s = localStorage.getItem(k); return s ? JSON.parse(s) : f; } catch (e) { return f; } };
  const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } };
  function loadSettings() {
    const d = DEFAULTS(), s = read(KEY, null);
    if (!s || typeof s !== 'object') return d;
    const out = Object.assign(d, s);
    out.ipn = Object.assign(DEFAULTS().ipn, s.ipn || {});
    out.axis = Object.assign(DEFAULTS().axis, s.axis || {});
    if (!Array.isArray(out.priority) || !out.priority.length) out.priority = DEFAULTS().priority;
    if (out.approvals) { delete out.approvals; write(KEY, out); } // MID approvals are gone: the duplicate key is the Account ID now
    if (!s.v || s.v < 3) {
      // XFollowr and Gazebo Egypt were added to the list by an earlier version; they are Meeza cards (507…) and come in by the card rule now
      out.priority = out.priority.filter(p => p.mid !== 'MID-25009-845' && p.mid !== 'MID-32863-411');
      if (!Array.isArray(out.cardPrefixes)) out.cardPrefixes = ['507'];
      out.v = 3; write(KEY, out);
    }
    return out;
  }
  let settings = loadSettings();
  const saveSettings = () => write(KEY, settings);

  const freshDaily = () => ({ mode: 'split', allBank: null, b1Bank: null, additions: [], ipnAdditions: [], ipnOverride: null, nbeAmount: null, bmAmount: null, axisAmount: null, axisSent: null, manual: [], payByKey: {}, approved: {}, swiftByKey: {} });
  let daily = freshDaily();
  const saveDaily = () => { if (state.parsed && state.parsed.date) write(DAYKEY, { date: state.parsed.date, daily }); };

  function historyEntries() {
    const h = read(HISTKEY, { days: {} });
    const out = [];
    for (const [d, list] of Object.entries(h.days || {})) for (const e of list) out.push({ d, h: e[0], m: e[1], c: e[2], b: e[3], t: e[4], k: e[5] || '', a: e[6] || '' });
    return out;
  }
  function logRows(rows, batchTag, bankOf) {
    const h = read(HISTKEY, { days: {} });
    h.days = h.days || {};
    const d = state.parsed.date;
    const list = h.days[d] || [];
    const seen = new Map(list.map((e, i) => [e[0] + '|' + e[3], i]));
    const t = new Date().toTimeString().slice(0, 5);
    for (const r of rows) {
      if (r.manual || !r.hash16) continue;
      const k = r.hash16 + '|' + batchTag, bank = bankOf(r);
      if (seen.has(k)) { const e = list[seen.get(k)]; if (e[5] !== bank) { e[5] = bank; e[4] = t; } if (!e[6]) e[6] = r.accountId; continue; }
      seen.set(k, list.length); list.push([r.hash16, r.mid, r.cents, batchTag, t, bank, r.accountId]);
    }
    h.days[d] = list;
    const keep = Object.keys(h.days).sort().slice(-10);
    for (const k of Object.keys(h.days)) if (!keep.includes(k)) delete h.days[k];
    write(HISTKEY, h);
  }

  /* ================================================================== */
  /*  State                                                              */
  /* ================================================================== */
  const state = { fileName: '', fileSize: 0, parsed: null, res: null, tab: 'b1', restored: false };
  const rowKey = (r) => r.key || `${r.accountId}|${r.cents}|${r.idx}`;
  function assignKeys(records) {
    const seen = new Map();
    for (const r of records) {
      const base = r.recordHash || `${r.accountId}|${r.cents}`;
      const n = seen.get(base) || 0;
      seen.set(base, n + 1);
      r.key = n ? `${base}#${n}` : base;
    }
  }

  function recompute() {
    if (!state.parsed) return;
    const rowPay = {}, swiftPick = {};
    for (const r of state.parsed.records) {
      const k = rowKey(r);
      if (Object.prototype.hasOwnProperty.call(daily.payByKey, k)) rowPay[r.idx] = daily.payByKey[k];
      if (daily.swiftByKey[k]) swiftPick[r.idx] = daily.swiftByKey[k];
    }
    state.res = MS.analyze({
      parsed: state.parsed, settings, refMap: SEED.map, history: historyEntries(), today: MS.todayIso(),
      daily: { mode: daily.mode, allBank: daily.allBank, b1Bank: daily.b1Bank, additions: daily.additions, ipnAdditions: daily.ipnAdditions, ipnOverride: daily.ipnOverride, nbeAmount: daily.nbeAmount, bmAmount: daily.bmAmount, axisAmount: daily.axisAmount, manual: daily.manual, rowPay, approved: daily.approved, swiftPick }
    });
  }

  /* ================================================================== */
  /*  Saving files (artifact viewer capability, or a normal download)    */
  /* ================================================================== */
  let dlApi = null;
  const inViewer = !!(window.claude && typeof window.claude.use === 'function');
  const dlReady = inViewer ? window.claude.use('downloads').then(x => { dlApi = x; }).catch(() => { dlApi = null; }) : Promise.resolve();
  async function saveBytes(name, bytes) {
    const type = name.endsWith('.zip') ? 'application/zip' : name.endsWith('.json') ? 'application/json' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    const blob = new Blob([bytes], { type });
    if (inViewer) {
      await dlReady;
      if (dlApi) {
        try { await dlApi.save({ filename: name, data: blob }); return true; }
        catch (e) {
          const code = e && e.code;
          if (code === 'declined') { toast('Download cancelled'); return false; }
          if (code === 'rate_limited') { toast('Another download is waiting for your confirmation'); return false; }
          toast('This view cannot save files. Use the HTML copy of the tool on your computer.', true); return false;
        }
      }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 2000);
    return true;
  }

  /* ================================================================== */
  /*  Output files                                                       */
  /* ================================================================== */
  function fileDefs() {
    const res = state.res, f = res.files;
    const b1Bank = res.b1Bank;
    const N = MS.fileNames(res.dateLabel, res.ipn.label, b1Bank);
    const ipnOn = f.ipn.length > 0;
    const ib = res.allMode ? 'all' : 'b1', ab = res.allBank;
    return {
      b1: b1Bank === 'BM'
        ? { title: 'BM settlement sheet', sub: 'yellow sheet, upload to Banque Misr', glyph: 'bm', name: N.b1, rows: f.b1, build: () => MS.sheetBm(f.b1), batch: 'b1', bank: true, kind: 'bank' }
        : { title: b1Bank ? 'NBE settlement sheet' : 'Bank settlement sheet', sub: b1Bank ? 'white sheet, upload to NBE' : 'choose NBE or BM above', glyph: b1Bank ? 'nbe' : 'bd', name: N.b1, rows: f.b1, build: () => MS.sheetNbe(f.b1), batch: 'b1', bank: true, kind: 'bank' },
      bd1: { title: `${b1Bank || 'Bank'} breakdown`, sub: 'send to Finance', glyph: 'bd', name: N.bd1, rows: f.b1, build: () => MS.sheetBreakdown(f.b1), batch: 'b1', kind: 'bd' },
      tool1: { title: `Tool sheet${b1Bank ? ' · ' + b1Bank : ''}`, sub: 'priority, Meeza cards, wallets · TRANSFER layout', glyph: 'tool', name: N.tool1, rows: f.tool1, build: () => MS.sheetTool(f.tool1), batch: 'b1', kind: 'tool' },
      ipn: { title: 'IPN sheet', sub: 'Instant Bulk Payment', glyph: 'ipn', name: N.ipn, rows: f.ipn, build: () => MS.sheetIpn(f.ipn), batch: ib, bank: true, kind: 'bank', hidden: !ipnOn },
      ipnbd: { title: 'IPN breakdown', sub: 'send to Finance', glyph: 'bd', name: N.ipnbd, rows: f.ipn, build: () => MS.sheetBreakdown(f.ipn), batch: ib, kind: 'bd', hidden: !ipnOn },
      axis: { title: 'AxisPay transfer', sub: settings.axis.name, glyph: 'bm', name: N.axis, rows: daily.axisAmount ? [{ cents: daily.axisAmount }] : [], build: () => MS.sheetAxis(settings.axis, daily.axisAmount), batch: 'axis', kind: 'axis', hidden: !daily.axisAmount },
      nbe2: { title: 'NBE settlement sheet', sub: 'white sheet, upload to NBE', glyph: 'nbe', name: N.nbe2, rows: f.nbe2, build: () => MS.sheetNbe(f.nbe2), batch: 'b2', bank: true, kind: 'bank' },
      bd2: { title: 'NBE breakdown', sub: 'send to Finance', glyph: 'bd', name: N.bd2, rows: f.nbe2, build: () => MS.sheetBreakdown(f.nbe2), batch: 'b2', kind: 'bd' },
      bm2: { title: 'BM settlement sheet', sub: 'yellow sheet, upload to Banque Misr', glyph: 'bm', name: N.bm2, rows: f.bm2, build: () => MS.sheetBm(f.bm2), batch: 'b2', bank: true, kind: 'bank' },
      bmbd2: { title: 'BM breakdown', sub: 'send to Finance', glyph: 'bd', name: N.bmbd2, rows: f.bm2, build: () => MS.sheetBreakdown(f.bm2), batch: 'b2', kind: 'bd' },
      tool2nbe: { title: 'Tool sheet · NBE', sub: 'MIDs paid from NBE', glyph: 'tool', name: N.tool2nbe, rows: f.tool2nbe, build: () => MS.sheetTool(f.tool2nbe), batch: 'b2', kind: 'tool' },
      tool2bm: { title: 'Tool sheet · BM', sub: 'MIDs paid from BM', glyph: 'tool', name: N.tool2bm, rows: f.tool2bm, build: () => MS.sheetTool(f.tool2bm), batch: 'b2', kind: 'tool' },
      allNbe: { title: 'NBE settlement sheet', sub: 'white sheet, upload to NBE', glyph: 'nbe', name: N.allNbe, rows: f.allNbe, build: () => MS.sheetNbe(f.allNbe), batch: 'all', bank: true, kind: 'bank', hidden: ab === 'BM' },
      allNbeBd: { title: 'NBE breakdown', sub: 'send to Finance', glyph: 'bd', name: N.allNbeBd, rows: f.allNbe, build: () => MS.sheetBreakdown(f.allNbe), batch: 'all', kind: 'bd', hidden: ab === 'BM' },
      allBm: { title: 'BM settlement sheet', sub: 'yellow sheet, upload to Banque Misr', glyph: 'bm', name: N.allBm, rows: f.allBm, build: () => MS.sheetBm(f.allBm), batch: 'all', bank: true, kind: 'bank', hidden: ab === 'NBE' },
      allBmBd: { title: 'BM breakdown', sub: 'send to Finance', glyph: 'bd', name: N.allBmBd, rows: f.allBm, build: () => MS.sheetBreakdown(f.allBm), batch: 'all', kind: 'bd', hidden: ab === 'NBE' },
      toolAllNbe: { title: 'Tool sheet · NBE', sub: 'MIDs paid from NBE, TRANSFER layout', glyph: 'tool', name: N.toolAllNbe, rows: f.toolAllNbe, build: () => MS.sheetTool(f.toolAllNbe), batch: 'all', kind: 'tool', hidden: ab === 'BM' },
      toolAllBm: { title: 'Tool sheet · BM', sub: 'MIDs paid from BM, TRANSFER layout', glyph: 'tool', name: N.toolAllBm, rows: f.toolAllBm, build: () => MS.sheetTool(f.toolAllBm), batch: 'all', kind: 'tool', hidden: ab === 'NBE' }
    };
  }
  function fileState(def) {
    const res = state.res;
    if (def.batch === 'axis') return { ok: !!daily.axisAmount, why: '' };
    if (def.batch === 'b2' && !res.split.ready) return { ok: false, why: 'Type the NBE balance first' };
    if (def.batch === 'all' && !res.allSplit.ready) return { ok: false, why: res.blocks.all.join(' · ') || 'Choose how to pay' };
    const blocks = def.batch === 'b1' ? res.blocks.b1 : def.batch === 'all' ? res.blocks.all : res.blocks.b2;
    if (blocks.length) return { ok: false, why: blocks.join(' · ') };
    if (!def.rows.length) return { ok: false, why: 'No rows' };
    return { ok: true, why: '' };
  }
  async function downloadFile(key) {
    const defs = fileDefs(), def = defs[key];
    const st = fileState(def);
    if (!st.ok) { toast(st.why || 'Not ready', true); return; }
    const bytes = await MS.writeXlsx(def.build());
    const before = daily.axisSent;
    const ok = await saveBytes(def.name, bytes);
    if (ok && def.bank) logBatch(def.batch);
    if (ok && key === 'axis') { markAxisSent(daily, false); saveDaily(); if (before) toast(`AxisPay sheet was already downloaded at ${before.at}. Upload only one of them.`, true); }
  }
  async function downloadZip(batch) {
    const defs = fileDefs();
    const keys = batch === 'b1' ? ['b1', 'bd1', 'tool1', 'ipn', 'ipnbd', 'axis']
      : batch === 'all' ? ['allNbe', 'allNbeBd', 'allBm', 'allBmBd', 'toolAllNbe', 'toolAllBm', 'ipn', 'ipnbd', 'axis']
      : ['nbe2', 'bd2', 'bm2', 'bmbd2', 'tool2nbe', 'tool2bm'];
    const withAxis = (batch === 'b1' || batch === 'all') && !!daily.axisAmount && !daily.axisSent; // an AxisPay sheet already downloaded is not packed again
    const list = keys.filter(k => k !== 'axis' || withAxis).map(k => defs[k]).filter(d => !d.hidden && d.rows.length);
    for (const d of list) { const st = fileState(d); if (!st.ok) { toast(st.why, true); return; } }
    const entries = [];
    for (const d of list) entries.push({ name: d.name, data: await MS.writeXlsx(d.build()) });
    const bytes = await MS.zip(entries);
    const ok = await saveBytes(`${{ b1: 'Batch One', b2: 'Batch Two', all: 'All Batch' }[batch]} ${state.res.dateLabel}.zip`, bytes);
    if (ok) logBatch(batch);
    if (ok && withAxis) { markAxisSent(daily, false); saveDaily(); }
  }
  function markAxisSent(d, alone) {
    const prev = d.axisSent;
    d.axisSent = { at: new Date().toTimeString().slice(0, 5), cents: d.axisAmount, alone: prev ? prev.alone : alone };
  }
  function logBatch(batch) {
    const f = state.res.files;
    if (batch === 'b1') logRows(f.b1.concat(f.ipn.filter(r => r.batch === 1)), 'B1', r => r.isIpn ? 'IPN' : state.res.b1Bank);
    if (batch === 'b2') logRows(f.nbe2.concat(f.bm2), 'B2', r => r.bank);
    if (batch === 'all') logRows(f.allNbe.concat(f.allBm, f.ipn), 'B3', r => r.isIpn ? 'IPN' : r.bank);
  }

  /* ================================================================== */
  /*  Rendering                                                          */
  /* ================================================================== */
  const glyph = (g) => `<svg class="sheet-glyph" viewBox="0 0 28 34" aria-hidden="true"><use href="#g-${g}"/></svg>`;
  const ico = (i) => `<svg class="icon" aria-hidden="true"><use href="#i-${i}"/></svg>`;
  const fig = (k, n, c, cls, small) => `<div class="fig ${cls || ''}"><div class="k">${k}${small ? `<small>${small}</small>` : ''}</div><div class="v"><span class="n">${n}</span>${c !== undefined && c !== null ? `<span class="c">${c}</span>` : ''}</div></div>`;

  function renderAll() {
    const has = !!state.res;
    $('#empty').hidden = has;
    $('#work').hidden = !has;
    renderTop();
    if (!has) { renderAxisSolo(); return; }
    renderFileBar(); renderChecks(); renderTabs(); renderB1(); renderB2(); renderAllBatch(); renderIpnCard(); renderManual();
  }

  function renderTop() {
    const el = $('#topMeta');
    if (!state.res) { el.innerHTML = ''; return; }
    const r = state.res;
    const chips = [`<span class="chip"><span class="num">${esc(r.dateLabel)}</span> · ${esc(r.weekday)}</span>`];
    if (r.date !== r.today) chips.push(`<span class="chip warn">File date is not today</span>`);
    if (r.ipn.active) chips.push(`<span class="chip bm">IPN day</span>`);
    if (!r.ipn.working) chips.push(`<span class="chip warn">Holiday / weekend</span>`);
    el.innerHTML = chips.join('');
  }

  function renderFileBar() {
    const r = state.res;
    $('#fileBar').innerHTML = `
      <svg class="sheet-glyph" viewBox="0 0 28 34" aria-hidden="true"><use href="#g-bd"/></svg>
      <div style="min-width:0">
        <div class="fname">${esc(state.fileName)}</div>
        <div class="stats"><span><b class="num">${r.records.length.toLocaleString('en-US')}</b> transfers</span><span><b class="num">${fm(r.recon.transferTotal)}</b> EGP</span><span>dated <b>${esc(r.dateLabel)}</b></span>${state.restored ? '<span class="chip info">Today\'s choices restored</span>' : ''}</div>
      </div>
      <div class="aside"><button class="btn small" data-act="replace" type="button">Replace file</button></div>`;
  }

  function checkRow(level, title, detail, action, attention) {
    const sym = { ok: '✓', warn: '!', bad: '×', info: 'i' }[level];
    return `<div class="check ${level}${attention ? ' attention' : ''}"><span class="dot ${level}" aria-hidden="true">${sym}</span><div><div class="t">${title}</div>${detail ? `<div class="d">${detail}</div>` : ''}</div>${action || '<span></span>'}</div>`;
  }
  const actBtn = (label, what) => `<button class="btn small" data-act="review" data-what="${what}" type="button">${label}</button>`;

  function renderChecks() {
    const r = state.res, out = [];
    // reconciliation
    const rc = r.recon;
    out.push(checkRow(rc.ok ? 'ok' : 'bad', rc.ok ? 'Totals reconcile' : 'Totals do not reconcile',
      `TRANSFER <span class="num">${fm(rc.transferTotal)}</span> = ${r.allMode ? `All Batch <span class="num">${fm(rc.allTotal)}</span>` : `Batch One <span class="num">${fm(rc.b1Total)}</span> + Batch Two <span class="num">${fm(rc.b2Total)}</span>`}${rc.heldCount ? ` + held <span class="num">${fm(rc.heldTotal)}</span>` : ''}`));
    // repeated Account IDs (the duplicate key: one bank account of one merchant, paid once a day)
    const reps = r.repeats, pendG = r.pending;
    const heldG = reps.filter(g => g.kind === 'account' && g.paid < 2), twiceG = reps.filter(g => g.approved);
    const labels = (list) => list.slice(0, 3).map(g => `<span class="mono">${esc(g.kind === 'manual' ? 'manual → ' + g.label : g.label)}</span>`).join(', ') + (list.length > 3 ? ' …' : '');
    const noun = (list) => list.every(g => g.kind === 'account') ? 'repeated Account ID' : 'repeated account';
    if (pendG.length) out.push(checkRow('bad', `${plural(pendG.length, noun(pendG))} need${pendG.length === 1 ? 's' : ''} your decision`,
      `${labels(pendG)} would be paid twice. The sheets stay locked until you approve it or untick one row.`, actBtn('Review', 'repeats'), true));
    if (heldG.length) {
      const copies = heldG.flatMap(g => g.rows.filter(x => !x.pay));
      out.push(checkRow('bad', `${plural(heldG.length, 'repeated Account ID')} in the file`,
        `${labels(heldG)} appear${heldG.length === 1 ? 's' : ''} more than once. ${plural(copies.length, 'row')} (<span class="num">${fm(MS.sum(copies))}</span> EGP) ${copies.length === 1 ? 'is' : 'are'} held out of every sheet, so nothing is paid twice.`, actBtn('Review', 'repeats'), true));
    }
    if (twiceG.length) out.push(checkRow('warn', `${plural(twiceG.length, noun(twiceG))} paid twice by your choice`, labels(twiceG), actBtn('View', 'repeats')));
    if (!reps.length) out.push(checkRow('ok', 'No repeated Account IDs', 'Every Account ID is paid once.'));
    if (r.multiAccount.length) out.push(checkRow('info', `${plural(r.multiAccount.length, 'merchant')} with more than one Account ID`, 'Different bank accounts of the same MID. Each Account ID is paid once, so there is nothing to approve.', actBtn('View', 'multi')));
    // history
    const hist = r.records.filter(x => x.history);
    if (hist.length) out.push(checkRow('bad', `${plural(hist.length, 'row')} already in downloaded sheets`, `Held out of today's sheets: ${esc(hist[0].holdReason)}${hist.length > 1 ? ' …' : ''}`, actBtn('Review', 'held'), true));
    else out.push(checkRow('ok', 'Nothing paid twice', 'No row appears in sheets you already downloaded today or for another day.'));
    // rows whose bank changed after their sheets were downloaded
    const logged = new Map();
    for (const e of historyEntries()) if (e.d === r.date && e.k) logged.set(e.h + '|' + e.b, e);
    const moved = [];
    for (const x of r.files.b1.concat(r.files.nbe2, r.files.bm2, r.files.allNbe, r.files.allBm)) {
      if (x.manual || !x.hash16 || x.isIpn) continue;
      const e = logged.get(x.hash16 + '|B' + x.batch);
      if (e && e.k !== 'IPN' && x.bank && e.k !== x.bank) moved.push([x, e]);
    }
    if (moved.length) {
      const [x0, e0] = moved[0];
      out.push(checkRow('bad', `${plural(moved.length, 'row')} changed bank after you downloaded the sheets`,
        `${BNAME[x0.batch]} went into a ${esc(e0.k)} sheet at ${esc(e0.t)}; it is now on ${esc(x0.bank)} (<span class="num">${fm(MS.sum(moved.map(m => m[0])))}</span> EGP). Upload only one of the two sheets, or the same Account IDs get paid twice.`, '', true));
    }
    // AxisPay amount changed after its sheet was downloaded
    if (daily.axisSent && daily.axisAmount !== daily.axisSent.cents) out.push(checkRow('bad', 'AxisPay amount changed after you downloaded its sheet',
      `Downloaded <span class="num">${fm(daily.axisSent.cents || 0)}</span> at ${esc(daily.axisSent.at)}; now <span class="num">${fm(daily.axisAmount || 0)}</span>. Upload only one AxisPay sheet.`, '', true));
    // rows that joined a batch after its sheets were downloaded
    for (const [b, label] of [['b1', 'Batch One'], ['b2', 'Batch Two'], ['all', 'All Batch']]) {
      const lt = r.late[b];
      if (lt.downloaded && lt.rows.length) out.push(checkRow('warn', `${plural(lt.rows.length, 'row')} joined ${label} after you downloaded it${lt.at ? ` at ${esc(lt.at)}` : ''}`,
        `<span class="num">${fm(MS.sum(lt.rows))}</span> EGP is not in the ${label} sheets you already have: ${lt.rows.slice(0, 3).map(x => esc(x.merchantName)).join(', ')}${lt.rows.length > 3 ? ' …' : ''}. Download ${label} again and replace the old sheets.`, '', true));
    }
    // held (other reasons; repeated copies are reported above)
    const heldOther = r.held.filter(x => !x.history && x.holdReason !== 'repeated Account ID' && x.holdReason !== 'repeated row');
    if (heldOther.length) out.push(checkRow('warn', `${plural(heldOther.length, 'row')} held`, `<span class="num">${fm(MS.sum(heldOther))}</span> EGP not in any sheet (${esc(heldOther[0].holdReason || 'held by you')}).`, actBtn('Review', 'held')));
    // SWIFT
    const miss = r.flags.swiftMissing.filter(x => x.pay), filled = r.flags.swiftFilled.filter(x => x.swiftHow !== 'wallet');
    if (miss.length) out.push(checkRow('bad', `${plural(miss.length, 'SWIFT code')} missing`, 'Pick the bank for each row; the choice is remembered for that bank name.', actBtn('Fix', 'swift'), true));
    else if (filled.length) out.push(checkRow('info', `${plural(filled.length, 'missing SWIFT code')} filled automatically`, filled.slice(0, 2).map(x => `${esc(x.merchantName)} → <span class="mono">${esc(x.swift)}</span>`).join(' · ') + (filled.length > 2 ? ' …' : ''), actBtn('View', 'swift')));
    else out.push(checkRow('ok', 'SWIFT codes complete', 'Every bank account has a SWIFT code.'));
    // account numbers
    const hid = r.flags.hiddenChars, fmt = r.flags.acctFormat;
    if (hid.length || fmt.length) {
      const parts = [];
      if (hid.length) parts.push(settings.stripHidden ? `${plural(hid.length, 'hidden character')} removed` : `<b>${plural(hid.length, 'account')} with hidden characters</b> (kept)`);
      if (fmt.length) parts.push(`${plural(fmt.length, 'account number')} with spaces or dashes (kept as in the file)`);
      out.push(checkRow(hid.length && !settings.stripHidden ? 'bad' : 'warn', 'Account numbers to look at', parts.join(' · '), actBtn('View', 'acct')));
    } else out.push(checkRow('ok', 'Account numbers clean', 'Digits or IBAN only.'));
    // names
    if (r.flags.namesCleaned.length) out.push(checkRow('info', `${plural(r.flags.namesCleaned.length, 'beneficiary name')} cleaned`, `Removed <span class="mono">${esc(settings.nameSymbols.split('').join(' '))}</span> the way the bank sheets need it.`, actBtn('View', 'names')));
    // amounts
    if (r.flags.badAmount.length) out.push(checkRow('bad', `${plural(r.flags.badAmount.length, 'row')} with an invalid amount`, 'These rows are held out of every sheet.', actBtn('Review', 'held'), true));
    $('#checks').innerHTML = out.join('');
  }

  function renderTabs() {
    const r = state.res, all = r.allMode;
    if (all && state.tab !== 'all') state.tab = 'all';
    if (!all && state.tab === 'all') state.tab = 'b1';
    $('#tab-b1').hidden = all; $('#tab-b2').hidden = all; $('#tab-all').hidden = !all;
    for (const t of ['b1', 'b2', 'all']) { $('#tab-' + t).setAttribute('aria-selected', state.tab === t); $('#panel-' + t).hidden = state.tab !== t; }
    $('#tabc-b1').textContent = r.b1.length.toLocaleString('en-US');
    $('#tabc-b2').textContent = r.b2.length.toLocaleString('en-US');
    $('#tabc-all').textContent = r.all.length.toLocaleString('en-US');
    $$('[data-act="pickMode"]').forEach(b => b.setAttribute('aria-pressed', String((b.dataset.mode === 'all') === all)));
    const ipnSlot = $(all ? '#slotIpnAll' : '#slotIpnB1'), manSlot = $(all ? '#slotManualAll' : '#slotManualB2');
    if ($('#ipnCard').parentElement !== ipnSlot) ipnSlot.appendChild($('#ipnCard'));
    if ($('#manualCard').parentElement !== manSlot) manSlot.appendChild($('#manualCard'));
  }

  function fileRow(key, def) {
    const st = fileState(def);
    const total = def.kind === 'axis' ? daily.axisAmount : def.kind === 'tool' ? MS.sum(def.rows) : MS.sumPay(def.rows);
    const meta = def.kind === 'axis' ? `<span class="num">${fm(total || 0)}</span>${daily.axisSent ? `<span class="chip ok" style="height:20px">downloaded ${esc(daily.axisSent.at)}</span>` : ''}` : `<span><span class="num">${def.rows.length.toLocaleString('en-US')}</span> ${def.rows.length === 1 ? 'row' : 'rows'}</span><span class="num">${fm(total)}</span>`;
    return `<div class="file${st.ok ? '' : ' off'}">${glyph(def.glyph)}<div style="min-width:0"><div class="nm">${esc(def.title)}</div><div class="meta">${meta}<span>${esc(def.sub)}</span></div><div class="meta"><span class="mono" style="font-size:11.5px">${esc(def.name)}</span></div></div>
      <div class="acts">${def.kind !== 'axis' ? `<button class="btn small ghost" data-act="preview" data-file="${key}" type="button" aria-label="Preview ${esc(def.title)}">${ico('eye')}</button>` : ''}<button class="btn small" data-act="download" data-file="${key}" type="button" ${st.ok ? '' : 'disabled'} title="${esc(st.why)}">${ico('down')}xlsx</button></div></div>`;
  }

  function renderB1() {
    const r = state.res, f = r.files, defs = fileDefs();
    const prioRows = r.b1.filter(x => x.group === 'priority'), cards = r.b1.filter(x => x.group === 'card'), wal = r.b1.filter(x => x.group === 'wallet');
    const prioMids = new Set(prioRows.map(x => x.mid));
    $('#b1Note').textContent = `${prioMids.size} priority MIDs found today`;
    const prefixes = MS.cardPrefixList(settings.cardPrefixes);
    const figs = [
      fig('Priority merchants', fm(MS.sum(prioRows)), plural(prioRows.length, 'row')),
      fig('Meeza cards', fm(MS.sum(cards)), plural(cards.length, 'row'), '', prefixes.length ? `account starts with ${prefixes.join(' or ')}` : 'turned off in Settings'),
      fig('Wallets', fm(MS.sum(wal)), plural(wal.length, 'row'), '', 'every wallet goes in the morning'),
    ];
    if (f.ipn.length) figs.push(fig('Minus IPN', '−' + fm(MS.sum(f.ipn)), plural(f.ipn.length, 'row'), '', settings.ipn.label));
    const man1 = f.b1.filter(x => x.manual);
    if (man1.length) figs.push(fig('Manual transfers', fm(MS.sum(man1)), plural(man1.length, 'row')));
    figs.push(fig(`${r.b1Bank || 'Bank'} sheet total`, fm(MS.sumPay(f.b1)), plural(f.b1.length, 'row'), 'total'));
    $('#b1Figs').innerHTML = figs.join('');
    $('#addTags').innerHTML = daily.additions.map(m => {
      const rows = r.records.filter(x => x.mid.toUpperCase() === m.toUpperCase());
      return `<span class="tag"><span class="mono">${esc(m)}</span>${rows.length ? `<span class="muted">${esc(rows[0].merchantName)} · ${fm(MS.sum(rows))}</span>` : '<span class="muted">not in today\'s file</span>'}<button type="button" data-act="removeAddition" data-mid="${esc(m)}" aria-label="Remove ${esc(m)}">${ico('x')}</button></span>`;
    }).join('');
    $('#b1Chip').className = 'chip ' + (r.blocks.b1.length ? 'warn' : 'ok');
    $('#b1Chip').textContent = r.blocks.b1.length ? 'Locked' : 'Ready';
    renderBankPick();
    $('#b1Files').innerHTML = ['b1', 'bd1', 'tool1'].map(k => fileRow(k, defs[k])).join('');
    const can = !r.blocks.b1.length && f.b1.length;
    $('#b1Foot').innerHTML = `<button class="btn primary" data-act="zip" data-batch="b1" type="button" ${can ? '' : 'disabled'}>${ico('down')}Download Batch One (.zip)</button>${r.blocks.b1.length ? `<span class="msg">${esc(r.blocks.b1.join(' · '))}</span>` : `<span class="hint">${daily.axisSent ? `Includes the IPN sheets when they apply. AxisPay was downloaded at ${esc(daily.axisSent.at)}, so it is not packed again.` : 'Includes the IPN and AxisPay sheets when they apply.'}</span>`}`;
    renderMails('b1');
  }
  function renderIpnCard() {
    const defs = fileDefs();
    renderIpn();
    const axisFee = daily.axisAmount ? Math.round(daily.axisAmount * settings.axis.feeRate / 100) : 0;
    $('#axisFee').textContent = daily.axisAmount ? fm(axisFee) : '—';
    $('#bmMorningFiles').innerHTML = ['ipn', 'ipnbd', 'axis'].filter(k => !defs[k].hidden).map(k => fileRow(k, defs[k])).join('');
  }

  function renderBankPick() {
    const r = state.res, bank = r.b1Bank, rows = r.files.b1.filter(x => !x.manual);
    const opt = (b, title, sub) => `<button type="button" class="${b.toLowerCase()}" data-act="pickBank" data-bank="${b}" aria-pressed="${bank === b}">${glyph(b.toLowerCase())}<span><b>${title}</b><small>${sub}</small></span></button>`;
    let note = '';
    if (!bank) note = `<p class="hint">Choose the bank before downloading. Nothing is picked for you.</p>`;
    else if (bank === 'BM') {
      const bm = rows.filter(x => String(x.swift).toUpperCase() === 'BMISEGCXXXX').length, nbe = rows.filter(x => String(x.swift).toUpperCase() === 'NBEGEGCXXXX').length, w = rows.filter(x => x.isWallet).length;
      note = `<p class="hint">The whole batch goes on the BM yellow sheet, including ${plural(bm, 'Banque Misr account')}, ${plural(nbe, 'NBE account')} and ${plural(w, 'wallet')}.</p>`;
    }
    $('#b1BankBox').innerHTML = `<span class="lbl">Pay Batch One from</span><div class="bankpick" role="group" aria-label="Bank for Batch One">${opt('NBE', 'NBE', 'white sheet')}${opt('BM', 'Banque Misr', 'yellow sheet')}</div>${note}`;
  }

  function renderIpn() {
    const r = state.res, ip = r.ipn;
    const label = esc(settings.ipn.label);
    const kept = settings.ipn.extra || [];
    const days = settings.ipn.days.map(d => MS.WEEKDAYS[d]).join(' and ');
    let line;
    if (ip.active && ip.override === null) line = ip.shifted ? `Today, because ${MS.WEEKDAYS[MS.weekday(ip.scheduled)]} ${esc(MS.dateLabel(ip.scheduled))} is a holiday.` : `Today is ${esc(r.weekday)}, an IPN day (${days}).`;
    else if (ip.active) line = 'Turned on by you for today.';
    else if (ip.override === false) line = 'Turned off by you for today.';
    else line = ip.next ? `Next IPN day: ${MS.WEEKDAYS[MS.weekday(ip.next)]} ${esc(MS.dateLabel(ip.next))}. Today ${label} goes with ${r.allMode ? 'the All Batch' : 'Batch One'} as usual.` : `Not an IPN day. ${label} goes with ${r.allMode ? 'the All Batch' : 'Batch One'}.`;
    const group = new Set(settings.ipn.mids.map(m => m.toUpperCase()));
    const rows = r.records.filter(x => group.has(x.mid.toUpperCase()));
    let holidayHint = '';
    const tomorrow = MS.addDays(r.date, 1);
    if (!ip.active && settings.ipn.days.includes(MS.weekday(tomorrow)) && MS.weekday(tomorrow) !== 0 && !settings.holidays.includes(tomorrow)) {
      holidayHint = `<p class="hint">Is ${MS.WEEKDAYS[MS.weekday(tomorrow)]} ${esc(MS.dateLabel(tomorrow))} a holiday? <button class="link" data-act="markHoliday" data-date="${tomorrow}" type="button">Mark it</button> and the IPN moves to today.</p>`;
    }
    $('#ipnBox').innerHTML = `
      <div class="row" style="align-items:center;justify-content:space-between">
        <label class="switch"><input type="checkbox" id="ipnSwitch" ${ip.active ? 'checked' : ''}><span></span><b>Send ${label}${kept.length ? ` and ${plural(kept.length, 'kept MID')}` : ''} by IPN today</b></label>
        ${ip.override !== null ? `<button class="link" data-act="ipnReset" type="button">Back to schedule</button>` : ''}
      </div>
      <p class="hint">${line} ${rows.length ? `In today's file: <b>${plural(rows.length, 'row')}</b>, <span class="num">${fm(MS.sum(rows))}</span>.` : `No ${label} rows in today's file.`}</p>${holidayHint}`;
    // MIDs added to IPN: kept ones follow the IPN days; today-only ones go by IPN today whatever the day
    const tag = (mid, kind) => {
      const rs = r.records.filter(x => x.mid.toUpperCase() === mid.toUpperCase());
      const name = rs.length ? rs[0].merchantName : (kept.find(k => k.mid === mid) || {}).name || '';
      const paid = rs.filter(x => x.pay);
      const status = !rs.length ? 'not in today\'s file' : paid.some(x => x.isIpn) ? `by IPN today · ${fm(MS.sum(paid.filter(x => x.isIpn)))}` : kind === 'kept' ? 'with the batches today' : 'held today';
      return `<span class="tag"><span class="mono">${esc(mid)}</span><span class="muted">${name ? esc(name) + ' · ' : ''}${status} · ${kind === 'kept' ? 'kept' : 'today only'}</span><button type="button" data-act="${kind === 'kept' ? 'ipnRemoveKept' : 'ipnRemoveToday'}" data-mid="${esc(mid)}" aria-label="Remove ${esc(mid)} from IPN">${ico('x')}</button></span>`;
    };
    $('#ipnTags').innerHTML = kept.map(k => tag(k.mid, 'kept')).concat((daily.ipnAdditions || []).filter(m => !kept.some(k => k.mid === m)).map(m => tag(m, 'today'))).join('');
    const sent = daily.axisSent, note = $('#axisNote');
    if (!sent) note.innerHTML = '';
    else if (daily.axisAmount !== sent.cents) note.innerHTML = `<p class="note bad">You downloaded the AxisPay sheet for <span class="num">${fm(sent.cents || 0)}</span> at ${esc(sent.at)}; the amount is now <span class="num">${fm(daily.axisAmount || 0)}</span>. Upload only one AxisPay sheet.</p>`;
    else note.innerHTML = `<p class="note ok">AxisPay sheet downloaded at ${esc(sent.at)}${sent.alone ? ' on its own, with its own email. It is not in the Batch One zip or email again.' : '. A second Batch One zip leaves it out.'}</p>`;
  }

  function renderB2() {
    const r = state.res, s = r.split, f = r.files, defs = fileDefs();
    const b2 = r.b2split, forcedT = MS.sum(r.forcedRows), othersT = MS.sum(r.others);
    const ipn2 = r.b2.filter(x => x.isIpn);
    $('#b2Figs').innerHTML = [
      fig('Batch Two total', fm(MS.sum(r.b2)), plural(r.b2.length, 'row'), 'total'),
      ipn2.length ? fig('Minus IPN', '−' + fm(MS.sum(ipn2)), plural(ipn2.length, 'row')) : '',
      fig('NBE &amp; Banque Misr accounts', fm(forcedT), plural(r.forcedRows.length, 'row'), '', 'always paid from NBE'),
      fig('Other banks', fm(othersT), plural(r.others.length, 'row'), '', 'split by your balances')
    ].join('');
    let html = '';
    if (!s.ready) {
      html = `<div class="note info">Type the NBE balance (or only the BM balance) to split <span class="num">${fm(MS.sum(b2))}</span> between the two banks.</div>`;
    } else {
      const nbeT = MS.sumPay(f.nbe2), bmT = MS.sumPay(f.bm2), tot = nbeT + bmT || 1;
      const nbeForced = s.nbe.filter(x => r.forcedRows.includes(x)), nbeOther = s.nbe.filter(x => !r.forcedRows.includes(x));
      const mN = f.nbe2.filter(x => x.manual), mB = f.bm2.filter(x => x.manual);
      html = `<div class="stack" style="gap:12px">
        <div class="bar" role="img" aria-label="NBE ${Math.round(nbeT / tot * 100)} percent, BM ${Math.round(bmT / tot * 100)} percent"><i class="a" style="width:${nbeT / tot * 100}%"></i><i class="b" style="width:${bmT / tot * 100}%"></i></div>
        <div class="banks">
          <div class="bank nbe"><div class="bn">${glyph('nbe')}NBE · white sheet</div><div class="big">${fm(nbeT)}</div>
            <div class="sub"><span class="num">${f.nbe2.length.toLocaleString('en-US')}</span> transfers</div>
            <div class="sub">NBE &amp; BM accounts <span class="num">${fm(MS.sumPay(nbeForced))}</span> (${nbeForced.length})</div>
            <div class="sub">Other banks <span class="num">${fm(MS.sumPay(nbeOther))}</span> (${nbeOther.length})</div>
            ${mN.length ? `<div class="sub">Manual <span class="num">${fm(MS.sum(mN))}</span> (${mN.length})</div>` : ''}
            ${s.mode === 'nbe' ? `<div class="sub">Unused NBE balance <span class="num">${fm(s.gap)}</span></div>` : ''}</div>
          <div class="bank bm"><div class="bn">${glyph('bm')}BM · yellow sheet</div><div class="big">${fm(bmT)}</div>
            <div class="sub"><span class="num">${f.bm2.length.toLocaleString('en-US')}</span> transfers, other banks only</div>
            ${mB.length ? `<div class="sub">Manual <span class="num">${fm(MS.sum(mB))}</span> (${mB.length})</div>` : ''}
            ${daily.bmAmount !== null && s.mode === 'nbe' ? `<div class="sub">BM balance <span class="num">${fm(daily.bmAmount)}</span></div>` : ''}
            ${s.mode === 'bm' ? `<div class="sub">Unused BM balance <span class="num">${fm(s.gap)}</span></div>` : ''}</div>
        </div>
        ${s.nbeShort ? `<div class="note bad">The NBE balance does not cover the NBE and Banque Misr accounts: short by <span class="num">${fm(s.nbeShort)}</span>. Those accounts cannot go through BM.</div>` : ''}
        ${s.bmShort ? `<div class="note bad">BM needs <span class="num">${fm(bmT)}</span> but the BM balance is <span class="num">${fm(daily.bmAmount)}</span>: short by <span class="num">${fm(s.bmShort)}</span>.</div>` : ''}
        ${!s.nbeShort && !s.bmShort && daily.bmAmount !== null && daily.nbeAmount !== null ? `<div class="note ok">Both balances cover Batch Two.</div>` : ''}
      </div>`;
    }
    $('#b2Split').innerHTML = html;
    const locked = r.blocks.b2.length || !s.ready;
    $('#b2Chip').className = 'chip ' + (locked ? 'warn' : 'ok');
    $('#b2Chip').textContent = !s.ready ? 'Waiting for balances' : r.blocks.b2.length ? 'Locked' : 'Ready';
    $('#b2Files').innerHTML = ['nbe2', 'bd2', 'bm2', 'bmbd2', 'tool2nbe', 'tool2bm'].map(k => fileRow(k, defs[k])).join('');
    const msg = !s.ready ? 'Type the NBE balance first' : r.blocks.b2.join(' · ');
    $('#b2Foot').innerHTML = `<button class="btn primary" data-act="zip" data-batch="b2" type="button" ${locked ? 'disabled' : ''}>${ico('down')}Download Batch Two (.zip)</button>${msg ? `<span class="msg">${esc(msg)}</span>` : ''}`;
    renderMails('b2');
  }

  const BNAME = { 1: 'Batch One', 2: 'Batch Two', 3: 'All Batch' };
  const isForcedSwift = (x) => (settings.forcedSwifts || []).map(c => c.toUpperCase()).includes(String(x.swift).toUpperCase());

  /* the whole file at once: NBE only, BM only, or both split by the NBE balance */
  function renderAllBatch() {
    const r = state.res, f = r.files, defs = fileDefs(), s = r.allSplit, bank = r.allBank;
    const rows = r.all.filter(x => !x.isIpn), ipnRows = r.all.filter(x => x.isIpn), man = r.allMode ? r.manual : [];
    const forcedR = rows.filter(isForcedSwift), otherR = rows.filter(x => !isForcedSwift(x));
    $('#allFigs').innerHTML = [
      fig('Whole file today', fm(MS.sum(r.all)), plural(r.all.length, 'row')),
      fig('NBE &amp; Banque Misr accounts', fm(MS.sumPay(forcedR)), plural(forcedR.length, 'row'), '', 'through NBE when both banks pay'),
      fig('Other banks &amp; wallets', fm(MS.sumPay(otherR)), plural(otherR.length, 'row'), '', 'largest first into NBE, the rest to BM'),
      ipnRows.length ? fig('Minus IPN', '−' + fm(MS.sumPay(ipnRows)), plural(ipnRows.length, 'row'), '', r.ipn.label) : '',
      man.length ? fig('Manual transfers', fm(MS.sumPay(man)), plural(man.length, 'row'), '', man.some(m => m.deductRow) ? `${fm(MS.sum(man.filter(m => m.deductRow)))} of it taken out of merchant payouts` : '') : '',
      fig('Bank sheets total', fm(MS.sumPay(rows) + MS.sumPay(man)), plural(rows.length + man.length, 'row'), 'total')
    ].join('');
    const opt = (b, cls, icon, title, sub) => `<button type="button" class="${cls}" data-act="pickAllBank" data-bank="${b}" aria-pressed="${bank === b}">${icon}<span><b>${title}</b><small>${sub}</small></span></button>`;
    $('#allBankBox').innerHTML = `<span class="lbl">Pay the whole file from</span><div class="bankpick three" role="group" aria-label="Bank for the All Batch">${opt('NBE', 'nbe', glyph('nbe'), 'NBE only', 'white sheet')}${opt('BM', 'bm', glyph('bm'), 'Banque Misr only', 'yellow sheet')}${opt('BOTH', 'both', `<span class="duo">${glyph('nbe')}${glyph('bm')}</span>`, 'Both banks', 'split by the NBE balance')}</div>${bank ? '' : '<p class="hint">Choose how to pay before downloading. Nothing is picked for you.</p>'}`;
    const nbeF = $('#allNbeAmt').closest('.field'), bmF = $('#allBmAmt').closest('.field');
    nbeF.hidden = !(bank === 'NBE' || bank === 'BOTH'); bmF.hidden = !(bank === 'BM' || bank === 'BOTH');
    $('#allNbeLbl').textContent = bank === 'BOTH' ? 'NBE balance (EGP)' : 'NBE balance (EGP, optional check)';
    $('#allBmLbl').textContent = 'BM balance (EGP, optional check)';
    $('#allNbeAmt').placeholder = bank === 'BOTH' ? 'e.g. 56m' : 'optional check';
    $('#allHint').textContent = bank === 'BOTH' ? 'NBE takes every NBE and Banque Misr account first, then other banks and wallets from the largest amount down until the NBE balance is used. Everything left goes to BM. Leave NBE empty and type only BM to fill BM first.'
      : bank === 'NBE' ? 'Every row of the file goes on the NBE white sheet.' : bank === 'BM' ? 'Every row of the file goes on the BM yellow sheet, NBE and Banque Misr accounts included.' : '';
    $('#allPayChip').className = 'chip' + (bank ? ' ok' : '');
    $('#allPayChip').textContent = { NBE: 'NBE only', BM: 'Banque Misr only', BOTH: 'NBE + BM' }[bank] || 'not chosen';
    // split summary
    let html;
    if (!bank) html = `<div class="note info">Choose NBE, Banque Misr or both to build the sheets for <span class="num">${fm(MS.sumPay(rows))}</span>.</div>`;
    else if (!s.ready) html = `<div class="note info">Type the NBE balance (or only the BM balance) to split <span class="num">${fm(MS.sumPay(rows))}</span> between the two banks.</div>`;
    else {
      const nbeT = MS.sumPay(f.allNbe), bmT = MS.sumPay(f.allBm), tot = nbeT + bmT || 1;
      const nF = s.nbe.filter(isForcedSwift), nO = s.nbe.filter(x => !isForcedSwift(x)), mN = f.allNbe.filter(x => x.manual), mB = f.allBm.filter(x => x.manual);
      const nbeCard = `<div class="bank nbe"><div class="bn">${glyph('nbe')}NBE · white sheet</div><div class="big">${fm(nbeT)}</div>
          <div class="sub"><span class="num">${f.allNbe.length.toLocaleString('en-US')}</span> transfers</div>
          <div class="sub">NBE &amp; BM accounts <span class="num">${fm(MS.sumPay(nF))}</span> (${nF.length})</div>
          <div class="sub">Other banks &amp; wallets <span class="num">${fm(MS.sumPay(nO))}</span> (${nO.length})</div>
          ${mN.length ? `<div class="sub">Manual <span class="num">${fm(MS.sumPay(mN))}</span> (${mN.length})</div>` : ''}
          ${bank === 'BOTH' && s.mode === 'nbe' ? `<div class="sub">Unused NBE balance <span class="num">${fm(s.gap)}</span></div>` : ''}</div>`;
      const bmCard = `<div class="bank bm"><div class="bn">${glyph('bm')}BM · yellow sheet</div><div class="big">${fm(bmT)}</div>
          <div class="sub"><span class="num">${f.allBm.length.toLocaleString('en-US')}</span> transfers</div>
          ${mB.length ? `<div class="sub">Manual <span class="num">${fm(MS.sumPay(mB))}</span> (${mB.length})</div>` : ''}
          ${bank === 'BOTH' && daily.bmAmount !== null && s.mode === 'nbe' ? `<div class="sub">BM balance <span class="num">${fm(daily.bmAmount)}</span></div>` : ''}
          ${bank === 'BOTH' && s.mode === 'bm' ? `<div class="sub">Unused BM balance <span class="num">${fm(s.gap)}</span></div>` : ''}</div>`;
      const both = bank === 'BOTH';
      html = `<div class="stack" style="gap:12px">
        ${both ? `<div class="bar" role="img" aria-label="NBE ${Math.round(nbeT / tot * 100)} percent, BM ${Math.round(bmT / tot * 100)} percent"><i class="a" style="width:${nbeT / tot * 100}%"></i><i class="b" style="width:${bmT / tot * 100}%"></i></div>` : ''}
        <div class="banks"${both ? '' : ' style="grid-template-columns:minmax(0,1fr)"'}>${bank !== 'BM' ? nbeCard : ''}${bank !== 'NBE' ? bmCard : ''}</div>
        ${s.nbeShort ? `<div class="note bad">${both ? 'The NBE balance does not cover the NBE and Banque Misr accounts' : 'The NBE balance does not cover the whole file'}: short by <span class="num">${fm(s.nbeShort)}</span>.</div>` : ''}
        ${s.bmShort ? `<div class="note bad">BM needs <span class="num">${fm(bmT)}</span> but the BM balance is <span class="num">${fm(daily.bmAmount)}</span>: short by <span class="num">${fm(s.bmShort)}</span>.</div>` : ''}
        ${!both && !s.nbeShort && !s.bmShort && ((bank === 'NBE' && daily.nbeAmount !== null) || (bank === 'BM' && daily.bmAmount !== null)) ? `<div class="note ok">The ${bank === 'NBE' ? 'NBE' : 'BM'} balance covers the whole file; <span class="num">${fm(s.gap)}</span> left.</div>` : ''}
        ${both && !s.nbeShort && !s.bmShort && daily.bmAmount !== null && daily.nbeAmount !== null ? `<div class="note ok">Both balances cover the whole file.</div>` : ''}
      </div>`;
    }
    $('#allSplit').innerHTML = html;
    const locked = r.blocks.all.length > 0 || !s.ready;
    $('#allChip').className = 'chip ' + (locked ? 'warn' : 'ok');
    $('#allChip').textContent = !bank ? 'Choose the bank' : !s.ready ? 'Waiting for balances' : r.blocks.all.length ? 'Locked' : 'Ready';
    $('#allFiles').innerHTML = ['allNbe', 'allNbeBd', 'allBm', 'allBmBd', 'toolAllNbe', 'toolAllBm'].filter(k => !defs[k].hidden).map(k => fileRow(k, defs[k])).join('');
    const msg = r.blocks.all.join(' · ');
    $('#allFoot').innerHTML = `<button class="btn primary" data-act="zip" data-batch="all" type="button" ${locked ? 'disabled' : ''}>${ico('down')}Download All Batch (.zip)</button>${msg ? `<span class="msg">${esc(msg)}</span>` : `<span class="hint">${daily.axisSent ? `Includes the IPN sheets when they apply. AxisPay was downloaded at ${esc(daily.axisSent.at)}, so it is not packed again.` : 'Includes the IPN and AxisPay sheets when they apply.'}</span>`}`;
    renderMails('all');
  }

  function renderManual() {
    const r = state.res, all = r.allMode, sel = $('#mTarget');
    const labels = all ? { nbe2: r.allBank === 'BM' ? 'BM sheet (whole file)' : 'NBE sheet', bm2: r.allBank === 'NBE' ? 'NBE sheet (whole file)' : 'BM sheet' } : { nbe2: 'NBE · Batch Two', bm2: 'BM · Batch Two', b1: 'Batch One (its bank)' };
    for (const o of sel.options) { o.hidden = !labels[o.value]; if (labels[o.value]) o.textContent = labels[o.value]; }
    if (!labels[sel.value]) sel.value = 'nbe2';
    const where = (m) => all ? (r.allBank === 'NBE' ? 'NBE' : r.allBank === 'BM' ? 'BM' : m.target === 'bm2' ? 'BM' : 'NBE') + ' · All' : { nbe2: 'NBE · Two', bm2: 'BM · Two', b1: 'Batch One', nbe1: 'Batch One' }[m.target];
    const took = (m) => !m.deductFrom ? '' : m.deductError ? `<div class="note bad">Taken out of ${esc(m.deductFrom)}: ${esc(m.deductError)}.</div>`
      : `<div class="muted">Taken out of <span class="mono">${esc(m.deductFrom)}</span> ${esc(m.deductRow.merchantName)}: it now gets <span class="num">${fm(m.deductRow.payCents)}</span> of <span class="num">${fm(m.deductRow.cents)}</span>.</div>`;
    $('#manualList').innerHTML = r.manual.length ? `<div class="mlist">${r.manual.map(m => `<div class="mrow">
        <div class="mtop"><span class="chip">${esc(where(m))}</span><span class="num">${fm(m.cents)}</span><button class="btn small ghost" data-act="removeManual" data-id="${esc(m.id)}" type="button" aria-label="Remove this manual transfer">${ico('x')}</button></div>
        <div><span class="ar">${esc(m.creditorName)}</span> <span class="muted mono">· ${esc(m.account)} · ${esc(m.swift)}</span></div>
        ${m.mid ? `<div class="muted"><span class="mono">${esc(m.mid)}</span>${m.merchantName ? ' · ' + esc(m.merchantName) : ''}${m.comment ? ` · <span class="mono">${esc(m.comment)}</span>` : ''}</div>` : ''}
        ${took(m)}</div>`).join('')}</div>` : '';
  }

  function mails(batch) {
    const r = state.res, dot = r.dateLabelDot;
    if (batch === 'b2') return [
      { id: 'nbe2', subj: `Re: NBE PF SETTLEMENT ${dot}`, body: 'Batch 02', att: [fileDefs().bd2.name] },
      { id: 'bm2', subj: `Re: BM PF SETTLEMENT ${dot}`, body: 'Batch 02', att: [fileDefs().bmbd2.name] }
    ];
    const ipnOn = r.files.ipn.length > 0;
    const axis = daily.axisAmount && !(daily.axisSent && daily.axisSent.alone) ? daily.axisAmount : 0; // sent on its own → its own email already said it
    const fee = axis ? Math.round(axis * settings.axis.feeRate / 100) : 0;
    const defs = fileDefs(), bank = r.b1Bank, hasB1 = !!bank && r.files.b1.length > 0;
    const core = 'Kindly find the attachment; the batches have been submitted from our side for CorePay.';
    const out = [];
    const allN = batch === 'all' && !defs.allNbe.hidden && r.files.allNbe.length > 0, allB = batch === 'all' && !defs.allBm.hidden && r.files.allBm.length > 0;
    if (batch === 'all' ? allN : hasB1 && bank === 'NBE') out.push({ id: 'nbe1', subj: `NBE PF SETTLEMENT ${dot}`, body: `Dear Team,\n\n${core}`, att: [batch === 'all' ? defs.allNbeBd.name : defs.bd1.name] });
    const bmB1 = batch === 'all' ? allB : hasB1 && bank === 'BM';
    if (bmB1 || ipnOn || axis) {
      const parts = [];
      if (bmB1) parts.push(core);
      else if (ipnOn) parts.push('Kindly find the attachment; the batches have been submitted from our side.');
      if (ipnOn) parts.push(r.ipn.emailLines.join('\n'));
      if (axis) parts.push(`${parts.length ? 'Additionally, we' : 'We'} have submitted a transfer to AxisPay for an amount of ${MS.amountWords(axis)}; our fee is ${fmShort(fee)}.`);
      const att = []; if (ipnOn) att.push(defs.ipnbd.name); if (bmB1) att.push(batch === 'all' ? defs.allBmBd.name : defs.bd1.name);
      out.push({ id: 'bm1', subj: `BM PF SETTLEMENT ${dot}`, body: `Dear Team,\n\n${parts.join('\n\n')}`, att });
    }
    return out;
  }
  function renderMails(batch) {
    $({ b1: '#b1Mails', b2: '#b2Mails', all: '#allMails' }[batch]).innerHTML = mails(batch).map(m => `<div class="mail"><div class="mail-h"><span class="subj">${esc(m.subj)}</span><button class="btn small" data-act="copyMail" data-mail="${batch}:${m.id}" type="button">${ico('copy')}Copy</button></div><pre>${esc(m.body)}${m.att.length ? `\n\n<span class="muted">Attach: ${m.att.map(esc).join(', ')}</span>` : ''}</pre></div>`).join('');
  }

  /* ================================================================== */
  /*  AxisPay on its own: no TRANSFER file needed                        */
  /* ================================================================== */
  // shares the day's saved choices with the batch screen, so the same day's Batch One knows AxisPay already went
  const solo = { date: MS.todayIso() };
  const soloDay = () => { const saved = read(DAYKEY, null); return saved && saved.date === solo.date && saved.daily ? Object.assign(freshDaily(), saved.daily) : freshDaily(); };
  const soloSave = (d) => write(DAYKEY, { date: solo.date, daily: d });
  const soloFee = (c) => c ? Math.round(c * settings.axis.feeRate / 100) : 0;
  const soloMail = (c) => ({ subj: `BM PF SETTLEMENT ${MS.dateLabel(solo.date, true)}`, body: `Dear Team,\n\nWe have submitted a transfer to AxisPay for an amount of ${MS.amountWords(c)}; our fee is ${fmShort(soloFee(c))}.` });
  function renderAxisSolo(keepInput) {
    const d = soloDay(), c = d.axisAmount, sent = d.axisSent;
    $('#axSoloDate').value = solo.date;
    if (!keepInput) $('#axSoloAmt').value = c ? fm(c) : '';
    $('#axSoloFee').textContent = c ? fm(soloFee(c)) : '—';
    const cal = { days: settings.ipn.days, holidays: settings.holidays, weekend: settings.weekend };
    const notes = [];
    if (!MS.isWorkingDay(solo.date, cal)) notes.push(`<p class="note bad">${MS.WEEKDAYS[MS.weekday(solo.date)]} ${esc(MS.dateLabel(solo.date))} is ${settings.holidays.includes(solo.date) ? 'a bank holiday' : 'a weekend day'}. AxisPay is not sent on holidays.</p>`);
    if (sent && sent.cents !== c) notes.push(`<p class="note bad">You downloaded the AxisPay sheet for <span class="num">${fm(sent.cents || 0)}</span> at ${esc(sent.at)}; the amount is now <span class="num">${fm(c || 0)}</span>. Upload only one AxisPay sheet.</p>`);
    else if (sent) notes.push(`<p class="note ok">AxisPay sheet for this date downloaded at ${esc(sent.at)}${sent.alone ? '' : ' with Batch One'}. The Batch One zip of this date will not pack it again.</p>`);
    $('#axSoloNote').innerHTML = notes.join('');
    const name = MS.fileNames(MS.dateLabel(solo.date), settings.ipn.label, null).axis;
    $('#axSoloFiles').innerHTML = `<div class="file${c ? '' : ' off'}">${glyph('bm')}<div style="min-width:0"><div class="nm">AxisPay transfer sheet</div><div class="meta"><span class="num">${fm(c || 0)}</span><span>${esc(settings.axis.name)}</span>${sent ? `<span class="chip ok" style="height:20px">downloaded ${esc(sent.at)}</span>` : ''}</div><div class="meta"><span class="mono" style="font-size:11.5px">${esc(name)}</span></div></div>
      <div class="acts"><button class="btn small primary" data-act="axSoloDownload" type="button" ${c ? '' : 'disabled'}>${ico('down')}xlsx</button></div></div>`;
    const m = soloMail(c);
    $('#axSoloMail').innerHTML = c ? `<span class="lbl">Email to Finance</span><div class="mail"><div class="mail-h"><span class="subj">${esc(m.subj)}</span><button class="btn small" data-act="axSoloCopy" type="button">${ico('copy')}Copy</button></div><pre>${esc(m.body)}</pre></div>` : '';
    $('#axSoloMail').hidden = !c;
  }
  async function downloadAxisSolo() {
    const d = soloDay();
    if (!d.axisAmount) { toast('Type the AxisPay amount first', true); return; }
    const name = MS.fileNames(MS.dateLabel(solo.date), settings.ipn.label, null).axis;
    const before = d.axisSent;
    const ok = await saveBytes(name, await MS.writeXlsx(MS.sheetAxis(settings.axis, d.axisAmount)));
    if (!ok) return;
    markAxisSent(d, true); soloSave(d); renderAxisSolo();
    if (before) toast(`AxisPay sheet was already downloaded at ${before.at}. Upload only one of them.`, true);
  }

  /* ================================================================== */
  /*  IPN: add a MID like Haram El Hamam                                 */
  /* ================================================================== */
  function addIpn() {
    const inp = $('#ipnAddMid');
    const mid = inp.value.trim().toUpperCase();
    if (!/^MID-\d+-\d+$/.test(mid)) { toast('A MID looks like MID-12345-678', true); return; }
    const inGroup = settings.ipn.mids.some(m => m.toUpperCase() === mid), kept = (settings.ipn.extra || []).some(k => k.mid === mid);
    if ($('#ipnAddKeep').checked) {
      if (inGroup || kept) { toast(`${mid} already goes by IPN on IPN days`); return; }
      settings.ipn.extra = (settings.ipn.extra || []).concat([{ mid, name: nameFor(mid) }]); saveSettings();
      const ip = state.res.ipn;
      toast(ip.active ? `${mid} goes by IPN today and on the next IPN days` : `${mid} will go by IPN on the next IPN day. Untick "Keep" to send it by IPN today.`);
    } else {
      if ((daily.ipnAdditions || []).includes(mid) || ((inGroup || kept) && state.res.ipn.active)) { toast(`${mid} already goes by IPN today`); return; }
      daily.ipnAdditions = (daily.ipnAdditions || []).concat([mid]); saveDaily(); toast(`${mid} goes by IPN today`);
    }
    inp.value = ''; $('#ipnAddInfo').textContent = '';
    refresh();
  }

  /* ================================================================== */
  /*  Dialogs                                                            */
  /* ================================================================== */
  function openLayer(html, drawer) {
    const layer = $('#layer');
    layer.innerHTML = `<div class="scrim${drawer ? ' drawer-scrim' : ''}" data-act="closeScrim">${html}</div>`;
    const first = layer.querySelector('input, button, select, textarea');
    if (first) first.focus({ preventScroll: true });
  }
  const closeLayer = () => { $('#layer').innerHTML = ''; };
  const dialog = (title, aside, body, what) => `<div class="dialog" role="dialog" aria-modal="true" aria-label="${esc(title)}"${what ? ` data-what="${esc(what)}"` : ''}><div class="dialog-h"><h2>${title}</h2><div class="aside">${aside || ''}<button class="btn small ghost" data-act="close" type="button" aria-label="Close">${ico('x')}</button></div></div><div class="dialog-b">${body}</div></div>`;

  function previewCols(kind) {
    if (kind === 'bd') return [['Merchant ID', r => r.mid, 'mono'], ['Merchant Name', r => r.merchantName, 'ar'], ['Amount', r => fm(r.cents), 'r num']];
    if (kind === 'tool') return [['Merchant ID', r => r.mid, 'mono'], ['Merchant Name', r => r.merchantName, 'ar'], ['Account ID', r => r.accountId || '', 'mono'], ['Bank', r => r.bankName || (r.isWallet ? 'wallet' : ''), ''], ['Amount', r => fm(r.cents), 'r num']];
    return [['Beneficiary', r => r.creditorName, 'ar'], ['Account number', r => r.account, 'mono'], ['SWIFT', r => r.swift, 'mono'], ['Amount', r => fm(r.cents), 'r num'], ['Comments', r => r.comment || '', 'mono']];
  }
  function openPreview(key) {
    const def = fileDefs()[key];
    const cols = previewCols(def.kind);
    openLayer(dialog(esc(def.title), `<input class="input" id="pvSearch" placeholder="Search" style="width:200px;height:32px">`, `
      <div class="hint"><span class="mono">${esc(def.name)}</span> · ${plural(def.rows.length, 'row')} · <span class="num">${fm(MS.sum(def.rows))}</span> EGP</div>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th class="r">#</th>${cols.map(c => `<th class="${c[2].includes('r') ? 'r' : ''}">${c[0]}</th>`).join('')}</tr></thead><tbody id="pvBody"></tbody></table></div>`));
    const body = $('#pvBody');
    const draw = (q) => {
      q = (q || '').trim().toLowerCase();
      const rows = def.rows.map((r, i) => [r, i]).filter(([r]) => !q || cols.some(c => String(c[1](r)).toLowerCase().includes(q)));
      body.innerHTML = rows.map(([r, i]) => `<tr><td class="r num muted">${i + 1}</td>${cols.map(c => `<td class="${c[2]}">${esc(c[1](r))}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${cols.length + 1}" class="muted">No match</td></tr>`;
    };
    draw('');
    $('#pvSearch').addEventListener('input', (e) => draw(e.target.value));
  }

  const manualBank = (t) => ({ nbe2: 'NBE', bm2: 'BM', b1: state.res.b1Bank || 'Batch One', nbe1: state.res.b1Bank || 'Batch One' }[t] || '');
  const goesTo = (x) => x.pay
    ? `${BNAME[x.batch]} · ${esc(x.isIpn ? 'IPN' : x.bank || (x.batch === 2 ? 'not split yet' : 'choose bank'))}`
    : `<span class="why">held · ${esc(x.holdReason || 'by you')}</span>`;
  const GROUP_HEAD = '<thead><tr><th>Pay</th><th>Account ID</th><th>Bank</th><th>Account number</th><th class="r">Amount</th><th>Goes to</th></tr></thead>';
  const groupRow = (x) => x.manual
    ? `<tr><td class="muted">—</td><td class="mono">manual row</td><td><span class="muted mono">${esc(x.swift)}</span></td><td class="mono">${esc(x.account)}</td><td class="r num">${fm(x.cents)}</td><td>manual · ${esc(manualBank(x.target))}</td></tr>`
    : `<tr class="${x.pay ? '' : 'held'}"><td><input type="checkbox" data-pay="${esc(rowKey(x))}" ${x.pay ? 'checked' : ''} ${x.amountOk ? '' : 'disabled'} aria-label="Pay this row"></td><td class="mono">${esc(x.accountId)}</td><td>${esc(x.bankName || (x.isWallet ? 'wallet' : ''))} <span class="muted mono">${esc(x.swift)}</span></td><td class="mono">${esc(x.account)}</td><td class="r num">${fm(x.cents)}</td><td>${goesTo(x)}</td></tr>`;
  const groupBox = (cls, head, aside, rows) => `<div class="group ${cls}"><div class="group-h">${head}<div class="aside">${aside}</div></div><div style="overflow-x:auto"><table class="tbl">${GROUP_HEAD}<tbody>${rows.map(groupRow).join('')}</tbody></table></div></div>`;

  function openReview(what) {
    const r = state.res;
    if (what === 'repeats') {
      const groups = r.repeats.map(g => {
        const paidSum = MS.sum(g.rows.filter(x => x.manual || x.pay));
        let cls = '', status = '', btn = '';
        if (g.pending) {
          cls = 'bad';
          status = `<span class="chip bad">${g.kind === 'manual' ? 'Also paid by a manual row' : 'Paid twice'} · needs approval</span>`;
          btn = `<button class="btn small primary" data-act="approve" data-key="${esc(g.key)}" type="button">Approve paying twice</button>`;
        } else if (g.approved) {
          cls = 'warn';
          status = '<span class="chip warn">Paid twice · approved by you</span>';
          btn = `<button class="btn small ghost" data-act="unapprove" data-key="${esc(g.key)}" type="button">Undo</button>`;
        } else status = g.paid ? '<span class="chip ok">Paid once · copy held</span>' : '<span class="chip">Not paid · all rows held</span>';
        const head = g.kind === 'manual'
          ? `<span class="gm mono">${esc(g.label)}</span><span class="muted">manual row + ${esc(g.acc || 'another manual row')} · <span class="ar">${esc(g.name)}</span></span><span class="num muted">${fm(paidSum)}</span>`
          : `<span class="gm mono">${esc(g.label)}</span><span class="muted"><span class="mono">${esc(g.mid)}</span> · <span class="ar">${esc(g.name)}</span></span><span class="num muted">${fm(paidSum)}</span>`;
        return groupBox(cls, head, status + btn, g.rows);
      }).join('');
      openLayer(dialog('Repeated Account IDs', '', `
        <p class="hint">An Account ID (ACC-…) is one bank account of one merchant, so it is paid once a day. When the file has it more than once, one row is paid and the copy is held out of every sheet. To pay both, tick the copy and then approve. If those rows change later, the approval has to be given again.</p>
        <div class="group-list">${groups || '<p class="muted">No repeated Account IDs.</p>'}</div>`, 'repeats'));
      return;
    }
    if (what === 'multi') {
      const groups = r.multiAccount.map(g => groupBox('', `<span class="gm mono">${esc(g.mid)}</span><span class="muted ar">${esc(g.name)}</span><span class="chip">${plural(g.accounts, 'Account ID')}</span><span class="num muted">${fm(MS.sum(g.rows.filter(x => x.pay)))}</span>`, '', g.rows)).join('');
      openLayer(dialog('More than one Account ID', '', `
        <p class="hint">These merchants have more than one bank account in today's file. Each Account ID is paid once, so nothing here is paid twice. Untick a row only if you want to hold it.</p>
        <div class="group-list">${groups || '<p class="muted">Every merchant has one Account ID today.</p>'}</div>`, 'multi'));
      return;
    }
    if (what === 'held') {
      const rows = r.held;
      openLayer(dialog('Held rows', '', `<p class="hint">These rows are in the TRANSFER file but not in any sheet. Tick a row to pay it anyway. A repeated Account ID that you tick still needs your approval in Repeated Account IDs.</p>
        <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Pay</th><th>MID</th><th>Merchant</th><th>Account ID</th><th class="r">Amount</th><th>Why</th></tr></thead><tbody>
        ${rows.map(x => `<tr><td>${x.amountOk ? `<input type="checkbox" data-pay="${esc(rowKey(x))}" aria-label="Pay this row">` : ''}</td><td class="mono">${esc(x.mid)}</td><td class="ar">${esc(x.merchantName)}</td><td class="mono">${esc(x.accountId)}</td><td class="r num">${x.amountOk ? fm(x.cents) : esc(String(x.amountRaw ?? ''))}</td><td>${esc(x.holdReason || 'held by you')}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">Nothing held.</td></tr>'}
        </tbody></table></div>`, 'held'));
      return;
    }
    if (what === 'swift') {
      const miss = r.flags.swiftMissing, filled = r.flags.swiftFilled.filter(x => x.swiftHow !== 'wallet');
      const opts = swiftOptions();
      openLayer(dialog('SWIFT codes', '', `
        ${miss.length ? `<p class="hint">Pick the bank for each row. The choice is saved for that bank name, so the next file fills it by itself.</p>
        <div class="tbl-wrap" style="max-height:none"><table class="tbl"><thead><tr><th>Merchant</th><th>Bank name in file</th><th>Account number</th><th>SWIFT</th><th></th></tr></thead><tbody>
        ${miss.map(x => `<tr><td class="ar">${esc(x.merchantName)}<div class="muted mono">${esc(x.mid)}</div></td><td>${esc(x.bankName || '(empty)')}</td><td class="mono">${esc(x.account)}</td><td><select class="input" data-swiftpick="${esc(rowKey(x))}" data-bank="${esc(x.bankName)}" style="min-width:220px"><option value="">Choose…</option>${opts.map(o => `<option value="${esc(o.swift)}" ${o.swift === x.swiftSuggestion ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select></td><td><button class="btn small primary" data-act="applySwift" data-key="${esc(rowKey(x))}" data-bank="${esc(x.bankName)}" type="button">Use</button></td></tr>`).join('')}
        </tbody></table></div>` : ''}
        ${filled.length ? `<p class="hint">Filled automatically:</p><div class="tbl-wrap"><table class="tbl"><thead><tr><th>Merchant</th><th>Bank name in file</th><th>SWIFT used</th><th>From</th></tr></thead><tbody>${filled.map(x => `<tr><td class="ar">${esc(x.merchantName)}</td><td>${esc(x.bankName)}</td><td class="mono">${esc(x.swift)}</td><td>${esc(x.swiftHow)}</td></tr>`).join('')}</tbody></table></div>` : ''}`));
      return;
    }
    if (what === 'acct') {
      const list = [...new Set(r.flags.hiddenChars.concat(r.flags.acctFormat))];
      openLayer(dialog('Account numbers', '', `<p class="hint">Hidden characters (invisible marks pasted with the number) are ${settings.stripHidden ? '<b>removed</b>' : '<b>kept</b>'}; change that in Settings. Spaces and dashes are kept exactly as in the file.</p>
        <div class="tbl-wrap"><table class="tbl"><thead><tr><th>MID</th><th>Merchant</th><th>Bank</th><th>In the file</th><th>In the sheet</th><th>Issue</th></tr></thead><tbody>
        ${list.map(x => `<tr><td class="mono">${esc(x.mid)}</td><td class="ar">${esc(x.merchantName)}</td><td>${esc(x.bankName)}</td><td class="mono">${esc(x.accountNumberRaw.replace(/[​-‏‪-‮⁠-⁤⁦-⁩﻿­]/g, '⟨?⟩'))}</td><td class="mono">${esc(x.account)}</td><td>${x.acctHidden ? 'hidden character' : 'spaces or dashes'}</td></tr>`).join('')}
        </tbody></table></div>`));
      return;
    }
    if (what === 'names') {
      openLayer(dialog('Cleaned beneficiary names', '', `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>MID</th><th>In the file</th><th>In the sheet</th></tr></thead><tbody>
        ${r.flags.namesCleaned.map(x => `<tr><td class="mono">${esc(x.mid)}</td><td class="ar">${esc(x.holderRaw)}</td><td class="ar">${esc(x.creditorName)}</td></tr>`).join('')}</tbody></table></div>`));
    }
  }

  function swiftOptions() {
    const seen = new Map();
    for (const [name, code] of Object.entries(SEED.map)) if (!seen.has(code)) seen.set(code, name);
    for (const [name, code] of Object.entries(settings.customSwift || {})) if (!seen.has(code)) seen.set(code, name);
    return [...seen.entries()].map(([swift, name]) => ({ swift, label: `${name.replace(/\b\w/g, c => c.toUpperCase())} — ${swift}` })).sort((a, b) => a.label.localeCompare(b.label));
  }

  /* ================================================================== */
  /*  Settings drawer                                                    */
  /* ================================================================== */
  function openSettings(openSec) {
    const s = settings;
    const isOpen = (k) => openSec === k ? 'open' : '';
    const hDays = [...s.holidays].sort();
    const hist = read(HISTKEY, { days: {} });
    const histDays = Object.keys(hist.days || {}).length;
    const cardPx = MS.cardPrefixList(s.cardPrefixes);
    openLayer(`<aside class="drawer" role="dialog" aria-modal="true" aria-label="Settings">
      <div class="dialog-h"><h2>Settings</h2><div class="aside"><button class="btn small ghost" data-act="close" type="button" aria-label="Close">${ico('x')}</button></div></div>
      <details class="sec" ${!openSec || openSec === 'prio' ? 'open' : ''}><summary>Priority list<span class="aside">${s.priority.length} MIDs · paid first every morning</span></summary><div class="sec-b">
        <div class="row"><div class="field"><label for="pAdd">Add MID</label><input class="input mono" id="pAdd" placeholder="MID-12345-678" spellcheck="false"></div><div class="field"><label for="pAddName">Name (optional)</label><input class="input" id="pAddName"></div><button class="btn" data-act="prioAdd" type="button">Add</button></div>
        <input class="input" id="pSearch" placeholder="Search the list">
        <div class="plist" id="pList"></div>
        <div class="row"><label class="btn small" for="pImport">Import list (.xlsx)</label><input type="file" id="pImport" accept=".xlsx" hidden><button class="btn small" data-act="prioExport" type="button">Export list (.xlsx)</button><button class="btn small ghost" data-act="prioReset" type="button">Restore the original list</button></div>
        <p class="hint">Import replaces the list with the MIDs in the first column called <b>mid</b> (or Merchant ID). Wallets and Meeza cards always go in Batch One, so they don't need to be listed.</p>
      </div></details>
      <details class="sec" ${isOpen('cards')}><summary>Meeza cards<span class="aside">${cardPx.length ? 'accounts starting with ' + esc(cardPx.join(', ')) : 'off'}</span></summary><div class="sec-b">
        <div class="row"><div class="field"><label for="cardPrefixes">Account numbers that go in Batch One when they start with</label><input class="input mono" id="cardPrefixes" value="${esc(cardPx.join(', '))}" placeholder="507" spellcheck="false" inputmode="numeric"></div><button class="btn small primary" data-act="saveCards" type="button">Save</button></div>
        <p class="hint">Batch One every morning = the priority list + these card accounts + every wallet. Separate several prefixes with commas; leave it empty to turn the rule off.</p>
      </div></details>
      <details class="sec" ${isOpen('ipn')}><summary>IPN merchants<span class="aside">${s.ipn.mids.length} MIDs</span></summary><div class="sec-b">
        <div class="field"><label for="ipnMids">${esc(s.ipn.label)} MIDs sent by IPN on IPN days (one per line)</label><textarea class="input" id="ipnMids" spellcheck="false">${esc(s.ipn.mids.join('\n'))}</textarea></div>
        <div><span class="lbl">Other MIDs kept for IPN days</span><div class="tags">${(s.ipn.extra || []).map(k => `<span class="tag"><span class="mono">${esc(k.mid)}</span>${k.name ? `<span class="muted">${esc(k.name)}</span>` : ''}<button type="button" data-act="ipnRemoveKept" data-mid="${esc(k.mid)}" aria-label="Remove ${esc(k.mid)} from IPN">${ico('x')}</button></span>`).join('') || '<span class="hint">None yet. Add one from the IPN &amp; AxisPay card; it is named in the email by its merchant name.</span>'}</div></div>
        <div><span class="lbl">IPN days</span><div class="daychips">${[0, 1, 2, 3, 4].map(d => `<label><input type="checkbox" data-ipnday="${d}" ${s.ipn.days.includes(d) ? 'checked' : ''}>${MS.WEEKDAYS[d]}</label>`).join('')}</div></div>
        <div class="grid2"><div class="field"><label for="ipnLabel">File name label</label><input class="input" id="ipnLabel" value="${esc(s.ipn.label)}"></div><div class="field"><label for="ipnEmail">Name in the email</label><input class="input" id="ipnEmail" value="${esc(s.ipn.emailName)}"></div></div>
        <p class="hint">When an IPN day is a holiday, Sunday moves to the next working day and Thursday moves back to the working day before it.</p>
        <div class="row"><button class="btn small primary" data-act="saveIpn" type="button">Save IPN settings</button></div>
      </div></details>
      <details class="sec" ${isOpen('hol')}><summary>Holidays<span class="aside">${hDays.length} dates</span></summary><div class="sec-b">
        <div class="row"><div class="field"><label for="holDate">Bank holiday</label><input class="input" type="date" id="holDate"></div><button class="btn" data-act="holAdd" type="button">Add</button></div>
        <div class="tags">${hDays.map(d => `<span class="tag">${esc(MS.dateLabel(d))} · ${MS.WEEKDAYS[MS.weekday(d)].slice(0, 3)}<button type="button" data-act="holRemove" data-date="${d}" aria-label="Remove">${ico('x')}</button></span>`).join('') || '<span class="hint">No holidays added. Friday and Saturday are always off.</span>'}</div>
      </div></details>
      <details class="sec" ${isOpen('axis')}><summary>AxisPay<span class="aside">fee ${s.axis.feeRate}%</span></summary><div class="sec-b">
        <div class="grid2"><div class="field"><label for="axName">Beneficiary name</label><input class="input" id="axName" value="${esc(s.axis.name)}"></div><div class="field"><label for="axAcc">Account number</label><input class="input mono" id="axAcc" value="${esc(s.axis.account)}"></div>
        <div class="field"><label for="axSwift">SWIFT</label><input class="input mono" id="axSwift" value="${esc(s.axis.swift)}"></div><div class="field"><label for="axFee">Kashier fee (%)</label><input class="input num mono" id="axFee" value="${esc(s.axis.feeRate)}" inputmode="decimal"></div></div>
        <div class="row"><button class="btn small primary" data-act="saveAxis" type="button">Save AxisPay details</button></div>
      </div></details>
      <details class="sec" ${isOpen('rules')}><summary>Sheet rules<span class="aside">names, accounts, NBE banks</span></summary><div class="sec-b">
        <div class="field"><label for="ruleSym">Symbols removed from beneficiary names</label><input class="input mono" id="ruleSym" value="${esc(s.nameSymbols)}"></div>
        <div class="field"><label for="ruleForced">Bank SWIFT codes that always go through NBE (comma separated)</label><input class="input mono" id="ruleForced" value="${esc(s.forcedSwifts.join(', '))}"></div>
        <label class="switch"><input type="checkbox" id="ruleHidden" ${s.stripHidden ? 'checked' : ''}><span></span>Remove hidden characters from account numbers</label>
        <div class="row"><button class="btn small primary" data-act="saveRules" type="button">Save rules</button></div>
      </div></details>
      <details class="sec" ${isOpen('mem')}><summary>Memory<span class="aside">${plural(Object.keys(s.customSwift || {}).length, 'SWIFT choice')} · ${plural(histDays, 'day')} of downloads</span></summary><div class="sec-b">
        ${Object.keys(s.customSwift || {}).length ? `<div class="tags">${Object.entries(s.customSwift).map(([b, c]) => `<span class="tag">${esc(b)} → <span class="mono">${esc(c)}</span><button type="button" data-act="swiftForget" data-bank="${esc(b)}" aria-label="Remove">${ico('x')}</button></span>`).join('')}</div>` : '<p class="hint">No saved SWIFT choices.</p>'}
        <p class="hint">Downloaded bank sheets are remembered for 10 days (MID, Account ID, amount and a short record reference; no account numbers), so no row and no Account ID goes into two sheets on the same day. Approvals to pay an Account ID twice count for that day only.</p>
        <div class="row"><button class="btn small" data-act="clearHistory" type="button">Clear download memory</button></div>
        <div class="row"><button class="btn small" data-act="exportSettings" type="button">Back up settings (.json)</button><label class="btn small" for="setImport">Restore from backup</label><input type="file" id="setImport" accept=".json" hidden></div>
      </div></details>
    </aside>`, true);
    drawPriority('');
    $('#pSearch').addEventListener('input', (e) => drawPriority(e.target.value));
  }
  function drawPriority(q) {
    q = (q || '').trim().toLowerCase();
    const inFile = new Set(state.res ? state.res.records.map(r => r.mid.toUpperCase()) : []);
    const rows = settings.priority.filter(p => !q || p.mid.toLowerCase().includes(q) || (p.name || '').toLowerCase().includes(q));
    $('#pList').innerHTML = rows.map(p => `<div class="plist-row"><span class="mono">${esc(p.mid)}</span><span class="nm">${esc(p.name)}${inFile.has(p.mid.toUpperCase()) ? ' <span class="chip ok" style="height:20px">today</span>' : ''}</span><button type="button" data-act="prioRemove" data-mid="${esc(p.mid)}" aria-label="Remove ${esc(p.mid)}">${ico('x')}</button></div>`).join('') || '<div class="plist-row"><span class="muted">No match</span></div>';
  }

  /* ================================================================== */
  /*  Input helpers                                                      */
  /* ================================================================== */
  function parseAmountInput(v) {
    let s = String(v || '').trim().toLowerCase().replace(/[,\s]/g, '').replace(/egp|le|l\.e\.?/g, '');
    if (!s) return null;
    let mult = 1;
    if (/m$/.test(s)) { mult = 1000000; s = s.slice(0, -1); } else if (/k$/.test(s)) { mult = 1000; s = s.slice(0, -1); }
    if (!/^\d+(\.\d+)?$/.test(s)) return undefined;
    return Math.round(parseFloat(s) * mult * 100);
  }
  function bindAmount(id, field, label) {
    const el = $('#' + id);
    el.addEventListener('input', () => {
      const v = parseAmountInput(el.value);
      el.setAttribute('aria-invalid', v === undefined ? 'true' : 'false');
      el.style.borderColor = v === undefined ? 'var(--bad)' : '';
      if (v === undefined) return;
      daily[field] = v; saveDaily(); scheduleRefresh();
    });
    el.addEventListener('blur', () => { const v = parseAmountInput(el.value); if (v) el.value = fm(v); });
    enterSets(el, (v) => { daily[field] = v; saveDaily(); clearTimeout(refreshTimer); refresh(); }, label);
  }
  // Enter in an amount box: the amount is taken right away, shown formatted, and the box is left
  function enterSets(el, apply, label) {
    el.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Enter' || ev.isComposing) return;
      ev.preventDefault();
      const v = parseAmountInput(el.value);
      if (v === undefined) { toast('Type an amount like 15,000,000 or 15m', true); return; }
      el.style.borderColor = ''; el.setAttribute('aria-invalid', 'false');
      apply(v);
      el.value = v ? fm(v) : '';
      el.blur();
      if (label) toast(v ? `${label}: ${fm(v)}` : `${label} cleared`);
    });
  }
  let refreshTimer = 0;
  function scheduleRefresh() { clearTimeout(refreshTimer); refreshTimer = setTimeout(() => { recompute(); renderAll(); }, 120); }
  function refresh() { recompute(); renderAll(); }
  function syncInputs() {
    const set = (id, c) => { $('#' + id).value = c ? fm(c) : ''; };
    set('nbeAmt', daily.nbeAmount); set('bmAmt', daily.bmAmount); set('axisAmt', daily.axisAmount); set('allNbeAmt', daily.nbeAmount); set('allBmAmt', daily.bmAmount);
  }

  let toastTimer = 0;
  function toast(msg, bad) {
    const t = $('#toast');
    t.textContent = msg; t.className = 'toast' + (bad ? ' bad' : ''); t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 3200);
  }
  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); toast('Copied'); }
    catch (e) {
      const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
      let ok = false; try { ok = document.execCommand('copy'); } catch (_) { ok = false; }
      ta.remove(); toast(ok ? 'Copied' : 'Select the text and copy it', !ok);
    }
  }

  /* ================================================================== */
  /*  Loading files                                                      */
  /* ================================================================== */
  async function loadTransfer(file) {
    const errBox = $('#loadError');
    errBox.hidden = true;
    try {
      const buf = await file.arrayBuffer();
      const sheets = await MS.readXlsx(buf);
      const parsed = MS.parseTransfer(sheets);
      assignKeys(parsed.records);
      state.parsed = parsed; state.fileName = file.name; state.fileSize = file.size;
      const saved = read(DAYKEY, null);
      if (saved && saved.date && saved.date === parsed.date && saved.daily) { daily = Object.assign(freshDaily(), saved.daily); state.restored = true; }
      else { daily = freshDaily(); state.restored = false; }
      syncInputs();
      refresh();
      toast(`Loaded ${parsed.records.length.toLocaleString('en-US')} transfers`);
    } catch (e) {
      if (!state.parsed) { errBox.hidden = false; errBox.className = 'err'; errBox.textContent = e.message || String(e); }
      else toast(e.message || String(e), true);
    }
  }

  /* ================================================================== */
  /*  Events                                                             */
  /* ================================================================== */
  document.addEventListener('click', async (ev) => {
    const el = ev.target.closest('[data-act]');
    if (!el) return;
    const act = el.dataset.act;
    if (act === 'closeScrim') { if (ev.target === el) closeLayer(); return; }
    switch (act) {
      case 'close': closeLayer(); break;
      case 'settings': openSettings(); break;
      case 'replace': $('#fileInput').click(); break;
      case 'tab': state.tab = el.dataset.tab; renderTabs(); break;
      case 'preview': openPreview(el.dataset.file); break;
      case 'download': el.disabled = true; try { await downloadFile(el.dataset.file); } finally { refresh(); } break;
      case 'zip': el.disabled = true; try { await downloadZip(el.dataset.batch); } finally { refresh(); } break;
      case 'review': openReview(el.dataset.what); break;
      case 'approve': {
        // the approval names the exact rows on screen; if they change, it has to be given again
        const g = state.res.repeats.find(x => x.key === el.dataset.key);
        if (g && g.pending) { daily.approved[g.key] = g.sig; saveDaily(); }
        refresh(); reopen('repeats'); break;
      }
      case 'unapprove': delete daily.approved[el.dataset.key]; saveDaily(); refresh(); reopen('repeats'); break;
      case 'ipnReset': daily.ipnOverride = null; saveDaily(); refresh(); break;
      case 'pickMode': {
        const mode = el.dataset.mode === 'all' ? 'all' : 'split';
        if ((daily.mode || 'split') !== mode) { daily.mode = mode; saveDaily(); state.tab = mode === 'all' ? 'all' : 'b1'; syncInputs(); refresh(); toast(mode === 'all' ? 'Today is paid all at once' : 'Today is paid in two batches'); }
        break;
      }
      case 'pickAllBank': daily.allBank = ['NBE', 'BM', 'BOTH'].includes(el.dataset.bank) ? el.dataset.bank : null; saveDaily(); refresh(); break;
      case 'pickBank': daily.b1Bank = el.dataset.bank === 'BM' ? 'BM' : 'NBE'; saveDaily(); refresh(); break;
      case 'markHoliday': if (!settings.holidays.includes(el.dataset.date)) settings.holidays.push(el.dataset.date); saveSettings(); refresh(); toast(`${MS.dateLabel(el.dataset.date)} marked as a holiday`); break;
      case 'addPriority': addPriority(); break;
      case 'ipnAdd': addIpn(); break;
      case 'ipnRemoveToday': daily.ipnAdditions = (daily.ipnAdditions || []).filter(m => m !== el.dataset.mid); saveDaily(); refresh(); break;
      case 'ipnRemoveKept':
        settings.ipn.extra = (settings.ipn.extra || []).filter(k => k.mid !== el.dataset.mid); saveSettings(); refresh();
        toast(`${el.dataset.mid} removed from IPN`); if ($('#layer .drawer')) openSettings('ipn'); break;
      case 'axSoloDownload': el.disabled = true; try { await downloadAxisSolo(); } finally { renderAxisSolo(true); } break;
      case 'axSoloCopy': { const d = soloDay(); if (d.axisAmount) { const m = soloMail(d.axisAmount); copyText(`${m.subj}\n\n${m.body}`); } break; }
      case 'removeAddition': daily.additions = daily.additions.filter(m => m !== el.dataset.mid); saveDaily(); refresh(); break;
      case 'addManual': addManual(); break;
      case 'removeManual': daily.manual = daily.manual.filter(m => m.id !== el.dataset.id); saveDaily(); refresh(); break;
      case 'copyMail': { const [b, id] = el.dataset.mail.split(':'); const m = mails(b).find(x => x.id === id); if (m) copyText(`${m.subj}\n\n${m.body}`); break; }
      case 'applySwift': {
        const sel = $(`select[data-swiftpick="${CSS.escape(el.dataset.key)}"]`);
        if (!sel || !sel.value) { toast('Choose a bank first', true); break; }
        daily.swiftByKey[el.dataset.key] = sel.value;
        if (el.dataset.bank) { settings.customSwift[MS.normBank(el.dataset.bank)] = sel.value; saveSettings(); }
        saveDaily(); refresh(); openReview('swift'); break;
      }
      // settings
      case 'prioAdd': {
        const mid = $('#pAdd').value.trim().toUpperCase();
        if (!/^MID-\d+-\d+$/.test(mid)) { toast('A MID looks like MID-12345-678', true); break; }
        if (!settings.priority.some(p => p.mid === mid)) settings.priority.unshift({ mid, name: $('#pAddName').value.trim() || nameFor(mid) });
        saveSettings(); refresh(); $('#pAdd').value = ''; $('#pAddName').value = ''; drawPriority(''); toast(`${mid} added to the priority list`); break;
      }
      case 'prioRemove': settings.priority = settings.priority.filter(p => p.mid !== el.dataset.mid); saveSettings(); refresh(); drawPriority($('#pSearch') ? $('#pSearch').value : ''); break;
      case 'prioExport': { const bytes = await MS.writeXlsx(MS.sheetPriority(settings.priority)); saveBytes('priority List MIDs.xlsx', bytes); break; }
      case 'prioReset': settings.priority = DEFAULTS().priority; saveSettings(); refresh(); drawPriority(''); toast('Original list restored'); break;
      case 'saveIpn': {
        const mids = $('#ipnMids').value.split(/[\s,;]+/).map(x => x.trim().toUpperCase()).filter(x => /^MID-\d+-\d+$/.test(x));
        const days = $$('[data-ipnday]').filter(x => x.checked).map(x => Number(x.dataset.ipnday));
        settings.ipn = Object.assign(settings.ipn, { mids, days, label: $('#ipnLabel').value.trim() || 'IPN', emailName: $('#ipnEmail').value.trim() || $('#ipnLabel').value.trim() });
        saveSettings(); refresh(); toast('IPN settings saved'); openSettings('ipn'); break;
      }
      case 'saveCards':
        settings.cardPrefixes = MS.cardPrefixList($('#cardPrefixes').value); saveSettings(); refresh();
        toast(settings.cardPrefixes.length ? `Meeza cards: accounts starting with ${settings.cardPrefixes.join(', ')}` : 'Meeza card rule turned off');
        openSettings('cards'); break;
      case 'holAdd': { const d = $('#holDate').value; if (!d) { toast('Pick a date', true); break; } if (!settings.holidays.includes(d)) settings.holidays.push(d); saveSettings(); refresh(); openSettings('hol'); break; }
      case 'holRemove': settings.holidays = settings.holidays.filter(d => d !== el.dataset.date); saveSettings(); refresh(); openSettings('hol'); break;
      case 'saveAxis': {
        const fee = parseFloat($('#axFee').value);
        settings.axis = { name: $('#axName').value.trim(), account: $('#axAcc').value.trim(), swift: $('#axSwift').value.trim().toUpperCase(), feeRate: Number.isFinite(fee) ? fee : settings.axis.feeRate };
        saveSettings(); refresh(); toast('AxisPay details saved'); openSettings('axis'); break;
      }
      case 'saveRules':
        settings.nameSymbols = $('#ruleSym').value.replace(/\s+/g, '');
        settings.forcedSwifts = $('#ruleForced').value.split(/[\s,;]+/).map(x => x.trim().toUpperCase()).filter(Boolean);
        settings.stripHidden = $('#ruleHidden').checked;
        saveSettings(); refresh(); toast('Rules saved'); openSettings('rules'); break;
      case 'swiftForget': delete settings.customSwift[el.dataset.bank]; saveSettings(); refresh(); openSettings('mem'); break;
      case 'clearHistory': write(HISTKEY, { days: {} }); refresh(); openSettings('mem'); toast('Download memory cleared'); break;
      case 'exportSettings': saveBytes('Morning Settlement settings.json', new TextEncoder().encode(JSON.stringify(settings, null, 1))); break;
    }
  });

  function nameFor(mid) {
    const r = state.res && state.res.records.find(x => x.mid.toUpperCase() === mid);
    return r ? r.merchantName : '';
  }
  // re-render an open review dialog without losing the scroll position
  function reopen(what) {
    const sc = $('#layer .scrim'), top = sc ? sc.scrollTop : 0;
    openReview(what);
    const sc2 = $('#layer .scrim'); if (sc2) sc2.scrollTop = top;
  }
  function addPriority() {
    const inp = $('#addMid');
    const mid = inp.value.trim().toUpperCase();
    if (!/^MID-\d+-\d+$/.test(mid)) { toast('A MID looks like MID-12345-678', true); return; }
    if (settings.priority.some(p => p.mid === mid)) { toast(`${mid} is already in the priority list`); return; }
    if ($('#addKeep').checked) {
      settings.priority.unshift({ mid, name: nameFor(mid) });
      saveSettings(); toast(`${mid} added to the priority list`);
    } else if (!daily.additions.includes(mid)) {
      daily.additions.push(mid); saveDaily(); toast(`${mid} added to today's Batch One`);
    }
    inp.value = ''; $('#addInfo').textContent = '';
    refresh();
  }
  function addManual() {
    const v = (id) => $('#' + id).value.trim();
    const cents = parseAmountInput(v('mAmount'));
    let swift = v('mSwift').toUpperCase();
    const m = swift.match(/[A-Z0-9]{8,12}$/); if (m) swift = m[0];
    const row = { id: 'm' + Date.now(), target: $('#mTarget').value, mid: v('mMid').toUpperCase(), merchantName: v('mMerchant'), beneficiary: v('mBenef'), account: v('mAccount'), swift, cents: cents || 0, comment: v('mComment') };
    const miss = [];
    if (!row.beneficiary) miss.push('beneficiary'); if (!row.account) miss.push('account number'); if (!/^[A-Z0-9]{8,12}$/.test(row.swift)) miss.push('SWIFT'); if (!(row.cents > 0)) miss.push('amount');
    if (miss.length) { toast('Missing: ' + miss.join(', '), true); return; }
    if ($('#mDeduct').checked) {
      if (!/^MID-\d+-\d+$/.test(row.mid)) { toast('Type the MID the amount is taken from', true); return; }
      const rows = state.res.records.filter(x => x.mid.toUpperCase() === row.mid && x.pay);
      if (rows.length !== 1) { toast(rows.length ? `${row.mid} has ${rows.length} rows today; this works with one row` : `${row.mid} is not paid in today's file`, true); return; }
      if (row.cents >= rows[0].payCents) { toast(`The amount is more than ${row.mid}'s payout (${fm(rows[0].payCents)})`, true); return; }
      row.deductFrom = row.mid;
      if (!row.merchantName) row.merchantName = rows[0].merchantName;
    }
    daily.manual.push(row); saveDaily();
    ['mAmount', 'mMid', 'mMerchant', 'mBenef', 'mAccount', 'mSwift', 'mComment'].forEach(id => { $('#' + id).value = ''; });
    const took = $('#mDeduct').checked; $('#mDeduct').checked = false;
    refresh(); toast(took ? `Manual transfer added and taken out of ${row.mid}` : 'Manual transfer added');
  }

  document.addEventListener('change', async (ev) => {
    const t = ev.target;
    if (t.id === 'fileInput' && t.files && t.files[0]) { await loadTransfer(t.files[0]); t.value = ''; return; }
    if (t.id === 'ipnSwitch') { daily.ipnOverride = (t.checked === state.res.ipn.auto) ? null : t.checked; saveDaily(); refresh(); return; }
    if (t.dataset && t.dataset.pay !== undefined) {
      daily.payByKey[t.dataset.pay] = t.checked; saveDaily(); refresh();
      const dlg = $('#layer .dialog'); if (dlg && dlg.dataset.what) reopen(dlg.dataset.what);
      return;
    }
    if (t.id === 'pImport' && t.files && t.files[0]) {
      try {
        const list = MS.parsePriority(await MS.readXlsx(await t.files[0].arrayBuffer()));
        if (!list.length) throw new Error('No MIDs found in that file.');
        settings.priority = list; saveSettings(); refresh(); drawPriority(''); toast(`Priority list replaced: ${list.length} MIDs`);
      } catch (e) { toast(e.message || String(e), true); }
      t.value = ''; return;
    }
    if (t.id === 'setImport' && t.files && t.files[0]) {
      try {
        const obj = JSON.parse(await t.files[0].text());
        if (!obj || !Array.isArray(obj.priority)) throw new Error('This is not a Morning Settlement backup.');
        settings = Object.assign(DEFAULTS(), obj); delete settings.approvals; saveSettings(); refresh(); openSettings('mem'); toast('Settings restored');
      } catch (e) { toast(e.message || String(e), true); }
      t.value = '';
    }
  });

  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && $('#layer').innerHTML) closeLayer();
    if (ev.key === 'Enter' && ev.target.id === 'addMid') addPriority();
    if (ev.key === 'Enter' && ev.target.id === 'ipnAddMid') addIpn();
    if (ev.key === 'Enter' && ev.target.id === 'pAdd') $('[data-act="prioAdd"]').click();
  });
  $('#addMid').addEventListener('input', (e) => {
    const mid = e.target.value.trim().toUpperCase();
    const info = $('#addInfo');
    if (!state.res || !/^MID-\d+-\d+$/.test(mid)) { info.textContent = ''; return; }
    const rows = state.res.records.filter(r => r.mid.toUpperCase() === mid);
    const why = { card: ' as a Meeza card', wallet: ' as a wallet', priority: '' }[rows.length ? rows[0].group : ''] || '';
    info.innerHTML = rows.length ? `In today's file: <b>${esc(rows[0].merchantName)}</b>, ${plural(rows.length, 'row')}, <span class="num">${fm(MS.sum(rows))}</span> (now in ${BNAME[rows[0].batch]}${rows[0].batch === 1 ? why : ''})` : 'Not in today\'s file.';
  });

  $('#ipnAddMid').addEventListener('input', (e) => {
    const mid = e.target.value.trim().toUpperCase();
    const info = $('#ipnAddInfo');
    if (!state.res || !/^MID-\d+-\d+$/.test(mid)) { info.textContent = ''; return; }
    const rows = state.res.records.filter(r => r.mid.toUpperCase() === mid);
    info.innerHTML = rows.length ? `In today's file: <b>${esc(rows[0].merchantName)}</b>, ${plural(rows.length, 'row')}, <span class="num">${fm(MS.sum(rows))}</span>${rows[0].isIpn ? ' (already by IPN today)' : ` (now in ${BNAME[rows[0].batch]})`}` : 'Not in today\'s file.';
  });
  $('#axSoloDate').addEventListener('change', (e) => { solo.date = /^\d{4}-\d{2}-\d{2}$/.test(e.target.value) ? e.target.value : MS.todayIso(); renderAxisSolo(); });
  $('#axSoloAmt').addEventListener('input', (e) => {
    const v = parseAmountInput(e.target.value);
    e.target.setAttribute('aria-invalid', v === undefined ? 'true' : 'false');
    e.target.style.borderColor = v === undefined ? 'var(--bad)' : '';
    if (v === undefined) return;
    const d = soloDay(); d.axisAmount = v; soloSave(d); renderAxisSolo(true);
  });
  $('#axSoloAmt').addEventListener('blur', (e) => { const v = parseAmountInput(e.target.value); if (v) e.target.value = fm(v); });
  enterSets($('#axSoloAmt'), (v) => { const d = soloDay(); d.axisAmount = v; soloSave(d); renderAxisSolo(); }, 'AxisPay amount');
  $('#mAmount').addEventListener('blur', (e) => { const v = parseAmountInput(e.target.value); if (v) e.target.value = fm(v); });
  enterSets($('#mAmount'), () => {});

  // drag & drop
  const dz = $('#dropZone');
  ['dragenter', 'dragover'].forEach(n => document.addEventListener(n, (e) => { if (e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files')) { e.preventDefault(); dz.classList.add('over'); } }));
  ['dragleave', 'drop'].forEach(n => document.addEventListener(n, (e) => { if (n === 'dragleave' && e.relatedTarget) return; dz.classList.remove('over'); }));
  document.addEventListener('drop', (e) => {
    if (!e.dataTransfer || !e.dataTransfer.files.length) return;
    e.preventDefault();
    if ($('#layer').innerHTML) return;
    loadTransfer(e.dataTransfer.files[0]);
  });

  bindAmount('nbeAmt', 'nbeAmount', 'NBE balance');
  bindAmount('bmAmt', 'bmAmount', 'BM balance');
  bindAmount('axisAmt', 'axisAmount', 'AxisPay amount');
  bindAmount('allNbeAmt', 'nbeAmount', 'NBE balance');
  bindAmount('allBmAmt', 'bmAmount', 'BM balance');
  $('#swiftList').innerHTML = swiftOptions().map(o => `<option value="${esc(o.swift)}">${esc(o.label)}</option>`).join('');
  renderAll();
})();

