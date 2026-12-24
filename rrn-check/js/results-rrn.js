/* Flags Check · the result on screen: channel cards, status tiles, filters, sorting, table.
   Loaded before app.js and uses its globals at call time ($, ch, CH, FL, RESC, RES, IX, money,
   plain, pretty, esc, norm, XLSX …). app.js calls openResults() after a check and wireResults() once. */
let FST={bad:true,ok:true,unk:true};                 /* statuses shown; the tiles set it */
let SORT={k:'',dir:1}, PAGE=0, SHOWN=[];
const SLAB={ok:'Settled',bad:'Still owed',unk:'Can\u2019t judge'}, SORDER={bad:0,unk:1,ok:2};
const pageSize=()=>matchMedia('(max-width:700px)').matches?40:300;
const allOn=()=>FST.bad&&FST.ok&&FST.unk;
const dayAge=d=>{if(!d)return null;const t=new Date(),a=Date.UTC(t.getFullYear(),t.getMonth(),t.getDate()),p=d.split('-');
 return Math.round((a-Date.UTC(+p[0],+p[1]-1,+p[2]))/864e5);};

/* ---------- POS and Online, side by side ---------- */
function tally(rows){
 const t={n:0,a:0,nw:0,ok:[0,0],bad:[0,0],unk:[0,0],nwok:0,nwbad:0,nwunk:0};
 for(const r of rows){t.n++;t.a+=r.a||0;t[r.st][0]++;t[r.st][1]+=r.a||0;
  if(r.seen===null){t.nw++;t['nw'+r.st]++;}}
 return t;}
function chStrip(){
 const el=$('chsum');if(!el)return;
 if(!(FL.pos||FL.ecom)){el.innerHTML='';return;}
 const bit=(k,n)=>'<span class="cb"><span>'+k+'</span><b class="num">'+plain(n)+'</b></span>';
 el.innerHTML=['pos','ecom'].map(c=>{
  const F=FL[c],R=RESC[c],on=c===ch;
  const open='<button type="button" class="chc'+(on?' on':'')+'" data-ch="'+c+'" aria-pressed="'+on+'"><span class="chh"><b>'+(c==='pos'?'POS \u00b7 acc 120':'Online \u00b7 acc 73')+'</b>';
  const say=t=>open+'</span><span class="chz">'+t+'</span></button>';
  if(!F)return say('No '+CH[c].name+' rows in this flags file.');
  if(!R||R.F!==F)return say(plain(F.parsed.length)+' rows \u00b7 '+((IX[c]||{}).count?'open to check them':'no '+CH[c].name+' statements loaded yet'));
  const t=tally(R.rows),known=R.rows.some(r=>r.seen!==undefined);
  return open+'<span class="cho">Owed <b class="num">EGP '+money(t.bad[1])+'</b></span></span>'+
   '<span class="chbar" aria-hidden="true">'+['bad','unk','ok'].map(k=>t[k][0]?'<i class="'+k+'" style="flex:'+t[k][0]+'"></i>':'').join('')+'</span>'+
   '<span class="chr">'+bit('Rows in file',t.n)+(known?bit('New this upload',t.nw):'')+bit('Still owed',t.bad[0])+bit('Already settled',t.ok[0])+bit('Can\u2019t judge',t.unk[0])+'</span>'+
   (R.stale?'<span class="chz">Statements changed. Open this tab to refresh.</span>':'')+'</button>';}).join('');
 el.querySelectorAll('.chc').forEach(b=>b.addEventListener('click',()=>{
  if(b.dataset.ch===ch)return;
  const t=document.querySelector('.tab[data-ch="'+b.dataset.ch+'"]');if(t)t.click();}));}
const seenTxt=r=>r.seen===undefined?'':(r.seen===null?'New':'Seen '+pretty(r.seen.first)+(r.seen.prev?' \u00b7 was '+r.seen.prev:''));

