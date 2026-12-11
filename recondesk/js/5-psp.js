
/* ==================================================================
   PSP Commission (ACC 074)
   Bank statement -> one sheet per Transaction Date, copied verbatim.
   A day is only workable once the following day exists in the
   statement — otherwise that day is not yet closed.
   ================================================================== */
const PSP='074';

let STMT = null;   // { name, days:{ 'YYYY-MM-DD': [[credit,debit],...] }, dates:[], meta:{} }
let PSPSEL = {};   // date -> bool

/* ---------------------------- storage ---------------------------- */
function pspRows(){                       // merged day records for ACC 074
  const out=[];
  for(const ym in (S.psp||{})){
    const days=S.psp[ym]||{};
    for(const dd in days){ const v=days[dd]; out.push(Object.assign({d:ym+'-'+dd}, v)); }
  }
  return out.sort((a,b)=> a.d<b.d?-1:1);
}
async function savePspDay(date, rec, detail){
  const ym=date.slice(0,7), dd=date.slice(8,10);
  const stamped=Object.assign({}, rec, {u:S.initials||'', t:Date.now()});
  if(S.db){
    try{ await S.db.doc('psp/'+ym).update({['days.'+dd]:stamped}); }
    catch(e){ const cur=(S.psp&&S.psp[ym])||{}; const days=Object.assign({},cur); days[dd]=stamped;
              await S.db.doc('psp/'+ym).set({days, ym}); }
    if(detail){
      try{ await S.db.doc('pspdet/'+ym).update({['days.'+dd]:detail}); }
      catch(e){ try{ const cur=(S.pspdet&&S.pspdet[ym])||{}; const days=Object.assign({},cur); days[dd]=detail;
                     await S.db.doc('pspdet/'+ym).set({days, ym}); }catch(e2){} }
    }
  } else {
    S.psp[ym]=S.psp[ym]||{}; S.psp[ym][dd]=stamped; LS.set('rd.psp',S.psp);
    if(detail){ S.pspdet[ym]=S.pspdet[ym]||{}; S.pspdet[ym][dd]=detail; LS.set('rd.pspdet',S.pspdet); }
    render();
  }
}
async function deletePspDay(date){
  const ym=date.slice(0,7), dd=date.slice(8,10);
  if(S.db){
    const cur=Object.assign({},(S.psp&&S.psp[ym])||{}); delete cur[dd];
    try{ await S.db.doc('psp/'+ym).set({days:cur, ym}); }catch(e){}
    const cd=Object.assign({},(S.pspdet&&S.pspdet[ym])||{}); delete cd[dd];
    try{ await S.db.doc('pspdet/'+ym).set({days:cd, ym}); }catch(e){}
  } else {
    if(S.psp[ym]) delete S.psp[ym][dd]; if(S.pspdet[ym]) delete S.pspdet[ym][dd];
    LS.set('rd.psp',S.psp); LS.set('rd.pspdet',S.pspdet); render();
  }
}
function pspDetail(date){
  const ym=date.slice(0,7), dd=date.slice(8,10);
  return (S.pspdet&&S.pspdet[ym]&&S.pspdet[ym][dd]) || null;
}

/* --------------------------- statement --------------------------- */
function excelSerialToISO(n){
  const ms=Math.round((n-25569)*86400000);
  return new Date(ms).toISOString().slice(0,10);
}
function normDate(v){
  if(v===null||v===undefined||v==='') return null;
  if(typeof v==='number'){ if(v>20000&&v<80000) return excelSerialToISO(v); return null; }
  const s=String(v).trim();
  let m=s.match(/^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})/);
  if(m) return m[1]+'-'+String(+m[2]).padStart(2,'0')+'-'+String(+m[3]).padStart(2,'0');
  m=s.match(/^(\d{1,2})[-\/](\d{1,2})[-\/](\d{4})/);
  if(m) return m[3]+'-'+String(+m[2]).padStart(2,'0')+'-'+String(+m[1]).padStart(2,'0');
  const t=Date.parse(s); if(!isNaN(t)) return new Date(t).toISOString().slice(0,10);
  return null;
}
function num(v){ if(typeof v==='number') return v;
  const s=String(v==null?'':v).replace(/[,\s]/g,''); if(s===''||s==='-') return 0;
  const n=parseFloat(s); return isNaN(n)?0:n; }

