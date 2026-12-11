
/* ==================================================================
   RECONCILE — merchant statement + bank statement -> one verdict
   Merchant side : Transaction Net Value summed by Statement Date.
   Bank side     : statement rows carrying "MID: n" where n is one of
                   the merchant numbers in the merchant statement,
                   netted Credit - Debit.
   Everything else is split into its own tab; internal own-account
   transfers are dropped entirely.
   ================================================================== */
const RX = {
  ins:  /;INS;/i,
  own:  /OWN\s*transfer/i,
  ipnfee:/IPN\s*BANK\s*FEE/i,
  fee:  /(statement posting|printing fees|account management|stamp duty|ledger fees|sms|commission on)/i,
  ext:  /(incoming domestic transfer|outgoing domestic transfer|ACH Transfer|CORP IPN|wire|swift)/i,
  upl:  /File\s*Uploading/i,
  cb:   /^\s*\|\s*\d{12,}\s*;/
};
const BUCKETS = ['psp','ins','cb','fees','ext','other'];

function classifyBankRow(desc, mid, msSet){
  if(mid) return msSet.has(mid) ? 'settlement' : 'psp';
  const s=String(desc||'');
  if(RX.ins.test(s))    return 'ins';
  if(RX.own.test(s))    return 'internal';
  if(RX.ipnfee.test(s)) return 'fees';
  if(RX.fee.test(s))    return 'fees';
  if(RX.ext.test(s))    return 'ext';
  if(RX.upl.test(s))    return 'cb';
  if(RX.cb.test(s))     return 'cb';
  return 'other';
}

/* ---------------------- merchant statement ---------------------- */
function readMerchant(parsed, fileName){
  let best=null;
  parsed.sheets.forEach(sh=>{
    for(let r=0;r<Math.min(40,sh.rows.length);r++){
      const c=sh.rows[r].map(x=>String(x==null?'':x).trim().toLowerCase());
      const net=c.indexOf('transaction net value'), sd=c.indexOf('statement date'), mn=c.indexOf('merchant number');
      if(net>=0&&sd>=0&&mn>=0){ best={sh,r,net,sd,mn,kind:'MS',
        st:c.indexOf('status'), nm:c.indexOf('merchant name')}; return; }
      const n2=c.indexOf('net_amount'), p2=c.indexOf('processing date'), m2=c.indexOf('merchant number');
      if(n2>=0&&p2>=0&&m2>=0 && !best){ best={sh,r,net:n2,sd:p2,mn:m2,kind:'TOOL',
        st:-1, nm:c.indexOf('merchant name')}; }
    }
  });
  if(!best) throw new Error('no_ms_header');
  const {sh,r,net,sd,mn,st,nm,kind}=best;
  const bySD={}, merchants=new Set(), statuses={};
  let n=0;
  for(let i=r+1;i<sh.rows.length;i++){
    const row=sh.rows[i];
    if(!row || row.every(x=>x===''||x==null)) continue;
    const d=normDate(row[sd]); if(!d) continue;
    bySD[d]=round2((bySD[d]||0)+num(row[net]));
    merchants.add(String(row[mn]).trim());
    if(st>=0){ const k=String(row[st]||'—'); statuses[k]=(statuses[k]||0)+1; }
    n++;
  }
  return { name:fileName, kind, bySD, merchants, statuses, rows:n,
           dates:Object.keys(bySD).sort(), sheet:sh.name };
}