/* ---------- filters ---------- */
const FIDS=['mfilt','merch','how','seenf','age','minAmt','maxAmt','dFrom','dTo','q'];
function resetFilters(){
 FST={bad:true,ok:true,unk:true};PAGE=0;
 for(const i of FIDS){const e=$(i);e.value=e.tagName==='SELECT'?'all':'';}
 $('dates').hidden=true;}
/* put a finished check on screen; keep=true leaves the filters in use as they are */
function openResults(keep){
 const old={m:$('mfilt').value,s:$('merch').value};
 const ms=[...new Set(RES.map(r=>r.date&&r.date.slice(0,7)).filter(Boolean))].sort();
 $('mfilt').innerHTML='<option value="all">All dates</option>'+ms.map(m=>'<option value="'+esc(m)+'">'+MF[+m.slice(5,7)-1]+' '+esc(m.slice(0,4))+'</option>').join('')+'<option value="custom">Choose dates\u2026</option>';
 const n=new Map();for(const r of RES)if(r.store)n.set(r.store,(n.get(r.store)||0)+1);
 $('merch').innerHTML='<option value="all">All merchants ('+plain(n.size)+')</option>'+
  [...n.keys()].sort((a,b)=>a.localeCompare(b)).map(m=>'<option value="'+esc(m)+'">'+esc(m)+' ('+plain(n.get(m))+')</option>').join('');
 if(keep){for(const [i,v] of [['mfilt',old.m],['merch',old.s]]){$(i).value=v;if($(i).selectedIndex<0)$(i).value='all';}}
 else{resetFilters();SORT={k:'',dir:1};}
 draw();$('res').hidden=false;chStrip();}
/* the tab's last result, without reading every statement again */
function showSaved(){RES=RESC[ch].rows;openResults(false);}

const hay=r=>r.hay||(r.hay=[r.mid,r.store,r.mi,r.tx,r.card,String(r.a),r.auth,r.rrn,r.srrn,r.batch,r.term].join(' ').toLowerCase());
/* every filter except the status, so each tile counts what a click on it would show */
function filtered(){
 const mf=$('mfilt').value,q=$('q').value.trim().toLowerCase().replace(/(\d),(?=\d)/g,'$1');
 const mv=$('merch').value,hw=$('how').value,sf=$('seenf').value,ag=parseInt($('age').value,10);
 const lo=parseFloat($('minAmt').value),hi=parseFloat($('maxAmt').value);
 const from=mf==='custom'?$('dFrom').value:'',to=mf==='custom'?$('dTo').value:'';
 return RES.filter(r=>{
  if(mf!=='all'&&mf!=='custom'&&(r.date||'').slice(0,7)!==mf)return false;
  if(from&&(!r.date||r.date<from))return false;
  if(to&&(!r.date||r.date>to))return false;
  if(mv!=='all'&&r.store!==mv)return false;
  if(hw==='none'){if(r.how.length)return false;}
  else if(hw==='auth'){if(!(r.st==='ok'&&!r.authOk&&r.sauth))return false;}
  else if(hw!=='all'&&r.how[0]!==hw)return false;
  if(!isNaN(lo)&&(r.a||0)<lo)return false;
  if(!isNaN(hi)&&(r.a||0)>hi)return false;
  if(sf==='new'&&r.seen!==null)return false;
  if(sf==='seen'&&!r.seen)return false;
  if(!isNaN(ag)){const d=dayAge(r.date);if(d==null||d<=ag)return false;}
  return !q||hay(r).includes(q);});}
