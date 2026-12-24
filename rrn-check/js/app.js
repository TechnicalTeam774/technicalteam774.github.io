
const $=i=>document.getElementById(i);
const CH={pos:{name:'POS',accent:'var(--pos)'},ecom:{name:'E-Commerce',accent:'var(--ecom)'}};
let FST={bad:true,ok:true,unk:true};
let ch='pos', DB={pos:{files:{}},ecom:{files:{}}}, IX={pos:null,ecom:null}, FL={pos:null,ecom:null}, TX={pos:null,ecom:null}, RES=[], CORR=[];
/* each channel's last result, so POS and Online are always shown apart and side by side */
let RESC={pos:null,ecom:null};
const norm=v=>String(v==null?'':v).trim();
const dig=v=>norm(v).replace(/\D/g,'');
const l4=v=>dig(v).slice(-4), f6=v=>dig(v).slice(0,6);
const amt=v=>{const n=parseFloat(String(v).replace(/,/g,''));return isNaN(n)?null:Math.round(n*100)/100;};
const money=n=>(n||0).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
const plain=n=>(n||0).toLocaleString('en-US');
const clean=s=>norm(s).toUpperCase().replace(/^KASHIER\s*\*?\s*/,'').replace(/[^A-Z0-9]/g,'');
function col(row,names){const ks=Object.keys(row);
 for(const n of names){const k=ks.find(k=>k.trim().toLowerCase()===n);if(k)return row[k];}
 for(const n of names){const k=ks.find(k=>k.trim().toLowerCase().replace(/[_\s]+/g,' ')===n);if(k)return row[k];}
 for(const n of names){const k=ks.find(k=>k.trim().toLowerCase().includes(n));if(k)return row[k];}return '';}
function mapCols(keys,spec){
 const m={},low=keys.map(k=>String(k).trim().toLowerCase()),flat=low.map(k=>k.replace(/[_\s]+/g,' '));
 for(const f in spec){let i=-1;
  for(const n of spec[f]){i=low.indexOf(n);if(i>=0)break;}
  if(i<0)for(const n of spec[f]){i=flat.indexOf(n);if(i>=0)break;}
  if(i<0)for(const n of spec[f]){i=low.findIndex(k=>k.includes(n));if(i>=0)break;}
  if(i>=0)m[f]=keys[i];}
 return m;}
const MS_SPEC={mid:['merchant number','merchant no'],card:['card number','card holder no'],
 amt:['transaction_amount','transaction amount'],date:['transaction_date','transaction date'],
 rrn:['reference_number','reference number','rrn'],auth:['authorization_code','authorization code'],
 batch:['batch number','transaction batch'],term:['terminal_id','terminal id','tid'],
 name:['merchant name'],net:['net_amount','net value','net amount'],
 bdate:['batch_date','batch date','statement date']};
const FL_SPEC={mid:['merchant number'],store:['store name','merchant name'],mi:['merchant id'],
 tx:['transaction id'],date:['date'],amt:['amount'],card:['card number'],
 rrn:['rrn','reference_number'],auth:['gateway transaction reference','authorization'],
 chan:['channel']};
const TX_SPEC={rrn:['rrn','reference number','reference_number'],tx:['transaction id'],
 mi:['merchant id'],store:['store name','merchant name'],amt:['amount'],date:['date'],
 card:['card number'],status:['status']};
const _iso=new Map();
function isoC(v){const k=typeof v==='object'?String(v):v;
 if(_iso.has(k))return _iso.get(k);const r=iso(v);if(_iso.size<60000)_iso.set(k,r);return r;}
function iso(v){if(v==null||v==='')return '';
 if(typeof v==='number'){const d=new Date(Date.UTC(1899,11,30)+v*864e5);return isNaN(d)?'':d.toISOString().slice(0,10);}
 if(v instanceof Date)return isNaN(v)?'':v.toISOString().slice(0,10);
 const s=String(v).trim();let m=s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})/);
 if(m)return m[3]+'-'+m[2].padStart(2,'0')+'-'+m[1].padStart(2,'0');
 m=s.match(/^(\d{4})-(\d{2})-(\d{2})/);if(m)return m[0];
 const d=new Date(s);return isNaN(d)?'':d.toISOString().slice(0,10);}
const MN=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const MF=['January','February','March','April','May','June','July','August','September','October','November','December'];
const pretty=d=>{if(!d)return '';const p=String(d).split('-');return p.length<3?d:p[2]+' '+MN[+p[1]-1]+' '+p[0];};
function why(e){
 if(e&&e.code&&UP.t().e[e.code])return UP.why(e);
 var n=(e&&e.name)||'', m=(e&&e.message)||String(e||'');
 if(typeof XLSX==='undefined')
  return 'The spreadsheet engine is not loaded. Reload the page.';
 if(n==='NotReadableError'||/could not be read|permission problems/i.test(m))
  return 'Windows would not hand the file over. It is almost always still open in Excel — close it there, then try again.';
 if(n==='NotFoundError'||/not found/i.test(m))
  return 'The file was moved, renamed or deleted after you picked it. Pick it again.';
 if(n==='QuotaExceededError'||/quota/i.test(m))
  return 'This browser has run out of storage for the tool. Remove some statement files, then try again.';
 if(n==='RangeError'||/allocation failed|out of memory|Invalid (string|array) length/i.test(m))
  return 'The browser ran out of memory. Remove some statement files from the list, then try again.';
 if(/password|encrypt/i.test(m))
  return 'The file is password protected. Remove the password in Excel and save it again.';
 if(/zip|corrupt|unsupported|Cannot find file/i.test(m))
  return 'This is not a readable spreadsheet. If a system exported it, open it in Excel and Save As .xlsx.';
 return (n?n+': ':'')+m;}
/** first sheet → {hdr, rows}: one object per row. slot: the upload box that shows the rows and the % */
async function read(f,slot){
 const d=await (slot||READER).read(f,{as:/\.csv$/i.test(f.name)?'text':'aoa',first:true}),t=d.sheets[0];
 if(!t)return {hdr:[],rows:[]};
 const rows=d.type==='csv'&&/\.csv$/i.test(f.name)?csvObjects(t.rows):await READER.objects(t,'');
 return {hdr:rows.length?Object.keys(rows[0]).map(x=>x.trim()).filter(x=>x&&!/^__EMPTY/.test(x)):(t.head||t.rows[0]||[]).map(x=>String(x==null?'':x).trim()).filter(Boolean),rows};}
const NUM=/^\s*(-?(0|[1-9]\d*|[1-9]\d{0,2}(,\d{3})+)(\.\d+)?|\((0|[1-9]\d*|[1-9]\d{0,2}(,\d{3})+)(\.\d+)?\))\s*$/;
/** a .csv is read as text: codes keep their zeros, plain amounts become numbers. Slash dates are day first;
    a column that can only be month first (12/17/2026) is turned into 2026-12-17 */
function csvObjects(l){
 const keys=[],used={};let w=0;for(const r of l)if(r.length>w)w=r.length;
 for(let i=0;i<w;i++){const h=(l[0]||[])[i]||'__EMPTY';let k=h,n=1;while(used[k])k=h+'_'+n++;used[k]=1;keys.push(k);}
 const D=/^\s*(\d{1,2})\/(\d{1,2})\/(\d{4})/,mdy=keys.map((k,i)=>{let us=false;for(let r=1;r<l.length;r++){const m=D.exec(l[r][i]||'');if(!m)continue;if(+m[1]>12)return false;if(+m[2]>12)us=true;}return us;});
 const out=[];
 for(let r=1;r<l.length;r++){const row=l[r];if(!row.some(v=>v!==''&&v!=null))continue;
  const o={};for(let i=0;i<w;i++){let v=row[i]==null?'':row[i];
   const dm=D.exec(v);
   if(dm){if(mdy[i]||+dm[2]>12)v=v.replace(D,(x,m,d,y)=>y+'-'+m.padStart(2,'0')+'-'+d.padStart(2,'0'));}
   else if(NUM.test(v)&&v.replace(/\D/g,'').length<16)v=v.trim()[0]==='('?-Number(v.replace(/[(),\s]/g,'')):Number(v.replace(/[,\s]/g,''));
   o[keys[i]]=v;}
  out.push(o);}
 return out;}
