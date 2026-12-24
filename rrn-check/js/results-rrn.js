/* Flags Check · the result on screen: channel cards, status tiles, filters, sorting, table.
   Loaded before app.js and uses its globals at call time ($, ch, CH, FL, RESC, RES, IX, money,
   plain, pretty, esc, norm, XLSX …). app.js calls openResults() after a check and wireResults() once. */
let FST={bad:true,ok:true,unk:true};                 /* statuses shown; the tiles set it */
let SORT={k:'',dir:1}, PAGE=0, SHOWN=[], VIEW='merchant', GSORT={merchant:{k:'a',dir:-1},day:{k:'key',dir:-1}}, OPEN=new Set(), DEEP={}, GROUPS=[];
const SLAB={ok:'Settled',bad:'Still owed',unk:'Can\u2019t judge'}, SORDER={bad:0,unk:1,ok:2};
const pageSize=()=>matchMedia('(max-width:700px)').matches?40:100;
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
 PAGE=0;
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
 else{resetFilters();SORT={k:'',dir:1};OPEN.clear();DEEP={};
  const owed=RES.some(r=>r.st==='bad');FST={bad:true,ok:!owed,unk:!owed};}      /* open on what the bank owes */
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
 {const e=$(k);e.value=e.tagName==='SELECT'?'all':'';
  if(k==='mfilt'){$('dFrom').value='';$('dTo').value='';$('dates').hidden=true;}}
 changed();}
function changed(){PAGE=0;DEEP={};draw();}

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

/* ---------- one transaction ---------- */
/* only the columns that say something for what is on screen: x = {who, st, paid} */
function headHtml(x,sortable){
 const h=(k,t,c)=>'<th'+(c?' class="'+c+'"':'')+(sortable&&k?' data-s="'+k+'" aria-sort="'+(SORT.k!==k?'none':SORT.dir>0?'ascending':'descending')+'"><button type="button">'+t+'</button>':'>'+t)+'</th>';
 return '<tr>'+(x.st?h('st','Status'):'')+(x.who?h('store','Merchant'):'')+h('date','Flag date')+h('rrn','RRN')+h('tx','Transaction ID')+h('','Card')+(x.paid?'':h('','Auth code'))+
  (x.paid?h('how','Matched on')+h('sdate','Settled on')+h('net','Settled net','r'):'')+h('a','Amount','r')+'</tr>';}
function rowHtml(r,x){
 const age=r.st==='ok'?null:dayAge(r.date),fresh=r.seen===null?'<span class="ev new">New</span>':'';
 const moved=r.seen&&r.seen.prev&&r.seen.prev!==({bad:'owed',ok:'settled',unk:'can\u2019t judge'}[r.st]);
 const cell=(l,cls,v)=>'<td class="'+cls+'" data-l="'+l+'">'+v+'</td>';
 const sub=v=>v?'<div class="s">'+v+'</div>':'';
 return '<tr>'+(x.st?cell('','c-st','<span class="stat '+r.st+'"><i></i>'+SLAB[r.st]+'</span>'):'')+
  (x.who?cell('','c-nm','<div class="nm2" title="'+esc(r.store)+'">'+esc(r.store)+'</div>'+sub(esc(r.mid))):'')+
  cell('Flag date','num c-dt',pretty(r.date)+fresh+sub([age==null||age<1?'':plain(age)+' day'+(age===1?'':'s')+' ago',r.seen?(moved?seenTxt(r):'Seen '+pretty(r.seen.first)):''].filter(Boolean).map(esc).join(' \u00b7 ')))+
  cell('RRN','num',esc(r.rrn))+cell('Transaction ID','num c-tx',esc(r.tx))+cell('Card','num',esc(r.card)+(x.paid&&r.auth?sub('auth '+esc(r.auth)+(r.st==='ok'&&!r.authOk&&r.sauth?', bank '+esc(r.sauth):'')):''))+
  (x.paid?'':cell('Auth code','num',esc(r.auth)))+
  (x.paid?cell('Matched on','c-how'+(r.how.length?'':' none'),r.how.length?'<span title="'+esc(r.how.join(', '))+'">'+esc(r.how[0])+'</span>'+sub(r.how.length>1?'and '+plain(r.how.length-1)+' more':''):'')+
   cell('Settled on','num'+(r.sdate?'':' none'),r.sdate?pretty(r.sdate)+sub(r.bdate&&r.bdate!==r.sdate?'batch '+pretty(r.bdate):''):'')+
   cell('Settled net','r num'+(r.net||r.batch||r.term?'':' none'),(r.net?money(r.net):'')+sub([r.batch?'#'+esc(r.batch):'',esc(r.term)].filter(Boolean).join(' \u00b7 '))):'')+
  cell('','c-am r num',r.a==null?'':money(r.a))+'</tr>';}