/* ------------------------ bank statement ------------------------ */
function readBank(parsed, fileName, msSet){
  let best=null;
  parsed.sheets.forEach(sh=>{
    for(let r=0;r<Math.min(60,sh.rows.length);r++){
      const c=sh.rows[r].map(x=>String(x==null?'':x).trim().toLowerCase());
      const cr=c.indexOf('credit'), db=c.indexOf('debit'),
            tx=c.findIndex(x=>x.startsWith('transaction date'));
      if(cr>=0&&db>=0&&tx>=0){ best={sh,r,cr,db,tx,
        desc:c.indexOf('description'), ref:c.indexOf('transaction reference'),
        vd:c.findIndex(x=>x.startsWith('value date'))}; return; }
    }
  });
  if(!best) throw new Error('no_bank_header');
  const {sh,r,cr,db,tx,desc,ref,vd}=best;
  const days={}, items={}; BUCKETS.forEach(b=>items[b]=[]);
  let internal=0, internalAmt=0, total=0;
  const info={};
  sh.rows.slice(0,12).forEach(row=>row.forEach((c0,i)=>{
    const k=String(c0==null?'':c0).trim().replace(':','');
    if(/^(Account Number|Date From|Date To|Customer Name|Currency)$/i.test(k))
      info[k]=String(row[i+1]==null?'':row[i+1]).trim() || String(row[i+2]==null?'':row[i+2]).trim();
  }));
  for(let i=r+1;i<sh.rows.length;i++){
    const row=sh.rows[i];
    if(!row || row.every(x=>x===''||x==null)) continue;
    const d=normDate(row[tx]); if(!d) continue;
    const x=desc>=0? String(row[desc]||'') : '';
    const m=x.match(/MID:\s*(\d+)/);
    const mid=m?m[1]:null;
    const c=num(row[cr]), b=num(row[db]);
    total++;
    const bk=classifyBankRow(x, mid, msSet);
    if(bk==='internal'){ internal++; internalAmt+=c-b; continue; }
    if(bk==='settlement'){
      if(!days[d]) days[d]={n:0,cr:0,db:0};
      const a=days[d]; a.n++; a.cr+=c; a.db+=b;
    } else {
      items[bk].push({d, c, b, mid:mid||'', x, ref: ref>=0? String(row[ref]||''):'' ,
                      vd: vd>=0? normDate(row[vd])||'' : ''});
    }
  }
  Object.keys(days).forEach(d=>{ const a=days[d]; a.cr=round2(a.cr); a.db=round2(a.db); a.net=round2(a.cr-a.db); });
  return { name:fileName, days, items, internal, internalAmt:round2(internalAmt), total, info,
           dates:Object.keys(days).sort() };
}

/* -------------------------- the matcher --------------------------
   A bank day outside the merchant statement's own date range belongs
   to the neighbouring batch — it is reported as "not covered", not as
   a difference. Inside the range every bank day must be explained, so
   consecutive statement dates are accumulated until they equal it; a
   day that still cannot be made to match keeps the next statement
   date and reports the gap.
   ------------------------------------------------------------------ */
function matchDays(ms, bank){
  const sd=ms.dates.slice();
  const lo=sd[0], hi=sd[sd.length-1];
  const res=bank.dates.map(d=>({ d, bank:bank.days[d].net, rows:bank.days[d].n,
                                 msDates:[], merchant:null, diff:null,
                                 state:(d<lo||d>hi)?'edge':'open' }));
  let si=0;
  // pass 1 — exact, cumulative
  res.forEach(r=>{
    if(r.state!=='open') return;
    let acc=0, used=[], j=si;
    while(j<sd.length && Math.abs(acc-r.bank)>0.01){ acc=round2(acc+ms.bySD[sd[j]]); used.push(sd[j]); j++; }
    if(Math.abs(acc-r.bank)<=0.01 && used.length){
      si=j; r.msDates=used; r.merchant=acc; r.diff=0; r.state='matched';
    }
  });
  // pass 2 — whatever is still open inside the range is a real difference
  si=0;
  res.forEach(r=>{
    if(r.state==='matched'){ si+=r.msDates.length; return; }
    if(r.state!=='open') return;
    if(si<sd.length){
      r.msDates=[sd[si]]; r.merchant=ms.bySD[sd[si]];
      r.diff=round2(r.bank-r.merchant);
      r.state = Math.abs(r.diff)<=0.01 ? 'matched' : 'diff';
      si++;
    } else { r.state='edge'; }
  });
  const consumed=res.reduce((s,r)=>s+r.msDates.length,0);
  const leftover=sd.slice(consumed);
  return { rows:res, leftover, leftoverTotal: round2(leftover.reduce((s,k)=>s+ms.bySD[k],0)) };
}