function idb(mode,store,fn){return new Promise((res,rej)=>{const r=indexedDB.open('rrncheck',3);
 r.onupgradeneeded=e=>{const d=e.target.result;
  if(!d.objectStoreNames.contains('s'))d.createObjectStore('s');
  if(!d.objectStoreNames.contains('raw'))d.createObjectStore('raw');
  if(!d.objectStoreNames.contains('ix'))d.createObjectStore('ix');};
 r.onsuccess=e=>{let t;try{t=e.target.result.transaction(store,mode);}catch(err){rej(err);return;}
  const o=t.objectStore(store),q=fn(o);
  t.oncomplete=()=>res(q&&q.result);t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error);};
 r.onerror=()=>rej(r.error);});}
const rk=(c,n)=>c+'|'+n;
const putRaw=(c,n,rows)=>idb('readwrite','raw',o=>o.put(rows,rk(c,n)));
const getRaw=(c,n)=>idb('readonly','raw',o=>o.get(rk(c,n)));
const dropRaw=(c,n)=>idb('readwrite','raw',o=>o.delete(rk(c,n)));
const putIx=(c,n,ix)=>idb('readwrite','ix',o=>o.put(ix,rk(c,n)));
const getIx=(c,n)=>idb('readonly','ix',o=>o.get(rk(c,n)));
const dropIx=(c,n)=>idb('readwrite','ix',o=>o.delete(rk(c,n)));
/* Everything the file list, KPIs, month view and the solid-date rule need,
   small enough to keep in memory for every file at once. */
function fmeta(ix,hdr,nRaw,noRaw){
 const dates={};let val=0,rrnN=0,fmin='',fmax='';
 for(let i=0;i<ix.length;i++){const r=ix[i];
  if(r[11])rrnN++;
  val+=r[3];
  const d=r[8];
  if(d){dates[d]=(dates[d]||0)+1;if(!fmin||d<fmin)fmin=d;if(!fmax||d>fmax)fmax=d;}}
 return {hdr:hdr||[],n:nRaw,cnt:ix.length,val:val,rrnN:rrnN,from:fmin,to:fmax,dates:dates,noRaw:!!noRaw};}
const save=()=>idb('readwrite','s',o=>o.put(DB,'db'))
 .catch(e=>{console.error('save failed',e);alert('Could not save to this browser.\n\n'+why(e));});
/* v1 kept every raw row in the same record as the file list, which is what made
   the tab heavy. Move them into their own store once, on first open. */
async function load(){
 let v;try{v=await idb('readonly','s',o=>o.get('db'));}catch(e){console.error(e);return;}
 if(!(v&&v.pos&&v.ecom))return;
 let moved=0;
 for(const c of ['pos','ecom']){
  for(const n in v[c].files){
   const F=v[c].files[n];if(!F)continue;
   if(F.rows){                       /* v1: raw rows sat in the same record */
    const ix=compact(F.rows);
    try{await putRaw(c,n,F.rows);}catch(e){console.error('migrate raw',n,e);}
    try{await putIx(c,n,ix);}catch(e){console.error('migrate ix',n,e);}
    v[c].files[n]=fmeta(ix,F.hdr,F.rows.length);
    F.rows=null;moved++;
    await new Promise(r=>setTimeout(r,0));}
   else if(F.ix){                    /* v2: index sat in the same record */
    try{await putIx(c,n,F.ix);}catch(e){console.error('migrate ix',n,e);}
    v[c].files[n]=fmeta(F.ix,F.hdr,F.n||F.ix.length);
    moved++;
    await new Promise(r=>setTimeout(r,0));}
   else if(F.cnt==null){v[c].files[n]=fmeta([],F.hdr,F.n||0);}}}
 DB=v;
 if(moved){try{await idb('readwrite','s',o=>o.put(DB,'db'));}catch(e){console.error(e);}}}

/* Same field order and same rules as before — only lifted out of index()
   so it runs once per file at load time instead of over raw rows each time. */
function compact(rows){
 const out=[];if(!rows||!rows.length)return out;
 const M=mapCols(Object.keys(rows[0]),MS_SPEC);
 const kM=M.mid,kC=M.card,kA=M.amt,kD=M.date,kR=M.rrn,kU=M.auth,kB=M.batch,kT=M.term,kN=M.name,kNet=M.net,kBD=M.bdate;
 for(let i=0;i<rows.length;i++){const r=rows[i];
  const mid=kM?dig(r[kM]):''; const card=kC?r[kC]:''; const a=kA?amt(r[kA]):null;
  if(!mid||!card||a==null)continue;
  out.push([mid,f6(card),l4(card),a,
   kU?dig(r[kU]).padStart(6,'0'):'',kB?norm(r[kB]):'',kT?norm(r[kT]):'',
   kN?clean(r[kN]):'',kD?isoC(r[kD]):'',kNet?(amt(r[kNet])||0):0,kBD?isoC(r[kBD]):'',kR?dig(r[kR]):'']);}
 return out;}
/* No rows here any more — totals come from each file's stored summary,
   so this stays instant whether 10 files are loaded or 400. */
function index(c){
 const out={dates:{},count:0,value:0,rrn:0,meta:{}};
 for(const fn in DB[c].files){
  const F=DB[c].files[fn]||{};
  out.count+=F.cnt||0; out.value+=F.val||0; out.rrn+=F.rrnN||0;
  const dd=F.dates||{};
  for(const d in dd)out.dates[d]=(out.dates[d]||0)+dd[d];
  out.meta[fn]={n:F.n||0,from:F.from||'',to:F.to||''};}
 IX[c]=out; if(RESC[c])RESC[c].stale=true; return out;}
function memNote(){
 try{
  var p=performance&&performance.memory;if(!p||!p.usedJSHeapSize)return '';
  var gb=p.usedJSHeapSize/1073741824,lim=p.jsHeapSizeLimit/1073741824;
  var pct=lim?Math.round(gb/lim*100):0;
  var t=' Memory '+gb.toFixed(2)+' GB of '+lim.toFixed(1)+' GB ('+pct+'%).';
  if(pct>=80)t+=' Close to the limit — remove some files before adding more.';
  return t;
 }catch(_){return '';}}
/* text from a file (names, IDs, notes) is shown as text, never as HTML */
const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function kpis(id,arr){$(id).innerHTML='<div class="kpis">'+arr.map(a=>'<div class="kpi"><div class="k">'+a[0]+'</div><div class="v num">'+a[1]+'</div></div>').join('')+'</div>';}
function monthView(dates){
 const byM={};
 for(const d in dates){const k=d.slice(0,7);(byM[k]=byM[k]||{})[+d.slice(8,10)]=dates[d];}
 const keys=Object.keys(byM).sort();
 if(!keys.length)return '';
 return '<div class="months">'+keys.map(k=>{
  const [y,m]=k.split('-'), dim=new Date(+y,+m,0).getDate(), days=byM[k];
  let have=0,thin=0,cells='';
  for(let i=1;i<=dim;i++){
   const c=days[i]||0, cl=c>400?'has':(c>0?'thin':'');
   if(c>400)have++;else if(c)thin++;
   cells+='<div class="day '+cl+'" data-t="'+i+' '+MN[+m-1]+' '+y+(c?' \u00b7 '+plain(c)+' rows':' \u00b7 nothing loaded')+'">'+i+'</div>';}
  for(let i=dim;i<31;i++)cells+='<div style="visibility:hidden"></div>';
  return '<div class="mo"><div class="mh"><span class="mn">'+MF[+m-1]+' '+y+'</span><span class="mc num">'+
    have+' of '+dim+' days'+(thin?' \u00b7 '+thin+' partial':'')+'</span></div><div class="days">'+cells+'</div></div>';
 }).join('')+'</div>';}