const sumA=rows=>rows.reduce((s,r)=>s+Math.round((r.a||0)*100),0)/100;

/* ---------- by merchant, by day ---------- */
function group(rows,by){
 const m=new Map();
 for(const r of rows){
  const k=by==='day'?(r.date||''):(r.mid||'')+'|'+clean(r.store);
  let g=m.get(k);if(!g)m.set(k,g={key:k,name:r.store,mid:r.mid,rows:[],old:'',last:''});
  g.rows.push(r);if(r.date){if(!g.old||r.date<g.old)g.old=r.date;if(r.date>g.last)g.last=r.date;}}
 const out=[...m.values()];for(const g of out){g.n=g.rows.length;g.a=sumA(g.rows);}
 const S=GSORT[by],v=S.k==='name'?g=>(g.name||'').toLowerCase():g=>g[S.k];
 return out.sort((x,y)=>{const a=v(x),b=v(y);return (a<b?-1:a>b?1:0)*S.dir||y.a-x.a;});}
function groupHtml(x){
 const day=VIEW==='day',S=GSORT[VIEW],top=Math.max(1,...GROUPS.map(g=>g.a)),many=new Set(GROUPS.map(g=>g.name)).size;
 const h=(k,t,c)=>'<th class="'+(c||'')+'" data-g="'+k+'" aria-sort="'+(S.k!==k?'none':S.dir>0?'ascending':'descending')+'"><button type="button">'+t+'</button></th>';
 const lim=(PAGE+1)*pageSize(),shown=GROUPS.slice(0,lim),D=(IX[ch]||{}).dates||{};
 return '<table class="gt"><thead><tr>'+(day?h('key','Flag date'):h('name','Merchant'))+h('n','Flags','r')+(day?'<th>Statement</th>':h('old','Oldest flag'))+h('a','Amount','r')+'</tr></thead><tbody>'+
  shown.map((g,i)=>{
   const open=OPEN.has(VIEW+g.key),age=dayAge(g.old),n=DEEP[g.key]||50;
   const title=day?(g.key?pretty(g.key):'No date'):(esc(g.name)||'No name');
   const subt=day?(k=>plain(k)+' merchant'+(k===1?'':'s'))(new Set(g.rows.map(r=>r.mid||r.store)).size):'MID '+(esc(g.mid)||'not in the file');
   const mid=day?((D[g.key]||0)>FULL?'<span class="stat ok"><i></i>Loaded</span>':'<span class="stat unk"><i></i>Not loaded</span>'):
    (g.old?pretty(g.old)+(age>0?'<div class="s">'+plain(age)+' day'+(age===1?'':'s')+' ago</div>':''):'');
   return '<tr class="g'+(open?' open':'')+'" data-i="'+i+'"><td class="gn"><button type="button" aria-expanded="'+open+'"><span class="car" aria-hidden="true"></span><span class="gname"><b>'+title+'</b><small class="num">'+subt+'</small></span></button></td>'+
    '<td class="r num gc" data-l="Flags">'+plain(g.n)+'</td><td class="num go" data-l="'+(day?'Statement':'Oldest flag')+'">'+mid+'</td>'+
    '<td class="r num ga"><b>'+money(g.a)+'</b><span class="share" aria-hidden="true"><i style="width:'+Math.max(0,Math.min(100,g.a/top*100)).toFixed(1)+'%"></i></span></td></tr>'+
    (open?'<tr class="gd"><td colspan="4"><div class="dh"><span>'+plain(g.n)+' flag'+(g.n===1?'':'s')+' \u00b7 EGP '+money(g.a)+'</span><button class="btn" type="button" data-dl="'+i+'">Download these rows</button></div>'+
     '<div class="tw rows"><table><thead>'+headHtml({who:day,st:x.st,paid:x.paid},false)+'</thead><tbody>'+g.rows.slice().sort((a,b)=>(a.date||'').localeCompare(b.date||'')).slice(0,n).map(r=>rowHtml(r,{who:day,st:x.st,paid:x.paid})).join('')+'</tbody></table></div>'+
     (g.n>n?'<button class="btn" type="button" data-deep="'+i+'">Show '+plain(Math.min(200,g.n-n))+' more of '+plain(g.n)+'</button>':'')+'</td></tr>':'');}).join('')+
  '</tbody>'+(GROUPS.length>1?'<tfoot><tr><td class="gn">Total'+(day?'':', '+plain(GROUPS.length)+' merchant accounts')+'</td><td class="r num gc">'+plain(SHOWN.length)+'</td><td class="go"></td><td class="r num ga"><b>'+money(sumA(SHOWN))+'</b></td></tr></tfoot>':'')+'</table>';}

