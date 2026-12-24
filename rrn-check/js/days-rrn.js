/* Flags Check · which statement days are here, which are missing, which just came in.
   A line above the flags, and a calendar under them. Uses app.js globals (IX, DB, ch, CH, MN, MF …). */
let MONTH='';                                         /* the month open in the calendar */
const FULL=400;                                       /* a day counts as loaded above this many rows, the rule run() uses */
const dayStep=(d,n)=>{const t=new Date(d+'T00:00:00Z');t.setUTCDate(t.getUTCDate()+n);return t.toISOString().slice(0,10);};
const dShort=d=>+d.slice(8,10)+' '+MN[+d.slice(5,7)-1];
/* 1 Dec, 3 to 5 Dec: runs of days in few words */
function dayRuns(ds){
 const out=[];for(const d of ds){const l=out[out.length-1];if(l&&dayStep(l[1],1)===d)l[1]=d;else out.push([d,d]);}
 return out.map(r=>r[0]===r[1]?dShort(r[0]):dShort(r[0]).replace(r[0].slice(0,7)===r[1].slice(0,7)?/ .*/:/$^/,'')+' to '+dShort(r[1]));}
function coverage(c){
 const D=(IX[c]||{}).dates||{},ds=Object.keys(D).sort(),full=ds.filter(d=>D[d]>FULL);
 const first=full[0]||ds[0]||'',last=full[full.length-1]||ds[ds.length-1]||'',miss=[],fresh=new Set();
 if(first)for(let d=first,i=0;d<=last&&i<1500;d=dayStep(d,1),i++)if(!((D[d]||0)>FULL))miss.push(d);
 for(const n in DB[c].files){const F=DB[c].files[n]||{};
  if(F.at&&Date.now()-F.at<864e5)for(const d in F.dates||{})if(F.dates[d]>=(F.cnt||0)*.2)fresh.add(d);}
 return {D:D,first:first,last:last,miss:miss,fresh:fresh};}
function paintCover(){
 const el=$('gap');if(!el)return;const V=coverage(ch);
 if(!V.last){el.innerHTML='';return;}
 const some=(a,n)=>a.slice(0,n).join(', ')+(a.length>n?' and '+plain(a.length-n)+' more':'');
 const m=dayRuns(V.miss).reverse(),f=dayRuns([...V.fresh].sort()).reverse();
 el.innerHTML='<div class="cover"><span>'+CH[ch].name+' statements are loaded up to <b>'+pretty(V.last)+'</b></span>'+
  (m.length?'<span class="cm">Missing or incomplete: <b>'+some(m,4)+'</b></span>':'<span>No missing days since '+pretty(V.first)+'</span>')+
  (f.length?'<span class="cf">Added in the last 24 hours: <b>'+some(f,4)+'</b></span>':'')+
  '<button type="button" class="link" data-days>See the calendar</button></div>';}
function paintDays(){
 const box=$('days'),V=coverage(ch);
 paintCover();
 if(!V.last){box.hidden=true;return;}
 box.hidden=false;
 const by={};for(const d in V.D){const k=d.slice(0,7);(by[k]=by[k]||{})[d]=V.D[d];}
 const ks=[];for(let y=+V.first.slice(0,4),m=+V.first.slice(5,7);ks.length<60;){const k=y+'-'+String(m).padStart(2,'0');ks.push(k);if(k>=V.last.slice(0,7))break;if(++m>12){m=1;y++;}}
 if(ks.indexOf(MONTH)<0)MONTH=ks[ks.length-1];
 const dim=k=>new Date(+k.slice(0,4),+k.slice(5,7),0).getDate(),have=k=>Object.keys(by[k]||{}).filter(d=>by[k][d]>FULL).length;
 const years=ks[0].slice(0,4)!==ks[ks.length-1].slice(0,4);
 $('dayMonths').innerHTML=ks.map(k=>{const h=have(k),n=dim(k);
  return '<button type="button" class="mbtn'+(h===n?' full':'')+'" data-m="'+k+'" aria-pressed="'+(k===MONTH)+'">'+MN[+k.slice(5,7)-1]+(years?' '+k.slice(2,4):'')+' <span class="num">'+(h===n?'all '+n:h+' of '+n)+'</span></button>';}).join('');
 const today=dayStep(new Date().toISOString().slice(0,10),0),lead=(new Date(Date.UTC(+MONTH.slice(0,4),+MONTH.slice(5,7)-1,1)).getUTCDay()+1)%7;   /* weeks start on Saturday */
 let h=['Sat','Sun','Mon','Tue','Wed','Thu','Fri'].map(w=>'<span class="wd">'+w+'</span>').join('')+'<span></span>'.repeat(lead);
 for(let i=1;i<=dim(MONTH);i++){
  const d=MONTH+'-'+String(i).padStart(2,'0'),c=V.D[d]||0;
  const s=c>FULL?['has',plain(c)]:c?['thin',plain(c)+' only']:d<V.first?['fut','']:d<=V.last?['miss','Missing']:d<today?['wait','Not here yet']:['fut',''];
  h+='<span class="dc '+s[0]+'"><b class="num">'+i+'</b><small>'+s[1]+'</small>'+(V.fresh.has(d)?'<em>New</em>':'')+'</span>';}
 $('dayGrid').innerHTML=h;
 $('dayName').textContent=MF[+MONTH.slice(5,7)-1]+' '+MONTH.slice(0,4)+' \u00b7 '+CH[ch].name;}
function wireDays(){
 $('dayMonths').addEventListener('click',e=>{const b=e.target.closest('[data-m]');if(!b)return;MONTH=b.dataset.m;paintDays();
  const n=$('dayMonths').querySelector('[data-m="'+MONTH+'"]');if(n)n.focus({preventScroll:true});});
 $('gap').addEventListener('click',e=>{if(e.target.closest('[data-days]')){$('days').open=true;$('days').scrollIntoView({block:'start'});}});}