function paintA(){
 const fs=Object.keys(DB[ch].files); $('ctA').textContent=CH[ch].name;
 if(!fs.length){IX[ch]={rows:[],dates:{},count:0,value:0,rrn:0};$('kA').innerHTML='';$('mA').innerHTML='';$('lA').innerHTML='';return;}
 const X=IX[ch]||index(ch);
 kpis('kA',[['Files',plain(fs.length)],['Transactions',plain(X.count)],
  ['Total value','EGP '+money(X.value)],['With an RRN',plain(X.rrn)]]);
 $('mA').innerHTML=monthView(X.dates);
 drawFiles();}
function drawFiles(){
 const fs=Object.keys(DB[ch].files).sort(); if(!fs.length){$('lA').innerHTML='';return;}
 const q=(window._fq||'').trim().toLowerCase();
 const show=q?fs.filter(f=>f.toLowerCase().includes(q)):fs;
 const meta=(IX[ch]&&IX[ch].meta)||{};
 $('lA').innerHTML='<input class="fsearch" id="fsq" type="search" placeholder="Find a statement by name" value="'+esc(window._fq)+'">'+
  '<div class="flist">'+(show.length?show.map(f=>{
   const m=meta[f]||{},rng=m.from?(m.from===m.to?pretty(m.from):pretty(m.from)+' \u2013 '+pretty(m.to)):'';
   return '<div class="frow2"><span class="nm"><b>'+esc(f)+'</b>'+(rng?'<span>'+rng+'</span>':'')+'</span>'+
    '<span class="mt num">'+plain(m.n||DB[ch].files[f].rows.length)+'</span>'+
    '<button class="dlb" data-f="'+esc(encodeURIComponent(f))+'" title="Download this statement">&#8681;</button>'+
    '<button class="x" data-f="'+esc(encodeURIComponent(f))+'" title="Remove">&times;</button></div>';}).join('')
   :'<div class="frow2"><span class="nm" style="color:var(--mute)">Nothing matches that name.</span></div>')+'</div>'+
  '<div class="hint">'+plain(fs.length)+' statement file'+(fs.length>1?'s':'')+' loaded.'+memNote()+' Use \u2193 to download one on its own.</div>';
 const si=$('fsq');
 if(si){si.oninput=()=>{window._fq=si.value;drawFiles();setTimeout(()=>{const n=$('fsq');if(n){n.focus();n.setSelectionRange(n.value.length,n.value.length);}},0);};}
 $('lA').querySelectorAll('.x').forEach(b=>b.onclick=()=>delFile(decodeURIComponent(b.dataset.f)));
 $('lA').querySelectorAll('.dlb').forEach(b=>b.onclick=()=>dlOne(decodeURIComponent(b.dataset.f)));}
async function dlOne(name){
 const F=DB[ch].files[name];if(!F){alert('That file is not loaded.');return;}
 try{
  const rows=await getRaw(ch,name);
  if(!rows||!rows.length){alert('That file has no rows.');return;}
  const wb=XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(rows,F.hdr&&F.hdr.length?{header:F.hdr}:{}),'Sheet1');
  XLSX.writeFile(wb,name.replace(/\.(xlsx|xls|csv)$/i,'')+'.xlsx');
 }catch(e){console.error(e);alert('Could not build the file.\n\n'+why(e));}}
function paintB(){
 const F=FL[ch];$('ctB').textContent=CH[ch].name;
 if(!F){$('kB').innerHTML='';$('mB').innerHTML='';$('lB').innerHTML='';return;}
 const ds=F.parsed.map(r=>r.date).filter(Boolean).sort();
 const withR=F.parsed.filter(r=>r.rrn).length;
 kpis('kB',[['Transactions',plain(F.parsed.length)],['Total value','EGP '+money(F.parsed.reduce((s,r)=>s+(r.a||0),0))],
  ['With an RRN',plain(withR)],['Period',ds.length?pretty(ds[0])+' \u2013 '+pretty(ds[ds.length-1]):'\u2014']]);
 const cnt={};for(const r of F.parsed)if(r.date)cnt[r.date]=(cnt[r.date]||0)+1;
 $('mB').innerHTML=monthView(cnt);
 $('lB').innerHTML='<div class="flist"><div class="frow2"><span class="nm">'+esc(F.name)+'</span><span class="mt num">'+plain(F.rows.length)+'</span><button class="x" id="xf" title="Remove">&times;</button></div></div>';
 $('xf').onclick=()=>{FL[ch]=null;RES=[];RESC[ch]=null;paintB();chStrip();$('res').hidden=true;$('gap').innerHTML='';};}
async function delFile(name){
 if(!DB[ch].files[name]||!confirm('Remove "'+name+'"?'))return;
 delete DB[ch].files[name]; try{await dropRaw(ch,name);}catch(e){console.error(e);}
 try{await dropIx(ch,name);}catch(e){console.error(e);}
 index(ch); paintA(); paintTabs(); if(FL[ch])run(); save();}
async function addMS(files,onlyTool){
 let list=Array.from(files).filter(f=>/\.(xlsx|xls|csv)$/i.test(f.name));
 if(onlyTool){
  const t=list.filter(f=>/tool/i.test(f.name));
  if(!t.length){alert(list.length?('Found '+list.length+' spreadsheet file(s), but none has "Tool" in the name.'):'No spreadsheet files were found in that folder.');return;}
  list=t;}
 if(!list.length){alert('No spreadsheet files were found. Drop the folders themselves, or pick the files directly.');return;}
 const slot=SLOT.A,bar=$('bar'),lbl=$('subA'),orig=lbl.textContent;bar.style.display='block';slot.queue(list);
 let i=0,added=0,skipped=0,noRawN=0;const failed=[],addedNames=[];
 for(const file of list){
  lbl.textContent='Reading '+file.name+'  \u00b7  '+(i+1)+' of '+list.length;
  if(!slot.waiting(file)){i++;continue;}
  if(DB[ch].files[file.name]){skipped++;slot.drop(file);}
  else{try{const {hdr,rows}=await read(file,slot);
    const ix=compact(rows);
    let noRaw=false;
    try{await putRaw(ch,file.name,rows);}
    catch(e){console.warn('raw not kept for',file.name,e);noRaw=true;noRawN++;}
    await putIx(ch,file.name,ix);
    DB[ch].files[file.name]=fmeta(ix,hdr,rows.length,noRaw);
    added++;addedNames.push(file.name);}catch(e){if(e.code==='cancelled'){i++;continue;}console.error(file.name,e);slot.drop(file);failed.push(file.name+' — '+why(e));}}
  i++;bar.firstElementChild.style.width=(i/list.length*100)+'%';
  await new Promise(r=>requestAnimationFrame(()=>setTimeout(r,0)));}
 slot.paint([]);lbl.textContent='Indexing \u2026';
 await new Promise(r=>setTimeout(r,20));
 index(ch); paintA(); paintTabs(); if(FL[ch])run();
 const total=Object.keys(DB[ch].files).length;
 $('addmsg').textContent=added?('Added '+added+' file'+(added>1?'s':'')+(skipped?', '+skipped+' already loaded':'')+'. '+total+' in total.')
   :(skipped?'Those '+skipped+' file'+(skipped>1?'s were':' was')+' already loaded. '+total+' in total.':'');
 if(noRawN)$('addmsg').textContent+=' '+noRawN+' of them are matched but cannot be re-downloaded from here \u2014 browser storage is full.';
 if(failed.length)alert(failed.length+' file'+(failed.length>1?'s':'')+' could not be read:\n\n'+failed.slice(0,8).join('\n')+(failed.length>8?'\n\u2026and '+(failed.length-8)+' more.':''));
 lbl.textContent='Saving to this browser \u2026';
 save().then(()=>{lbl.textContent=orig;});
 if(window.RV&&addedNames.length)RV.statementsAdded(ch,addedNames);   /* team database → Drive archive */
 setTimeout(()=>{bar.style.display='none';bar.firstElementChild.style.width='0';},350);}