/* ---------- draw ---------- */
const HEAD={bad:'The bank still owes',ok:'Already settled by the bank',unk:'Can\u2019t judge yet, no statement for these days',all:'All flags'};
function draw(){
 const base=filtered(),T=tally(base),k=allOn()?'all':['bad','ok','unk'].find(s=>FST[s]);
 const seg=(s,t,n,tip)=>'<button type="button" class="sg '+s+(s===k?' on':'')+'" data-st="'+s+'" aria-pressed="'+(s===k)+'" title="'+tip+'"><i></i>'+t+'<b class="num">'+plain(n)+'</b></button>';
 $('bands').innerHTML=seg('bad','Still owed',T.bad[0],'Not in any loaded statement: the list to send to the bank')+
  seg('unk','Can\u2019t judge',T.unk[0],'No statement is loaded for those days')+
  seg('ok','Already settled',T.ok[0],'Found in the statements: not for the bank')+seg('all','All flags',T.n,'Every status');
 SHOWN=base.filter(r=>FST[r.st]);
 GROUPS=VIEW==='all'?[]:group(SHOWN,VIEW);
 const x={who:true,st:k==='all',paid:SHOWN.some(r=>r.st==='ok')},ds=SHOWN.map(r=>r.date).filter(Boolean).sort();
 const mer=new Set(SHOWN.map(r=>(r.mid||'')+'|'+clean(r.store))).size;
 $('hero').className='hero '+k;
 $('hero').innerHTML='<span class="hl">'+HEAD[k]+'</span><span class="ha num"><small>EGP</small> '+money(sumA(SHOWN))+'</span><span class="hs num">'+
  plain(SHOWN.length)+' flag'+(SHOWN.length===1?'':'s')+' \u00b7 '+plain(mer)+' merchant account'+(mer===1?'':'s')+(ds.length?' \u00b7 '+(ds[0]===ds[ds.length-1]?pretty(ds[0]):pretty(ds[0])+' to '+pretty(ds[ds.length-1])):'')+'</span>';
 document.querySelectorAll('#views [data-v]').forEach(b=>{const on=b.dataset.v===VIEW;b.classList.toggle('on',on);b.setAttribute('aria-pressed',String(on));});
 const none='<div class="empty">No flag matches. <button class="btn" type="button" data-clear>Clear filters</button></div>',list=VIEW==='all';
 $('groups').hidden=list;$('flat').hidden=!list;
 let left=0;
 if(list){
  const rows=sorted(SHOWN).slice(0,(PAGE+1)*pageSize());left=SHOWN.length-rows.length;
  $('groups').innerHTML='';$('th').innerHTML=headHtml(x,true);
  $('tb').innerHTML=rows.length?rows.map(r=>rowHtml(r,x)).join(''):'<tr class="none"><td colspan="11">'+none+'</td></tr>';
 }else{
  $('tb').innerHTML='';
  if(GROUPS.length===1)OPEN.add(VIEW+GROUPS[0].key);     /* one merchant: nothing to choose, show the flags */
  left=GROUPS.length-(PAGE+1)*pageSize();
  $('groups').innerHTML=GROUPS.length?groupHtml(x):none;}
 const cs=chips();
 $('active').innerHTML=cs.map(c=>'<button type="button" class="fchip" data-k="'+c[0]+'" aria-label="Remove filter: '+esc(c[1])+'"><span>'+esc(c[1])+'</span> \u00d7</button>').join('');
 $('bClear').hidden=!cs.length;
 const inPanel=cs.filter(c=>c[0]!=='q').length;
 $('bFilters').textContent=inPanel?'Filters ('+inPanel+')':'Filters';
 for(const i of FIDS)$(i).classList.toggle('set',!!$(i).value&&$(i).value!=='all');
 $('msort').value=SORT.k?SORT.k+':'+SORT.dir:'';$('msort').hidden=!list;
 $('more').hidden=left<=0;$('more').textContent='Show '+plain(Math.min(Math.max(left,0),pageSize()))+' more';
 $('foot').textContent=left>0?plain(left)+' more '+(list?'flags':VIEW==='day'?'days':'merchants')+' below. Downloads include every row.':'';
 $('dlShown').disabled=!SHOWN.length;$('dlMer').disabled=!SHOWN.length;
 paintCover();}