/* what is narrowing the list, each with its own way out */
function chips(){
 const out=[],opt=i=>{const e=$(i);return e.selectedIndex<0?'':e.options[e.selectedIndex].textContent;};
 if(!allOn())out.push(['st',['bad','unk','ok'].filter(k=>FST[k]).map(k=>SLAB[k]).join(' + ')]);
 const mf=$('mfilt').value,a=$('dFrom').value,b=$('dTo').value;
 if(mf==='custom'){if(a||b)out.push(['mfilt',a&&b?(a===b?pretty(a):pretty(a)+' \u2013 '+pretty(b)):a?'From '+pretty(a):'Until '+pretty(b)]);}
 else if(mf!=='all')out.push(['mfilt',opt('mfilt')]);
 if($('merch').value!=='all')out.push(['merch',$('merch').value]);
 for(const i of ['how','seenf','age'])if($(i).value!=='all')out.push([i,opt(i)]);
 if($('minAmt').value)out.push(['minAmt','From EGP '+$('minAmt').value]);
 if($('maxAmt').value)out.push(['maxAmt','Up to EGP '+$('maxAmt').value]);
 if($('q').value.trim())out.push(['q','\u201c'+$('q').value.trim()+'\u201d']);
 return out;}
function dropFilter(k){
 if(k==='st')FST={bad:true,ok:true,unk:true};
 else{const e=$(k);e.value=e.tagName==='SELECT'?'all':'';
  if(k==='mfilt'){$('dFrom').value='';$('dTo').value='';$('dates').hidden=true;}}
 changed();}
function changed(){PAGE=0;draw();}

/* ---------- dates with no statement: one line, opens to the days ---------- */
function gaps(){
 const need={};
 for(const r of RES)if(r.st==='unk'&&r.date)need[r.date]=(need[r.date]||0)+(r.a||0);
 const ks=Object.keys(need).sort(),el=$('gap');
 if(!ks.length){el.innerHTML='';return;}
 const was=el.querySelector('details'),open=was&&was.open?' open':'';
 el.innerHTML='<details class="gapl"'+open+'><summary><b>'+plain(ks.length)+' date'+(ks.length>1?'s':'')+' without a statement</b> <span>EGP '+
  money(ks.reduce((s,k)=>s+need[k],0))+' cannot be judged until '+(ks.length>1?'they are':'it is')+' loaded</span></summary>'+
  '<div class="chips">'+ks.map(k=>'<button type="button" class="chip" data-d="'+esc(k)+'" title="Show the flags of this day">'+pretty(k)+' <b class="num">'+money(need[k])+'</b></button>').join('')+'</div></details>';}

/* ---------- sorting ---------- */
const SKEY={st:r=>SORDER[r.st],store:r=>(r.store||'').toLowerCase(),a:r=>r.a,date:r=>r.date,rrn:r=>r.rrn,tx:r=>r.tx,how:r=>r.how[0]||'',sdate:r=>r.sdate,net:r=>r.net};
function sorted(rows){
 const f=SKEY[SORT.k];if(!f)return rows;
 const none=v=>v==null||v==='';                       /* empty cells stay last either way */
 return rows.map(r=>[f(r),r]).sort((x,y)=>none(x[0])?(none(y[0])?0:1):none(y[0])?-1:(x[0]<y[0]?-1:x[0]>y[0]?1:0)*SORT.dir).map(x=>x[1]);}
function setSort(k,dir){
 if(dir)SORT={k:k,dir:dir};
 else if(SORT.k!==k)SORT={k:k,dir:k==='a'||k==='net'?-1:1};
 else{const first=k==='a'||k==='net'?-1:1;SORT=SORT.dir===first?{k:k,dir:-first}:{k:'',dir:1};}   /* third click: the file's own order */
 changed();}