async function addFlags(file){
 const lbl=$('ctB'); lbl.textContent='Reading …';
 let d;try{d=await read(file,SLOT.B);}catch(e){lbl.textContent=CH[ch].name;if(e.code!=='cancelled')console.error('read failed:',file.name,e);return;}
 SLOT.B.paint([]);
 const keys=d.rows.length?Object.keys(d.rows[0]):[];
 const M=keys.length?mapCols(keys,FL_SPEC):{};
 /* One export can carry both channels. Send each row to the side it belongs to,
    so POS flags are never checked against e-commerce statements or the reverse. */
 const bucket={pos:[],ecom:[]};let unknown=0;
 for(const r of d.rows){
  const v=M.chan?norm(r[M.chan]).toLowerCase():'';
  let c;
  if(/pos|point of sale/.test(v))c='pos';
  else if(/online|e-?commerce|ecom/.test(v))c='ecom';
  else {c=ch;unknown++;}
  bucket[c].push(r);}
 const build=(name,rows)=>({name:name,hdr:d.hdr,rows:rows,
  parsed:rows.map((r,i)=>({i,mid:M.mid?dig(r[M.mid]):'',store:M.store?norm(r[M.store]):'',
   mi:M.mi?norm(r[M.mi]):'',tx:M.tx?norm(r[M.tx]):'',date:M.date?isoC(r[M.date]):'',
   a:M.amt?amt(r[M.amt]):null,card:M.card?norm(r[M.card]):'',rrn:M.rrn?dig(r[M.rrn]):'',
   auth:M.auth?norm(r[M.auth]):''}))});
 for(const c of ['pos','ecom']){
  if(bucket[c].length)FL[c]=build(file.name,bucket[c]);
  else if(M.chan&&!unknown)FL[c]=null;}
 const parts=[];
 if(bucket.ecom.length)parts.push(plain(bucket.ecom.length)+' e-commerce');
 if(bucket.pos.length)parts.push(plain(bucket.pos.length)+' POS');
 $('splitmsg').textContent=(M.chan&&parts.length>1)
  ? ('Split by the Channel column: '+parts.join(' and ')+'. Each side is checked only against its own statements.')
  : (unknown?plain(unknown)+' row'+(unknown===1?'':'s')+' carry no channel, so they are kept on the tab you loaded them from.':'');
 /* Nothing in this file belongs to the tab you are on — go where the rows went. */
 if(!FL[ch]){
  const other=ch==='pos'?'ecom':'pos';
  if(FL[other]){
   $('splitmsg').textContent='Every row in this file is '+CH[other].name+', so '+CH[other].name+' is now showing.'
    +(M.chan?'':' Add a Channel column if you want it split.');
   setTab(other);}}
 paintTabs();paintB();
 /* the whole sheet, both channels, checked now: each side only against its own statements */
 const other=ch==='pos'?'ecom':'pos';
 if(FL[other]&&(IX[other]||index(other)).count)await run(other);else{RESC[other]=null;}
 await run(ch);
 chStrip();
 if(window.RV)RV.flagsAdded();}                                     /* keep every flag; a re-upload adds only new ones */                                     /* keep every flag; a re-upload adds only new ones */
async function addTX(file){
 const lbl=$('ctC'); lbl.textContent='Reading \u2026';
 let d;try{d=await read(file,SLOT.C);}catch(e){lbl.textContent=CH[ch].name;if(e.code!=='cancelled')console.error('read failed:',file.name,e);return;}
 SLOT.C.paint([]);
 const M=d.rows.length?mapCols(Object.keys(d.rows[0]),TX_SPEC):{};
 TX[ch]={name:file.name,hdr:d.hdr,rows:d.rows,
  parsed:d.rows.map(r=>({rrn:M.rrn?dig(r[M.rrn]):'',tx:M.tx?norm(r[M.tx]):'',
   mid:M.mi?norm(r[M.mi]):'',store:M.store?norm(r[M.store]):'',
   a:M.amt?amt(r[M.amt]):null,date:M.date?isoC(r[M.date]):'',
   card:M.card?norm(r[M.card]):'',status:M.status?norm(r[M.status]):''}))};
 paintC();fixFlags();}
function paintC(){
 const X=TX[ch];$('ctC').textContent=CH[ch].name;
 if(!X){$('kC').innerHTML='';$('lC').innerHTML='';$('fixwrap').hidden=true;return;}
 const wr=X.parsed.filter(r=>r.rrn).length;
 kpis('kC',[['Transactions',plain(X.parsed.length)],['With an RRN',plain(wr)],
  ['Distinct RRNs',plain(new Set(X.parsed.filter(r=>r.rrn).map(r=>r.rrn)).size)],
  ['Merchants',plain(new Set(X.parsed.map(r=>r.mid).filter(Boolean)).size)]]);
 $('lC').innerHTML='<div class="flist"><div class="frow"><span class="nm">'+esc(X.name)+'</span><span class="mt num">'+plain(X.rows.length)+'</span><button class="x" id="xc" title="Remove">&times;</button></div></div>';
 $('xc').onclick=()=>{TX[ch]=null;CORR=[];paintC();};}
function fixFlags(){
 const F=FL[ch],X=TX[ch];
 if(!F||!X){$('fixwrap').hidden=true;return;}
 const byRRN=new Map();
 for(const t of X.parsed){ if(!t.rrn)continue;
   const cur=byRRN.get(t.rrn);
   if(!cur||(cur.status!=='Approved'&&t.status==='Approved')) byRRN.set(t.rrn,t); }
 CORR=F.parsed.map(f=>{
  const t=f.rrn?byRRN.get(f.rrn):null;
  let st='none';
  if(t) st=(norm(t.tx)===norm(f.tx))?'same':'diff';
  return{rrn:f.rrn,st,ftx:f.tx,fmid:f.mi,fstore:f.store,fa:f.a,fdate:f.date,
   ctx:t?t.tx:'',cmid:t?t.mid:'',cstore:t?t.store:'',ca:t?t.a:null,cdate:t?t.date:''};});
 const d=CORR.filter(r=>r.st==='diff').length,s=CORR.filter(r=>r.st==='same').length,n=CORR.filter(r=>r.st==='none').length;
 $('fixsub').textContent=plain(d)+' pointing at the wrong transaction \u00b7 '+plain(s)+' already correct \u00b7 '+plain(n)+' with no matching RRN';
 $('fixwrap').hidden=false;drawFix();
 if(window.RV)RV.corrections(ch);}
function drawFix(){
 const f=$('ffilt').value,q=$('fq').value.trim().toLowerCase();
 const show=CORR.filter(r=>(f==='all'||r.st===f)&&(!q||[r.rrn,r.ftx,r.fmid,r.fstore,r.ctx,r.cmid,r.cstore].join(' ').toLowerCase().includes(q)));
 const lab={diff:'Wrong',same:'Correct',none:'Not found'};
 const cls={diff:'bad',same:'ok',none:'unk'};
 $('ftb').innerHTML=show.length?show.slice(0,400).map(r=>
  '<tr><td class="num">'+esc(r.rrn)+'</td>'+
  '<td><span class="pill '+cls[r.st]+'"><i></i>'+lab[r.st]+'</span></td>'+
  '<td class="num '+(r.st==='diff'?'was':'')+'">'+esc(r.ftx)+'</td><td class="num">'+esc(r.fmid)+'</td><td>'+esc(r.fstore)+'</td>'+
  '<td class="arrow">&rarr;</td>'+
  '<td class="num '+(r.st==='diff'?'now':'')+'">'+esc(r.ctx)+'</td><td class="num">'+esc(r.cmid)+'</td><td>'+esc(r.cstore)+'</td>'+
  '<td class="r num">'+(r.ca==null?'':money(r.ca))+'</td><td class="num">'+pretty(r.cdate)+'</td></tr>').join('')
  :'<tr><td colspan="11"><div class="empty">Nothing matches that filter.</div></td></tr>';
 $('ffoot').textContent=show.length>400?'Showing the first 400 of '+plain(show.length)+'. Download the file for the full list.':'';}