/* rows exactly as they came in the flags file: same columns, same order, one tab */
function saveRows(rows,name){
 const F=FL[ch];if(!F||!rows.length)return;
 try{
  const wb=XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(rows.map(r=>F.rows[r.i]),F.hdr&&F.hdr.length?{header:F.hdr}:{}),'Flags');
  XLSX.writeFile(wb,('Flags '+CH[ch].name+name).replace(/[\\/:*?"<>|]+/g,' ')+' '+localDay(new Date())+'.xlsx');
 }catch(e){console.error(e);alert('Could not build the file. '+(e&&e.message?e.message:''));}}
const stName=()=>allOn()?'':' '+['bad','unk','ok'].filter(x=>FST[x]).map(x=>({bad:'owed',unk:'not judged',ok:'settled'}[x])).join(' + ');
/* one line per merchant account, and the total */
function saveTotals(){
 try{
  const g=group(SHOWN,'merchant'),rows=g.map(m=>[m.name,m.mid,m.n,m.a,m.old,m.last]);
  rows.push(['Total','',SHOWN.length,sumA(SHOWN),'','']);
  const wb=XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([['Merchant','Merchant number','Flags','Amount (EGP)','Oldest flag','Newest flag']].concat(rows)),'By merchant');
  XLSX.writeFile(wb,'Flags by merchant '+CH[ch].name+stName()+' '+localDay(new Date())+'.xlsx');
 }catch(e){console.error(e);alert('Could not build the file. '+(e&&e.message?e.message:''));}}

function wireResults(){
 for(const i of ['merch','how','seenf','age','dFrom','dTo'])$(i).addEventListener('change',changed);
 for(const i of ['minAmt','maxAmt'])$(i).addEventListener('input',changed);
 let t=0;$('q').addEventListener('input',()=>{clearTimeout(t);t=setTimeout(changed,90);});
 $('mfilt').addEventListener('change',()=>{const c=$('mfilt').value==='custom';$('dates').hidden=!c;
  if(!c){$('dFrom').value='';$('dTo').value='';}changed();});
 $('bands').addEventListener('click',e=>{const b=e.target.closest('[data-st]');if(!b)return;const k=b.dataset.st,all=k==='all';
  FST={bad:all||k==='bad',ok:all||k==='ok',unk:all||k==='unk'};changed();
  $('bands').querySelector('[data-st="'+k+'"]').focus({preventScroll:true});});
 const VK='kfo-flags-view';try{const v=localStorage.getItem(VK);if(v==='day'||v==='all')VIEW=v;}catch(_){}
 $('views').addEventListener('click',e=>{const b=e.target.closest('[data-v]');if(!b)return;VIEW=b.dataset.v;try{localStorage.setItem(VK,VIEW);}catch(_){}changed();});
 $('groups').addEventListener('click',e=>{
  const b=e.target.closest('button'),th=e.target.closest('th[data-g]'),g=e.target.closest('tr.g');
  if(b&&b.dataset.dl){const m=GROUPS[+b.dataset.dl];saveRows(m.rows.slice().sort((x,y)=>x.i-y.i),stName()+' '+(VIEW==='day'?m.key:m.name||m.mid));return;}
  if(b&&b.dataset.deep){const m=GROUPS[+b.dataset.deep];DEEP[m.key]=(DEEP[m.key]||50)+200;draw();return;}
  if(b&&b.hasAttribute('data-clear')){all();return;}
  if(th){const S=GSORT[VIEW],k=th.dataset.g;GSORT[VIEW]={k:k,dir:S.k===k?-S.dir:k==='a'||k==='n'||k==='key'?-1:1};changed();return;}
  if(g&&!String(getSelection())){const i=g.dataset.i,k=VIEW+GROUPS[+i].key;
   if(OPEN.has(k)&&GROUPS.length>1)OPEN.delete(k);else OPEN.add(k);draw();
   const n=$('groups').querySelector('tr.g[data-i="'+i+'"] button');if(n)n.focus({preventScroll:true});}});
 $('active').addEventListener('click',e=>{const b=e.target.closest('[data-k]');if(b)dropFilter(b.dataset.k);});
 const clear=()=>{resetFilters();draw();},all=()=>{FST={bad:true,ok:true,unk:true};clear();};
 $('bClear').addEventListener('click',clear);
 $('tb').addEventListener('click',e=>{if(e.target.closest('[data-clear]'))all();});
 $('bFilters').addEventListener('click',()=>{const o=$('fbar').classList.toggle('open');$('bFilters').setAttribute('aria-expanded',String(o));});
 $('th').addEventListener('click',e=>{const b=e.target.closest('button');if(b)setSort(b.parentNode.dataset.s);});
 $('msort').addEventListener('change',()=>{const v=$('msort').value.split(':');setSort(v[0],+v[1]||1);});
 $('more').addEventListener('click',()=>{PAGE++;draw();});
 $('dlShown').addEventListener('click',()=>saveRows(SHOWN,stName()));$('dlMer').addEventListener('click',saveTotals);
 wireDays();
 $('bFiles').addEventListener('click',()=>{toggleSrc(true);$('srcbar').scrollIntoView({block:'start'});});
 /* the statement search stays out of the way until it is wanted, and remembers it */
 const K='kfo-flags-search',b=$('bSearch'),set=o=>{const m=$('msq');if(m)m.hidden=!o;b.setAttribute('aria-expanded',String(o));};
 let on=false;try{on=localStorage.getItem(K)==='1';}catch(_){}
 b.addEventListener('click',()=>{on=!on;set(on);try{localStorage.setItem(K,on?'1':'0');}catch(_){}
  if(on){window.scrollTo(0,0);$('sqCard').focus();}});
 document.addEventListener('DOMContentLoaded',()=>set(on));}
