
/* ==================== tiny chart layer (SVG) ==================== */
const TIP = () => document.getElementById('tip');
function showTip(html, ev){
  const el=TIP(); el.innerHTML=html; el.classList.add('on');
  const pad=14, w=el.offsetWidth, h=el.offsetHeight;
  let x=ev.clientX+pad, y=ev.clientY-h-pad;
  if(x+w>innerWidth-8) x=ev.clientX-w-pad;
  if(y<8) y=ev.clientY+pad;
  el.style.left=x+'px'; el.style.top=y+'px';
}
function hideTip(){ TIP().classList.remove('on'); }

function cssv(n){ return getComputedStyle(document.documentElement).getPropertyValue(n).trim(); }
function svg(tag,attrs){ const e=document.createElementNS('http://www.w3.org/2000/svg',tag);
  for(const k in attrs) e.setAttribute(k,attrs[k]); return e; }
function niceTicks(min,max,n){
  if(min===max){ min-=1; max+=1; }
  const span=max-min, step0=span/n, mag=Math.pow(10,Math.floor(Math.log10(step0)));
  const norm=step0/mag; const step=(norm<=1?1:norm<=2?2:norm<=5?5:10)*mag;
  const lo=Math.floor(min/step)*step, hi=Math.ceil(max/step)*step;
  const out=[]; for(let v=lo;v<=hi+step/2;v+=step) out.push(+v.toFixed(10));
  return out;
}

/* ---- diverging area: cumulative position over time ---- */
function chartRolling(host, days){
  const pts = days.filter(d=>d.diff!==null).map(d=>({d:d.d, v:d.cum}));
  if(pts.length<2){ host.innerHTML='<div class="empty">'+t('nothing')+'</div>'; return; }
  const W=Math.max(320, host.clientWidth||600), H=210, mT=12, mB=24, mL=58, mR=10;
  const iw=W-mL-mR, ih=H-mT-mB;
  const vals=pts.map(p=>p.v); const lo=Math.min(0,...vals), hi=Math.max(0,...vals);
  const ticks=niceTicks(lo,hi,4); const y0=ticks[0], y1=ticks[ticks.length-1];
  const X=i=> mL + (i/(pts.length-1))*iw;
  const Y=v=> mT + ih - ((v-y0)/(y1-y0))*ih;
  const s=svg('svg',{class:'chart',viewBox:`0 0 ${W} ${H}`,width:'100%',height:H,role:'img'});
  ticks.forEach(v=>{
    s.appendChild(svg('line',{class:v===0?'zl':'gl',x1:mL,x2:W-mR,y1:Y(v),y2:Y(v)}));
    const tx=svg('text',{x:mL-8,y:Y(v)+3,'text-anchor':'end'}); tx.textContent=compact(v); s.appendChild(tx);
  });
  const zy=Y(0);
  let dTop='', dBot='', line='';
  pts.forEach((p,i)=>{ line += (i?'L':'M')+X(i)+','+Y(p.v); });
  // clip halves
  const cid='c'+Math.random().toString(36).slice(2,7);
  const defs=svg('defs',{});
  [['t',mT,Math.max(0,zy-mT)],['b',zy,Math.max(0,mT+ih-zy)]].forEach(([k,yy,hh])=>{
    const cp=svg('clipPath',{id:cid+k}); cp.appendChild(svg('rect',{x:mL,y:yy,width:iw,height:hh})); defs.appendChild(cp);
  });
  s.appendChild(defs);
  const areaD = 'M'+X(0)+','+zy+' '+pts.map((p,i)=>'L'+X(i)+','+Y(p.v)).join(' ')+' L'+X(pts.length-1)+','+zy+' Z';
  s.appendChild(svg('path',{d:areaD,fill:'var(--s-merchant)','fill-opacity':.20,'clip-path':`url(#${cid}t)`}));
  s.appendChild(svg('path',{d:areaD,fill:'var(--s-bank)','fill-opacity':.20,'clip-path':`url(#${cid}b)`}));
  s.appendChild(svg('path',{d:line,fill:'none',stroke:'var(--ink-dim)','stroke-width':2,'stroke-linejoin':'round'}));
  const last=pts[pts.length-1];
  s.appendChild(svg('circle',{cx:X(pts.length-1),cy:Y(last.v),r:4,fill:last.v>=0?'var(--s-merchant)':'var(--s-bank)',stroke:'var(--surface)','stroke-width':2}));
  // x labels
  [0,Math.floor(pts.length/2),pts.length-1].forEach(i=>{
    const tx=svg('text',{x:X(i),y:H-7,'text-anchor':i===0?'start':i===pts.length-1?'end':'middle'});
    tx.textContent=pts[i].d.slice(0,7); s.appendChild(tx);
  });
  const cross=svg('line',{class:'zl',y1:mT,y2:mT+ih,opacity:0,stroke:'var(--brand)'});
  s.appendChild(cross);
  const hit=svg('rect',{x:mL,y:mT,width:iw,height:ih,fill:'transparent',style:'cursor:crosshair'});
  s.appendChild(hit);
  hit.addEventListener('mousemove',ev=>{
    const r=s.getBoundingClientRect(); const rel=(ev.clientX-r.left)*(W/r.width);
    let i=Math.round(((rel-mL)/iw)*(pts.length-1)); i=Math.max(0,Math.min(pts.length-1,i));
    cross.setAttribute('x1',X(i)); cross.setAttribute('x2',X(i)); cross.setAttribute('opacity',.75);
    const p=pts[i];
    showTip('<b>'+fmtDate(p.d)+'</b><div class="r"><span>'+t('net_position')+'</span><b>'+money(p.v)+'</b></div>',ev);
  });
  hit.addEventListener('mouseleave',()=>{ cross.setAttribute('opacity',0); hideTip(); });
  host.innerHTML=''; host.appendChild(s);
}