function readStatement(parsed, fileName){
  // locate the header row: must carry Credit, Debit and a transaction-date column
  let best=null;
  parsed.sheets.forEach(sh=>{
    for(let r=0;r<Math.min(60,sh.rows.length);r++){
      const cells=sh.rows[r].map(x=>String(x==null?'':x).trim().toLowerCase());
      const iC=cells.findIndex(x=>x==='credit');
      const iD=cells.findIndex(x=>x==='debit');
      const iT=cells.findIndex(x=>x.startsWith('transaction date'));
      const iV=cells.findIndex(x=>x.startsWith('value date'));
      if(iC>=0&&iD>=0&&iT>=0){ best={sh,r,iC,iD,iT,iV}; return; }
    }
  });
  if(!best) throw new Error('no_header');
  const {sh,r,iC,iD,iT,iV}=best;
  const days={}, meta={sheet:sh.name, header:r+1, cols:{credit:iC+1,debit:iD+1,txn:iT+1}};
  let skipped=0, total=0;
  for(let i=r+1;i<sh.rows.length;i++){
    const row=sh.rows[i];
    if(!row || row.every(x=>x===''||x===null||x===undefined)) continue;
    const d=normDate(row[iT]);
    if(!d){ skipped++; continue; }
    (days[d]=days[d]||[]).push([num(row[iC]), num(row[iD])]);
    total++;
  }
  // statement window, for the closure check
  const dates=Object.keys(days).sort();
  const stmtInfo={};
  parsed.sheets[0].rows.slice(0,12).forEach(row=>row.forEach((c,i)=>{
    const k=String(c==null?'':c).trim();
    if(/^(Account Number|Customer Name|Currency|Date From|Date To|Opening Balance|Current Balance):?$/i.test(k))
      stmtInfo[k.replace(':','')]=String(row[i+1]==null?'':row[i+1]).trim() || String(row[i+2]==null?'':row[i+2]).trim();
  }));
  return { name:fileName, days, dates, meta:Object.assign(meta,{skipped,total,info:stmtInfo}) };
}
function dayTotals(rows){
  let cr=0, db=0;
  rows.forEach(([c,d])=>{ cr+=c; db+=d; });
  return { n:rows.length, cr:round2(cr), db:round2(db), net:round2(cr-db) };
}
function isClosed(dates, d){ return dates.indexOf(addDaysISO(d,1))>=0; }
const MON_SHORT=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
function pspSheetName(d){ const[y,m,dd]=d.split('-'); return 'PSP Comm - '+dd+' '+MON_SHORT[+m-1]+' '+y; }

/* ----------------------------- export ----------------------------- */
function pspSheetsFor(dates){
  return dates.map(d=>{
    const rows = (STMT && STMT.days[d]) || pspDetail(d) || [];
    return { name:pspSheetName(d), rows:[['Credit','Debit'], ...rows] };
  });
}
async function exportPspWorkbook(dates){
  const sheets=pspSheetsFor(dates);
  if(!sheets.length){ toast(t('nothing'),true); return; }
  const blob=buildXLSX(sheets);
  const fn='REC BM PSP '+dates.map(d=>d.slice(8,10)).join(', ')+' '+
    MON_SHORT[+dates[0].slice(5,7)-1]+' '+dates[0].slice(0,4)+' ACC 074.xlsx';
  if(!IS_HOSTED){
    const url=URL.createObjectURL(blob); const a=document.createElement('a');
    a.href=url; a.download=fn; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),4000); toast(t('saved')); return;
  }
  let dl=null; try{ dl=await window.claude.use('downloads'); }catch(e){}
  if(dl){ try{ await dl.save({filename:fn, data:await blob.arrayBuffer()}); toast(t('saved')); return; }
          catch(e){ if(e&&e.code==='declined') return; } }
  exportPspCSV(dates);
}
function exportPspCSV(dates){
  const parts=[];
  dates.forEach(d=>{
    const rows=(STMT&&STMT.days[d])||pspDetail(d)||[];
    parts.push('# '+pspSheetName(d));
    parts.push(toCSV(['Credit','Debit'], rows.map(r=>[r[0],r[1]])));
    parts.push('');
  });
  download('REC BM PSP '+dates[0]+(dates.length>1?'_'+dates[dates.length-1]:'')+' ACC 074.csv', parts.join('\r\n'));
}
function copyDay(d){
  const rows=(STMT&&STMT.days[d])||pspDetail(d)||[];
  const tsv=['Credit\tDebit', ...rows.map(r=>r[0]+'\t'+r[1])].join('\n');
  const ta=document.createElement('textarea'); ta.value=tsv;
  ta.style.position='fixed'; ta.style.opacity='0'; document.body.appendChild(ta); ta.select();
  try{ document.execCommand('copy'); toast(t('copied')); }catch(e){ toast(t('copied'),true); }
  ta.remove();
}

