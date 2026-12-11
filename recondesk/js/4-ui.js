
/* ============================ UI shell ============================ */
const ICON = {
  dashboard:'<path d="M3 13h8V3H3v10Zm0 8h8v-6H3v6Zm10 0h8V11h-8v10Zm0-18v6h8V3h-8Z"/>',
  ledger:'<path d="M4 4h16v16H4z"/><path d="M4 9h16M4 14h16M9 4v16"/>',
  breaks:'<path d="M12 3 2 20h20L12 3Z"/><path d="M12 10v4M12 17h.01"/>',
  analytics:'<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  entry:'<path d="M12 5v14M5 12h14"/>',
  import:'<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5-5 5 5M12 5v13"/>',
  reconcile:'<path d="M3 7h12M3 7l3-3M3 7l3 3"/><path d="M21 17H9M21 17l-3-3M21 17l-3 3"/>',
  settings:'<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.9 1.2V21a2 2 0 1 1-4 0v-.1A1.7 1.7 0 0 0 7 19.4a1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0-1.2-2.9H1a2 2 0 1 1 0-4h.1A1.7 1.7 0 0 0 2.6 7a1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.7 1.7 0 0 0 8 2.6h.1A2 2 0 1 1 12 2.6V3a1.7 1.7 0 0 0 2.9 1.2l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1A1.7 1.7 0 0 0 19.4 9V9a2 2 0 1 1 0 4h-.1Z"/>'
};
const VIEWS = ['dashboard','reconcile','ledger','breaks','analytics','entry','settings'];
const VIEWS_PSP = ['dashboard','import','ledger','analytics','settings'];
const viewsFor = a => isPsp(a) ? VIEWS_PSP : VIEWS;
function icon(n){ return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'+ICON[n]+'</svg>'; }

function toast(msg,err){ const el=document.getElementById('toast'); el.textContent=msg;
  el.className='toast on'+(err?' err':''); clearTimeout(el._t); el._t=setTimeout(()=>el.className='toast',2400); }

function modal(title, bodyHtml, footHtml){
  const host=document.getElementById('modalHost');
  host.innerHTML='<div class="modal" id="mdl"><div class="box">'+
    '<div class="card-h"><h3>'+esc(title)+'</h3><div class="spacer" style="flex:1"></div>'+
    '<button class="btn sm" data-close>'+t('close')+'</button></div>'+
    '<div class="card-b">'+bodyHtml+'</div>'+
    (footHtml?'<div class="card-b" style="border-top:1px solid var(--line);display:flex;gap:8px;justify-content:flex-end">'+footHtml+'</div>':'')+
    '</div></div>';
  host.querySelector('[data-close]').onclick=closeModal;
  host.querySelector('#mdl').onclick=e=>{ if(e.target.id==='mdl') closeModal(); };
  return host;
}
function closeModal(){ document.getElementById('modalHost').innerHTML=''; }

/* --------------------------- CSV / export --------------------------- */
function toCSV(headers, rows){
  const q=v=>{ const s=(v==null?'':String(v)); return /[",\n]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s; };
  return '﻿'+[headers.map(q).join(','),...rows.map(r=>r.map(q).join(','))].join('\r\n');
}
function saveBlob(filename, blob){
  const url=URL.createObjectURL(blob), a=document.createElement('a');
  a.href=url; a.download=filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),4000);
}
async function download(filename, text){
  if(!IS_HOSTED){ saveBlob(filename, new Blob([text],{type:'text/csv;charset=utf-8'})); toast(t('saved')); return; }
  let dl=null; try{ dl=await window.claude?.use?.('downloads'); }catch(e){}
  if(dl){ try{ await dl.save({filename, data:text}); toast(t('saved')); return; }
    catch(e){ if(e && e.code==='declined') return; } }
  modal(filename,'<p class="sm dim">'+t('copy')+'</p><textarea rows="12" style="font-family:IBM Plex Mono,monospace;font-size:11px">'+esc(text)+'</textarea>',
    '<button class="btn primary" id="cpx">'+t('copy')+'</button>');
  document.getElementById('cpx').onclick=()=>{ const ta=document.querySelector('#mdl textarea'); ta.select();
    try{document.execCommand('copy'); toast(t('copied'));}catch(e){} };
}
function exportLedger(acct,R){
  const rows=R.days.map(d=>[d.d, d.m==null?'':d.m, d.b==null?'':d.b, d.diff==null?'':d.diff,
    t('st_'+(d.status==='break'?'break':d.status)), d.open||'', d.links.map(l=>l.d).join(' / '), d.c||'', d.u||'']);
  download('ReconDesk_'+acct+'_ledger.csv',
    toCSV([t('date'),t('merchant'),t('bank'),t('difference'),t('status'),t('open_items'),t('settled_via'),t('comment'),t('recorded')],rows));
}
function exportAll(){
  const parts=[];
  ACCT_ORDER.forEach(a=>{
    const R=reconcile(rowsFor(a),S.cfg);
    parts.push('# '+ACCOUNTS[a].en+' ('+a+')');
    parts.push(toCSV([t('date'),t('merchant'),t('bank'),t('difference'),t('status'),t('comment')],
      R.days.map(d=>[d.d,d.m==null?'':d.m,d.b==null?'':d.b,d.diff==null?'':d.diff,d.status,d.c||''])));
    parts.push('');
  });
  download('ReconDesk_full_export.csv', parts.join('\r\n'));
}

/* ============================== render ============================== */
function render(){
  document.documentElement.dir = LANG==='ar'?'rtl':'ltr';
  document.documentElement.lang = LANG;
  document.getElementById('langLbl').textContent = LANG==='ar'?'EN':'عربي';
  document.querySelector('[data-i18n="tagline"]').textContent = t('tagline');

  // account switcher
  document.getElementById('acctswitch').innerHTML = ACCT_ORDER.map(a=>
    '<button class="acctbtn" data-a="'+a+'" aria-pressed="'+(S.acct===a)+'">'+
    '<span class="dot"></span><span><span class="an">'+esc(acctName(a))+'</span>'+
    '<span class="ac">ACC '+a+'</span></span></button>').join('');
  document.querySelectorAll('.acctbtn').forEach(b=>b.onclick=()=>{
    S.acct=b.dataset.a; try{localStorage.setItem('rd.acct',S.acct)}catch(e){}
    S.filters={month:'',status:'',q:''}; render(); });

  const psp = isPsp(S.acct);
  const R = reconcile(rowsFor(S.acct), S.cfg);
  const sum = summarize(R);
  if(!viewsFor(S.acct).includes(S.view)) S.view='dashboard';

  // nav
  document.getElementById('nav').innerHTML = viewsFor(S.acct).map(v=>
    '<button class="navbtn" data-v="'+v+'"'+(S.view===v?' aria-current="page"':'')+'>'+icon(v)+
    '<span>'+t(v)+'</span>'+(!psp&&v==='breaks'&&sum.agedCount?'<span class="badge">'+sum.agedCount+'</span>':'')+'</button>').join('');
  document.querySelectorAll('.navbtn').forEach(b=>b.onclick=()=>{ S.view=b.dataset.v; render(); window.scrollTo(0,0); });

  document.getElementById('viewTitle').textContent = t(S.view);
  document.getElementById('viewSub').textContent = t('v_'+S.view)+' · '+acctSub(S.acct);
  document.getElementById('topActions').innerHTML =
    '<button class="btn sm" id="expBtn">'+t('export_csv')+'</button>'+
    ((psp? S.view!=='import' : S.view!=='entry')?'<button class="btn primary sm" id="quickAdd">'+(psp?t('psp_import'):t('add'))+'</button>':'');
  document.getElementById('expBtn').onclick=()=>{
    if(psp){ const P=pspSummary();
      download('ReconDesk_PSP_074_commission.csv',
        toCSV([t('date'),t('psp_rows'),'Credit','Debit',t('psp_net'),t('psp_src')],
          P.rows.map(r=>[r.d,r.n,r.cr,r.db,r.net,r.src||'']))); }
    else exportLedger(S.acct,R); };
  const qa=document.getElementById('quickAdd');
  if(qa) qa.onclick=()=>{ S.view= psp?'import':'entry'; render(); };

  const el=document.getElementById('view');
  const map = psp
    ? {dashboard:viewPspDashboard, import:viewPspImport, ledger:viewPspLedger,
       analytics:viewPspAnalytics, settings:viewSettings}
    : {dashboard:viewDashboard, reconcile:viewReconcile, ledger:viewLedger, breaks:viewBreaks,
       analytics:viewAnalytics, entry:viewEntry, settings:viewSettings};
  map[S.view](el,R,sum);
}

/* ============================ DASHBOARD ============================ */
function viewDashboard(el,R,sum){
  const mo=monthlyRollup(R);
  const others = ACCT_ORDER.filter(a=>!isPsp(a)).map(a=>{
    const r=reconcile(rowsFor(a),S.cfg); return {a, s:summarize(r)};
  });
  const openList = R.opens.slice().sort((x,y)=>Math.abs(y.amt)-Math.abs(x.amt));

  el.innerHTML =
  '<div class="grid" style="gap:16px">'+

  '<div class="kpis">'+
    kpi(t('kpi_health'), (sum.health*100).toFixed(1)+'%', t('of_days',{n:sum.daysCovered}).replace('{n}',sum.daysCovered), sum.health>=0.95?'good':'', barMix(sum.counts))+
    kpi(t('kpi_breaks'), sum.agedCount, t('aged_over',{n:S.cfg.window}), sum.agedCount?'alarm':'good')+
    kpi(t('kpi_open'), money0(sum.agedNet), t('net_position'), sum.agedNet?'accent':'')+
    kpi(t('kpi_vol'), compact(sum.totalM), t('kpi_days')+': '+sum.daysCovered)+
    kpi(t('kpi_missing'), sum.missingBank, t('ch_delivery_h'), sum.missingBank?'accent':'')+
    kpi(t('kpi_lastday'), sum.lastDate? fmtDate(sum.lastDate):'—', sum.lastDate? (daysBetween(sum.lastDate,todayISO())+' '+t('days')+' '+t('since')):'')+
  '</div>'+

  '<div class="card"><div class="card-h"><h3>'+t('ch_rolling')+'</h3><span class="hint">'+t('ch_rolling_h')+'</span></div>'+
   '<div class="card-b"><div id="chRoll"></div>'+
   '<div class="legend" style="margin-top:8px"><span><i style="background:var(--s-merchant)"></i>'+t('merchant')+' &gt; '+t('bank')+'</span>'+
   '<span><i style="background:var(--s-bank)"></i>'+t('bank')+' &gt; '+t('merchant')+'</span></div></div></div>'+

  '<div class="split">'+
    '<div class="card"><div class="card-h"><h3>'+t('ch_monthly')+'</h3><span class="hint">'+t('ch_monthly_h')+'</span></div>'+
     '<div class="card-b"><div id="chMon"></div>'+legendSeries()+'</div></div>'+
    '<div class="card"><div class="card-h"><h3>'+t('ch_variance')+'</h3><span class="hint">'+t('ch_variance_h')+'</span></div>'+
     '<div class="card-b"><div id="chVar"></div>'+legendStatus()+'</div></div>'+
  '</div>'+

  '<div class="card"><div class="card-h"><h3>'+t('open_items')+'</h3>'+
    '<span class="hint">'+t('breakdown')+'</span></div>'+
    (openList.length? '<div class="tw"><table><thead><tr>'+
      '<th>'+t('date')+'</th><th class="n">'+t('amount')+'</th><th>'+t('status')+'</th><th class="n">'+t('age')+'</th><th>'+t('comment')+'</th></tr></thead><tbody>'+
      openList.map(o=>{
        const day=R.days.find(d=>d.d===o.date)||{};
        return '<tr class="'+(o.aged?'sev-break':'')+'"><td>'+fmtDate(o.date)+'</td>'+
        '<td class="n '+(o.amt>0?'pos':'neg')+'">'+money(o.amt)+'</td>'+
        '<td>'+chip(o.aged?'break':'pending')+'</td>'+
        '<td class="n">'+o.ageDays+' '+t('days')+'</td>'+
        '<td class="dim sm">'+esc(day.c||'')+'</td></tr>';
      }).join('')+'</tbody></table></div>'
     : '<div class="empty">'+t('no_breaks')+'</div>')+
  '</div>'+

  '<div class="card"><div class="card-h"><h3>'+t('both')+'</h3><span class="hint">'+t('combined')+'</span></div>'+
   '<div class="tw"><table><thead><tr><th>'+t('overview')+'</th><th class="n">'+t('merchant')+'</th><th class="n">'+t('bank')+'</th>'+
   '<th class="n">'+t('variance')+'</th><th class="n">'+t('matchrate')+'</th><th class="n">'+t('brk')+'</th></tr></thead><tbody>'+
   others.map(o=>'<tr><td><b>'+esc(acctName(o.a))+'</b> <span class="faint mono sm">'+o.a+'</span></td>'+
     '<td class="n">'+money0(o.s.totalM)+'</td><td class="n">'+money0(o.s.totalB)+'</td>'+
     '<td class="n '+(o.s.net>0?'pos':o.s.net<0?'neg':'zero')+'">'+money(o.s.net)+'</td>'+
     '<td class="n">'+(o.s.health*100).toFixed(1)+'%</td>'+
     '<td class="n">'+(o.s.agedCount?'<span class="chip break"><span class="cd"></span>'+o.s.agedCount+'</span>':'—')+'</td></tr>').join('')+
   '<tr style="border-top:2px solid var(--line-strong)"><td><b>'+t('totals')+'</b></td>'+
     '<td class="n"><b>'+money0(others.reduce((s,o)=>s+o.s.totalM,0))+'</b></td>'+
     '<td class="n"><b>'+money0(others.reduce((s,o)=>s+o.s.totalB,0))+'</b></td>'+
     '<td class="n"><b>'+money(others.reduce((s,o)=>s+o.s.net,0))+'</b></td><td></td>'+
     '<td class="n"><b>'+others.reduce((s,o)=>s+o.s.agedCount,0)+'</b></td></tr>'+
   '</tbody></table></div></div>'+

  '<div class="note">'+t('ex_note')+' '+t('win')+': '+S.cfg.window+' '+t('days')+' · '+t('tol')+': '+money(S.cfg.tol)+'</div>'+
  '</div>';

  chartRolling(document.getElementById('chRoll'), R.days);
  chartMonthly(document.getElementById('chMon'), mo);
  chartVariance(document.getElementById('chVar'), R.days);
}
function kpi(k,v,m,cls,extra){
  return '<div class="kpi '+(cls||'')+'"><div class="k">'+esc(k)+'</div><div class="v">'+v+'</div>'+
    (m?'<div class="m">'+esc(m)+'</div>':'')+(extra?'<div style="margin-top:9px">'+extra+'</div>':'')+'</div>';
}
function chip(st){
  const map={matched:'matched',timing:'timing',pending:'pending',break:'break',nodata:'pending'};
  const lbl={matched:'matched',timing:'timing',pending:'pending',break:'brk',nodata:'nodata'};
  return '<span class="chip '+map[st]+'"><span class="cd"></span>'+t(lbl[st])+'</span>';
}

/* ============================= LEDGER ============================= */
function viewLedger(el,R,sum){
  const months=[...new Set(R.days.map(d=>d.d.slice(0,7)))].reverse();
  let rows=R.days.slice().reverse();
  if(S.filters.month) rows=rows.filter(d=>d.d.slice(0,7)===S.filters.month);
  if(S.filters.status) rows=rows.filter(d=>d.status===S.filters.status);
  if(S.filters.q){ const q=S.filters.q.toLowerCase();
    rows=rows.filter(d=>d.d.includes(q)||(d.c||'').toLowerCase().includes(q)||String(d.m||'').includes(q)||String(d.b||'').includes(q)); }

  el.innerHTML=
  '<div class="grid" style="gap:14px">'+
  '<div class="card"><div class="card-b row">'+
    '<div><label class="fl">'+t('month')+'</label><select id="fMonth"><option value="">'+t('all')+'</option>'+
      months.map(m=>'<option value="'+m+'"'+(S.filters.month===m?' selected':'')+'>'+fmtMonth(m)+'</option>').join('')+'</select></div>'+
    '<div><label class="fl">'+t('status')+'</label><select id="fStatus"><option value="">'+t('all')+'</option>'+
      ['matched','timing','pending','break','nodata'].map(s=>'<option value="'+s+'"'+(S.filters.status===s?' selected':'')+'>'+t('st_'+s)+'</option>').join('')+'</select></div>'+
    '<div style="flex:1;min-width:160px"><label class="fl">'+t('search')+'</label><input type="text" id="fQ" value="'+esc(S.filters.q)+'" placeholder="'+t('search')+'"></div>'+
    '<div style="align-self:flex-end"><span class="faint sm">'+rows.length+' '+t('entries')+'</span></div>'+
  '</div></div>'+

  recordTable(rows, R, {addRow:true, maxHeight:'66vh'})+
  '</div>';

  const bind=(id,key)=>{ const e=document.getElementById(id); if(!e) return;
    e.oninput=e.onchange=()=>{ S.filters[key]=e.value; render();
      const n=document.getElementById(id); if(n){n.focus(); if(n.setSelectionRange&&n.type==='text')n.setSelectionRange(n.value.length,n.value.length);} }; };
  bind('fMonth','month'); bind('fStatus','status'); bind('fQ','q');
  bindRecordTable(el, R);
}
/* ==================================================================
   Record table — one row per day, edited in place like a spreadsheet.
   Clicking a figure turns it into an input; Enter saves, Esc cancels.
   Only the field you touched changes; everything else on that day stays.
   ================================================================== */
function varianceInner(d){
  if(d.diff===null) return '<span class="zero">—</span>';
  if(Math.abs(d.diff)<=S.cfg.tol) return '<span class="zero">0.00</span>';
  const up=d.diff>0;
  return '<span class="side '+(up?'m':'b')+'">'+(up?'M':'B')+'</span>'+
    '<span class="vamt '+(up?'pos':'neg')+'">'+money(Math.abs(d.diff))+'</span>';
}
function statusSub(d){
  if(d.open) return t('open_short')+' '+money(Math.abs(d.open));
  if(d.links.length) return t('settled_short')+' '+d.links.map(l=>fmtDate(l.d).replace(/ \d{4}$/,'')).join(', ');
  if(d.kind==='missing_bank') return t('no_stmt');
  if(d.kind==='missing_merchant') return t('no_mstmt');
  return '';
}
function varianceCell(d){
  const ttl = d.diff===null||Math.abs(d.diff)<=S.cfg.tol ? t('var_none') : (d.diff>0? t('m_higher'):t('b_higher'));
  return '<td class="n" title="'+esc(ttl)+'"><span class="cv">'+varianceInner(d)+'</span></td>';
}
function statusCell(d){
  const sub=statusSub(d);
  return '<td class="st"><span class="cv">'+chip(d.status)+
    (sub?'<span class="stsub">'+esc(sub)+'</span>':'')+'</span></td>';
}
function editCell(d, field, cls){
  const raw = field==='c' ? (d.c||'') : (d[field]===null||d[field]===undefined? '' : d[field]);
  const shown = field==='c' ? esc(d.c||'') : money(d[field]);
  return '<td class="ed '+(cls||'')+'" data-cell="'+field+'" data-date="'+d.d+'" data-raw="'+esc(raw)+'"'+
    ' title="'+esc(t('tip_edit'))+'"><span class="cv">'+(shown===''? '<span class="faint">+</span>' : shown)+'</span></td>';
}
function recordRow(d){
  return '<tr class="'+(d.status==='break'?'sev-break':'')+'">'+
   '<td><span class="cv">'+fmtDate(d.d)+'</span></td>'+
   editCell(d,'m','n')+ editCell(d,'b','n')+
   varianceCell(d)+ statusCell(d)+
   editCell(d,'c','txt cmt')+
   '<td><span class="cv"><button class="rowdel" data-del="'+d.d+'" title="'+esc(t('del_row'))+'" aria-label="'+esc(t('del_row'))+'">&times;</button></span></td>'+
   '</tr>';
}
function newRowHTML(R){
  const next = R.lastDate? addDaysISO(R.lastDate,1) : todayISO();
  return '<tr class="newrow">'+
   '<td><input type="date" id="nrD" value="'+next+'"></td>'+
   '<td><input type="number" step="0.01" id="nrM" placeholder="'+esc(t('merchant'))+'"></td>'+
   '<td><input type="number" step="0.01" id="nrB" placeholder="'+esc(t('bank'))+'"></td>'+
   '<td colspan="2"><span class="cv" id="nrPrev"></span></td>'+
   '<td><input type="text" id="nrC" placeholder="'+esc(t('comment'))+'"></td>'+
   '<td><span class="cv"><button class="btn primary sm" id="nrAdd">'+t('addrow')+'</button></span></td>'+
   '</tr>';
}
function recordTable(rows, R, opts){
  opts=opts||{};
  return '<div class="card"><div class="card-h"><h3>'+t('records')+'</h3>'+
    '<span class="hint">'+t('records_h')+'</span></div>'+
   '<div class="tw" style="max-height:'+(opts.maxHeight||'62vh')+';overflow:auto"><table class="rt act"><thead><tr>'+
    '<th>'+t('date')+'</th><th class="n">'+t('merchant')+'</th><th class="n">'+t('bank')+'</th>'+
    '<th class="n">'+t('variance')+'</th><th>'+t('status')+'</th><th>'+t('comment')+'</th><th></th>'+
    '</tr></thead><tbody>'+
    (opts.addRow? newRowHTML(R):'')+
    (rows.length? rows.map(recordRow).join('')
      : '<tr><td colspan="7"><div class="empty">'+t('nothing')+'</div></td></tr>')+
   '</tbody></table></div>'+
   '<div class="help">'+
     '<span><span class="side m">M</span> <b>'+t('lg_m')+'</b></span>'+
     '<span><span class="side b">B</span> <b>'+t('lg_b')+'</b></span>'+
     '<span>'+legendStatus()+'</span>'+
     '<span style="margin-inline-start:auto">'+t('lg_click')+'</span>'+
   '</div></div>';
}
function bindRecordTable(el, R){
  // inline edit
  el.querySelectorAll('td.ed').forEach(td=>{
    td.onclick=()=>{
      if(td.querySelector('input')) return;
      const field=td.dataset.cell, date=td.dataset.date, acct=S.acct;
      const inp=document.createElement('input');
      inp.className='cellinput';
      if(field==='c'){ inp.type='text'; } else { inp.type='number'; inp.step='0.01'; }
      inp.value=td.dataset.raw||'';
      td.innerHTML=''; td.appendChild(inp); inp.focus(); inp.select();
      let done=false;
      const finish=async commit=>{
        if(done) return; done=true;
        if(commit){
          const v = field==='c' ? inp.value : (inp.value.trim()===''? null : +inp.value);
          if(String(v??'')!==String(td.dataset.raw||'')){ await patchDay(acct,date,{[field]:v}); toast(t('saved')); }
        }
        render();
      };
      inp.onblur=()=>finish(true);
      inp.onkeydown=e=>{
        if(e.key==='Enter'){ e.preventDefault(); finish(true); }
        else if(e.key==='Escape'){ e.preventDefault(); finish(false); }
      };
    };
  });
  // delete a day
  el.querySelectorAll('[data-del]').forEach(b=>b.onclick=async e=>{
    e.stopPropagation();
    if(!confirm(t('confirm_del_day')+' '+fmtDate(b.dataset.del)+'?')) return;
    await deleteDay(S.acct,b.dataset.del); toast(t('deleted'));
  });
  // new-row
  const gv=id=>document.getElementById(id);
  if(!gv('nrAdd')) return;
  const prev=()=>{
    const d=gv('nrD').value, m=gv('nrM').value, b=gv('nrB').value;
    const box=gv('nrPrev');
    if(!d || (m===''&&b==='')){ box.innerHTML='<span class="faint sm">'+t('var_exp_nodata')+'</span>'; return; }
    const base=rowsFor(S.acct).filter(r=>r.d!==d);
    base.push({d, m:m===''?null:+m, b:b===''?null:+b, c:gv('nrC').value});
    base.sort((x,y)=>x.d<y.d?-1:1);
    const rr=reconcile(base,S.cfg), day=rr.days.find(x=>x.d===d);
    if(!day){ box.innerHTML=''; return; }
    const sub=statusSub(day);
    box.innerHTML='<span style="display:flex;align-items:center;gap:9px;flex-wrap:wrap">'+
      varianceInner(day)+chip(day.status)+
      (sub?'<span class="stsub" style="margin:0">'+esc(sub)+'</span>':'')+'</span>';
  };
  ['nrD','nrM','nrB','nrC'].forEach(id=>{ const e=gv(id); if(e) e.oninput=prev; });
  ['nrM','nrB','nrC'].forEach(id=>{ const e=gv(id); if(e) e.onkeydown=ev=>{ if(ev.key==='Enter') gv('nrAdd').click(); }; });
  gv('nrAdd').onclick=async()=>{
    const d=gv('nrD').value;
    if(!d){ toast(t('entry_date'),true); return; }
    const m=gv('nrM').value, b=gv('nrB').value;
    await saveDay(S.acct,d,{ m:m.trim()===''?null:+m, b:b.trim()===''?null:+b, c:gv('nrC').value });
    toast(t('saved')); render();
  };
  prev();
}

/* ========================== BREAKS & CASES ========================== */
function ageBucket(n){ return n<=7?'0–7':n<=30?'8–30':n<=90?'31–90':'90+'; }
function viewBreaks(el,R,sum){
  const aged=R.opens.filter(o=>o.aged).sort((a,b)=>Math.abs(b.amt)-Math.abs(a.amt));
  const pend=R.opens.filter(o=>!o.aged);
  const buckets={'0–7':0,'8–30':0,'31–90':0,'90+':0};
  aged.forEach(o=>buckets[ageBucket(o.ageDays)]+=Math.abs(o.amt));
  const maxB=Math.max(1,...Object.values(buckets));

  el.innerHTML='<div class="grid" style="gap:16px">'+
  '<div class="kpis">'+
    kpi(t('kpi_breaks'), aged.length, t('aged_over',{n:S.cfg.window}), aged.length?'alarm':'good')+
    kpi(t('kpi_open'), money0(sum.agedNet), t('net_position'), 'accent')+
    kpi(t('pending'), pend.length, t('within'))+
    kpi(t('matchrate'), (sum.health*100).toFixed(1)+'%', t('of_days',{n:sum.daysCovered}).replace('{n}',sum.daysCovered))+
  '</div>'+

  '<div class="card"><div class="card-h"><h3>'+t('age')+'</h3><span class="hint">'+t('ex_note')+'</span></div><div class="card-b">'+
    Object.keys(buckets).map(k=>'<div style="display:flex;align-items:center;gap:10px;margin-bottom:8px">'+
      '<span class="mono sm" style="width:56px">'+k+'</span>'+
      '<div class="bar" style="flex:1;height:9px"><span style="width:'+(buckets[k]/maxB*100)+'%;background:var(--st-break)"></span></div>'+
      '<span class="mono sm" style="width:120px;text-align:end">'+money0(buckets[k])+'</span></div>').join('')+
  '</div></div>'+

  '<div class="card"><div class="card-h"><h3>'+t('open_items')+'</h3>'+
    '<div style="flex:1"></div><button class="btn sm" id="mailBtn">'+t('email_draft')+'</button></div>'+
   (aged.length? '<div class="tw"><table><thead><tr><th>'+t('date')+'</th><th class="n">'+t('amount')+'</th>'+
    '<th class="n">'+t('age')+'</th><th>'+t('cases')+'</th><th>'+t('owner')+'</th><th></th></tr></thead><tbody>'+
    aged.map(o=>{
      const c=Object.values(S.cases).find(x=>x.acct===S.acct&&x.date===o.date);
      return '<tr class="sev-break"><td>'+fmtDate(o.date)+'</td>'+
      '<td class="n '+(o.amt>0?'pos':'neg')+'"><b>'+money(o.amt)+'</b></td>'+
      '<td class="n">'+o.ageDays+' '+t('days')+'</td>'+
      '<td>'+(c? '<span class="chip '+(c.status==='resolved'?'matched':c.status==='escalated'?'break':'timing')+'"><span class="cd"></span>'+t('case_'+({open:'open',progress:'prog',resolved:'res',escalated:'esc'}[c.status]||'open'))+'</span>':'<span class="faint sm">'+t('none_yet')+'</span>')+'</td>'+
      '<td class="sm dim">'+esc(c?.owner||'')+'</td>'+
      '<td><button class="btn sm" data-case="'+o.date+'" data-amt="'+o.amt+'">'+(c?t('update'):t('log_case'))+'</button></td></tr>';
    }).join('')+'</tbody></table></div>'
   : '<div class="empty">'+t('no_breaks')+'</div>')+
  '</div>'+

  (pend.length? '<div class="card"><div class="card-h"><h3>'+t('pending')+'</h3><span class="hint">'+t('within')+' · '+S.cfg.window+' '+t('days')+'</span></div>'+
   '<div class="tw"><table><thead><tr><th>'+t('date')+'</th><th class="n">'+t('amount')+'</th><th class="n">'+t('age')+'</th></tr></thead><tbody>'+
   pend.map(o=>'<tr><td>'+fmtDate(o.date)+'</td><td class="n '+(o.amt>0?'pos':'neg')+'">'+money(o.amt)+'</td>'+
     '<td class="n">'+o.ageDays+' '+t('days')+'</td></tr>').join('')+'</tbody></table></div></div>' : '')+

  caseLogCard()+
  '</div>';

  el.querySelectorAll('[data-case]').forEach(b=>b.onclick=()=>openCase(b.dataset.case,+b.dataset.amt));
  document.getElementById('mailBtn').onclick=()=>draftEmail(aged,R);
  el.querySelectorAll('[data-delcase]').forEach(b=>b.onclick=async()=>{ await removeCase(b.dataset.delcase); toast(t('deleted')); });
}
function caseLogCard(){
  const list=Object.values(S.cases).filter(c=>c.acct===S.acct).sort((a,b)=>(b.opened||'').localeCompare(a.opened||''));
  if(!list.length) return '';
  return '<div class="card"><div class="card-h"><h3>'+t('cases')+'</h3></div><div class="tw"><table><thead><tr>'+
    '<th>'+t('date')+'</th><th class="n">'+t('amount')+'</th><th>'+t('status')+'</th><th>'+t('owner')+'</th>'+
    '<th>'+t('note')+'</th><th>'+t('resolution')+'</th><th></th></tr></thead><tbody>'+
    list.map(c=>'<tr><td>'+fmtDate(c.date)+'</td><td class="n">'+money(c.amount)+'</td>'+
      '<td><span class="chip '+(c.status==='resolved'?'matched':c.status==='escalated'?'break':'timing')+'"><span class="cd"></span>'+
      t('case_'+({open:'open',progress:'prog',resolved:'res',escalated:'esc'}[c.status]||'open'))+'</span></td>'+
      '<td class="sm">'+esc(c.owner||'')+'</td><td class="sm dim">'+esc(c.note||'')+'</td>'+
      '<td class="sm dim">'+esc(c.resolution||'')+'</td>'+
      '<td><button class="btn sm danger" data-delcase="'+c.id+'">'+t('del')+'</button></td></tr>').join('')+
    '</tbody></table></div></div>';
}
function openCase(date, amt){
  const ex=Object.values(S.cases).find(x=>x.acct===S.acct&&x.date===date)||{};
  modal(t('log_case')+' · '+fmtDate(date),
   '<div class="f2">'+
    '<div><label class="fl">'+t('status')+'</label><select id="cs">'+
     [['open','case_open'],['progress','case_prog'],['escalated','case_esc'],['resolved','case_res']]
     .map(([v,k])=>'<option value="'+v+'"'+((ex.status||'open')===v?' selected':'')+'>'+t(k)+'</option>').join('')+'</select></div>'+
    '<div><label class="fl">'+t('owner')+'</label><input type="text" id="co" value="'+esc(ex.owner||S.initials)+'"></div>'+
   '</div>'+
   '<div style="margin-top:10px"><label class="fl">'+t('note')+'</label><textarea id="cn" rows="3">'+esc(ex.note||'')+'</textarea></div>'+
   '<div style="margin-top:10px"><label class="fl">'+t('resolution')+'</label><textarea id="cr" rows="3">'+esc(ex.resolution||'')+'</textarea></div>'+
   '<div class="note" style="margin-top:12px">'+t('amount')+': <b class="mono">'+money(amt)+'</b></div>',
   '<button class="btn" data-x>'+t('cancel')+'</button><button class="btn primary" id="csave">'+t('save')+'</button>');
  document.querySelector('[data-x]').onclick=closeModal;
  document.getElementById('csave').onclick=async()=>{
    await saveCase({ id:ex.id, acct:S.acct, date, amount:amt,
      status:document.getElementById('cs').value, owner:document.getElementById('co').value,
      note:document.getElementById('cn').value, resolution:document.getElementById('cr').value,
      opened: ex.opened||todayISO() });
    closeModal(); toast(t('saved'));
  };
}
function draftEmail(aged,R){
  const ac=ACCOUNTS[S.acct];
  const lines=aged.map(o=>{
    const d=R.days.find(x=>x.d===o.date)||{};
    return '  • '+o.date+'   Merchant: '+money(d.m)+'   Bank: '+money(d.b)+'   Variance: '+money(o.amt)+'   ('+o.ageDays+' days)';
  }).join('\n');
  const en =
`Subject: Unreconciled Settlement Variances — ${ac.en2} — as at ${R.lastDate}

Dear Team,

During daily reconciliation of ${ac.en} (${ac.en2}) we have identified ${aged.length} settlement variance(s) that have not reversed within our ${S.cfg.window}-day settlement window and remain open:

${lines}

Net open position: ${money(aged.reduce((s,o)=>s+o.amt,0))} EGP
(A positive figure indicates the merchant statement exceeds the amount credited by the bank.)

Kindly review and confirm the settlement treatment for the above value dates, or provide the corresponding credit references.

Best regards,`;
  const ar =
`الموضوع: فروقات تسوية غير مطابقة — ${ac.ar2} — حتى تاريخ ${R.lastDate}

تحية طيبة،

خلال المطابقة اليومية لحساب ${ac.ar} (${ac.ar2}) تبيّن وجود ${aged.length} فرق تسوية لم يتم عكسها خلال نافذة الإقفال (${S.cfg.window} أيام) ولا تزال مفتوحة:

${lines}

صافي الرصيد المفتوح: ${money(aged.reduce((s,o)=>s+o.amt,0))} ج.م
(القيمة الموجبة تعني أن كشف الميرشنت أعلى من المبلغ المقيّد من البنك.)

برجاء المراجعة وإفادتنا بمعالجة التسوية لتواريخ القيمة أعلاه، أو موافاتنا بمراجع القيد المقابلة.

وتفضلوا بقبول وافر الاحترام،`;
  const body = LANG==='ar'? ar : en;
  modal(t('email_draft'),
    '<textarea id="mailTa" rows="16" style="font-family:IBM Plex Mono,monospace;font-size:11.5px">'+esc(body)+'</textarea>',
    '<button class="btn" data-x>'+t('close')+'</button><button class="btn primary" id="mcp">'+t('copy')+'</button>');
  document.querySelector('[data-x]').onclick=closeModal;
  document.getElementById('mcp').onclick=()=>{ const ta=document.getElementById('mailTa'); ta.select();
    try{document.execCommand('copy'); toast(t('copied'));}catch(e){} };
}