/* ---- grouped bars: merchant vs bank per month ---- */
function chartMonthly(host, rows){
  if(!rows.length){ host.innerHTML='<div class="empty">'+t('nothing')+'</div>'; return; }
  const W=Math.max(320,host.clientWidth||600), H=230, mT=12,mB=30,mL=58,mR=10;
  const iw=W-mL-mR, ih=H-mT-mB;
  const hi=Math.max(...rows.map(r=>Math.max(r.m,r.b)));
  const ticks=niceTicks(0,hi,4), y1=ticks[ticks.length-1];
  const Y=v=> mT+ih-(v/y1)*ih;
  const gw=iw/rows.length, bw=Math.max(4,Math.min(22,(gw-10)/2));
  const s=svg('svg',{class:'chart',viewBox:`0 0 ${W} ${H}`,width:'100%',height:H});
  ticks.forEach(v=>{ s.appendChild(svg('line',{class:'gl',x1:mL,x2:W-mR,y1:Y(v),y2:Y(v)}));
    const tx=svg('text',{x:mL-8,y:Y(v)+3,'text-anchor':'end'}); tx.textContent=compact(v); s.appendChild(tx); });
  rows.forEach((r,i)=>{
    const cx=mL+gw*i+gw/2;
    [['m','var(--s-merchant)',-1],['b','var(--s-bank)',1]].forEach(([k,col,side])=>{
      const v=r[k], h=Math.max(1,(v/y1)*ih);
      const x=cx+(side<0? -bw-1 : 1);
      const rect=svg('rect',{x,y:Y(v),width:bw,height:h,rx:3,fill:col});
      rect.addEventListener('mousemove',ev=>showTip(
        '<b>'+fmtMonth(r.ym)+'</b>'+
        '<div class="r"><span><i style="display:inline-block;width:8px;height:8px;border-radius:2px;background:var(--s-merchant)"></i> '+t('merchant')+'</span><b>'+money0(r.m)+'</b></div>'+
        '<div class="r"><span><i style="display:inline-block;width:8px;height:8px;border-radius:2px;background:var(--s-bank)"></i> '+t('bank')+'</span><b>'+money0(r.b)+'</b></div>'+
        '<div class="r"><span>'+t('variance')+'</span><b>'+money(r.diff)+'</b></div>',ev));
      rect.addEventListener('mouseleave',hideTip);
      s.appendChild(rect);
    });
    if(rows.length<=14 || i%2===0){
      const tx=svg('text',{x:cx,y:H-16,'text-anchor':'middle'}); tx.textContent=monName(+r.ym.slice(5,7)-1); s.appendChild(tx);
      const ty=svg('text',{x:cx,y:H-5,'text-anchor':'middle',opacity:.6}); ty.textContent=r.ym.slice(2,4); s.appendChild(ty);
    }
  });
  host.innerHTML=''; host.appendChild(s);
}