/* ============================ PSP VIEWS ============================ */
function pspSummary(){
  const rows=pspRows();
  const byMonth=new Map();
  rows.forEach(r=>{ const ym=r.d.slice(0,7);
    if(!byMonth.has(ym)) byMonth.set(ym,{ym,cr:0,db:0,net:0,n:0,days:0});
    const o=byMonth.get(ym); o.cr+=r.cr; o.db+=r.db; o.net+=r.net; o.n+=r.n; o.days++; });
  const byYear=new Map();
  rows.forEach(r=>{ const y=r.d.slice(0,4);
    if(!byYear.has(y)) byYear.set(y,{y,cr:0,db:0,net:0,n:0,days:0});
    const o=byYear.get(y); o.cr+=r.cr; o.db+=r.db; o.net+=r.net; o.n+=r.n; o.days++; });
  const tot=rows.reduce((a,r)=>({cr:a.cr+r.cr, db:a.db+r.db, net:a.net+r.net, n:a.n+r.n}),{cr:0,db:0,net:0,n:0});
  return { rows, months:[...byMonth.values()].map(o=>({...o,cr:round2(o.cr),db:round2(o.db),net:round2(o.net)})),
           years:[...byYear.values()].map(o=>({...o,cr:round2(o.cr),db:round2(o.db),net:round2(o.net)})),
           tot:{cr:round2(tot.cr),db:round2(tot.db),net:round2(tot.net),n:tot.n} };
}

