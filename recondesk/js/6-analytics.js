
/* ============================ ANALYTICS ============================ */
function viewAnalytics(el,R,sum){
  const mo=monthlyRollup(R), yr=yearlyRollup(R);
  const dow=[0,1,2,3,4,5,6].map(i=>({i,n:0,m:0,diff:0,brk:0}));
  R.days.forEach(d=>{ if(d.diff===null) return;
    const k=new Date(d.d+'T00:00:00Z').getUTCDay();
    dow[k].n++; dow[k].m+=d.m||0; dow[k].diff+=Math.abs(d.diff); if(d.status==='break')dow[k].brk++; });
  const dowMax=Math.max(1,...dow.map(x=>x.m));
  const top=R.days.filter(d=>d.diff!==null&&Math.abs(d.diff)>0.01)
    .sort((a,b)=>Math.abs(b.diff)-Math.abs(a.diff)).slice(0,12);
  const misMax=Math.max(1,...mo.map(m=>m.missing));

  el.innerHTML='<div class="grid" style="gap:16px">'+

  '<div class="card"><div class="card-h"><h3>'+t('yr_totals')+'</h3></div><div class="tw"><table><thead><tr>'+
   '<th>'+t('year')+'</th><th class="n">'+t('kpi_days')+'</th><th class="n">'+t('merchant')+'</th><th class="n">'+t('bank')+'</th>'+
   '<th class="n">'+t('variance')+'</th><th class="n">'+t('brk')+'</th><th class="n">'+t('kpi_missing')+'</th></tr></thead><tbody>'+
   yr.map(y=>'<tr><td><b>'+y.y+'</b></td><td class="n">'+y.days+'</td><td class="n">'+money0(y.m)+'</td>'+
     '<td class="n">'+money0(y.b)+'</td><td class="n '+(y.diff>0?'pos':y.diff<0?'neg':'zero')+'">'+money(y.diff)+'</td>'+
     '<td class="n">'+(y.brk||'—')+'</td><td class="n">'+(y.missing||'—')+'</td></tr>').join('')+
   '<tr style="border-top:2px solid var(--line-strong)"><td><b>'+t('totals')+'</b></td>'+
   '<td class="n"><b>'+yr.reduce((s,y)=>s+y.days,0)+'</b></td>'+
   '<td class="n"><b>'+money0(sum.totalM)+'</b></td><td class="n"><b>'+money0(sum.totalB)+'</b></td>'+
   '<td class="n"><b>'+money(sum.net)+'</b></td><td class="n"><b>'+sum.agedCount+'</b></td>'+
   '<td class="n"><b>'+sum.missingBank+'</b></td></tr></tbody></table></div></div>'+

  '<div class="card"><div class="card-h"><h3>'+t('mo_totals')+'</h3><span class="hint">'+t('matchrate')+'</span></div>'+
   '<div class="tw"><table><thead><tr><th>'+t('month')+'</th><th class="n">'+t('kpi_days')+'</th>'+
   '<th class="n">'+t('merchant')+'</th><th class="n">'+t('bank')+'</th><th class="n">'+t('variance')+'</th>'+
   '<th style="min-width:120px">'+t('ch_status')+'</th><th class="n">'+t('matchrate')+'</th></tr></thead><tbody>'+
   mo.slice().reverse().map(m=>{
     const ok=m.matched+m.timing, tot=m.days||1;
     return '<tr><td>'+fmtMonth(m.ym)+'</td><td class="n">'+m.days+'</td>'+
     '<td class="n">'+money0(m.m)+'</td><td class="n">'+money0(m.b)+'</td>'+
     '<td class="n '+(m.diff>0?'pos':m.diff<0?'neg':'zero')+'">'+money(m.diff)+'</td>'+
     '<td>'+barMix({matched:m.matched,timing:m.timing,pending:m.pending,break:m.brk})+'</td>'+
     '<td class="n">'+(ok/tot*100).toFixed(0)+'%</td></tr>'; }).join('')+
   '</tbody></table></div><div class="card-b" style="border-top:1px solid var(--line)">'+legendStatus()+'</div></div>'+

  '<div class="card"><div class="card-h"><h3>'+t('calendar')+'</h3><span class="hint">'+t('ch_status')+'</span></div>'+
   '<div class="card-b" style="overflow-x:auto">'+heatmap(R.days)+
   '<div style="margin-top:12px">'+legendStatus()+'</div></div></div>'+

  '<div class="split">'+
   '<div class="card"><div class="card-h"><h3>'+t('weekday')+'</h3></div><div class="card-b">'+
    dow.map(x=>'<div style="display:flex;align-items:center;gap:10px;margin-bottom:7px">'+
      '<span class="sm" style="width:74px">'+dowName(x.i)+'</span>'+
      '<div class="bar" style="flex:1"><span style="width:'+(x.m/dowMax*100)+'%;background:var(--s-merchant)"></span></div>'+
      '<span class="mono sm" style="width:66px;text-align:end">'+compact(x.m)+'</span>'+
      '<span class="mono sm faint" style="width:34px;text-align:end">'+x.n+'</span></div>').join('')+
    '<div class="faint sm" style="margin-top:6px">'+t('kpi_vol')+' · '+t('entries')+'</div></div></div>'+

   '<div class="card"><div class="card-h"><h3>'+t('reliability')+'</h3><span class="hint">'+t('ch_delivery_h')+'</span></div><div class="card-b">'+
    mo.map(m=>'<div style="display:flex;align-items:center;gap:10px;margin-bottom:7px">'+
      '<span class="sm" style="width:88px">'+fmtMonth(m.ym)+'</span>'+
      '<div class="bar" style="flex:1"><span style="width:'+(m.missing/misMax*100)+'%;background:var(--st-pending)"></span></div>'+
      '<span class="mono sm" style="width:30px;text-align:end">'+(m.missing||'—')+'</span></div>').join('')+
   '</div></div>'+
  '</div>'+

  '<div class="card"><div class="card-h"><h3>'+t('topvar')+'</h3></div><div class="tw"><table><thead><tr>'+
   '<th>'+t('date')+'</th><th class="n">'+t('merchant')+'</th><th class="n">'+t('bank')+'</th>'+
   '<th class="n">'+t('difference')+'</th><th>'+t('status')+'</th><th>'+t('settled_via')+'</th></tr></thead><tbody>'+
   top.map(d=>'<tr class="'+(d.status==='break'?'sev-break':'')+'"><td>'+fmtDate(d.d)+'</td>'+
     '<td class="n">'+money(d.m)+'</td><td class="n">'+money(d.b)+'</td>'+
     '<td class="n '+(d.diff>0?'pos':'neg')+'"><b>'+money(d.diff)+'</b></td>'+
     '<td>'+chip(d.status)+'</td><td class="faint sm">'+(d.links.length?d.links.map(l=>fmtDate(l.d)).join(', '):'—')+'</td></tr>').join('')+
   '</tbody></table></div></div>'+
  '</div>';
}