/* ---- diverging daily variance bars ---- */
function chartVariance(host, days){
  const pts=days.filter(d=>d.diff!==null);
  if(!pts.length){ host.innerHTML='<div class="empty">'+t('nothing')+'</div>'; return; }
  const W=Math.max(320,host.clientWidth||600), H=190, mT=10,mB=22,mL=58,mR=10;
  const iw=W-mL-mR, ih=H-mT-mB;
  const mx=Math.max(1,...pts.map(p=>Math.abs(p.diff)));
  const ticks=niceTicks(-mx,mx,4); const y0=ticks[0],y1=ticks[ticks.length-1];
  const Y=v=> mT+ih-((v-y0)/(y1-y0))*ih;
  const bw=Math.max(1.2,Math.min(9,iw/pts.length-1));
  const s=svg('svg',{class:'chart',viewBox:`0 0 ${W} ${H}`,width:'100%',height:H});
  ticks.forEach(v=>{ s.appendChild(svg('line',{class:v===0?'zl':'gl',x1:mL,x2:W-mR,y1:Y(v),y2:Y(v)}));
    const tx=svg('text',{x:mL-8,y:Y(v)+3,'text-anchor':'end'}); tx.textContent=compact(v); s.appendChild(tx); });
  const zy=Y(0);
  pts.forEach((p,i)=>{
    if(Math.abs(p.diff)<0.005) return;
    const x=mL+(i/pts.length)*iw;
    const y=p.diff>0? Y(p.diff): zy, h=Math.max(1.5,Math.abs(zy-Y(p.diff)));
    const col = p.status==='break'? 'var(--st-break)' : (p.diff>0?'var(--s-merchant)':'var(--s-bank)');
    const r=svg('rect',{x,y,width:bw,height:h,rx:1.5,fill:col,'fill-opacity':p.status==='break'?1:.8});
    r.addEventListener('mousemove',ev=>showTip('<b>'+fmtDate(p.d)+'</b>'+
      '<div class="r"><span>'+t('merchant')+'</span><b>'+money(p.m)+'</b></div>'+
      '<div class="r"><span>'+t('bank')+'</span><b>'+money(p.b)+'</b></div>'+
      '<div class="r"><span>'+t('difference')+'</span><b>'+money(p.diff)+'</b></div>'+
      '<div class="r"><span>'+t('status')+'</span><b>'+t('st_'+(p.status==='break'?'break':p.status))+'</b></div>',ev));
    r.addEventListener('mouseleave',hideTip);
    s.appendChild(r);
  });
  [0,pts.length-1].forEach(i=>{ const tx=svg('text',{x:mL+(i/pts.length)*iw,y:H-6,'text-anchor':i?'end':'start'});
    tx.textContent=pts[i].d.slice(0,7); s.appendChild(tx); });
  host.innerHTML=''; host.appendChild(s);
}

/* ---- stacked composition bar (status mix) ---- */
function barMix(counts){
  const order=[['matched','--st-matched'],['timing','--st-timing'],['pending','--st-pending'],['break','--st-break']];
  const total=order.reduce((s,[k])=>s+(counts[k]||0),0)||1;
  return '<div class="bar">'+order.map(([k,c])=>{
    const v=counts[k]||0; if(!v) return '';
    return '<span style="width:'+(v/total*100)+'%;background:var('+c+')" title="'+t(k==='break'?'brk':k)+': '+v+'"></span>';
  }).join('')+'</div>';
}
function legendStatus(){
  return '<div class="legend">'+
   [['matched','--st-matched'],['timing','--st-timing'],['pending','--st-pending'],['brk','--st-break']]
   .map(([k,c])=>'<span><i style="background:var('+c+')"></i>'+t(k)+'</span>').join('')+'</div>';
}
function legendSeries(){
  return '<div class="legend">'+
   '<span><i style="background:var(--s-merchant)"></i>'+t('merchant')+'</span>'+
   '<span><i style="background:var(--s-bank)"></i>'+t('bank')+'</span></div>';
}

/* ---- calendar heatmap ---- */
function heatmap(days, fromYm){
  const byDate={}; days.forEach(d=>byDate[d.d]=d);
  const months=[...new Set(days.map(d=>d.d.slice(0,7)))].filter(m=>!fromYm||m>=fromYm);
  return '<div class="hm">'+months.map(ym=>{
    const [y,m]=ym.split('-').map(Number);
    const first=new Date(Date.UTC(y,m-1,1)), dim=new Date(Date.UTC(y,m,0)).getUTCDate();
    let cells='';
    for(let i=0;i<first.getUTCDay();i++) cells+='<div></div>';
    for(let dd=1;dd<=dim;dd++){
      const iso=ym+'-'+String(dd).padStart(2,'0'); const rec=byDate[iso];
      const st=rec? rec.status : 'nodata';
      const tt = rec && rec.diff!==null
        ? fmtDate(iso)+' · '+t('st_'+(st==='break'?'break':st))+' · '+money(rec.diff)
        : fmtDate(iso)+' · '+t('st_nodata');
      cells+='<div class="hc '+st+'" title="'+esc(tt)+'"></div>';
    }
    return '<div class="hmm"><div class="lbl">'+monName(m-1)+" '"+String(y).slice(2)+'</div><div class="hmg">'+cells+'</div></div>';
  }).join('')+'</div>';
}