/* ---------- draw ---------- */
function rowHtml(r){
 const age=r.st==='ok'?null:dayAge(r.date);
 const seen=r.seen===null?'<span class="ev new">New</span>':r.seen?'<div class="s">'+esc(seenTxt(r))+'</div>':'';
 const cell=(l,cls,v)=>'<td class="'+cls+'" data-l="'+l+'">'+v+'</td>';
 const sub=v=>v?'<div class="s">'+v+'</div>':'';
 return '<tr>'+cell('','c-st','<span class="stat '+r.st+'"><i></i>'+SLAB[r.st]+'</span>'+seen)+
  cell('','c-nm','<div class="nm2" title="'+esc(r.store)+'">'+esc(r.store)+'</div>'+sub(esc(r.mid)))+
  cell('','c-am r num',r.a==null?'':money(r.a))+
  cell('Flag date','num',pretty(r.date)+sub(age==null||age<1?'':plain(age)+' day'+(age===1?'':'s')+' ago'))+
  cell('RRN','num',esc(r.rrn))+
  cell('Transaction ID','num c-tx',esc(r.tx))+
  cell('Card','num',esc(r.card)+sub(r.auth?'auth '+esc(r.auth)+(r.st==='ok'&&!r.authOk&&r.sauth?' \u00b7 bank '+esc(r.sauth):''):''))+
  cell('Matched on','c-how'+(r.how.length?'':' none'),r.how.length?'<span class="ev '+(r.how[0]==='RRN'?'rrn':'')+'">'+esc(r.how[0])+'</span>'+sub(r.how.length>1?'+ '+esc(r.how.slice(1).join(', ')):''):'<span class="s">no match</span>')+
  cell('Settled on','num'+(r.sdate?'':' none'),r.sdate?pretty(r.sdate)+sub(r.bdate&&r.bdate!==r.sdate?'batch '+pretty(r.bdate):''):'')+
  cell('Batch','num'+(r.batch||r.term?'':' none'),esc(r.batch)+sub(esc(r.term)))+
  cell('Settled net','r num'+(r.net?'':' none'),r.net?money(r.net):'')+'</tr>';}
function draw(){
 gaps();
 const base=filtered(),T=tally(base),all=allOn();
 const tile=(k,t,n,a,tip)=>{const on=k==='all'?all:!all&&FST[k];
  return '<button type="button" class="tile '+k+(on?' on':'')+'" data-st="'+k+'" aria-pressed="'+!!on+'" title="'+tip+'"><span class="tl"><i></i>'+t+'<b class="num">'+plain(n)+'</b></span><span class="ta num"><small>EGP</small> '+money(a)+'</span></button>';};
 $('bands').innerHTML=tile('all','All flags',T.n,T.a,'Show every status')+
  tile('bad','Still owed',T.bad[0],T.bad[1],'Not in any loaded statement: the list to send to the bank')+
  tile('ok','Already settled',T.ok[0],T.ok[1],'Found in the statements: keep them out of the list to the bank')+
  tile('unk','Can\u2019t judge yet',T.unk[0],T.unk[1],'No statement is loaded for those dates');
 SHOWN=base.filter(r=>FST[r.st]);
 const lim=(PAGE+1)*pageSize(),rows=sorted(SHOWN).slice(0,lim);
 $('tb').innerHTML=rows.length?rows.map(rowHtml).join('')
  :'<tr class="none"><td colspan="11"><div class="empty">No flag matches these filters. <button class="btn" type="button" data-clear>Clear filters</button></div></td></tr>';
 const cs=chips();
 $('active').innerHTML='<span class="cnt num"><b>'+plain(SHOWN.length)+'</b> of '+plain(RES.length)+' flag'+(RES.length===1?'':'s')+' \u00b7 EGP '+money(SHOWN.reduce((s,r)=>s+(r.a||0),0))+'</span>'+
  cs.map(c=>'<button type="button" class="fchip" data-k="'+c[0]+'" aria-label="Remove filter: '+esc(c[1])+'"><span>'+esc(c[1])+'</span> \u00d7</button>').join('');
 $('bClear').hidden=!cs.length;
 const inPanel=cs.filter(c=>c[0]!=='st'&&c[0]!=='q').length;
 $('bFilters').textContent=inPanel?'Filters ('+inPanel+')':'Filters';
 for(const i of FIDS)$(i).classList.toggle('set',!!$(i).value&&$(i).value!=='all');
 document.querySelectorAll('#res th[data-s]').forEach(h=>h.setAttribute('aria-sort',SORT.k!==h.dataset.s?'none':SORT.dir>0?'ascending':'descending'));
 $('msort').value=SORT.k?SORT.k+':'+SORT.dir:'';
 const left=SHOWN.length-rows.length;
 $('more').hidden=left<=0;$('more').textContent='Show '+plain(Math.min(left,pageSize()))+' more';
 $('foot').textContent=left>0?'Showing '+plain(rows.length)+' of '+plain(SHOWN.length)+'. Both downloads include every row.':'';
 $('dlShown').disabled=!SHOWN.length;}