function viewPspDashboard(el){
  const P=pspSummary();
  const last=P.rows[P.rows.length-1];
  const lastMonth=P.months[P.months.length-1];
  const avg = P.rows.length? P.tot.net/P.rows.length : 0;
  const biggest = P.rows.slice().sort((a,b)=>b.net-a.net)[0];
  el.innerHTML='<div class="grid" style="gap:16px">'+
   '<div class="kpis">'+
    kpi(t('psp_total'), money0(P.tot.net), t('psp_net_h'), 'accent')+
    kpi(t('psp_days'), P.rows.length, t('psp_txns')+': '+NF0.format(P.tot.n))+
    kpi(t('psp_avg'), money0(avg), t('psp_avg_h'))+
    kpi(t('psp_month'), lastMonth? money0(lastMonth.net):'—', lastMonth? fmtMonth(lastMonth.ym):'')+
    kpi(t('psp_debits'), money0(P.tot.db), t('psp_debits_h'), P.tot.db?'alarm':'')+
    kpi(t('kpi_lastday'), last? fmtDate(last.d):'—', last? (daysBetween(last.d,todayISO())+' '+t('days')+' '+t('since')):'')+
   '</div>'+
   (P.rows.length? ''
     : '<div class="note">'+t('psp_empty')+'</div>')+
   (P.months.length? '<div class="card"><div class="card-h"><h3>'+t('psp_monthly')+'</h3>'+
     '<span class="hint">'+t('psp_net_h')+'</span></div><div class="card-b"><div id="chPsp"></div></div></div>' : '')+
   (P.rows.length? '<div class="card"><div class="card-h"><h3>'+t('psp_recent')+'</h3>'+
     '<div style="flex:1"></div><button class="btn sm" id="pspGoImport">'+t('psp_import')+'</button></div>'+
     '<div class="tw"><table class="act"><thead><tr><th>'+t('date')+'</th><th class="n">'+t('psp_rows')+'</th>'+
     '<th class="n">Credit</th><th class="n">Debit</th><th class="n">'+t('psp_net')+'</th><th>'+t('psp_src')+'</th><th></th></tr></thead><tbody>'+
     P.rows.slice(-14).reverse().map(r=>pspRow(r)).join('')+'</tbody></table></div></div>' : '')+
   (P.years.length? '<div class="card"><div class="card-h"><h3>'+t('yr_totals')+'</h3></div>'+
     '<div class="tw"><table><thead><tr><th>'+t('year')+'</th><th class="n">'+t('kpi_days')+'</th>'+
     '<th class="n">'+t('psp_txns')+'</th><th class="n">Credit</th><th class="n">Debit</th><th class="n">'+t('psp_net')+'</th></tr></thead><tbody>'+
     P.years.map(y=>'<tr><td><b>'+y.y+'</b></td><td class="n">'+y.days+'</td><td class="n">'+NF0.format(y.n)+'</td>'+
       '<td class="n">'+money(y.cr)+'</td><td class="n">'+money(y.db)+'</td><td class="n"><b>'+money(y.net)+'</b></td></tr>').join('')+
     '<tr style="border-top:2px solid var(--line-strong)"><td><b>'+t('totals')+'</b></td>'+
     '<td class="n"><b>'+P.rows.length+'</b></td><td class="n"><b>'+NF0.format(P.tot.n)+'</b></td>'+
     '<td class="n"><b>'+money(P.tot.cr)+'</b></td><td class="n"><b>'+money(P.tot.db)+'</b></td>'+
     '<td class="n"><b>'+money(P.tot.net)+'</b></td></tr></tbody></table></div></div>' : '')+
  '</div>';
  const g=document.getElementById('pspGoImport'); if(g) g.onclick=()=>{ S.view='import'; render(); };
  if(P.months.length) chartBars(document.getElementById('chPsp'), P.months.map(m=>({k:m.ym,v:m.net})), 'var(--brand)');
  bindPspRows(el);
}
function pspRow(r){
  return '<tr><td>'+fmtDate(r.d)+'</td><td class="n">'+r.n+'</td>'+
   '<td class="n">'+money(r.cr)+'</td><td class="n '+(r.db?'neg':'zero')+'">'+money(r.db)+'</td>'+
   '<td class="n"><b>'+money(r.net)+'</b></td>'+
   '<td class="faint sm cmt" title="'+esc(r.src||'')+'">'+esc(r.src||'')+(r.u?' · '+esc(r.u):'')+'</td>'+
   '<td><button class="btn sm" data-pspcopy="'+r.d+'">'+t('copy')+'</button> '+
   '<button class="btn sm danger" data-pspdel="'+r.d+'">'+t('del')+'</button></td></tr>';
}
function bindPspRows(el){
  el.querySelectorAll('[data-pspcopy]').forEach(b=>b.onclick=()=>copyDay(b.dataset.pspcopy));
  el.querySelectorAll('[data-pspdel]').forEach(b=>b.onclick=async()=>{
    if(!confirm(t('confirm_del_day')+' '+fmtDate(b.dataset.pspdel))) return;
    await deletePspDay(b.dataset.pspdel); toast(t('deleted')); });
}