/* ============================= VIEW ============================= */
let RC = { ms:null, bank:null, match:null, err:null, saved:false, wrote:0 };

function viewReconcile(el,R,sum){
  el.innerHTML='<div class="grid" style="gap:16px">'+
   '<div class="split">'+
     dropCard('rcMs','rcMsIn','.xlsx · .xls · .csv', t('rc_ms'), t('rc_ms_h'))+
     dropCard('rcBk','rcBkIn','.xls · .xlsx', t('rc_bank'), t('rc_bank_h'))+
   '</div>'+
   '<div id="rcOut"></div>'+
  '</div>';
  wireDrop('rcMs','rcMsIn', async f=>{
    setDrop('rcMs', t('psp_reading')+' '+f.name+'…');
    try{ RC.ms=readMerchant(await parseSpreadsheet(f), f.name); RC.err=null; RC.saved=false; }
    catch(e){ RC.ms=null; RC.err=e.message; }
    recompute();
  });
  wireDrop('rcBk','rcBkIn', async f=>{
    setDrop('rcBk', t('psp_reading')+' '+f.name+'…');
    try{ RC._bankFile=await parseSpreadsheet(f); RC._bankName=f.name; RC.err=null; RC.saved=false; }
    catch(e){ RC._bankFile=null; RC.err=e.message; }
    recompute();
  });
  paint();

  async function recompute(){
    if(RC._bankFile){
      try{ RC.bank=readBank(RC._bankFile, RC._bankName, RC.ms? RC.ms.merchants : new Set()); }
      catch(e){ RC.bank=null; RC.err=e.message; }
    }
    // the bank statement must belong to the account that is open
    const want=ACCOUNTS[S.acct].bank;
    if(RC.bank && want){
      const got=String(RC.bank.info['Account Number']||'').replace(/\s/g,'');
      if(got && got!==want){ RC.err='acct_mismatch'; RC.bank=null; RC.match=null; paint(); return; }
    }
    RC.match = (RC.ms&&RC.bank)? matchDays(RC.ms,RC.bank) : null;
    paint();
    if(RC.match && !RC.saved){ RC.saved=true; await autoRecord(); paint(); }
  }
  function paint(){
    setDrop('rcMs', RC.ms? fileLine(RC.ms.name, RC.ms.rows+' '+t('rc_txns')+' · '+RC.ms.dates.length+' '+t('rc_sdates')) : null);
    setDrop('rcBk', RC.bank? fileLine(RC.bank.name, (RC.bank.info['Account Number']||'')+' · '+RC.bank.total+' '+t('rc_txns')) : null);
    document.getElementById('rcOut').innerHTML = RC.err? errCard(RC.err) : (RC.match? resultHTML() : hintCard());
    bindResult();
  }
}
function dropCard(id, inp, accept, title, hint){
  return '<div class="card"><div class="card-h"><h3>'+esc(title)+'</h3><span class="hint">'+esc(hint)+'</span></div>'+
   '<div class="card-b"><div id="'+id+'" class="dropz">'+dropInner(accept)+'</div>'+
   '<input type="file" id="'+inp+'" accept=".xls,.xlsx,.csv" hidden></div></div>';
}
function dropInner(accept){
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" style="width:26px;height:26px;opacity:.5"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5-5 5 5M12 5v13"/></svg>'+
   '<div style="margin-top:6px;font-weight:600;font-size:12.5px">'+t('psp_drop')+'</div>'+
   '<div class="faint sm" style="margin-top:2px">'+esc(accept)+'</div>';
}
function fileLine(name, sub){
  return '<div style="font-weight:600;font-size:12.5px;word-break:break-all">'+esc(name)+'</div>'+
         '<div class="faint sm mono" style="margin-top:3px">'+esc(sub)+'</div>'+
         '<div class="faint sm" style="margin-top:6px">'+t('rc_replace')+'</div>';
}
function setDrop(id, html){
  const el=document.getElementById(id); if(!el) return;
  if(html===null) return;
  el.innerHTML = typeof html==='string' && html.indexOf('<')<0
    ? '<div class="faint sm">'+esc(html)+'</div>' : html;
  el.classList.toggle('filled', typeof html==='string' && html.indexOf('<div style="font-weight')===0);
}
function wireDrop(id, inpId, onFile){
  const z=document.getElementById(id), inp=document.getElementById(inpId);
  if(!z) return;
  z.onclick=()=>inp.click();
  z.ondragover=e=>{ e.preventDefault(); z.style.borderColor='var(--brand)'; };
  z.ondragleave=()=>z.style.borderColor='';
  z.ondrop=e=>{ e.preventDefault(); z.style.borderColor=''; if(e.dataTransfer.files[0]) onFile(e.dataTransfer.files[0]); };
  inp.onchange=()=>{ if(inp.files[0]) onFile(inp.files[0]); };
}
function hintCard(){
  return '<div class="card"><div class="empty">'+t('rc_waiting')+'</div></div>';
}
function errCard(code){
  const k = code==='acct_mismatch'? 'rc_err_acct'
          : code==='no_ms_header'? 'rc_err_ms' : code==='no_bank_header'? 'rc_err_bank'
          : code==='not_ole2'||code==='not_zip'? 'psp_err_format' : 'psp_err_read';
  return '<div class="card"><div class="card-b"><div class="note" style="border-inline-start-color:var(--st-break)">'+t(k)+'</div></div></div>';
}