async function run(c){
 c=c||ch;
 const F=FL[c];if(!F)return;
 const X=IX[c]||index(c);
 if(!X.count){if(c===ch)alert('Load the '+CH[c].name+' merchant statements first.');return;}
 /* Only the keys this flags file could possibly match are worth holding on to.
    A flags file is a couple of thousand rows, so these stay small no matter
    how many statements are loaded. */
 const wantR=new Set(),wantM=new Set(),wantN=new Set();
 for(const f of F.parsed){
  const key=f6(f.card)+'|'+l4(f.card)+'|'+f.a;
  if(f.rrn)wantR.add(f.rrn);
  wantM.add(f.mid+'|'+key);
  wantN.add(clean(f.store)+'|'+key);}
 const byRRN=new Map(),byMid=new Map(),byName=new Map();
 const names=Object.keys(DB[c].files),lbl=$('ctB');
 const bar=$('bar');if(bar){bar.style.display='block';bar.firstElementChild.style.width='0';}
 for(let i=0;i<names.length;i++){
  if(names.length>8)lbl.textContent=CH[c].name+' \u00b7 checking statement '+(i+1)+' of '+names.length+' \u2026';
  let ix=[];try{ix=(await getIx(c,names[i]))||[];}catch(e){console.error('index read',names[i],e);}
  for(let j=0;j<ix.length;j++){const r=ix[j];
   if(r[11]&&wantR.has(r[11]))byRRN.set(r[11],r);
   const km=r[0]+'|'+r[1]+'|'+r[2]+'|'+r[3];
   if(wantM.has(km))byMid.set(km,r);
   if(r[7]){const kn=r[7]+'|'+r[1]+'|'+r[2]+'|'+r[3];
    if(wantN.has(kn))byName.set(kn,r);}}
  ix=null;
  if(bar)bar.firstElementChild.style.width=((i+1)/names.length*100)+'%';
  await new Promise(r=>requestAnimationFrame(()=>setTimeout(r,0)));}
 lbl.textContent=CH[ch].name;
 if(bar){setTimeout(()=>{bar.style.display='none';bar.firstElementChild.style.width='0';},300);}
 const solid=new Set(Object.keys(X.dates).filter(d=>X.dates[d]>400));
 const out=F.parsed.map(f=>{
  const key=f6(f.card)+'|'+l4(f.card)+'|'+f.a;
  let hit=null,how=[];
  if(f.rrn&&byRRN.has(f.rrn)){hit=byRRN.get(f.rrn);how=['RRN'];
    if(hit[3]===f.a)how.push('amount'); if(hit[2]===l4(f.card))how.push('card');}
  if(!hit){hit=byMid.get(f.mid+'|'+key);if(hit)how=['merchant no.','card','amount'];}
  if(!hit){hit=byName.get(clean(f.store)+'|'+key);if(hit)how=['merchant name','card','amount'];}
  const authOk=hit&&dig(f.auth).padStart(6,'0')===hit[4];
  if(hit&&authOk&&!how.includes('auth code'))how.push('auth code');
  return{...f,st:hit?'ok':(solid.has(f.date)?'bad':'unk'),how,authOk:!!authOk,byRRN:!!(hit&&how[0]==='RRN'),
   sdate:hit?hit[8]:'',bdate:hit?hit[10]:'',batch:hit?hit[5]:'',term:hit?hit[6]:'',
   net:hit?hit[9]:null,sauth:hit?hit[4]:'',srrn:hit?hit[11]:''};});
 RESC[c]={F:F,rows:out,stale:false};
 if(c!==ch){chStrip();return;}
 RES=out;
 const ms=[...new Set(RES.map(r=>r.date&&r.date.slice(0,7)).filter(Boolean))].sort();
 $('mfilt').innerHTML='<option value="all">All months</option>'+ms.map(m=>'<option value="'+esc(m)+'">'+MF[+m.slice(5,7)-1]+' '+m.slice(0,4)+'</option>').join('');
 const mers=[...new Set(RES.map(r=>r.store).filter(Boolean))].sort((a,b)=>a.localeCompare(b));
 $('merch').innerHTML='<option value="all">All merchants ('+plain(mers.length)+')</option>'+
  mers.map(m=>'<option value="'+esc(m)+'">'+esc(m)+'</option>').join('');
 FST={bad:true,ok:true,unk:true};$('minAmt').value='';$('how').value='all';$('merch').value='all';$('seenf').value='all';
 gaps();draw();$('res').hidden=false;paintTabs();toggleSrc(false);chStrip();
 if(window.RV)RV.results(ch);}
/* POS and Online, side by side: what this flags file says for each, new rows apart */
function tally(rows){
 const t={n:0,a:0,nw:0,ok:[0,0],bad:[0,0],unk:[0,0],nwok:0,nwbad:0,nwunk:0};
 for(const r of rows){t.n++;t.a+=r.a||0;t[r.st][0]++;t[r.st][1]+=r.a||0;
  if(r.seen===null){t.nw++;t['nw'+r.st]++;}}
 return t;}
function chStrip(){
 const el=$('chsum');if(!el)return;
 const any=FL.pos||FL.ecom;if(!any){el.innerHTML='';return;}
 el.innerHTML=['pos','ecom'].map(c=>{
  const F=FL[c],R=RESC[c],on=c===ch?' on':'';
  const head='<div class="chh"><b>'+(c==='pos'?'POS \u00b7 acc 120':'Online \u00b7 acc 73')+'</b>'+(on?'<span class="chon">showing</span>':'<span class="chgo">open</span>')+'</div>';
  if(!F)return '<button type="button" class="chc'+on+'" data-ch="'+c+'">'+head+'<div class="chz">No '+CH[c].name+' rows in this flags file.</div></button>';
  if(!R||R.F!==F)return '<button type="button" class="chc'+on+'" data-ch="'+c+'">'+head+'<div class="chz">'+plain(F.parsed.length)+' rows \u00b7 '+((IX[c]||{}).count?'open this tab to check them':'no '+CH[c].name+' statements loaded yet')+'</div></button>';
  const t=tally(R.rows),known=R.rows.some(r=>r.seen!==undefined);
  return '<button type="button" class="chc'+on+'" data-ch="'+c+'">'+head+
   '<div class="chr"><span>Rows in file</span><b class="num">'+plain(t.n)+'</b></div>'+
   (known?'<div class="chr"><span>New this upload</span><b class="num">'+plain(t.nw)+'</b></div>':'')+
   '<div class="chr bad"><span>Still owed</span><b class="num">'+plain(t.bad[0])+' \u00b7 EGP '+money(t.bad[1])+'</b></div>'+
   '<div class="chr ok"><span>Already settled</span><b class="num">'+plain(t.ok[0])+' \u00b7 EGP '+money(t.ok[1])+'</b></div>'+
   '<div class="chr unk"><span>Can\u2019t judge yet</span><b class="num">'+plain(t.unk[0])+' \u00b7 EGP '+money(t.unk[1])+'</b></div>'+
   (known&&t.nw?'<div class="chn">New: '+plain(t.nwok)+' settled \u00b7 '+plain(t.nwbad)+' owed \u00b7 '+plain(t.nwunk)+' can\u2019t judge</div>':'')+
   (R.stale?'<div class="chn">Statements changed. Open this tab to refresh.</div>':'')+
   '</button>';}).join('');
 el.querySelectorAll('.chc').forEach(b=>b.addEventListener('click',()=>{
  if(b.dataset.ch===ch)return;
  const t=document.querySelector('.tab[data-ch="'+b.dataset.ch+'"]');if(t)t.click();}));}