function viewPspImport(el){
  const saved=new Set(pspRows().map(r=>r.d));
  el.innerHTML='<div class="grid" style="gap:16px">'+
   '<div class="card"><div class="card-h"><h3>'+t('psp_step1')+'</h3><span class="hint">.xls · .xlsx · .csv</span></div>'+
    '<div class="card-b">'+
     '<div id="drop" style="border:1.5px dashed var(--line-strong);border-radius:10px;padding:26px;text-align:center;cursor:pointer;transition:border-color .12s">'+
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" style="width:30px;height:30px;opacity:.5"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5-5 5 5M12 5v13"/></svg>'+
      '<div style="margin-top:8px;font-weight:600">'+t('psp_drop')+'</div>'+
      '<div class="faint sm" style="margin-top:3px">'+t('psp_drop_h')+'</div>'+
     '</div>'+
     '<input type="file" id="stmtFile" accept=".xls,.xlsx,.csv" hidden>'+
     '<div id="stmtInfo" style="margin-top:14px"></div>'+
    '</div></div>'+
   '<div id="stmtDays"></div>'+
  '</div>';

  const inp=document.getElementById('stmtFile'), drop=document.getElementById('drop');
  drop.onclick=()=>inp.click();
  drop.ondragover=e=>{ e.preventDefault(); drop.style.borderColor='var(--brand)'; };
  drop.ondragleave=()=>drop.style.borderColor='var(--line-strong)';
  drop.ondrop=e=>{ e.preventDefault(); drop.style.borderColor='var(--line-strong)';
    if(e.dataTransfer.files[0]) loadStatement(e.dataTransfer.files[0]); };
  inp.onchange=()=>{ if(inp.files[0]) loadStatement(inp.files[0]); };
  if(STMT) renderStmt();

  async function loadStatement(file){
    document.getElementById('stmtInfo').innerHTML='<div class="faint sm">'+t('psp_reading')+' '+esc(file.name)+'…</div>';
    try{
      const parsed=await parseSpreadsheet(file);
      STMT=readStatement(parsed, file.name);
      PSPSEL={}; STMT.dates.forEach(d=>{ if(isClosed(STMT.dates,d) && !saved.has(d)) PSPSEL[d]=true; });
      renderStmt();
    }catch(err){
      const key = String(err.message)==='no_header' ? 'psp_err_header'
                : String(err.message)==='not_ole2'||String(err.message)==='not_zip' ? 'psp_err_format' : 'psp_err_read';
      document.getElementById('stmtInfo').innerHTML='<div class="note" style="border-inline-start-color:var(--st-break)">'+t(key)+'</div>';
      document.getElementById('stmtDays').innerHTML='';
    }
  }
  function renderStmt(){
    const i=STMT.meta.info||{};
    document.getElementById('stmtInfo').innerHTML=
      '<div class="note"><b>'+esc(STMT.name)+'</b>'+
      '<div class="sm" style="margin-top:5px">'+
      (i['Account Number']? t('psp_acct')+': <span class="mono">'+esc(i['Account Number'])+'</span> · ':'')+
      (i['Date From']? t('psp_period')+': <span class="mono">'+esc(i['Date From'])+' → '+esc(i['Date To']||'')+'</span> · ':'')+
      t('psp_txns')+': <span class="mono">'+NF0.format(STMT.meta.total)+'</span> · '+
      t('psp_hdrrow')+': <span class="mono">'+STMT.meta.header+'</span>'+
      (STMT.meta.skipped? ' · <span class="neg">'+t('psp_skipped',{n:STMT.meta.skipped})+'</span>':'')+
      '</div></div>';
    const sel=()=>STMT.dates.filter(d=>PSPSEL[d]);
    const rows=STMT.dates.map(d=>{
      const T=dayTotals(STMT.days[d]); const closed=isClosed(STMT.dates,d); const done=saved.has(d);
      return '<tr class="'+(closed?'':'')+'">'+
        '<td><input type="checkbox" data-day="'+d+'" '+(PSPSEL[d]?'checked':'')+(closed?'':' disabled')+' style="width:auto"></td>'+
        '<td>'+fmtDate(d)+'</td>'+
        '<td class="n">'+T.n+'</td><td class="n">'+money(T.cr)+'</td>'+
        '<td class="n '+(T.db?'neg':'zero')+'">'+money(T.db)+'</td><td class="n"><b>'+money(T.net)+'</b></td>'+
        '<td>'+(closed? '<span class="chip matched"><span class="cd"></span>'+t('psp_closed')+'</span>'
                      : '<span class="chip pending"><span class="cd"></span>'+t('psp_notclosed')+'</span>')+'</td>'+
        '<td>'+(done? '<span class="chip timing"><span class="cd"></span>'+t('psp_saved')+'</span>':'<span class="faint sm">—</span>')+'</td>'+
        '<td><button class="btn sm" data-prev="'+d+'"'+(closed?'':' disabled')+'>'+t('psp_preview')+'</button></td></tr>';
    }).join('');
    document.getElementById('stmtDays').innerHTML=
      '<div class="card"><div class="card-h"><h3>'+t('psp_step2')+'</h3>'+
       '<span class="hint">'+t('psp_rule')+'</span></div>'+
       '<div class="tw"><table><thead><tr><th><input type="checkbox" id="selAll" style="width:auto"></th>'+
       '<th>'+t('date')+'</th><th class="n">'+t('psp_rows')+'</th><th class="n">Credit</th><th class="n">Debit</th>'+
       '<th class="n">'+t('psp_net')+'</th><th>'+t('psp_state')+'</th><th>'+t('psp_inledger')+'</th><th></th></tr></thead>'+
       '<tbody>'+rows+'</tbody></table></div>'+
       '<div class="card-b" style="border-top:1px solid var(--line);display:flex;gap:8px;flex-wrap:wrap;align-items:center">'+
        '<button class="btn primary" id="genBtn">'+t('psp_generate')+'</button>'+
        (IS_HOSTED?'':'<button class="btn" id="xlsxBtn">'+t('psp_xlsx')+'</button>')+
        '<button class="btn" id="csvBtn">'+t('psp_csv')+'</button>'+
        '<span class="faint sm" id="selCount"></span>'+
        (IS_HOSTED?'<span class="faint sm" style="margin-inline-start:auto">'+t('psp_hosted_note')+'</span>':'')+
       '</div></div>';
    const upd=()=>{ const n=sel().length; document.getElementById('selCount').textContent=t('psp_selected',{n});
      ['genBtn','xlsxBtn','csvBtn'].forEach(id=>{ const b=document.getElementById(id); if(b) b.disabled=!n; }); };
    document.querySelectorAll('[data-day]').forEach(cb=>cb.onchange=()=>{ PSPSEL[cb.dataset.day]=cb.checked; upd(); });
    document.getElementById('selAll').onchange=e=>{
      STMT.dates.forEach(d=>{ if(isClosed(STMT.dates,d)) PSPSEL[d]=e.target.checked; });
      document.querySelectorAll('[data-day]').forEach(cb=>{ if(!cb.disabled) cb.checked=e.target.checked; }); upd(); };
    document.querySelectorAll('[data-prev]').forEach(b=>b.onclick=()=>previewDay(b.dataset.prev));
    document.getElementById('genBtn').onclick=async()=>{
      const ds=sel(); if(!ds.length) return;
      for(const d of ds){
        const rows=STMT.days[d], T=dayTotals(rows);
        await savePspDay(d, {n:T.n, cr:T.cr, db:T.db, net:T.net, src:STMT.name}, rows);
      }
      toast(t('psp_generated',{n:ds.length})); S.view='dashboard'; render();
    };
    const xb=document.getElementById('xlsxBtn'); if(xb) xb.onclick=()=>exportPspWorkbook(sel());
    document.getElementById('csvBtn').onclick=()=>exportPspCSV(sel());
    upd();
  }
  function previewDay(d){
    const rows=STMT.days[d], T=dayTotals(rows);
    modal(pspSheetName(d),
      '<div class="row" style="margin-bottom:10px"><span class="chip matched"><span class="cd"></span>'+T.n+' '+t('psp_rows')+'</span>'+
      '<span class="faint sm">Credit <b class="mono">'+money(T.cr)+'</b> · Debit <b class="mono">'+money(T.db)+'</b> · '+
      t('psp_net')+' <b class="mono">'+money(T.net)+'</b></span></div>'+
      '<div class="tw" style="max-height:52vh;overflow:auto"><table><thead><tr><th class="n">Credit</th><th class="n">Debit</th></tr></thead><tbody>'+
      rows.map(r=>'<tr><td class="n">'+money(r[0])+'</td><td class="n">'+money(r[1])+'</td></tr>').join('')+
      '</tbody></table></div>',
      '<button class="btn" data-x>'+t('close')+'</button><button class="btn primary" id="pvCopy">'+t('copy')+'</button>');
    document.querySelector('[data-x]').onclick=closeModal;
    document.getElementById('pvCopy').onclick=()=>copyDay(d);
  }
}