function resultHTML(){
  const M=RC.match, B=RC.bank, S2=RC.ms;
  const matched=M.rows.filter(r=>r.state==='matched');
  const diffs  =M.rows.filter(r=>r.state==='diff');
  const edges  =M.rows.filter(r=>r.state==='edge');
  const covered=matched.concat(diffs);
  const totB=round2(covered.reduce((s,r)=>s+r.bank,0));
  const totM=round2(covered.reduce((s,r)=>s+(r.merchant||0),0));
  const diff=round2(totB-totM);
  const allOk = diffs.length===0 && Math.abs(diff)<=0.01 && matched.length>0;

  const counts={}; let itemsTotal=0;
  BUCKETS.forEach(b=>{ const L=B.items[b]; counts[b]=[L.length, round2(L.reduce((s,i)=>s+i.c-i.b,0))]; itemsTotal+=L.length; });

  return '<div class="grid" style="gap:16px">'+
  '<div class="card" style="border-color:'+(allOk?'color-mix(in srgb,var(--st-matched) 45%,transparent)':'color-mix(in srgb,var(--st-break) 45%,transparent)')+'">'+
   '<div class="card-b" style="display:flex;gap:26px;align-items:center;flex-wrap:wrap">'+
    '<div style="flex:1;min-width:230px">'+
      '<div class="k" style="font-size:10px;letter-spacing:.1em;text-transform:uppercase;color:var(--ink-faint);font-weight:600">'+t('rc_verdict')+'</div>'+
      '<div class="vbig" style="border:0;background:none;padding:0;margin-top:4px">'+
        '<div class="v '+(allOk?'zero':'neg')+'" style="font-size:34px;margin:0">'+(allOk? t('rc_ok') : money(Math.abs(diff)))+'</div>'+
        '<div class="exp">'+(allOk
            ? t('rc_ok_h',{n:matched.length})+(edges.length? ' '+t('rc_edges',{n:edges.length}) : '')
            : (covered.length===0? t('rc_nopair')
               : t('rc_diff_h',{n:diffs.length})))+'</div>'+
      '</div></div>'+
    '<div class="f3" style="flex:2;min-width:300px;gap:10px">'+
      miniStat(t('merchant'), money(totM), S2.dates.length+' '+t('rc_sdates'))+
      miniStat(t('bank'), money(totB), covered.length+' '+t('rc_bdays'))+
      miniStat(t('variance'), money(diff), Math.abs(diff)<=0.01? t('var_none'):t('rc_check'), Math.abs(diff)>0.01)+
    '</div>'+
   '</div>'+
   '<div class="help"><span>'+(RC.saved? t('rc_autosaved',{n:RC.wrote}) : '')+'</span></div>'+
  '</div>'+

  '<div class="card"><div class="card-h"><h3>'+t('rc_byday')+'</h3>'+
    '<div style="flex:1"></div>'+
    '<button class="btn sm" id="rcOpenLedger">'+t('rc_open_ledger')+'</button>'+
    '<button class="btn primary sm" id="rcXlsx">'+t('rc_export')+'</button></div>'+
   '<div class="tw"><table class="rt"><thead><tr>'+
    '<th>'+t('rc_bankday')+'</th><th class="n">'+t('rc_rows')+'</th><th class="n">'+t('bank')+'</th>'+
    '<th>'+t('rc_msdates')+'</th><th class="n">'+t('merchant')+'</th><th class="n">'+t('variance')+'</th><th>'+t('status')+'</th>'+
    '</tr></thead><tbody>'+
    M.rows.map(r=>'<tr class="'+(r.state==='diff'?'sev-break':'')+'">'+
      '<td><span class="cv">'+fmtDate(r.d)+'</span></td>'+
      '<td class="n"><span class="cv">'+r.rows+'</span></td>'+
      '<td class="n"><span class="cv mono">'+money(r.bank)+'</span></td>'+
      '<td><span class="cv faint sm">'+(r.msDates.length? r.msDates.map(fmtDate).join('  +  ') : t('rc_outside'))+'</span></td>'+
      '<td class="n"><span class="cv mono">'+(r.merchant!==null? money(r.merchant):'—')+'</span></td>'+
      '<td class="n"><span class="cv">'+(r.state==='matched'? '<span class="zero">0.00</span>'
          : r.state==='diff'? '<span class="side '+(r.diff>0?'b':'m')+'">'+(r.diff>0?'B':'M')+'</span><span class="vamt neg">'+money(Math.abs(r.diff))+'</span>'
          : '—')+'</span></td>'+
      '<td><span class="cv">'+(r.state==='matched'
          ? '<span class="chip matched"><span class="cd"></span>'+t('matched')+'</span>'
          : r.state==='diff'
          ? '<span class="chip break"><span class="cd"></span>'+t('rc_mismatch')+'</span>'
          : '<span class="chip pending"><span class="cd"></span>'+t('rc_nocover')+'</span>')+'</span></td>'+
      '</tr>').join('')+
    (M.leftover.length? '<tr><td colspan="7"><span class="cv faint sm">'+
       t('rc_leftover',{n:M.leftover.length})+' — '+M.leftover.map(fmtDate).join(', ')+
       ' · <b class="mono">'+money(M.leftoverTotal)+'</b></span></td></tr>' : '')+
   '</tbody></table></div></div>'+

  '<div class="card"><div class="card-h"><h3>'+t('rc_items')+'</h3>'+
    '<span class="hint">'+t('rc_items_h')+'</span></div>'+
   '<div class="tw"><table><thead><tr><th>'+t('rc_tab')+'</th><th class="n">'+t('rc_rows')+'</th>'+
    '<th class="n">'+t('amount')+'</th><th>'+t('rc_what')+'</th></tr></thead><tbody>'+
    BUCKETS.map(b=>counts[b][0]? '<tr><td><b>'+t('rcb_'+b)+'</b></td><td class="n">'+counts[b][0]+'</td>'+
      '<td class="n mono">'+money(counts[b][1])+'</td><td class="faint sm">'+t('rch_'+b)+'</td></tr>':'').join('')+
    (itemsTotal? '' : '<tr><td colspan="4"><div class="empty">'+t('nothing')+'</div></td></tr>')+
   '</tbody></table></div>'+
   '<div class="help"><span>'+t('rc_internal',{n:B.internal, v:money(Math.abs(B.internalAmt))})+'</span></div>'+
  '</div>'+

  (Object.keys(S2.statuses).length? '<div class="card"><div class="card-h"><h3>'+t('rc_ms_status')+'</h3>'+
    '<span class="hint">'+t('rc_ms_status_h')+'</span></div><div class="tw"><table><thead><tr>'+
    '<th>'+t('status')+'</th><th class="n">'+t('rc_txns')+'</th></tr></thead><tbody>'+
    Object.keys(S2.statuses).sort((a,b)=>S2.statuses[b]-S2.statuses[a]).map(k=>
      '<tr><td>'+esc(k)+'</td><td class="n mono">'+NF0.format(S2.statuses[k])+'</td></tr>').join('')+
    '</tbody></table></div></div>' : '')+
  '</div>';
}
function miniStat(k,v,m,alarm){
  return '<div class="kpi'+(alarm?' alarm':'')+'" style="padding:11px 13px"><div class="k">'+esc(k)+'</div>'+
   '<div class="v" style="font-size:18px">'+v+'</div><div class="m">'+esc(m)+'</div></div>';
}
function bindResult(){
  const x=document.getElementById('rcXlsx'); if(x) x.onclick=exportReconWorkbook;
  const l=document.getElementById('rcOpenLedger'); if(l) l.onclick=()=>{ S.view='ledger'; render(); };
}