const seenTxt=r=>r.seen===undefined?'':(r.seen===null?'New':'Seen '+pretty(r.seen.first)+(r.seen.prev?' \u00b7 was '+r.seen.prev:''));
/* the tab's last result, without reading every statement again */
function showSaved(){
 RES=RESC[ch].rows;
 const ms=[...new Set(RES.map(r=>r.date&&r.date.slice(0,7)).filter(Boolean))].sort();
 $('mfilt').innerHTML='<option value="all">All months</option>'+ms.map(m=>'<option value="'+esc(m)+'">'+MF[+m.slice(5,7)-1]+' '+m.slice(0,4)+'</option>').join('');
 const mers=[...new Set(RES.map(r=>r.store).filter(Boolean))].sort((a,b)=>a.localeCompare(b));
 $('merch').innerHTML='<option value="all">All merchants ('+plain(mers.length)+')</option>'+
  mers.map(m=>'<option value="'+esc(m)+'">'+esc(m)+'</option>').join('');
 FST={bad:true,ok:true,unk:true};$('minAmt').value='';$('how').value='all';$('merch').value='all';$('seenf').value='all';
 gaps();draw();$('res').hidden=false;chStrip();}
function gaps(){
 const need={};
 for(const r of RES)if(r.st==='unk'&&r.date)need[r.date]=(need[r.date]||0)+(r.a||0);
 const ks=Object.keys(need).sort();
 if(!ks.length){$('gap').innerHTML='';return;}
 const tot=ks.reduce((s,k)=>s+need[k],0),SHOW=8,rest=ks.length-SHOW;
 const chip=k=>'<span class="chip">'+pretty(k)+' <b class="num">'+money(need[k])+'</b></span>';
 $('gap').innerHTML='<div class="alert"><h3>'+plain(ks.length)+' date'+(ks.length>1?'s':'')+' cannot be checked yet</h3>'+
  '<p>No merchant statement is loaded for '+(ks.length>1?'these dates':'this date')+', so EGP '+money(tot)+
  ' is still undecided. Add the statement files for '+(ks.length>1?'them':'it')+' and the result updates on its own.</p>'+
  '<div class="chips">'+ks.slice(0,SHOW).map(chip).join('')+'</div>'+
  (rest>0?'<div class="chips hid" id="gapmore">'+ks.slice(SHOW).map(chip).join('')+'</div>'+
    '<button class="morebtn" id="gaptog" type="button">Show the other '+plain(rest)+'</button>':'')+
  '</div>';
 const t=$('gaptog');
 if(t)t.onclick=()=>{const m=$('gapmore'),h=m.classList.toggle('hid');
  t.textContent=h?('Show the other '+plain(rest)):'Show fewer';};}
function draw(){
 const mf=$('mfilt').value,q=$('q').value.trim().toLowerCase();
 const mv=$('merch').value,hw=$('how').value;
 const minA=parseFloat($('minAmt').value),sf=$('seenf').value;
 const base=mf==='all'?RES:RES.filter(r=>r.date&&r.date.slice(0,7)===mf);
 const sum=c=>{const x=base.filter(r=>r.st===c);return[x.length,x.reduce((s,r)=>s+(r.a||0),0)];};
 const [on,oa]=sum('ok'),[bn,ba]=sum('bad'),[un,ua]=sum('unk');
 const byr=base.filter(r=>r.st==='ok'&&r.byRRN).length;
 $('bands').innerHTML=
  '<div class="vc owed"><h3>Still owed to us</h3>'+
   '<div class="amt num">EGP '+money(ba)+'</div><div class="cnt num">'+plain(bn)+' flag'+(bn===1?'':'s')+'</div>'+
   '<p class="note">Not in any statement you have loaded. This is the list to send to the bank.</p></div>'+
  '<div class="vc settled"><h3>Already settled</h3>'+
   '<div class="amt num">EGP '+money(oa)+'</div><div class="cnt num">'+plain(on)+' flag'+(on===1?'':'s')+'</div>'+
   '<p class="note">'+plain(byr)+' of these matched on RRN, which never repeats. Keep them out of your submission.</p></div>'+
  '<div class="vc open"><h3>Can’t judge yet</h3>'+
   '<div class="amt num">EGP '+money(ua)+'</div><div class="cnt num">'+plain(un)+' flag'+(un===1?'':'s')+'</div>'+
   '<p class="note">No statement is loaded for those dates. Add them and these resolve themselves.</p></div>';
 $('nBad').textContent=plain(bn);$('nOk').textContent=plain(on);$('nUnk').textContent=plain(un);
 document.querySelectorAll('.pill').forEach(p=>p.classList.toggle('on',!!FST[p.dataset.st]));

 const show=base.filter(r=>{
  if(!FST[r.st])return false;
  if(mv!=='all'&&r.store!==mv)return false;
  if(hw!=='all'){
   if(hw==='none'){if(r.how.length)return false;}
   else if(r.how[0]!==hw)return false;}
  if(!isNaN(minA)&&(r.a||0)<minA)return false;
  if(sf==='new'&&r.seen!==null)return false;
  if(sf==='seen'&&!r.seen)return false;
  if(q&&![r.mid,r.store,r.mi,r.tx,r.card,String(r.a),r.auth,r.rrn].join(' ').toLowerCase().includes(q))return false;
  return true;});
 const lab={ok:'Settled',bad:'Owed',unk:'Unknown'};
 $('tb').innerHTML=show.length?show.slice(0,400).map(r=>
  '<tr><td><span class="stat '+r.st+'"><i></i>'+lab[r.st]+'</span></td>'+
  '<td class="sn">'+(r.seen===null?'<span class="ev new">New</span>':r.seen?'<span class="s0">'+esc(seenTxt(r))+'</span>':'')+'</td>'+
  '<td class="how">'+(r.how.length?r.how.map(h=>'<span class="ev '+(h==='RRN'?'rrn':'')+'">'+esc(h)+'</span>').join(''):'<span class="ev">no match</span>')+'</td>'+
  '<td class="num">'+esc(r.rrn)+'</td><td class="nm2">'+esc(r.store)+'</td><td class="num">'+esc(r.mid)+'</td><td class="num">'+esc(r.tx)+'</td>'+
  '<td class="num">'+pretty(r.date)+'</td><td class="r num">'+(r.a==null?'':money(r.a))+'</td>'+
  '<td class="num">'+esc(r.card)+'</td><td class="num">'+esc(r.auth)+(r.st==='ok'&&!r.authOk&&r.sauth?'<div class="s">bank: '+esc(r.sauth)+'</div>':'')+'</td>'+
  '<td class="num">'+(r.sdate?pretty(r.sdate)+(r.bdate&&r.bdate!==r.sdate?'<div class="s">batch '+pretty(r.bdate)+'</div>':''):'')+'</td>'+
  '<td class="num">'+esc(r.batch)+'</td><td class="num">'+esc(r.term)+'</td><td class="r num">'+(r.net?money(r.net):'')+'</td></tr>').join('')
  :'<tr><td colspan="15"><div class="empty">No flag matches these filters. Clear them to see everything again.</div></td></tr>';
 $('foot').textContent=show.length>400
  ? 'Showing the first 400 of '+plain(show.length)+'. Download the result for the full list.'
  : (show.length?plain(show.length)+' of '+plain(RES.length)+' flag'+(RES.length===1?'':'s')+' shown.':'');}
 $('lead').hidden=true;