function viewPspLedger(el){
  const P=pspSummary();
  const months=[...new Set(P.rows.map(r=>r.d.slice(0,7)))].reverse();
  let rows=P.rows.slice().reverse();
  if(S.filters.month) rows=rows.filter(r=>r.d.slice(0,7)===S.filters.month);
  el.innerHTML='<div class="grid" style="gap:14px">'+
   '<div class="card"><div class="card-b row">'+
    '<div><label class="fl">'+t('month')+'</label><select id="fMonth"><option value="">'+t('all')+'</option>'+
     months.map(m=>'<option value="'+m+'"'+(S.filters.month===m?' selected':'')+'>'+fmtMonth(m)+'</option>').join('')+'</select></div>'+
    '<div style="align-self:flex-end"><span class="faint sm">'+rows.length+' '+t('kpi_days')+'</span></div>'+
    '<div style="margin-inline-start:auto;align-self:flex-end"><button class="btn sm" id="expPsp">'+t('export_csv')+'</button></div>'+
   '</div></div>'+
   '<div class="card"><div class="tw" style="max-height:70vh;overflow:auto"><table class="act"><thead><tr>'+
    '<th>'+t('date')+'</th><th class="n">'+t('psp_rows')+'</th><th class="n">Credit</th><th class="n">Debit</th>'+
    '<th class="n">'+t('psp_net')+'</th><th>'+t('psp_src')+'</th><th></th></tr></thead><tbody>'+
    (rows.length? rows.map(r=>pspRow(r)).join('') : '<tr><td colspan="7"><div class="empty">'+t('psp_empty')+'</div></td></tr>')+
    '</tbody></table></div></div>'+
   (P.months.length? '<div class="card"><div class="card-h"><h3>'+t('mo_totals')+'</h3></div><div class="tw"><table><thead><tr>'+
    '<th>'+t('month')+'</th><th class="n">'+t('kpi_days')+'</th><th class="n">'+t('psp_txns')+'</th>'+
    '<th class="n">Credit</th><th class="n">Debit</th><th class="n">'+t('psp_net')+'</th></tr></thead><tbody>'+
    P.months.slice().reverse().map(m=>'<tr><td>'+fmtMonth(m.ym)+'</td><td class="n">'+m.days+'</td>'+
      '<td class="n">'+NF0.format(m.n)+'</td><td class="n">'+money(m.cr)+'</td>'+
      '<td class="n '+(m.db?'neg':'zero')+'">'+money(m.db)+'</td><td class="n"><b>'+money(m.net)+'</b></td></tr>').join('')+
    '</tbody></table></div></div>' : '')+
  '</div>';
  const fm=document.getElementById('fMonth');
  fm.onchange=()=>{ S.filters.month=fm.value; render(); };
  document.getElementById('expPsp').onclick=()=>{
    download('ReconDesk_PSP_074_commission.csv',
      toCSV([t('date'),t('psp_rows'),'Credit','Debit',t('psp_net'),t('psp_src'),t('recorded')],
        P.rows.map(r=>[r.d,r.n,r.cr,r.db,r.net,r.src||'',r.u||''])));
  };
  bindPspRows(el);
}