/* --------- the days go into the ledger the moment both files land --------- */
async function autoRecord(){
  if(!RC.ms||!RC.bank) return;
  // A bank day outside the merchant statement's range is only partly
  // understood: the merchant-number list that separates settlement from
  // PSP comes from that statement, so its settlement net would be wrong.
  // Those days are left for the upload that carries their own statement.
  const usable=new Set(RC.match.rows.filter(r=>r.state!=='edge').map(r=>r.d));
  const dates=Array.from(new Set([...RC.ms.dates, ...RC.bank.dates])).sort();
  let n=0;
  for(const d of dates){
    const mv = RC.ms.bySD[d];
    const bv = (RC.bank.days[d] && usable.has(d))? RC.bank.days[d].net : undefined;
    if(mv===undefined && bv===undefined) continue;
    const cur = rowsFor(S.acct).find(r=>r.d===d) || {};
    const nm = mv!==undefined? mv : (cur.m===undefined? null : cur.m);
    const nb = bv!==undefined? bv : (cur.b===undefined? null : cur.b);
    if(nm===(cur.m??null) && nb===(cur.b??null)) continue;   // nothing new for this day
    await saveDay(S.acct, d, { m:nm, b:nb, c:cur.c||'' });
    n++;
  }
  RC.wrote=n;
  toast(n? t('rc_recorded',{n}) : t('rc_already'));
}