$('bDump').onclick=async()=>{
 const fs=Object.keys(DB[ch].files);
 if(!fs.length){alert('No '+CH[ch].name+' statements loaded yet. Add the files first.');return;}
 try{
  const hdr=DB[ch].files[fs[0]].hdr||[];
  const all=[];
  for(const f of fs){const rs=(await getRaw(ch,f))||[];for(let i=0;i<rs.length;i++)all.push(rs[i]);}
  if(!all.length){alert('The loaded files contain no rows.');return;}
  const wb=XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(all,hdr.length?{header:hdr}:{}),'Sheet1');
  XLSX.writeFile(wb,'Merchant statements '+CH[ch].name+'.xlsx');
 }catch(e){console.error(e);alert('Could not build the file. '+(e&&e.message?e.message:'')); }
};
$('bFlags').onclick=()=>{
 const F=FL[ch];
 if(!F||!F.rows||!F.rows.length){alert('No flags file loaded yet.');return;}
 try{
  const wb=XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(F.rows,F.hdr&&F.hdr.length?{header:F.hdr}:{}),'Kashier Transaction Flags');
  XLSX.writeFile(wb,F.name.replace(/\.(xlsx|xls|csv)$/i,'')+'.xlsx');
 }catch(e){console.error(e);alert('Could not build the file. '+(e&&e.message?e.message:''));}
};
$('dl').onclick=()=>{
 const F=FL[ch];if(!RES.length||!F){alert('Load a flags file first.');return;}
 try{
 const lab={bad:'Still owed to us',ok:'Already settled',unk:'No statement loaded'};
 const H=F.hdr.slice(),EX=['Channel','New or seen','Status','Matched On','Bank RRN','Bank Auth Code','Settled On','Batch Date','Batch','Terminal','Settled Net','Sent to bank?'];
 const raw=r=>F.rows[r.i];
 const withS=r=>Object.assign({},raw(r),{'Channel':CH[ch].name,'New or seen':r.seen===null?'New':r.seen?'Seen before '+r.seen.first:'','Status':lab[r.st],'Matched On':r.how.join(' + '),'Bank RRN':r.srrn,
  'Bank Auth Code':r.sauth,'Settled On':r.sdate,'Batch Date':r.bdate,'Batch':r.batch,'Terminal':r.term,
  'Settled Net':r.net,'Sent to bank?':''});
 const wb=XLSX.utils.book_new();
 /* first sheet: POS and Online apart, the same numbers as the cards on screen */
 const sum=[];
 for(const c of ['pos','ecom']){const R=RESC[c];if(!R||R.F!==FL[c])continue;const t=tally(R.rows);
  sum.push({'Channel':CH[c].name,'Rows in file':t.n,'New this upload':t.nw,'Still owed (count)':t.bad[0],'Still owed (EGP)':Math.round(t.bad[1]*100)/100,
   'Already settled (count)':t.ok[0],'Already settled (EGP)':Math.round(t.ok[1]*100)/100,"Can't judge (count)":t.unk[0],"Can't judge (EGP)":Math.round(t.unk[1]*100)/100});}
 if(sum.length)XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(sum),'Summary');
 XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(RES.map(withS),{header:H.concat(EX)}),'All flags');
 for(const k of ['bad','ok','unk']){
  const g=RES.filter(x=>x.st===k);if(!g.length)continue;
  XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(g.map(raw),{header:H}),lab[k].slice(0,28));}
 const months=[...new Set(RES.filter(r=>r.st==='bad'&&r.date).map(r=>r.date.slice(0,7)))].sort();
 for(const m of months){
  const g=RES.filter(r=>r.st==='bad'&&r.date&&r.date.slice(0,7)===m);
  XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(g.map(raw),{header:H}),('Owed '+MN[+m.slice(5,7)-1]+' '+m.slice(0,4)).slice(0,28));}
 XLSX.writeFile(wb,'Flags check '+CH[ch].name+' '+new Date().toISOString().slice(0,10)+'.xlsx');
 }catch(e){console.error(e);alert('Could not build the file. '+(e&&e.message?e.message:''));}};
$('bFix').onclick=()=>{
 if(!CORR.length){alert('Load both a flags file and a Kashier transactions file first.');return;}
 try{
 const lab={diff:'Wrong transaction',same:'Already correct',none:'RRN not found'};
 const row=r=>({'RRN':r.rrn,'Status':lab[r.st],
  'Flag Transaction ID':r.ftx,'Flag MID':r.fmid,'Flag Store Name':r.fstore,'Flag Amount':r.fa,'Flag Date':r.fdate,
  'Correct Transaction ID':r.ctx,'Correct MID':r.cmid,'Correct Store Name':r.cstore,'Correct Amount':r.ca,'Correct Date':r.cdate});
 const wb=XLSX.utils.book_new();
 XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(CORR.map(row)),'All flags');
 for(const k of ['diff','none','same']){
  const g=CORR.filter(x=>x.st===k);if(!g.length)continue;
  XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(g.map(row)),lab[k].slice(0,28));}
 XLSX.writeFile(wb,'Flag corrections '+CH[ch].name+' '+new Date().toISOString().slice(0,10)+'.xlsx');
 }catch(e){console.error(e);alert('Could not build the file. '+(e&&e.message?e.message:''));}};
$('ffilt').onchange=drawFix;$('fq').oninput=drawFix;
$('mfilt').onchange=draw;$('q').oninput=draw;$('merch').onchange=draw;
$('how').onchange=draw;$('minAmt').oninput=draw;$('seenf').onchange=draw;
document.querySelectorAll('.pill').forEach(p=>p.onclick=()=>{
 FST[p.dataset.st]=!FST[p.dataset.st];
 if(!FST.bad&&!FST.ok&&!FST.unk)FST={bad:true,ok:true,unk:true};
 draw();});
$('bClear').onclick=()=>{
 FST={bad:true,ok:true,unk:true};
 $('mfilt').value='all';$('merch').value='all';$('how').value='all';
 $('minAmt').value='';$('q').value='';$('seenf').value='all';draw();};
const fbar=$('fbar');
if(window.IntersectionObserver&&fbar){
 const sent=document.createElement('div');fbar.parentNode.insertBefore(sent,fbar);
 new IntersectionObserver(([e])=>fbar.classList.toggle('stuck',!e.isIntersecting),{threshold:1})
  .observe(sent);}
/* switch the screen to a channel without checking again (the caller checks) */
function setTab(c){
 document.querySelectorAll('.tab').forEach(x=>x.classList.toggle('on',x.dataset.ch===c));
 ch=c;brand(ch);$('q').value='';if(!IX[ch])index(ch);paintTabs();paintA();paintB();paintC();}
document.querySelectorAll('.tab').forEach(t=>t.onclick=()=>{
 document.querySelectorAll('.tab').forEach(x=>x.classList.remove('on'));t.classList.add('on');
 ch=t.dataset.ch;
 brand(ch);
 $('q').value='';if(!IX[ch])index(ch);paintTabs();paintA();paintB();paintC();
 if(FL[ch]&&IX[ch].count){const R=RESC[ch];
  if(R&&R.F===FL[ch]&&!R.stale)showSaved();else run();}
 else{$('res').hidden=true;$('gap').innerHTML='';chStrip();}
 fixFlags();
 if(window.RV)RV.restore(ch);});
function readDir(dr){return new Promise(res=>{
 const rd=dr.createReader(),acc=[];
 const step=()=>rd.readEntries(es=>{if(!es.length){res(acc);return;}for(const e of es)acc.push(e);step();},()=>res(acc));
 step();});}