function viewPspAnalytics(el){
  const P=pspSummary();
  if(!P.rows.length){ el.innerHTML='<div class="card"><div class="empty">'+t('psp_empty')+'</div></div>'; return; }
  const dow=[0,1,2,3,4,5,6].map(i=>({i,n:0,v:0}));
  P.rows.forEach(r=>{ const k=new Date(r.d+'T00:00:00Z').getUTCDay(); dow[k].n++; dow[k].v+=r.net; });
  const dm=Math.max(1,...dow.map(x=>x.v));
  const top=P.rows.slice().sort((a,b)=>b.net-a.net).slice(0,10);
  el.innerHTML='<div class="grid" style="gap:16px">'+
   '<div class="card"><div class="card-h"><h3>'+t('psp_daily')+'</h3><span class="hint">'+t('psp_net_h')+'</span></div>'+
    '<div class="card-b"><div id="chPspDaily"></div></div></div>'+
   '<div class="split">'+
    '<div class="card"><div class="card-h"><h3>'+t('weekday')+'</h3></div><div class="card-b">'+
     dow.map(x=>'<div style="display:flex;align-items:center;gap:10px;margin-bottom:7px">'+
      '<span class="sm" style="width:74px">'+dowName(x.i)+'</span>'+
      '<div class="bar" style="flex:1"><span style="width:'+Math.max(0,x.v/dm*100)+'%;background:var(--brand)"></span></div>'+
      '<span class="mono sm" style="width:74px;text-align:end">'+compact(x.v)+'</span>'+
      '<span class="mono sm faint" style="width:30px;text-align:end">'+x.n+'</span></div>').join('')+
    '</div></div>'+
    '<div class="card"><div class="card-h"><h3>'+t('psp_topdays')+'</h3></div><div class="tw"><table><thead><tr>'+
     '<th>'+t('date')+'</th><th class="n">'+t('psp_rows')+'</th><th class="n">'+t('psp_net')+'</th></tr></thead><tbody>'+
     top.map(r=>'<tr><td>'+fmtDate(r.d)+'</td><td class="n">'+r.n+'</td><td class="n"><b>'+money(r.net)+'</b></td></tr>').join('')+
     '</tbody></table></div></div>'+
   '</div></div>';
  chartBars(document.getElementById('chPspDaily'), P.rows.map(r=>({k:r.d,v:r.net})), 'var(--brand)', true);
}