/* --------------- the export workbook, in his own layout ---------------
   The first tab reproduces the master reconciliation sheet column for
   column; the tool's own settlement reading is added after Comment so
   the original seven columns stay exactly as they were.
   ---------------------------------------------------------------------- */
const MON_ABBR=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
function dmy(d){ const[y,mo,dd]=d.split('-'); return dd+'-'+MON_ABBR[+mo-1]+'-'+y; }
function higherLabel(mv,bv){
  if(mv==null&&bv==null) return 'No Data';
  if(bv==null) return 'Missing Bank';
  if(mv==null) return 'Missing Merchant';
  const df=round2(mv-bv);
  if(Math.abs(df)<=S.cfg.tol) return 'Equal';
  return df>0? 'Merchant Statement' : 'Bank Statement';
}
function higherPhrase(d,mv,bv){
  if(mv==null&&bv==null) return 'لا توجد بيانات';
  if(bv==null) return 'بيان البنك غير متوفر';
  if(mv==null) return 'بيان الميرشنت غير متوفر';
  const df=round2(mv-bv);
  if(Math.abs(df)<=S.cfg.tol) return 'Equal في '+dmy(d);
  return (df>0? 'Merchant أعلى في ' : 'Bank أعلى في ')+dmy(d);
}
function exportReconWorkbook(){
  if(!RC.match) return;
  const B=RC.bank, A=ACCOUNTS[S.acct];
  // run the engine over the whole ledger so a day that closes later says so
  const R=reconcile(rowsFor(S.acct), S.cfg);
  const byDate={}; R.days.forEach(x=>byDate[x.d]=x);
  const span=Array.from(new Set([...RC.ms.dates, ...B.dates])).sort();
  const from=span[0], to=span[span.length-1];
  const rows=R.days.filter(x=>x.d>=from && x.d<=to);

  const sheets=[];
  sheets.push({ name:'Reconciliation', colStyle:[1,2,2,2,0,0,0,0,0], rows:[
    ['Date','Merchant Statement','Bank Statement ',
     'Difference Between Bank & Merchant Statement',
     'Higher Bank & Merchant Statement','Date Bank & Merchant Statement','Comment',
     'Settlement status','Settled against'],
    ...rows.map(x=>[ x.d,
        x.m==null? '' : x.m,
        x.b==null? '' : x.b,
        x.diff==null? '' : x.diff,
        higherLabel(x.m,x.b),
        higherPhrase(x.d,x.m,x.b),
        x.c||'',
        x.status==='matched'?'Matched': x.status==='timing'?'Closed by a later day'
          : x.status==='pending'?'Still open': x.status==='break'?'Unreconciled break':'No data',
        x.links.length? x.links.map(l=>dmy(l.d)).join(' , ') : '' ]),
  ]});
  const hdr=['Credit','Debit','Date','Value date','MID','Description','Bank reference'];
  BUCKETS.forEach(b=>{
    const L=B.items[b]; if(!L.length) return;
    sheets.push({ name:TAB_NAME[b], colStyle:[2,2,1,1,0,0,0],
      rows:[hdr, ...L.slice().sort((a,c)=>a.d<c.d?-1:1).map(i=>[i.c,i.b,i.d,i.vd,i.mid,i.x,i.ref])]});
  });
  const blob=buildXLSX(sheets);
  const fn='REC BM '+A.en.replace(/ Settlement$/,'')+' '+dmy(from)+' to '+dmy(to)+' ACC '+A.code+'.xlsx';
  if(!IS_HOSTED){ saveBlob(fn, blob); toast(t('saved')); return; }
  (async()=>{
    let dl=null; try{ dl=await window.claude.use('downloads'); }catch(e){}
    if(dl){ try{ await dl.save({filename:fn, data:await blob.arrayBuffer()}); toast(t('saved')); return; }
            catch(e){ if(e&&e.code==='declined') return; } }
    const parts=[toCSV(sheets[0].rows[0], sheets[0].rows.slice(1))];
    BUCKETS.forEach(b=>{ const L=B.items[b]; if(!L.length) return;
      parts.push(''); parts.push('# '+TAB_NAME[b]);
      parts.push(toCSV(hdr, L.map(i=>[i.c,i.b,i.d,i.vd,i.mid,i.x,i.ref]))); });
    download(fn.replace(/\.xlsx$/,'.csv'), parts.join('\r\n'));
  })();
}
const TAB_NAME = { psp:'PSP', ins:'INS', cb:'Chargebacks', fees:'Bank Fees',
                   ext:'External Transfers', other:'Other' };