/* the rows on screen, exactly as they came in the flags file: same columns, same order, one tab */
function downloadShown(){
 const F=FL[ch];if(!F||!SHOWN.length)return;
 try{
  const wb=XLSX.utils.book_new(),k=allOn()?'':' '+['bad','unk','ok'].filter(x=>FST[x]).map(x=>({bad:'owed',unk:'not judged',ok:'settled'}[x])).join(' + ');
  XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(SHOWN.map(r=>F.rows[r.i]),F.hdr&&F.hdr.length?{header:F.hdr}:{}),'Flags');
  XLSX.writeFile(wb,'Flags '+CH[ch].name+k+' '+new Date().toISOString().slice(0,10)+'.xlsx');
 }catch(e){console.error(e);alert('Could not build the file. '+(e&&e.message?e.message:''));}}

function wireResults(){
 for(const i of ['merch','how','seenf','age','dFrom','dTo'])$(i).addEventListener('change',changed);
 for(const i of ['minAmt','maxAmt'])$(i).addEventListener('input',changed);
 let t=0;$('q').addEventListener('input',()=>{clearTimeout(t);t=setTimeout(changed,90);});
 $('mfilt').addEventListener('change',()=>{const c=$('mfilt').value==='custom';$('dates').hidden=!c;
  if(!c){$('dFrom').value='';$('dTo').value='';}changed();});
 $('bands').addEventListener('click',e=>{const b=e.target.closest('[data-st]');if(!b)return;const k=b.dataset.st;
  const only=k!=='all'&&!allOn()&&FST[k];             /* a second click on the open tile shows everything again */
  FST=k==='all'||only?{bad:true,ok:true,unk:true}:{bad:k==='bad',ok:k==='ok',unk:k==='unk'};changed();
  const again=$('bands').querySelector('[data-st="'+k+'"]');if(again)again.focus({preventScroll:true});});
 $('gap').addEventListener('click',e=>{const b=e.target.closest('[data-d]');if(!b)return;
  $('mfilt').value='custom';$('dates').hidden=false;$('dFrom').value=$('dTo').value=b.dataset.d;changed();});
 $('active').addEventListener('click',e=>{const b=e.target.closest('[data-k]');if(b)dropFilter(b.dataset.k);});
 const clear=()=>{resetFilters();draw();};
 $('bClear').addEventListener('click',clear);
 $('tb').addEventListener('click',e=>{if(e.target.closest('[data-clear]'))clear();});
 $('bFilters').addEventListener('click',()=>{const o=$('fbar').classList.toggle('open');$('bFilters').setAttribute('aria-expanded',String(o));});
 document.querySelectorAll('#res th[data-s] button').forEach(b=>b.addEventListener('click',()=>setSort(b.parentNode.dataset.s)));
 $('msort').addEventListener('change',()=>{const v=$('msort').value.split(':');setSort(v[0],+v[1]||1);});
 $('more').addEventListener('click',()=>{PAGE++;draw();});
 $('dlShown').addEventListener('click',downloadShown);
 $('bFiles').addEventListener('click',()=>{toggleSrc(true);$('srcbar').scrollIntoView({block:'start'});});
 /* the statement search stays out of the way until it is wanted, and remembers it */
 const K='kfo-flags-search',b=$('bSearch'),set=o=>{const m=$('msq');if(m)m.hidden=!o;b.setAttribute('aria-expanded',String(o));};
 let on=false;try{on=localStorage.getItem(K)==='1';}catch(_){}
 b.addEventListener('click',()=>{on=!on;set(on);try{localStorage.setItem(K,on?'1':'0');}catch(_){}
  if(on){window.scrollTo(0,0);$('sqCard').focus();}});
 document.addEventListener('DOMContentLoaded',()=>set(on));}