/* ============================== ENTRY ============================== */
let PENDING_DATE=null;
function openEntry(date){ PENDING_DATE=date; S.view='entry'; render(); window.scrollTo(0,0); }

function varianceReadout(day){
  if(!day || day.diff===null)
    return {cls:'zero', val:'—', exp:t('var_exp_nodata'), st:null};
  const up=day.diff>0, abs=Math.abs(day.diff);
  if(Math.abs(day.diff)<=S.cfg.tol)
    return {cls:'zero', val:money(0), exp:t('var_zero'), st:'matched'};
  const side = up? t('m_higher') : t('b_higher');
  let exp;
  if(day.kind==='missing_bank') exp=t('var_exp_nb');
  else if(day.status==='timing') exp=t('var_exp_timing',{d: day.links.map(l=>fmtDate(l.d)).join(', ')});
  else if(day.status==='pending') exp=t('var_exp_pending',{n:S.cfg.window});
  else if(day.status==='break')   exp=t('var_exp_break',{n:S.cfg.window});
  else exp='';
  return {cls: up?'pos':'neg', val:money(abs), exp: side+' — '+exp, st:day.status};
}

function viewEntry(el,R,sum){
  const rows=rowsFor(S.acct);
  const date = PENDING_DATE || (()=>{ const last=R.lastDate; return last? addDaysISO(last,1) : todayISO(); })();
  const ex = rows.find(r=>r.d===date)||{};
  const recent = R.days.slice(-40).reverse();

  el.innerHTML='<div class="grid" style="gap:16px">'+

  '<div class="card"><div class="card-h"><h3>'+t('quick')+'</h3>'+
    '<span class="hint">'+t('quick_h')+'</span></div>'+
   '<div class="card-b"><div class="split" style="align-items:stretch">'+
    '<div>'+
      '<label class="fl">'+t('entry_date')+'</label><input type="date" id="eD" value="'+date+'">'+
      '<div class="f2" style="margin-top:12px">'+
        '<div><label class="fl">'+t('entry_m')+'</label><input type="number" step="0.01" id="eM" value="'+(ex.m??'')+'" placeholder="0.00"></div>'+
        '<div><label class="fl">'+t('entry_b')+'</label><input type="number" step="0.01" id="eB" value="'+(ex.b??'')+'" placeholder="0.00"></div>'+
      '</div>'+
      '<div class="row" style="margin-top:10px">'+
        '<label class="sm"><input type="checkbox" id="eNB" style="width:auto" '+(ex.b===null&&ex.m!=null?'checked':'')+'> '+t('entry_nb')+'</label>'+
        '<label class="sm"><input type="checkbox" id="eNM" style="width:auto" '+(ex.m===null&&ex.b!=null?'checked':'')+'> '+t('entry_nm')+'</label>'+
      '</div>'+
      '<div style="margin-top:12px"><label class="fl">'+t('comment')+'</label><input type="text" id="eC" value="'+esc(ex.c||'')+'"></div>'+
      '<div class="row" style="margin-top:14px">'+
        '<button class="btn primary" id="eSave">'+t('save')+'</button>'+
        (ex.d?'<button class="btn danger" id="eDel">'+t('del')+'</button>':'')+
        '<span class="faint sm" id="eStamp">'+(ex.u?t('audit')+' '+t('by')+' '+esc(ex.u):'')+'</span>'+
      '</div>'+
    '</div>'+
    '<div class="vbig" id="ePrev"></div>'+
   '</div></div></div>'+

  recordTable(recent, R, {addRow:false, maxHeight:'58vh'})+

  '<details class="card"><summary class="card-h" style="cursor:pointer;list-style:none">'+
    '<h3>'+t('paste_more')+'</h3><span class="hint">'+t('bulk_h')+'</span></summary>'+
   '<div class="card-b">'+
    '<textarea id="bulkTa" rows="7" placeholder="2026-09-07, 8450120.35, 8450120.35&#10;2026-09-08, 7112400.00, 7100000.00" style="font-family:IBM Plex Mono,monospace;font-size:12px"></textarea>'+
    '<div class="row" style="margin-top:10px"><button class="btn" id="bulkBtn">'+t('bulk_import')+'</button>'+
    '<span class="faint sm" id="bulkInfo"></span></div>'+
    '<div class="note" style="margin-top:12px">'+t('entry_nb')+': <span class="mono">2026-09-09, 5000000, -</span></div>'+
   '</div></details>'+
  '</div>';

  const gv=id=>document.getElementById(id);
  const readForm=()=>{
    const nb=gv('eNB').checked, nm=gv('eNM').checked;
    return { d:gv('eD').value,
      m: nm? null : (gv('eM').value.trim()===''? null : +gv('eM').value),
      b: nb? null : (gv('eB').value.trim()===''? null : +gv('eB').value),
      c: gv('eC').value };
  };
  const preview=()=>{
    const f=readForm(); const box=gv('ePrev');
    let day=null;
    if(f.d){
      const base=rowsFor(S.acct).filter(x=>x.d!==f.d);
      base.push({d:f.d,m:f.m,b:f.b,c:f.c}); base.sort((a,b)=>a.d<b.d?-1:1);
      day=reconcile(base,S.cfg).days.find(x=>x.d===f.d);
    }
    const v=varianceReadout(day);
    box.innerHTML='<div class="k">'+t('variance')+'</div>'+
      '<div class="v '+v.cls+'">'+v.val+'</div>'+
      '<div class="exp">'+esc(v.exp)+'</div>'+
      (v.st? '<div class="foot">'+chip(v.st)+
        (day&&day.links.length? '<span class="faint sm">'+t('settled_short')+' '+day.links.map(l=>fmtDate(l.d)).join(', ')+'</span>':'')+
        '</div>' : '');
  };
  ['eD','eM','eB','eNB','eNM','eC'].forEach(id=>{ const e=gv(id); if(e) e.oninput=e.onchange=preview; });
  ['eM','eB','eC'].forEach(id=>{ const e=gv(id); if(e) e.onkeydown=ev=>{ if(ev.key==='Enter'){ev.preventDefault(); gv('eSave').click();} }; });
  gv('eNB').onchange=()=>{ gv('eB').disabled=gv('eNB').checked; preview(); };
  gv('eNM').onchange=()=>{ gv('eM').disabled=gv('eNM').checked; preview(); };
  gv('eB').disabled=gv('eNB').checked; gv('eM').disabled=gv('eNM').checked;
  preview();

  gv('eSave').onclick=async()=>{
    const f=readForm();
    if(!f.d){ toast(t('entry_date'),true); return; }
    await saveDay(S.acct,f.d,{m:f.m,b:f.b,c:f.c});
    PENDING_DATE=null; toast(t('saved')); render();
  };
  const del=gv('eDel'); if(del) del.onclick=async()=>{ await deleteDay(S.acct,gv('eD').value); PENDING_DATE=null; toast(t('deleted')); render(); };

  bindRecordTable(el, R);

  const parseBulk=txt=>{
    const out=[];
    txt.split(/\r?\n/).forEach(raw=>{
      let ln=raw, prev;
      do{ prev=ln; ln=ln.replace(/(\d),(\d{3})(?=\D|$)/g,'$1$2'); }while(ln!==prev);
      const p=(/[\t;]/.test(ln)? ln.split(/[\t;]/) : ln.split(',')).map(s=>s.trim()).filter((s,i)=>i<4);
      if(p.length<2) return;
      let d=p[0].replace(/\//g,'-');
      const md=d.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
      if(md) d=md[3]+'-'+md[2].padStart(2,'0')+'-'+md[1].padStart(2,'0');
      if(!/^\d{4}-\d{2}-\d{2}$/.test(d)) return;
      const num=s=>{ if(s===undefined) return null; s=String(s).replace(/[,\s]/g,'');
        if(s===''||s==='-'||/^n\/?a$/i.test(s)) return null; const v=parseFloat(s); return isNaN(v)?null:v; };
      out.push({d, m:num(p[1]), b:num(p[2]), c:p[3]||''});
    });
    return out;
  };
  const ta=gv('bulkTa');
  if(ta){
    ta.oninput=()=>{ const n=parseBulk(ta.value).length; gv('bulkInfo').textContent = n? t('rows_ready',{n}) : ''; };
    gv('bulkBtn').onclick=async()=>{
      const list=parseBulk(ta.value);
      if(!list.length){ toast(t('nothing'),true); return; }
      for(const x of list) await saveDay(S.acct,x.d,{m:x.m,b:x.b,c:x.c});
      ta.value=''; toast(t('imported',{n:list.length})); render();
    };
  }
}

/* ============================= SETTINGS ============================= */
function viewSettings(el,R,sum){
  const psp=isPsp(S.acct), P=psp? pspSummary():null;
  const ovCount = psp? P.rows.length : Object.keys(S.overrides[S.acct]||{}).length;
  const dayCount = psp? P.rows.length : sum.daysCovered;
  el.innerHTML='<div class="grid" style="gap:16px" >'+
  '<div class="split">'+
   '<div class="card"><div class="card-h"><h3>'+t('settings')+'</h3></div><div class="card-b">'+
    '<label class="fl">'+t('win')+'</label>'+
    '<div class="row"><input type="range" id="sW" min="1" max="10" value="'+S.cfg.window+'" style="flex:1">'+
    '<b class="mono" id="sWv" style="width:60px;text-align:end">'+S.cfg.window+' '+t('days')+'</b></div>'+
    '<div class="faint sm" style="margin-top:5px">'+t('win_h')+'</div>'+
    '<div style="margin-top:16px"><label class="fl">'+t('tol')+'</label><input type="number" step="0.01" id="sT" value="'+S.cfg.tol+'">'+
    '<div class="faint sm" style="margin-top:5px">'+t('tol_h')+'</div></div>'+
    '<div style="margin-top:16px"><label class="fl">'+t('initials')+'</label><input type="text" id="sI" maxlength="8" value="'+esc(S.initials)+'">'+
    '<div class="faint sm" style="margin-top:5px">'+t('initials_h')+'</div></div>'+
    '<div class="row" style="margin-top:16px"><button class="btn primary" id="sSave">'+t('save')+'</button></div>'+
   '</div></div>'+

   '<div class="card"><div class="card-h"><h3>'+t('export')+'</h3></div><div class="card-b">'+
    '<div class="row"><button class="btn" id="x1">'+t('export_csv')+'</button>'+
    '<button class="btn" id="x2">'+t('export_all')+'</button></div>'+
    '<div class="note" style="margin-top:14px">'+
      '<div><b>'+t('kpi_days')+':</b> <span class="mono">'+dayCount+'</span></div>'+
      '<div><b>'+t('recorded')+':</b> <span class="mono">'+ovCount+'</span></div>'+
      '<div><b>'+(S.db?t('shared'):t('local'))+'</b></div>'+
    '</div>'+
    '<div style="margin-top:18px"><div class="eyebrow">'+t('backup')+'</div>'+
     '<div class="faint sm" style="margin:6px 0 10px">'+t('backup_h')+'</div>'+
     '<div class="row"><button class="btn" id="bkDl">'+t('backup_dl')+'</button>'+
     '<button class="btn" id="bkUp">'+t('backup_up')+'</button>'+
     '<input type="file" id="bkFile" accept=".json" hidden></div></div>'+
    '<div style="margin-top:18px"><div class="eyebrow" style="color:var(--st-break)">'+t('danger')+'</div>'+
     '<div class="faint sm" style="margin:6px 0 10px">'+t('reset_h')+'</div>'+
     '<button class="btn danger" id="sReset">'+t('reset')+'</button></div>'+
   '</div></div>'+
  '</div>'+

  '<div class="card"><div class="card-h"><h3>'+t('all_accts')+'</h3></div><div class="tw"><table><thead><tr>'+
   '<th>'+t('overview')+'</th><th>ACC</th><th class="n">'+t('kpi_days')+'</th><th class="n">'+t('recorded')+'</th></tr></thead><tbody>'+
   ACCT_ORDER.map(a=>{
     let days, rec;
     if(isPsp(a)){ const P=pspSummary(); days=P.rows.length; rec=P.rows.length; }
     else { const rr=reconcile(rowsFor(a),S.cfg);
            days=rr.days.filter(d=>d.diff!==null).length; rec=Object.keys(S.overrides[a]||{}).length; }
     return '<tr><td><b>'+esc(acctName(a))+'</b><div class="faint sm">'+esc(acctSub(a))+'</div></td>'+
     '<td class="mono">'+a+'</td><td class="n">'+days+'</td><td class="n">'+rec+'</td></tr>'; }).join('')+
   '</tbody></table></div></div>'+
  '</div>';

  const gv=id=>document.getElementById(id);
  gv('sW').oninput=()=>gv('sWv').textContent=gv('sW').value+' '+t('days');
  gv('sSave').onclick=async()=>{
    S.initials=gv('sI').value.trim(); try{localStorage.setItem('rd.init',S.initials)}catch(e){}
    await saveCfg({ window:+gv('sW').value, tol:Math.max(0,+gv('sT').value||0) });
    toast(t('saved'));
  };
  gv('bkDl').onclick=()=>{
    const payload={ app:'ReconDesk', v:1, at:new Date().toISOString(),
      overrides:S.overrides, cases:S.cases, psp:S.psp, pspdet:S.pspdet, cfg:S.cfg };
    download('ReconDesk_backup_'+todayISO()+'.json', JSON.stringify(payload));
  };
  gv('bkUp').onclick=()=>gv('bkFile').click();
  gv('bkFile').onchange=async e=>{
    const f=e.target.files[0]; if(!f) return;
    let data; try{ data=JSON.parse(await f.text()); }catch(err){ toast(t('restore_bad'),true); return; }
    if(!data || data.app!=='ReconDesk'){ toast(t('restore_bad'),true); return; }
    if(!confirm(t('confirm_restore'))) return;
    let n=0;
    for(const a in (data.overrides||{})) for(const d in data.overrides[a]){
      if(!ACCOUNTS[a]) continue; await saveDay(a,d,data.overrides[a][d]); n++; }
    for(const id in (data.cases||{})){ await saveCase(data.cases[id]); n++; }
    for(const ym in (data.psp||{})) for(const dd in data.psp[ym]){
      const det=(data.pspdet&&data.pspdet[ym]&&data.pspdet[ym][dd])||null;
      await savePspDay(ym+'-'+dd, data.psp[ym][dd], det); n++; }
    if(data.cfg) await saveCfg(data.cfg);
    toast(t('restored',{n})); render();
  };
  gv('x1').onclick=()=>exportLedger(S.acct,R);
  gv('x2').onclick=exportAll;
  gv('sReset').onclick=async()=>{
    if(!confirm(t('confirm_reset'))) return;
    if(S.db){
      const snap=await S.db.collection('entries').get();
      for(const d of snap.docs) await S.db.doc('entries/'+d.id).delete();
    } else { S.overrides={"120":{},"73":{}}; LS.set('rd.overrides',S.overrides); }
    toast(t('deleted')); render();
  };
}