/* single-series bar chart */
function chartBars(host, pts, color, dense){
  if(!host) return;
  if(!pts.length){ host.innerHTML='<div class="empty">'+t('nothing')+'</div>'; return; }
  const W=Math.max(320,host.clientWidth||600), H=210, mT=12,mB=30,mL=62,mR=10;
  const iw=W-mL-mR, ih=H-mT-mB;
  const hi=Math.max(0,...pts.map(p=>p.v)), lo=Math.min(0,...pts.map(p=>p.v));
  const ticks=niceTicks(lo,hi,4), y0=ticks[0], y1=ticks[ticks.length-1];
  const Y=v=> mT+ih-((v-y0)/(y1-y0))*ih;
  const gw=iw/pts.length, bw=Math.max(1.5,Math.min(dense?7:26, gw-(dense?1:6)));
  const s=svg('svg',{class:'chart',viewBox:`0 0 ${W} ${H}`,width:'100%',height:H});
  ticks.forEach(v=>{ s.appendChild(svg('line',{class:v===0?'zl':'gl',x1:mL,x2:W-mR,y1:Y(v),y2:Y(v)}));
    const tx=svg('text',{x:mL-8,y:Y(v)+3,'text-anchor':'end'}); tx.textContent=compact(v); s.appendChild(tx); });
  const zy=Y(0);
  pts.forEach((p,i)=>{
    const x=mL+gw*i+(gw-bw)/2;
    const y=p.v>=0? Y(p.v):zy, h=Math.max(1.5,Math.abs(zy-Y(p.v)));
    const r=svg('rect',{x,y,width:bw,height:h,rx:Math.min(3,bw/2),fill:color});
    const lbl = p.k.length===7? fmtMonth(p.k) : fmtDate(p.k);
    r.addEventListener('mousemove',ev=>showTip('<b>'+lbl+'</b><div class="r"><span>'+t('psp_net')+'</span><b>'+money(p.v)+'</b></div>',ev));
    r.addEventListener('mouseleave',hideTip);
    s.appendChild(r);
  });
  const step=Math.ceil(pts.length/(dense?6:12));
  pts.forEach((p,i)=>{ if(i%step) return;
    const tx=svg('text',{x:mL+gw*i+gw/2,y:H-9,'text-anchor':'middle'});
    tx.textContent = p.k.length===7? monName(+p.k.slice(5,7)-1)+" '"+p.k.slice(2,4) : p.k.slice(5);
    s.appendChild(tx); });
  host.innerHTML=''; host.appendChild(s);
}