function walkEntry(e,out){return new Promise(async res=>{
 if(!e){res();return;}
 if(e.isFile){e.file(f=>{out.push(f);res();},()=>res());return;}
 if(e.isDirectory){const es=await readDir(e);for(const c of es)await walkEntry(c,out);res();return;}
 res();});}
async function filesFromDrop(dt){
 let roots=[],hadDir=false;
 if(dt.items&&dt.items.length){
  for(let i=0;i<dt.items.length;i++){
   const en=dt.items[i].webkitGetAsEntry?dt.items[i].webkitGetAsEntry():null;
   if(en){roots.push(en);if(en.isDirectory)hadDir=true;}}}
 if(!roots.length)return{files:Array.from(dt.files||[]),hadDir:false};
 const out=[];
 for(const r of roots)await walkEntry(r,out);
 return{files:out,hadDir};}
async function backup(){
 try{
  const fs=Object.keys(DB[ch].files);
  if(!fs.length){alert('No '+CH[ch].name+' statements loaded yet.');return;}
  const btn=$('bBackup'),t0=btn.textContent;btn.textContent='Preparing …';btn.disabled=true;
  const out={v:2,channel:ch,made:new Date().toISOString(),files:{}};
  let gone=0;
  for(const f of fs){
   const rows=(await getRaw(ch,f))||[];
   if(!rows.length){gone++;continue;}
   out.files[f]={hdr:DB[ch].files[f].hdr||[],rows:rows};
   await new Promise(r=>setTimeout(r,0));}
  if(gone)alert(gone+' file'+(gone>1?'s are':' is')+' matched but no longer stored in full, so '+(gone>1?'they are':'it is')+' left out of the backup.');
  const blob=new Blob([JSON.stringify(out)],{type:'application/json'});
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);
  a.download='RRN statements '+CH[ch].name+' '+new Date().toISOString().slice(0,10)+'.rrnbak';
  a.click();setTimeout(()=>URL.revokeObjectURL(a.href),4000);
  btn.textContent=t0;btn.disabled=false;
 }catch(e){console.error(e);alert('Could not build the backup.\n\n'+why(e));
  const b=$('bBackup');if(b){b.textContent='Back up statements';b.disabled=false;}}}
async function restore(file){
 const lbl=$('subA'),orig=lbl.textContent;
 try{
  lbl.textContent='Reading the backup …';
  const txt=await file.text();const d=JSON.parse(txt);
  if(!d||!d.files){alert('That is not a backup made by this tool.');lbl.textContent=orig;return;}
  const names=Object.keys(d.files);let n=0;
  for(const f of names){
   lbl.textContent='Restoring '+(n+1)+' of '+names.length+' — '+f;
   const rows=d.files[f].rows||[];
   const ix=compact(rows);
   let noRaw=false;
   try{await putRaw(ch,f,rows);}catch(e){console.warn('raw not kept',f,e);noRaw=true;}
   await putIx(ch,f,ix);
   DB[ch].files[f]=fmeta(ix,d.files[f].hdr,rows.length,noRaw);
   n++;await new Promise(r=>requestAnimationFrame(()=>setTimeout(r,0)));}
  index(ch);paintA();if(FL[ch])run();await save();
  lbl.textContent=orig;
  alert('Restored '+n+' statement file'+(n===1?'':'s')+' into '+CH[ch].name+'.');
 }catch(e){console.error(e);lbl.textContent=orig;alert('Could not restore that backup.\n\n'+why(e));}}
function paintTabs(){
 const n=c=>(IX[c]||{}).count||0;
 $('dPos').textContent=n('pos')?plain(n('pos')):'';
 $('dEcom').textContent=n('ecom')?plain(n('ecom')):'';
 const fs=Object.keys(DB[ch].files).length,F=FL[ch],X=TX[ch];
 $('srcsum').innerHTML=
  '<span>Statements <b>'+(fs?plain(fs)+' file'+(fs===1?'':'s'):'none')+'</b></span>'+
  '<span>Flags <b>'+(F?plain(F.rows.length):'none')+'</b></span>'+
  '<span>Transactions <b>'+(X?plain(X.rows.length):'none')+'</b></span>';}
function toggleSrc(open){
 const b=$('srcbar');
 const v=open===undefined?!b.classList.contains('open'):open;
 b.classList.toggle('open',v);
 $('srchead').setAttribute('aria-expanded',String(v));}
$('srchead').onclick=()=>toggleSrc();
$('srchead').onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();toggleSrc();}};
function setTheme(t){
 document.documentElement.setAttribute('data-theme',t);
 $('bTheme').textContent=t==='dark'?'Light':'Dark';
 try{localStorage.setItem('rrntheme',t);}catch(_){}}
$('bTheme').onclick=()=>setTheme(document.documentElement.getAttribute('data-theme')==='dark'?'light':'dark');
(function(){let t=null;try{t=localStorage.getItem('rrntheme');}catch(_){}
 setTheme(t|| (matchMedia('(prefers-color-scheme:dark)').matches?'dark':'light'));})();
const SLOT={};
function wire(k,fn,o){SLOT[k]=UP.slot($('z'+k),Object.assign({input:$('i'+k),onFiles:l=>fn(k==='A'?l:l[0])},o));}
/* what was dropped can only be opened during the drop itself */
let FOLDERS=null;window.addEventListener('drop',e=>{if(e.dataTransfer)FOLDERS=filesFromDrop(e.dataTransfer);},true);
wire('A',addMS,{title:'Add statement files or folders',sub:'Drop folders here, or choose files.',cta:'Choose files',onDrop:async()=>{
 const {files,hadDir}=await FOLDERS;if(files.length)addMS(files,hadDir);else alert('Nothing was found in what you dropped.');}});
wire('B',addFlags,{title:'Add a flags file',sub:'One file for both channels works too.'});
wire('C',addTX,{title:'Add a transactions file',sub:'The export with the RRNs.'});
$('bFixDl').onclick=()=>$('bFix').click();
$('bBackup').onclick=backup;
$('bRestore').onclick=()=>$('iR').click();
$('iR').onchange=e=>{if(e.target.files.length)restore(e.target.files[0]);e.target.value='';};
$('bFolder').onclick=()=>$('iD').click();
$('iD').onchange=e=>{if(e.target.files.length)addMS(e.target.files,true);e.target.value='';};
function brand(c){
 const col=getComputedStyle(document.documentElement).getPropertyValue('--ink').trim()||'#17222E';
 const bg=document.getElementById('mkBg'),tk=document.getElementById('mkTick');
 if(bg)bg.setAttribute('fill',col); if(tk)tk.setAttribute('stroke',col);
 const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40">'+
  '<rect width="40" height="40" rx="9" fill="'+col+'"/>'+
  '<g fill="#fff"><rect x="7.5" y="8.5" width="2.8" height="23" rx="1.4"/>'+
  '<rect x="13" y="8.5" width="1.6" height="23" rx=".8"/>'+
  '<rect x="17.3" y="8.5" width="3.4" height="23" rx="1.7"/>'+
  '<rect x="23.4" y="8.5" width="1.6" height="23" rx=".8"/>'+
  '<rect x="27.8" y="8.5" width="2.8" height="23" rx="1.4"/></g>'+
  '<circle cx="29.6" cy="29.6" r="8.1" fill="#fff"/>'+
  '<path d="M25.9 29.7l2.7 2.7 4.7-5.2" stroke="'+col+'" stroke-width="2.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>';
 const f=document.getElementById('fav');
 if(f)f.setAttribute('href','data:image/svg+xml,'+encodeURIComponent(svg));
}
brand('pos');
if(typeof XLSX==='undefined')alert('The spreadsheet engine failed to start. This copy of the page may be damaged.');
load().then(()=>{index('pos');index('ecom');paintTabs();paintA();paintB();paintC();if(window.RV)RV.restore(ch);})
 .catch(e=>{console.error(e);alert('Could not open the saved data.\n\n'+why(e));});
