/* MIDLink — the page's script (moved out of index.html so the page can run under a strict CSP) */
const $=s=>document.querySelector(s);
/* text from a file or the log is shown as text, never as HTML */
const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const A2L={'ا':'a','ب':'b','ت':'t','ث':'s','ج':'g','ح':'h','خ':'k','د':'d','ذ':'z','ر':'r','ز':'z','س':'s','ش':'s','ص':'s','ض':'d','ط':'t','ظ':'z','ع':'a','غ':'g','ف':'f','ق':'k','ك':'k','ل':'l','م':'m','ن':'n','ه':'h','و':'w','ي':'y','ء':''};
const ARN={'أ':'ا','إ':'ا','آ':'ا','ى':'ي','ة':'ه','ؤ':'و','ئ':'ي','ی':'ي','ک':'ك'};

function normName(x){
  if(x==null) return '';
  let s=String(x).normalize('NFKC').replace(/[\u064B-\u0652\u0640]/g,'');
  s=[...s].map(c=>ARN[c]||c).join('');
  s=s.replace(/[^0-9A-Za-z\u0600-\u06FF]+/g,' ').trim().toLowerCase();
  return s.replace(/\s+/g,' ');
}
function skel(tok){
  let t;
  if(/[\u0600-\u06FF]/.test(tok)) t=[...tok].map(c=>A2L[c]!==undefined?A2L[c]:'').join('');
  else{
    t=tok.toLowerCase();
    [['ph','f'],['ck','k'],['sh','s'],['ch','s'],['kh','k'],['gh','g'],['th','s']].forEach(p=>t=t.split(p[0]).join(p[1]));
    t=t.replace(/q/g,'k').replace(/c/g,'k').replace(/j/g,'g').replace(/x/g,'ks');
  }
  return t.replace(/[aeiouwyh]/g,'').replace(/(.)\1+/g,'$1');
}
/* a masked card number is not a name — only word-tokens with real letters count */
function nameToks(x){
  return [...new Set(normName(x).split(' ')
    .filter(t=>/[a-z\u0600-\u06FF]/i.test(t))
    .map(skel).filter(z=>z.length>=2))];
}
function namePairs(x){
  const t=nameToks(x),o=[];
  for(let i=0;i<t.length;i++) for(let j=i+1;j<t.length;j++) o.push([t[i],t[j]].sort().join('|'));
  return o;
}
function digits(x){ return String(x==null?'':x).replace(/\D/g,''); }
/* a cell is a numeric key only if it is genuinely a number, not a GUID that happens to contain digits */
function numericish(s){ return /^[0-9][0-9\s\-_.]*$/.test(s); }
function toDate(v){
  if(v instanceof Date && !isNaN(v)) return v;
  const s=String(v==null?'':v).trim(); if(s.length<8) return null;
  let m=s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})/); if(m) return new Date(+m[3],+m[2]-1,+m[1]);
  m=s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);                 if(m) return new Date(+m[1],+m[2]-1,+m[3]);
  return null;
}
const DAY=864e5;
function toNum(v){ if(v==null||v==='') return null; const s=String(v); if(!/^-?[\d,\s.]+$/.test(s)) return null; const n=Number(s.replace(/[,\s]/g,'')); return isNaN(n)?null:n; }

const IDRX=/(^|[^a-z])(id|no|num|number|ref|reference|order|loan|trx|transaction|application|national|mobile|phone|msisdn|card|invoice|receipt|contract|batch)([^a-z]|$)/i;
const NOTID=/(amount|price|fee|total|rate|value|balance|sum|count|duration|months|tenor|installment|payment|down)/i;
function looksId(k){ const w=k.replace(/([a-z])([A-Z])/g,'$1 $2'); return IDRX.test(w)&&!NOTID.test(w); }
const NAMERX=/name/i;
function walk(o,cb,path){
  path=path||'';
  if(o==null) return;
  if(Array.isArray(o)){ o.forEach(v=>walk(v,cb,path)); return; }
  if(typeof o==='object'){ for(const k in o) walk(o[k],cb,k); return; }
  cb(path,o);
}

/* ---------- reading: ../sheet-reader.js, off the page's thread ---------- */
/* one message per cause, each naming what to do next */
function whyFail(e){
 const n=(e&&e.name)||'', m=(e&&e.message)||String(e||'');
 const en=(LANG==='en');
 if(e&&e.code&&UP.t().e[e.code]) return UP.why(e);
 if(typeof XLSX==='undefined')
  return en?'The spreadsheet engine is not loaded on this page. Close the tab and open the file again.'
          :'محرك قراءة الإكسل مش محمّل في الصفحة دي. اقفل التاب وافتح الملف تاني.';
 if(n==='NotReadableError'||/مش متقري|could not be read|permission problems/i.test(m))
  return en?'Windows would not hand the file over. It is almost always still open in Excel — close it there and pick it again.'
          :'ويندوز مش مسلّمة الملف. غالباً لسه مفتوح في إكسل — اقفله واختاره تاني.';
 if(n==='RangeError'||/allocation failed|out of memory|Invalid (string|array) length/i.test(m))
  return en?'The browser ran out of memory. Export the big file as CSV — this tool streams CSV without loading it all at once.'
          :'المتصفح خلصت ذاكرته. صدّر الملف الكبير CSV — الأداة بتقراه بالتدفق من غير ما تحمّله كله.';
 if(/password|encrypt/i.test(m))
  return en?'The file is password protected. Remove the password in Excel and save it again.'
          :'الملف عليه باسورد. شيل الباسورد من إكسل واحفظه تاني.';
 if(/zip|corrupt|unsupported|Cannot find file/i.test(m))
  return en?'This is not a readable spreadsheet. If a system exported it, open it in Excel and Save As .xlsx.'
          :'ده مش شيت مقروء. لو طالع من سيستم، افتحه في إكسل واحفظه Save As بصيغة .xlsx.';
 return (en?'Something went wrong while processing: ':'حصلت مشكلة أثناء المعالجة: ')+(n?n+': ':'')+m;}
const isCSV=f=>/\.csv$/i.test(f.name);
/* a File is only a pointer to something on disk. if that something is moved,
   re-downloaded, or rewritten by Excel after the picker ran, the pointer dies and
   the browser throws NotReadableError. we snapshot at selection time and keep it. */
async function grab(f){
  if(f._snap||f.size>250*1048576) return f._snap||f;
  try{ f._snap=new File([await f.arrayBuffer()],f.name); return f._snap; }
  catch(e){
    throw new Error('الملف «'+f.name+'» مش متقري. غالباً اتغيّر أو اتقفل أو اتنقل بعد ما اخترته — '+
      'اقفله من إكسل وارفعه تاني من الزرار.');
  }
}
const asIn=f=>isCSV(f)?{as:'text',comma:true}:{as:'aoa'};
/** slot: the upload box that shows the rows and the % */
async function eachSheet(file,cb,onProg,slot){
  file._zip=!isCSV(file)&&new TextDecoder().decode(await file.slice(0,2).arrayBuffer())==='PK';
  const d=await slot.read(file,{...asIn(file),from:await grab(file),onProgress:p=>onProg(p.pct||0)});
  for(const s of d.sheets) await cb(s.name,isCSV(file)?s.rows:await READER.aoa(s,null),isCSV(file)?{r:0,c:0}:{r:s.ref?s.ref.r:0,c:s.ref?s.ref.c:0});
}
/* portal side never needs the rows kept — stream straight into the index */
async function eachPortalRow(file,cb,onProg,slot){
  let head=null, wait=[], tab=null, seen=0;
  /* an old .xls sheet ends at row 65,536: Excel drops the rest when it saves one */
  const old=!isCSV(file)&&new TextDecoder().decode(await file.slice(0,2).arrayBuffer())!=='PK'; file._cut=false;
  const go=()=>{ if(!wait.length) return; const h=isCSV(file)?0:findHeader(wait);
    head=Array.from(wait[h]||[],x=>String(x==null?'':x).trim()); cb(head,null);
    const l=wait; wait=[]; for(let r=h+1;r<l.length;r++) cb(head,l[r]||[]); };
  await slot.read(file,{...asIn(file),from:await grab(file),onProgress:p=>onProg(p.pct||0),onRows:(rows,s)=>{
    if(s!==tab){ if(!head) go(); tab=s; head=null; seen=0; }
    seen+=rows.length; if(seen>=65536&&old) file._cut=true;
    for(const r of rows){ if(head) cb(head,r||[]); else if(wait.push(r||[])>=12) go(); }
  }});
  if(!head) go();
}
function findHeader(rows){
  for(let r=0;r<Math.min(rows.length,12);r++){
    if((rows[r]||[]).filter(v=>v!==null&&String(v).trim()!=='').length>=3) return r;
  }
  return 0;
}

/* ---------- index ---------- */
/** want: the bank keys being looked for (MBANK.wants), when the sheets to fill are all bank
    statements: only those transactions are kept, so the export can be any size */
async function buildIndex(files,opts,onProg,want){
  const idMap=new Map(), nmMap=new Map(), amtMap=new Map(), midMap=new Map(), storeOf=new Map(), bank=MBANK.index(want), methods=new Map();
  let rows=0, dMin=null, dMax=null;
  /* a phone or a national id identifies a person, not a transaction — the same
     person shops at many merchants, so these keys are indexed but ranked last */
  const WEAK=/(mobile|phone|msisdn|national|holder)/i;
  const add=(map,key,mid,store,txid,src,weak)=>{
    if(!key) return;
    let e=map.get(key);
    if(!e){ e={mids:new Set(),store,txid,src,weak:!!weak}; map.set(key,e); }
    e.mids.add(mid);
  };
  let C=null;
  for(let fi=0;fi<files.length;fi++){
    await eachPortalRow(files[fi],(head,row)=>{
      if(row===null){
        const ix=n=>head.findIndex(x=>x.toLowerCase()===n.toLowerCase());
        C={mid:ix('Merchant ID'),store:ix('Store Name'),tx:ix('Transaction ID'),date:ix('Date'),
           amt:ix('amount'),amt2:ix('Original Amount'),
           flat:['Gateway Transaction Reference','Transaction ID','Merchant Order Id','Origin Id','Account ID'].map(ix).filter(i=>i>=0),
           bank:MBANK.columns(head),type:ix('Type'),status:ix('Status'),method:ix('Payment Method'),
           json:[],names:[ix('Card Holder Name'),ix('Customer Name')].filter(i=>i>=0)};
        head.forEach((x,i)=>{ if(/details$/i.test(x)||/^metadata$/i.test(x)) C.json.push(i); });
        return;
      }
      if(!C||C.mid<0) return;
      const mid=row[C.mid]; if(mid==null||mid==='') return;
      rows++;
      const store=C.store>=0?row[C.store]:'', txid=C.tx>=0?row[C.tx]:'';
      /* provider statements often print the merchant as "KR OUD - 223103241":
         that number is the MID's digits plus a trailing account digit. index the
         digit form of every MID so those labels resolve without guessing. */
      if(store!=null&&store!==''&&!storeOf.has(String(mid))) storeOf.set(String(mid),store);
      MBANK.add(bank,C.bank,row,mid,store,txid,C.type>=0?row[C.type]:'',C.status>=0?row[C.status]:'');
      if(C.method>=0&&row[C.method]) methods.set(row[C.method],(methods.get(row[C.method])||0)+1);
      if(want){ const d=C.date>=0?toDate(row[C.date]):null; if(d){ if(!dMin||d<dMin) dMin=d; if(!dMax||d>dMax) dMax=d; } return; }
      const mdg=String(mid).replace(/\D/g,'');
      if(mdg.length>=6&&!midMap.has(mdg)) midMap.set(mdg,{mid,store});
      C.flat.forEach(i=>{
        const v=row[i]; if(v==null||v==='') return;
        const s=String(v).trim(); if(s.length<3) return;
        if(/[^0-9]/.test(s)) add(idMap,s.toUpperCase(),mid,store,txid,head[i]);
        if(numericish(s)){
          const d=digits(s);
          if(d.length>=opts.minLen){ add(idMap,d,mid,store,txid,head[i]);
            if(d.length>=15) add(idMap,d.slice(0,15),mid,store,txid,head[i]+' (15)'); }
        }
      });
      if(opts.lite) return;
      C.json.forEach(i=>{
        const raw=row[i]; if(!raw||String(raw).length<3) return;
        let o; try{ o=JSON.parse(raw); }catch(e){ return; }
        walk(o,(k,v)=>{
          if(v===null||v===''||typeof v==='boolean') return;
          const s=String(v).trim(); if(!s) return;
          if(looksId(k)){
            if(numericish(s)){
              const d=digits(s);
              if(d.length>=opts.minLen){ const wk=WEAK.test(k); add(idMap,d,mid,store,txid,k,wk);
                if(d.length>=15) add(idMap,d.slice(0,15),mid,store,txid,k+' (15)',wk); }
            } else if(s.length>=8) add(idMap,s.toUpperCase(),mid,store,txid,k,WEAK.test(k));
          }
          if(NAMERX.test(k)&&/[a-z\u0600-\u06FF]/i.test(s))
            namePairs(s).forEach(pk=>add(nmMap,pk,mid,store,txid,k));
        });
      });
      C.names.forEach(i=>{ if(row[i]) namePairs(row[i]).forEach(pk=>add(nmMap,pk,mid,store,txid,head[i])); });
      const a=toNum(C.amt>=0?row[C.amt]:null) ?? toNum(C.amt2>=0?row[C.amt2]:null);
      const dt=C.date>=0?toDate(row[C.date]):null;
      if(dt){ if(!dMin||dt<dMin) dMin=dt; if(!dMax||dt>dMax) dMax=dt; }
      if(a!=null){
        const k=Math.round(Math.abs(a)*100);
        if(!amtMap.has(k)) amtMap.set(k,[]);
        amtMap.get(k).push({mid,store,txid,dt});
      }
    },p=>onProg&&onProg((fi+p)/files.length),SLOT.src);
  }
  const clean=m=>{ let bad=0; for(const kv of m){ if(kv[1].mids.size>1){ m.delete(kv[0]); bad++; } } return bad; };
  return {idMap,nmMap,amtMap,midMap,storeOf,bank,methods,rows,dMin,dMax,idConf:clean(idMap),nmConf:clean(nmMap)};
}

/* ---------- match ---------- */
function matchRow(cells,idx,opts){
  const hits=[];
  for(const v of cells){
    if(v==null||v===''||v instanceof Date) continue;
    const s=String(v).trim();
    const cand=[];
    if(s.length>=6&&/[^0-9]/.test(s)) cand.push([s.toUpperCase(),0]);
    if(numericish(s)){
      const d=digits(s);
      if(d.length>=opts.minLen){
        cand.push([d,d.length>=12?1:(d.length>=8?2:4)]);
        if(d.length>=15) cand.push([d.slice(0,15),3]);
      }
    }
    for(const c of cand){
      const e=idx.idMap.get(c[0]);
      if(e) hits.push({mid:[...e.mids][0],key:e.src,val:c[0],store:e.store,txid:e.txid,rank:e.weak?5:c[1]});
    }
  }
  if(hits.length){
    const best=Math.min.apply(null,hits.map(h=>h.rank));
    const top=hits.filter(h=>h.rank===best);
    const mids=new Set(top.map(h=>h.mid));
    if(mids.size===1){ const h=top[0];
      /* short numbers and person-level keys are suggestive, not conclusive */
      const weak=best>=5;
      return {mid:h.mid,store:h.store,txid:h.txid,key:h.key,val:h.val,
              conf:weak?'Medium — راجعه':'High',lvl:weak?1:0}; }
    return {mid:'CONFLICT',store:'',txid:'',key:'مفاتيح متعارضة',val:[...mids].join(' | '),conf:'',lvl:3};
  }
  /* merchant-level identifier: right answer for the merchant, but it does not
     identify the individual transaction, so it never claims High */
  if(opts.merchant&&idx.midMap&&idx.midMap.size){
    const mh=new Map();
    for(const v of cells){
      if(v==null||v instanceof Date) continue;
      const str=String(v);
      const toks=str.match(/\d{6,12}/g); if(!toks) continue;
      for(const t of toks){
        for(const cut of [t,t.slice(0,-1),t.slice(0,-2)]){
          if(cut.length<6) continue;
          const e=idx.midMap.get(cut);
          if(e) mh.set(e.mid,{store:e.store,val:t});
        }
      }
    }
    if(mh.size===1){ const e=[...mh][0];
      return {mid:e[0],store:e[1].store,txid:'',key:'كود التاجر في اسم المتجر',val:e[1].val,conf:'Medium — تاجر مؤكد، المعاملة لأ',lvl:1}; }
  }

  const nameMids=()=>{
    const m=new Map();
    for(const v of cells){
      /* a Date stringifies to "Mon Aug 10 2026 ... Coordinated Universal Time" —
         never let that reach the name matcher */
      if(v==null||v instanceof Date) continue;
      const t=String(v).trim();
      if(t.length<6||!/[a-z\u0600-\u06FF]/i.test(t)) continue;
      for(const pk of namePairs(t)){ const e=idx.nmMap.get(pk); if(e) m.set([...e.mids][0],{val:t,store:e.store,txid:e.txid}); }
    }
    return m;
  };
  if(opts.amt){
    let dt=null;
    for(const v of cells){ const d=toDate(v); if(d&&d.getFullYear()>2000&&d.getFullYear()<2100){ dt=d; break; } }
    const nm=opts.nameTie?nameMids():new Map();
    for(const v of cells){
      const n=toNum(v); if(n==null||Math.abs(n)<1) continue;
      const list=idx.amtMap.get(Math.round(Math.abs(n)*100)); if(!list) continue;
      let c=list;
      if(dt) c=list.filter(x=>x.dt&&Math.abs(dt-x.dt)<=opts.tol*DAY);
      if(!c.length) continue;
      const mids=new Set(c.map(x=>x.mid));
      if(mids.size===1) return {mid:c[0].mid,store:c[0].store,txid:c[0].txid,key:'المبلغ والتاريخ',val:String(n),conf:'Medium — راجعه',lvl:1};
      if(nm.size){
        const inter=[...mids].filter(m=>nm.has(m));
        if(inter.length===1){ const g=nm.get(inter[0]);
          return {mid:inter[0],store:g.store,txid:g.txid,key:'المبلغ والتاريخ والاسم',val:n+' · '+g.val,conf:'Medium — راجعه',lvl:1}; }
      }
    }
  }
  if(opts.nameOnly){
    const nh=nameMids();
    if(nh.size===1){ const e=[...nh][0];
      return {mid:e[0],store:e[1].store,txid:e[1].txid,key:'اسم العميل فقط',val:e[1].val,conf:'Low — تأكيد إلزامي',lvl:2}; }
  }
  return {mid:'NOT FOUND',store:'',txid:'',key:'مفيش مطابقة',val:'',conf:'',lvl:3};
}

/* ---------- where to write the answers ---------- */
/* BNPL sheets get the MID and store name only, and a tab of the missing ones.
   Every other sheet (banks, wallets) also gets the transaction ID and what the
   row matched on, and no extra tab. A column that is there for these is filled;
   a column holding the sheet's own values is not touched. */
const NOMID='Missing MID';
const MIDRX=/^MID-\d+-\d+/i;
const blank=v=>v==null||/^(missing(\s*mid)?|not\s*found|conflict|#?n\/?a|-+)?$/i.test(String(v).trim());
const BNPLRX=/valu|souhoola|aman|mogo|\btru\b|forsa|contact|halan|sympl|bnpl|instal/i;
function isBnpl(head){
  if(head.some(x=>/\b(loan|tenor|financed|down\s*payment)\b/i.test(x))) return true;
  if(head.some(x=>/wallet|msisdn/i.test(x))) return false;
  const top=[...IDX.methods].sort((a,b)=>b[1]-a[1])[0];
  return !!top&&BNPLRX.test(top[0]);
}
function planCols(head,rows,h,bnpl){
  const body=rows.slice(h+1), at=rx=>head.map((x,i)=>rx.test(x)?i:-1).filter(i=>i>=0);
  let width=0;
  for(const r of rows) for(let i=(r||[]).length-1;i>=width;i--) if(r[i]!=null&&String(r[i]).trim()!==''){ width=i+1; break; }
  const mid=at(/^(kashier\s*)?(merchant\s*id|mid)$/i).find(i=>body.every(r=>!r||blank(r[i])||MIDRX.test(String(r[i]).trim())));
  const store=at(/^(kashier\s*)?store\s*name(\s*\(kashier\))?$/i).concat(at(/^merchant\s*name$/i))
    .find(i=>body.every(r=>!r||blank(r[i])||(mid!==undefined&&!blank(r[mid]))));
  const plan={status:head.findIndex(x=>STATUSRX.test(x)),add:[],width,hadMid:mid!==undefined,like:Math.max(0,head.reduce((a,x,i)=>x?i:a,0))};
  const put=(i,label)=>{ if(i!==undefined) return i;
    const c=width+plan.add.length; plan.add.push({col:c,label:head.some(x=>x.toLowerCase()===label.toLowerCase())?'Kashier '+label:label}); return c; };
  plan.mid=put(mid,'MID'); plan.store=put(store,'Store Name');
  if(!bnpl){
    plan.tx=put(at(/^(kashier\s*)?transaction\s*id(\s*\(kashier\))?$/i).find(i=>body.every(r=>!r||blank(r[i])||/^TX-/i.test(String(r[i]).trim()))),'Transaction ID');
    plan.key=put(at(/^match\s*key$/i)[0],'Match Key'); plan.val=put(at(/^matched\s*value$/i)[0],'Matched Value');
  }
  return plan;
}
const STATUSRX=/^(status|staus|match\s*status|reconcilation|reconciliation)$/i;
/* totals under the table are not transactions */
const TOTALRX=/^\s*(grand\s*|sub\s*)?total\b|^\s*(ال)?[إا]جمال/i;
const ours=(P,i)=>i===P.mid||i===P.store||i===P.tx||i===P.key||i===P.val;
const hasText=(r,P)=>r.some((v,i)=>!ours(P,i)&&typeof v==='string'&&/[a-z\u0600-\u06FF]/i.test(v));
const HOW={four:'كارت + كود التفويض + المبلغ + التاريخ',four1:'كارت + كود التفويض + المبلغ + التاريخ (فرق يوم)',rrn:'RRN + المبلغ',
  back:'كارت + كود التفويض + المبلغ (ريفاند أو إلغاء بتاريخ تاني)',
  refund:'ريفاند: أول 6 من الكارت + المبلغ + التاريخ (كود التفويض مختلف)',
  six:'كود التفويض + المبلغ + التاريخ + أول 6 من الكارت',six1:'كود التفويض + المبلغ + التاريخ + أول 6 من الكارت (فرق يوم)'};

/** the keys to look for when every table is a bank statement, else null (keep the whole export) */
function bankKeys(read){
  const w=MBANK.wants(); let any=false;
  for(const {rr} of read){
    const h=findHeader(rr), head=Array.from(rr[h]||[],v=>String(v==null?'':v).trim());
    if(head.filter(Boolean).length<3) continue;
    const B=MBANK.detect(head); if(!B) return null;
    any=true; for(let i=h+1;i<rr.length;i++) if(rr[i]) MBANK.want(w,B,rr[i]);
  }
  return any?w:null;
}
/** one tab: every transaction row gets its result; null when the tab holds no table */
async function matchTab(file,sn,rr,org,opts){
  if(!rr.length) return null;
  const h=findHeader(rr), head=Array.from(rr[h]||[],v=>String(v==null?'':v).trim());
  if(head.filter(Boolean).length<3) return null;
  const B=MBANK.detect(head), bnpl=!B&&isBnpl(head), P=planCols(head,rr,h,bnpl), out=[], counts=[0,0,0,0,0];
  let outside=0, diff=0, off=0, undone=0, loose=0;
  const body=rr.slice(h+1).map(r=>r||[]), full=body.filter(r=>r.some(v=>v!=null&&String(v).trim()!==''));
  const texty=full.length>0&&full.filter(r=>hasText(r,P)).length>=full.length*.5;
  const lo=IDX.dMin&&MBANK.day(IDX.dMin), hi=IDX.dMax&&MBANK.day(IDX.dMax);
  await READER.each(body,row=>{
    if(!row.some(v=>v!=null&&String(v).trim()!=='')){ out.push({row,res:null}); return; }
    let res;
    if(B){
      if(!MBANK.isRow(B,row)){ out.push({row,res:null}); return; }
      const m=MBANK.match(IDX.bank,B,row);
      res=m.how?{mid:m.mid,store:m.store,txid:m.tx,key:HOW[m.how],val:m.val,lvl:0}
        :{mid:m.mid,store:'',key:m.mid==='CONFLICT'?'مفاتيح متعارضة':'مفيش مطابقة',val:'',lvl:3};
      if(/1$/.test(m.how||'')) off++;
      if(m.undone) undone++;
      if(m.check) loose++;
    }else{
      if(texty&&!hasText(row,P)){ out.push({row,res:null}); return; }
      res=matchRow(row.map((v,i)=>i===P.status||ours(P,i)?null:v),IDX,opts);
      res.key=res.key.replace(/ \(15\)$/,'');
      if(res.lvl===3&&row.some(v=>typeof v==='string'&&TOTALRX.test(v))){ out.push({row,res:null}); return; }
    }
    /* a MID that is already in the sheet stays */
    const had=P.hadMid&&!blank(row[P.mid])?String(row[P.mid]).trim():'';
    if(had){
      if(res.lvl<3&&res.mid!==had) diff++;
      const same=res.lvl===0&&res.mid===had;
      res={mid:had,store:IDX.storeOf.get(had)||'',txid:same?res.txid:'',key:same&&!bnpl?res.key:'مكتوب في الشيت من الأول',val:same?res.val:'',lvl:0};
    }
    counts[res.lvl]++; if(res.mid==='CONFLICT') counts[4]++;
    if(res.lvl===3&&lo!=null){
      let d=null; if(B) d=MBANK.day(row[B.date]); else for(const v of row){ const x=toDate(v); if(x&&x.getFullYear()>2000&&x.getFullYear()<2100){ d=MBANK.day(x); break; } }
      if(d!=null&&(d<lo||d>hi)) outside++;
    }
    out.push({row,res});
  });
  /* wallets print their own merchant number: learn it from the rows that matched */
  const mnCols=B||!opts.merchant?[]:head.map((x,i)=>/^(merchant\s*(number|no|code)|terminal\s*(id|number))$/i.test(x)?i:-1).filter(i=>i>=0);
  if(mnCols.length){
    const learn=new Map(), kv=(o,ci)=>String(o.row[ci]==null?'':o.row[ci]).trim();
    out.forEach(o=>{ if(!o.res||o.res.lvl!==0) return;
      mnCols.forEach(ci=>{ const k=kv(o,ci); if(!k) return;
        let e=learn.get(k); if(!e){e={mids:new Set(),store:o.res.store};learn.set(k,e);} e.mids.add(o.res.mid); }); });
    out.forEach(o=>{ if(!o.res||o.res.mid!=='NOT FOUND') return;
      for(const ci of mnCols){ const k=kv(o,ci), e=k&&learn.get(k);
        if(e&&e.mids.size===1){ counts[3]--; counts[1]++;
          o.res={mid:[...e.mids][0],store:e.store,key:'رقم التاجر لدى البنك (مستنتج)',val:k,lvl:1}; break; } } });
  }
  return {file:file.name,src:file,name:sn,head,headRow:h,org,rows:out,counts,all:rr,P,bank:B,bnpl,outside,diff,off,undone,loose};
}
/** which tabs of a file are the tables to fill, and which one is its old "missing" tab */
function pickTabs(tabs){
  const n=s=>s.head.filter(Boolean).length, got=s=>s.counts[0]+s.counts[1]+s.counts[2];
  let use=tabs.filter(s=>s.bank||s.P.hadMid||n(s)>=5); if(!use.length) use=tabs;
  if(use.some(got)) use=use.filter(s=>got(s)||s.P.hadMid);
  const same=(a,b)=>{ const k=Math.min(n(a),n(b)); return k>2&&a.head.slice(0,k).join('|')===b.head.slice(0,k).join('|'); };
  const old=use.filter(s=>s.bnpl&&/missing|ناقص/i.test(s.name)), data=use.filter(s=>!old.includes(s));
  old.forEach(o=>{ const d=data.find(x=>same(x,o)); if(d&&!d.oldMiss) d.oldMiss=o.name; else data.push(o); });
  return data;
}

/* ==================== i18n ==================== */
const DICT={
ar:{},
en:{
 brandsub:'Kashier · Financial Operations',
 navRun:'Match', navHist:'Log',
 h_run:'MID Matching',
 sub_run:'Upload the sheet and get the same sheet back, same format, with the MID and store name. Bank sheets also get the transaction ID and what each row matched on. BNPL sheets get a Missing MID tab.',
 h_hist:'Run Log',
 sub_hist:'Every match is recorded with its date and time, along with each row that came back without a MID. The log is stored in this browser on this device and is never sent anywhere.',
 b1:'Kashier\'s file', b1d:'Transactions export that has the MID',
 b2:'Sheet to fill', b2d:'Instalment company, bank or wallet',
 w1:'<b>National Bank:</b> all four together: card number, authorization code, amount, date. If the last 4 differ: code, amount, date and first 6. Refunds: even on another date, and by first 6, amount and date when the code differs.',
 w2:'<b>Banque Misr:</b> RRN with the amount when both files have it, otherwise the same four.',
 w3:'<b>Instalments and wallets:</b> the loan number or transaction reference, as it is in Kashier\'s export.',
 m1:'Exact', m1d:'The transaction\'s own number only.',
 m2:'Balanced <em>(recommended)</em>', m2d:'And when the transaction is not there, the merchant from the code in its name.',
 m3:'Wide', m3d:'Guesses by amount, date and name. Can be wrong, check by hand.',
 modeNote:'These choices are for instalments and wallets only. Bank sheets are never guessed.',
 btnRun:'Run matching', adv:'What it matches on, and settings',
 o2:'Save this run to the log', o3:'Light mode for very large files',
 o4:'Wide mode date tolerance ±', o4b:'days', o5:'Minimum key length',
 c_ladder:'What the rows matched on',
 c_res:'Rows',
 qph:'Search any column — number, name, MID…', hqph:'Search the log…',
 fDate:'All dates', onlyMiss:'Missing MID only',
 dlAll:'Download the sheet, same format',
 c_miss:'Rows that returned no MID', h_miss:'Collected across every run. You can export them as one file and send it to the provider or the technical team.',
 dlHist:'Export whole log', clrHist:'Clear log',
 foot:'MIDLink · everything is processed on your device and never leaves it',
 /* dynamic */
 noRuns:'No saved runs yet',
 runsN:'runs', missN:'rows without MID', allMatched:'Every row matched in this run',
 showing:'Showing first 200 of', exportLog:'— export the log to see them all',
 mode:'Mode', portal:'Portal', rowsW:'rows', matchedW:'matched', txW:'transaction', merW:'merchant',
 colDate:'Run time', colDay:'Day', colFile:'File', colTab:'Tab',
 hRun:'Run time', hMode:'Mode', hPortal:'Portal file', hTarget:'Target file', hTotal:'Total rows',
 hExact:'Transaction', hMer:'Merchant', hGuess:'Guess', hMissing:'No MID', hPRows:'Portal rows', hFrom:'From', hTo:'To',
 confirmClear:'This will permanently erase the whole log. Are you sure?',
 emptyLog:'The log is empty.', allMatchedAlert:'Every row matched — nothing to export.',
 errRun:'Something went wrong while processing: ',
 pIndex:'Indexing portal', pRead:'Reading ', bIndex:'Indexing portal export…', bMatch:'Matching…',
}};
/* engine strings -> English */
const KMAP={
 'مفاتيح متعارضة':'Conflicting keys',
 'كود التاجر في اسم المتجر':'Merchant code in store name',
 'المبلغ والتاريخ':'Amount + date',
 'المبلغ والتاريخ والاسم':'Amount + date + name',
 'اسم العميل فقط':'Customer name only',
 'مفيش مطابقة':'No match',
 'كارت + كود التفويض + المبلغ + التاريخ':'Card Number + Authorization Code + Amount + Date',
 'كارت + كود التفويض + المبلغ + التاريخ (فرق يوم)':'Card Number + Authorization Code + Amount + Date (1 day apart)',
 'RRN + المبلغ':'RRN + Amount',
 'ريفاند: أول 6 من الكارت + المبلغ + التاريخ (كود التفويض مختلف)':'Refund: Card First 6 + Amount + Date (authorization code differs)',
 'كارت + كود التفويض + المبلغ (ريفاند أو إلغاء بتاريخ تاني)':'Card Number + Authorization Code + Amount (refund or reversal, another date)',
 'كود التفويض + المبلغ + التاريخ + أول 6 من الكارت':'Authorization Code + Amount + Date + Card First 6',
 'كود التفويض + المبلغ + التاريخ + أول 6 من الكارت (فرق يوم)':'Authorization Code + Amount + Date + Card First 6 (1 day apart)',
 'مكتوب في الشيت من الأول':'Already in the sheet',
 'رقم التاجر لدى البنك (مستنتج)':'Bank merchant number (inferred)',
 'High':'High',
 'Medium — راجعه':'Medium — review',
 'Medium — تاجر مؤكد، المعاملة لأ':'Medium — merchant certain, transaction not',
 'Low — تأكيد إلزامي':'Low — must confirm'
};
if(typeof XLSX==='undefined')
 alert('محرك قراءة الإكسل مابدأش. النسخة دي من الملف ممكن تكون ناقصة — نزّلها تاني.');
let LANG='ar';
function T(k){ return (LANG==='en'&&DICT.en[k])?DICT.en[k]:null; }
function tk(v){ if(LANG!=='en'||!v) return v;
  if(KMAP[v]) return KMAP[v];
  return String(v).replace(' + المبلغ',' + Amount'); }
function applyLang(l){
  LANG=(l==='en')?'en':'ar';
  try{ localStorage.setItem('midlink.lang',LANG); }catch(e){}
  document.documentElement.setAttribute('lang',LANG);
  document.documentElement.setAttribute('dir',LANG==='en'?'ltr':'rtl');
  document.querySelectorAll('.wrap').forEach(w=>w.setAttribute('dir',LANG==='en'?'ltr':'rtl'));
  document.querySelectorAll('[data-i18n]').forEach(el=>{
    if(!el.dataset.ar) el.dataset.ar=el.innerHTML;
    el.innerHTML = LANG==='en' ? (DICT.en[el.dataset.i18n]||el.dataset.ar) : el.dataset.ar;
  });
  document.querySelectorAll('[data-i18n-ph]').forEach(el=>{
    if(!el.dataset.arph) el.dataset.arph=el.placeholder;
    el.placeholder = LANG==='en' ? (DICT.en[el.dataset.i18nPh]||el.dataset.arph) : el.dataset.arph;
  });
  $('#langAr').classList.toggle('on',LANG==='ar');
  $('#langEn').classList.toggle('on',LANG==='en');
  UP.draw(); renderFiles();
  if(RESULT) paint();
  if($('#viewHist').classList.contains('on')) paintHist();
}

/* ==================== theme ==================== */
const SUN='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="4.2"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4"/></svg>';
const MOON='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 14.5A8.5 8.5 0 019.5 4a8.5 8.5 0 1010.5 10.5z"/></svg>';
function applyTheme(t){
  document.documentElement.setAttribute('data-theme',t==='dark'?'dark':'light');
  $('#themeBtn').innerHTML = t==='dark'?SUN:MOON;
  try{ localStorage.setItem('midlink.theme',t); }catch(e){}
}
(function(){ let t='light'; try{ t=localStorage.getItem('midlink.theme')|| (matchMedia('(prefers-color-scheme:dark)').matches?'dark':'light'); }catch(e){}
  applyTheme(t); })();
$('#themeBtn').onclick=()=>applyTheme(document.documentElement.getAttribute('data-theme')==='dark'?'light':'dark');

function setView(v){
  $('#viewRun').classList.toggle('on',v==='run');
  $('#viewHist').classList.toggle('on',v==='hist');
  $('#navRun').classList.toggle('on',v==='run');
  $('#navHist').classList.toggle('on',v==='hist');
  if(v==='hist') paintHist();
}

/* ==================== history store ==================== */
const HK='midlink.history';
function loadHist(){ try{ return JSON.parse(localStorage.getItem(HK)||'[]'); }catch(e){ return []; } }
function saveHist(h){
  try{ localStorage.setItem(HK,JSON.stringify(h)); }
  catch(e){ /* quota: drop oldest until it fits */
    while(h.length>1){ h.shift(); try{ localStorage.setItem(HK,JSON.stringify(h)); return; }catch(e2){} }
  }
}
function histBadge(){
  const n=loadHist().reduce((a,r)=>a+(r.missing?r.missing.length:0),0);
  $('#histBadge').textContent=n;
}
function stamp(d){
  const p=n=>String(n).padStart(2,'0');
  return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate())+' '+p(d.getHours())+':'+p(d.getMinutes());
}
function recordRun(){
  if(!$('#optSave').checked) return;
  const now=new Date(), S=RESULT.sheets;
  const missing=[];
  S.forEach(s=>{
    const B=s.bank, idCols=(B?[B.card,B.auth,B.amt,B.date,B.rrn].filter(i=>i>=0).map(i=>({h:s.head[i],i}))
      :s.head.map((h,i)=>({h,i})).filter(x=>x.h&&x.i!==s.P.mid&&x.i!==s.P.store)).slice(0,14);
    s.rows.forEach(o=>{
      if(!o.res||o.res.lvl!==3) return;
      const rec={sheet:s.name,file:s.file,cells:{}};
      idCols.forEach(x=>{ const v=o.row[x.i];
        if(v!=null&&String(v).trim()!=='') rec.cells[x.h]=v instanceof Date?v.toISOString().slice(0,10):String(v).slice(0,60); });
      missing.push(rec);
    });
  });
  const c=[0,1,2,3].map(i=>S.reduce((a,s)=>a+s.counts[i],0));
  const h=loadHist();
  h.push({
    id:Date.now(), at:stamp(now), date:now.toISOString().slice(0,10),
    portal:portalFiles.map(f=>f.name), target:provFiles.map(f=>f.name),
    mode:(document.querySelector('input[name=mode]:checked')||{}).value||'balanced',
    total:c[0]+c[1]+c[2]+c[3], exact:c[0], merchant:c[1], guess:c[2],
    portalRows:IDX.rows,
    portalFrom:IDX.dMin?IDX.dMin.toISOString().slice(0,10):'', portalTo:IDX.dMax?IDX.dMax.toISOString().slice(0,10):'',
    missing:missing.slice(0,4000)
  });
  while(h.length>40) h.shift();
  saveHist(h); histBadge();
}

/* ==================== file pickers ==================== */
let portalFiles=[],provFiles=[],IDX=null,RESULT=null,activeTab=0;
const L=(ar,en)=>LANG==='en'?en:ar;
/* one Upload button takes both files and tells them apart by their columns */
const firstRows=async f=>(await READER.read(await grab(f),{...asIn(f),max:15})).sheets.map(s=>s.rows);
/** 'src' = Kashier's transactions export · 'mid' = has Kashier MIDs, could be either · '' = a sheet to fill */
async function kindOf(f){
  let best='';
  for(const rows of await firstRows(f)) for(const r of rows.slice(0,12)){
    const k=new Set((r||[]).map(x=>String(x==null?'':x).replace(/^\ufeff/,'').trim().toLowerCase()));
    if(!k.has('merchant id')) continue;
    if(k.has('transaction id')&&k.has('account id')) return 'src';
    if(k.has('transaction id')) best='mid';
  }
  return best;
}
/** where: 'src' or 'fill' (the box the file was put in) */
async function addFiles(list,where){
  note(''); SLOT[where].queue(list);
  for(const f of list){
    if(!SLOT[where].waiting(f)) continue;
    try{
      const k=f._kind===undefined?await kindOf(f):f._kind;
      const src=k==='src'||(k==='mid'&&where==='src');
      (src?portalFiles:provFiles).push(f);
      if(!src&&where==='src') note(L('«'+f.name+'» مفيهوش عمود Merchant ID و Transaction ID، فاتحط في الشيت اللي هيتملي.','"'+f.name+'" has no Merchant ID and Transaction ID columns, so it went to the sheet to fill.'));
      if(src&&where==='fill') note(L('«'+f.name+'» ده تصدير كاشير، فاتحط في مكانه.','"'+f.name+'" is Kashier\'s export, so it went to its own place.'));
    }catch(e){ console.error(e); note('«'+f.name+'»: '+whyFail(e)); }
    SLOT[where].drop(f);
  }
  renderFiles();
}
function note(t){ const n=$('#upNote'); n.textContent=t; n.hidden=!t; }
const SLOT={};
UP.lang=()=>LANG;
function renderFiles(){
  if(!SLOT.src) return;
  const all=portalFiles.concat(provFiles);
  [[SLOT.src,portalFiles],[SLOT.fill,provFiles]].forEach(([s,arr])=>s.paint(arr.map(f=>({id:all.indexOf(f),name:f.name,size:f.size,file:f}))));
  if(all.some(f=>f.size>80*1048576)) $('#optLite').checked=true;
  $('#run').disabled=running||!(portalFiles.length&&provFiles.length);
}
let running=false;
(function(){
  const box=(k,el,input,listId,ar,en,arS,enS)=>{ SLOT[k]=UP.slot($(el),{input:$(input),listId,title:()=>L(ar,en),sub:()=>L(arS,enS),
    onFiles:l=>addFiles(l,k), onRemove:id=>{ const f=portalFiles.concat(provFiles)[id]; portalFiles=portalFiles.filter(x=>x!==f); provFiles=provFiles.filter(x=>x!==f); note(''); renderFiles(); }}); };
  box('src','#boxSrc','#fileA','listA','ملف كاشير','Kashier\'s file','تصدير المعاملات اللي فيه الـ MID','Transactions export that has the MID');
  box('fill','#boxFill','#fileB','listB','الشيت اللي هيتملي','Sheet to fill','شركة تقسيط أو بنك أو محفظة','Instalment company, bank or wallet');
  let batch=null, had=false;
  UP.sorter({button:$('#upBtn'),input:$('#fileAll'),slots:SLOT,when:()=>$('#viewRun').classList.contains('on')&&!running,detect:async(f,all)=>{
    if(all!==batch){ batch=all; had=portalFiles.length>0; }
    f._kind=await kindOf(f);
    const src=f._kind==='src'||(f._kind==='mid'&&!had); if(src){ had=true; f._kind='src'; }
    return src?'src':'fill'; }});
  renderFiles();
})();
function prog(t,p){ $('#prog').classList.add('on'); $('#progText').textContent=t; $('#progBar').style.width=(p*100).toFixed(0)+'%'; }

/* ==================== run ==================== */
$('#run').onclick=async()=>{
  const btn=$('#run'); btn.disabled=running=true; note(''); $('#out').classList.remove('on');
  try{
    const mode=(document.querySelector('input[name=mode]:checked')||{}).value||'balanced';
    const opts={merchant:mode!=='strict',amt:mode==='wide',nameTie:mode==='wide',nameOnly:false,
                lite:$('#optLite').checked,tol:+$('#tol').value||0,minLen:+$('#minLen').value||5};
    /* the sheets to fill first: a bank's rows say which transactions to keep from Kashier's file */
    const read=[];
    for(const f of provFiles) await eachSheet(f,(sn,rr,org)=>{ read.push({f,sn,rr,org}); },p=>prog(L('قراءة ','Reading ')+f.name,p),SLOT.fill);
    btn.textContent=L('بيقرا ملف كاشير…','Reading Kashier\'s file…');
    IDX=await buildIndex(portalFiles,opts,p=>prog(L('قراءة ملف كاشير','Reading Kashier\'s file'),p),bankKeys(read));
    if(!IDX.rows) throw new Error(L('ملف كاشير مفيهوش صفوف فيها Merchant ID.','Kashier\'s file has no rows with a Merchant ID.'));
    btn.textContent=L('بيطابق…','Matching…');
    const sheets=[];
    for(const f of provFiles){
      const tabs=[];
      for(const x of read) if(x.f===f){ const t=await matchTab(f,x.sn,x.rr,x.org,opts); if(t) tabs.push(t); }
      sheets.push(...pickTabs(tabs));
    }
    if(!sheets.length) throw new Error(L('مفيش جدول معاملات في الشيت.','No transactions table in the sheet.'));
    RESULT={sheets,opts}; activeTab=0;
    recordRun();
    paint(); $('#prog').classList.remove('on');
    $('#out').scrollIntoView({behavior:'smooth',block:'start'});
  }catch(e){ if(e.code!=='cancelled'){ console.error(e); note(whyFail(e)); } $('#prog').classList.remove('on'); }
  running=false; renderFiles(); btn.textContent=L('ابدأ المطابقة','Run matching');
};

/* ==================== results ==================== */
function paint(){
  $('#out').classList.add('on');
  const S=RESULT.sheets, n=x=>x.toLocaleString('en-US');
  const c=[0,1,2,3,4].map(i=>S.reduce((a,s)=>a+s.counts[i],0)), tot=c[0]+c[1]+c[2]+c[3], ok=tot-c[3];
  const kpi=(k,v,col)=>'<div class="kpi"><div class="k">'+k+'</div><div class="v"'+(col?' style="color:var(--'+col+')"':'')+'><bdi dir="ltr">'+v+'</bdi></div></div>';
  $('#kpis').innerHTML=kpi(L('معاملات','Transactions'),n(tot))+kpi(L('لقينا الـ MID','MID found'),n(ok),'hi')+kpi('Missing MID',n(c[3]),c[3]?'no':'')+kpi(L('التغطية','Coverage'),(tot?(ok/tot*100).toFixed(1):0)+'%');
  /* what each row matched on, in plain words */
  const by=new Map();
  S.forEach(s=>s.rows.forEach(o=>{ if(!o.res) return; const e=by.get(o.res.key)||{n:0,lvl:o.res.lvl}; e.n++; by.set(o.res.key,e); }));
  $('#ladder').innerHTML=[...by].sort((a,b)=>a[1].lvl-b[1].lvl||b[1].n-a[1].n).map(([k,e])=>
    '<div class="rung '+['c-high','c-med','c-med','c-none'][e.lvl]+'"><div><div class="lbl"><bdi>'+esc(tk(k))+'</bdi></div>'+
    '<div class="bar"><i style="width:'+(e.n/tot*100)+'%"></i></div></div><div class="cnt">'+n(e.n)+'</div></div>').join('');
  $('#tabs').hidden=S.length<2;
  $('#tabs').innerHTML=S.map((s,i)=>{
    const t=s.counts[0]+s.counts[1]+s.counts[2]+s.counts[3];
    return '<button class="'+(i===activeTab?'on':'')+'" data-tab="'+i+'">'+esc(s.name)+'<span class="b">'+(t-s.counts[3])+'/'+t+'</span></button>';
  }).join('');
  if(!$('#tabs').dataset.wired){ $('#tabs').dataset.wired='1'; $('#tabs').addEventListener('click',e=>{ const b=e.target.closest('[data-tab]'); if(b) setTab(+b.dataset.tab); }); }
  buildFilters(); paintTable();

  const w=[], cut=portalFiles.filter(f=>f._cut), left=IDX.bank.left, iso=d=>stamp(d).slice(0,10), sum=k=>S.reduce((a,s)=>a+(s[k]||0),0), LACK={card:'Card Number',auth:'Authorization Code',amt:'Amount',date:'Transaction Date'};
  S.filter(s=>s.bank&&s.bank.lacks.length).forEach(s=>w.push('<b>'+esc(s.name)+': '+L('ناقص عمود ','missing column ')+s.bank.lacks.map(k=>LACK[k]).join(' · ')+'</b> — '+
    L('ماتش البنك محتاج الأربعة: الكارت وكود التفويض والمبلغ والتاريخ.','a bank match needs all four: card, authorization code, amount and date.')));
  if(S.some(s=>s.bank)&&!IDX.bank.rows&&!IDX.bank.rrn.size) w.push('<b>'+L('ملف كاشير مفيهوش بيانات كروت','Kashier\'s file has no card data')+'</b> — '+
    L('نزّل تصدير فيه Card Number و Authorization ID.','export one that has Card Number and Authorization ID.'));
  if(cut.length) w.push('<b>'+L('ملف كاشير ناقص: ','Kashier\'s file is not complete: ')+cut.map(f=>esc(f.name)).join(' · ')+'</b> — '+
    L('صيغة xls آخرها 65,536 صف وإكسل بيمسح الباقي وهو بيحفظ. ارفع ملف كاشير الأصلي، أو احفظه xlsx أو CSV.','an .xls sheet ends at 65,536 rows and Excel drops the rest when it saves. Upload Kashier\'s original file, or save it as .xlsx or CSV.'));
  if(sum('undone')) w.push('<b>'+n(sum('undone'))+' '+L('صف البنك دافعه وعند كاشير Reversal أو Void','rows the bank paid but Kashier has as a reversal or void')+'</b> — '+L('الـ MID صح، راجع العملية قبل ما تتحاسب.','the MID is right, check the transaction before it is settled.'));
  if(sum('loose')) w.push('<b>'+n(sum('loose'))+' '+L('ريفاند اتلقى بأول 6 أرقام والمبلغ والتاريخ','refunds found by first 6, amount and date')+'</b> — '+L('كود التفويض مختلف بين البنك وكاشير، راجعهم.','the authorization code differs between the bank and Kashier, check them.'));
  if(left.declined||left.bank) w.push(L('اتشال من ملف كاشير قبل الماتش: ','Left out of Kashier\'s file before matching: ')+'<b>'+n(left.declined)+'</b> '+L('مرفوض','declined')+' · <b>'+n(left.bank)+'</b> '+L('لبنك تاني','from another bank')+'.');
  if(sum('outside')) w.push('<b>'+n(sum('outside'))+' '+L('صف من الـ Missing تاريخه بره تصدير كاشير','missing rows are dated outside Kashier\'s export')+'</b> (<bdi dir="ltr">'+iso(IDX.dMin)+' → '+iso(IDX.dMax)+'</bdi>) — '+L('نزّل فترة أوسع وارفعها تاني.','export a wider period and upload it again.'));
  if(sum('diff')) w.push('<b>'+n(sum('diff'))+' '+L('صف مكتوب فيه MID غير اللي في تصدير كاشير','rows already hold a MID that differs from Kashier\'s export')+'</b> — '+L('سبنا اللي مكتوب في الشيت. راجعهم.','the one in the sheet was kept. Check them.'));
  if(sum('off')) w.push('<b>'+n(sum('off'))+' '+L('صف فرق التاريخ بينه وبين كاشير يوم واحد','rows are one day apart from Kashier')+'</b> — '+L('الكود والمبلغ متطابقين.','code and amount agree.'));
  if(c[4]) w.push('<b>'+n(c[4])+' '+L('صف نفس بياناته عند أكتر من تاجر','rows fit more than one merchant')+'</b> — '+L('اتسابوا Missing MID ومفيش تخمين.','left as Missing MID, nothing is guessed.'));
  if(c[2]) w.push('<b>'+n(c[2])+' '+L('صف اتخمّن بالاسم','rows guessed by name')+'</b> — '+L('راجعهم.','check them.'));
  if(new Set(S.filter(s=>!s.src._zip).map(s=>s.file)).size) w.push('<b>'+L('الملف مش xlsx','The file is not .xlsx')+'</b> — '+L('عشان الألوان والفورمات تفضل زي ما هي، احفظه من إكسل بصيغة xlsx وارفعه تاني.','to keep its colours and format, save it from Excel as .xlsx and upload it again.'));
  $('#warns').innerHTML=w.map(t=>'<div class="warn">'+t+'</div>').join('');
}
function buildFilters(){
  const s=RESULT.sheets[activeTab], key=new Set(), mid=new Set();
  s.rows.forEach(o=>{ if(!o.res) return; key.add(o.res.key);
    if(o.res.lvl!==3) mid.add(o.res.mid+(o.res.store?' — '+o.res.store:'')); });
  const fill=(el,set,label,show)=>{ const cur=$(el).value;
    $(el).innerHTML='<option value="">'+label+'</option>'+[...set].sort().map(v=>'<option value="'+esc(v)+'">'+esc(show?show(v):v)+'</option>').join('');
    if(set.has(cur)) $(el).value=cur; };
  fill('#fKey',key,L('كل طرق الماتش','All match types'),tk); fill('#fMid',mid,L('كل التجار','All merchants'));
}
function rowsFiltered(){
  const s=RESULT.sheets[activeTab];
  const q=$('#q').value.trim().toLowerCase(), fk=$('#fKey').value, fm=$('#fMid').value;
  const only=$('#fMiss').classList.contains('on');
  return s.rows.filter(o=>{
    if(!o.res) return false;
    if(only&&o.res.mid!=='NOT FOUND'&&o.res.mid!=='CONFLICT') return false;
    if(fk&&o.res.key!==fk) return false;
    if(fm&&(o.res.mid+(o.res.store?' — '+o.res.store:''))!==fm) return false;
    if(q){
      const hay=o.row.map(fmt).join(' ').toLowerCase()+' '+o.res.mid.toLowerCase()+' '+String(o.res.store||'').toLowerCase()+' '+String(o.res.txid||'').toLowerCase();
      if(hay.indexOf(q)<0) return false;
    }
    return true;
  });
}
/* the columns worth seeing on screen: the ones the match used, then date and amount */
function showCols(s){
  if(s.bank) return [s.bank.card,s.bank.auth,s.bank.amt,s.bank.date].filter(i=>i>=0);
  const P=s.P||{}, f=rx=>s.head.findIndex((h,i)=>i!==P.mid&&i!==P.store&&rx.test(h));
  const c=[[/loan/i,/order|transaction\s*id|trx\s*id|application/i,/ref/i].map(f).find(i=>i>=0)??-1,[/(purchase|transaction|trx)\s*date/i,/date/i].map(f).find(i=>i>=0)??-1,f(/settled|net|amount|value/i)].filter(i=>i>=0);
  return c.length>1?[...new Set(c)]:s.head.map((_,i)=>i).slice(0,3);
}
function paintTable(){
  if(!RESULT) return;
  const s=RESULT.sheets[activeTab], list=rowsFiltered(), show=showCols(s);
  $('#fCount').textContent=list.length+' / '+s.rows.filter(o=>o.res).length;
  $('#thead').innerHTML='<tr>'+show.map(i=>'<th>'+esc(s.head[i]||'—')+'</th>').join('')+
    '<th>MID</th><th>Store Name</th>'+(s.bnpl===false?'<th>Transaction ID</th>':'')+'<th>'+L('اتطابق بإيه','Matched on')+'</th></tr>';
  if(!list.length){ $('#tbody').innerHTML='<tr><td colspan="'+(show.length+4)+'"><div class="empty">'+L('مفيش صفوف بالفلاتر دي','No rows match these filters')+'</div></td></tr>'; return; }
  $('#tbody').innerHTML=list.slice(0,500).map(x=>{
    const r=x.res, miss=r.mid==='NOT FOUND'||r.mid==='CONFLICT';
    return '<tr>'+show.map(i=>'<td class="mono"><bdi>'+esc(fmt(x.row[i]))+'</bdi></td>').join('')+
      '<td class="mono"><b>'+(miss?'<span class="pill p-none">'+NOMID+'</span>':esc(r.mid))+'</b></td><td><bdi>'+esc(r.store)+'</bdi></td>'+(s.bnpl===false?'<td class="mono"><bdi>'+esc(r.txid)+'</bdi></td>':'')+
      '<td>'+esc(tk(r.key))+'</td></tr>';
  }).join('');
}
function fmt(v){ if(v==null) return ''; if(v instanceof Date) return isNaN(v)?'':stamp(new Date(+v+500)).slice(0,10); return String(v).slice(0,40); }
window.setTab=i=>{activeTab=i;
  $('#tabs').querySelectorAll('button').forEach((b,k)=>b.classList.toggle('on',k===i));
  buildFilters(); paintTable(); };

/* ==================== export ==================== */
/** what goes in one row: {column: text}; a column left out keeps its cell */
function answer(s,o){
  const P=s.P, R=o.res, out={}, extra=(tx,key,val)=>{ if(s.bnpl) return; if(tx||blank(o.row[P.tx])) out[P.tx]=tx||''; out[P.key]=key; out[P.val]=val; };
  if(R.lvl===3){ out[P.mid]=NOMID; out[P.store]=NOMID; extra('',R.mid==='CONFLICT'?KMAP[R.key]:'',''); return out; }
  const had=s.P.hadMid&&!blank(o.row[s.P.mid]), store=String(o.res.store==null?'':o.res.store).trim();
  if(!had) out[P.mid]=R.mid;
  if(!had||(blank(o.row[P.store])&&store)) out[P.store]=store;
  extra(R.txid,KMAP[R.key]||R.key,R.val||'');
  return out;
}
/** tabs with the same columns share one "Missing MID" tab */
function groupTabs(list,names){
  const groups=[], used=new Set(names.map(x=>x.toLowerCase()));
  list.forEach(s=>{ const k=s.head.join('|')+'#'+s.headRow+'#'+s.org.r+'#'+s.org.c+'#'+s.P.mid+'#'+s.P.store;
    let g=groups.find(x=>x.k===k&&!(x.old&&s.oldMiss)); if(!g){ g={k,list:[],old:''}; groups.push(g); }
    g.list.push(s); if(s.oldMiss) g.old=s.oldMiss; });
  groups.forEach(g=>{ let nm=g.old||NOMID, i=2; if(!g.old) while(used.has(nm.toLowerCase())) nm=NOMID+' '+i++; used.add(nm.toLowerCase()); g.name=g.list[0].bnpl?nm:''; });
  return groups;
}
async function buildFile(list){
  const f=list[0].src, buf=await (await grab(f)).arrayBuffer(), names=(await READER.read(await grab(f),{...asIn(f),max:1})).names;
  const groups=groupTabs(list,names);
  if(KEEP.can(buf)) return READER.call(['sheet.js','midlink/js/keep.js'],'KEEP.fill',[buf,groups.map(g=>({missing:g.name,exists:!!g.old,tabs:g.list.map(s=>{
    const at=i=>s.org.r+s.headRow+1+i, vals=new Map(), miss=new Set();
    s.rows.forEach((o,i)=>{ if(!o.res) return; const v=answer(s,o), w={}; for(const c in v) w[s.org.c+ +c]=v[c]; vals.set(at(i),w); if(o.res.lvl===3) miss.add(at(i)); });
    return {name:s.name,headRow:s.org.r+s.headRow,like:s.org.c+s.P.like,
      add:s.P.add.map(c=>({col:s.org.c+c.col,label:c.label})),vals,miss};
  })}))]);
  /* csv and old xls: values only, there is no format to keep (the page says so) */
  const wb=isCSV(f)?XLSX.utils.book_new():XLSX.read(buf,{type:'array',cellDates:true});
  const put=(name,aoa)=>{ const ws=XLSX.utils.aoa_to_sheet(aoa); if(wb.Sheets[name]) wb.Sheets[name]=ws; else XLSX.utils.book_append_sheet(wb,ws,name); };
  groups.forEach(g=>{
    let miss=null;
    g.list.forEach(s=>{
      const top=s.all.slice(0,s.headRow).map(r=>r||[]), head=(s.all[s.headRow]||[]).slice(); s.P.add.forEach(c=>{ head[c.col]=c.label; });
      if(!miss) miss=top.concat([head]);
      const body=s.rows.map(o=>{ const row=o.row.slice(); if(o.res){ const v=answer(s,o); for(const c in v) row[c]=v[c]; if(o.res.lvl===3) miss.push(row); } return row; });
      put(isCSV(f)?'Sheet1':s.name,top.concat([head],body));
    });
    if(g.name&&(g.old||miss.length>g.list[0].headRow+1)) put(g.name,miss);
  });
  return new Blob([XLSX.write(wb,{type:'array',bookType:'xlsx',compression:true})],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
}
function today(){ return stamp(new Date()).slice(0,10); }
function saveBook(sheets,name){
  const wb=XLSX.utils.book_new();
  sheets.forEach(x=>XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(x.aoa),x.name));
  XLSX.writeFile(wb,name);
}
$('#dl').onclick=async()=>{
  const b=$('#dl'), t=b.textContent; b.disabled=true; b.textContent=L('بيجهّز الشيت…','Preparing the sheet…');
  try{
    const files=[...new Set(RESULT.sheets.map(s=>s.src))];
    for(const f of files){
      const blob=await buildFile(RESULT.sheets.filter(s=>s.src===f));
      SHEET.save(blob,f.name.replace(/\.[^.]+$/,'').replace(/ - MID$/,'')+' - MID.xlsx');
    }
  }catch(e){ console.error(e); note(whyFail(e)); $('#upNote').scrollIntoView({block:'center'}); }
  b.disabled=false; b.textContent=t;
};

/* ==================== history view ==================== */
function allMissing(){
  const rows=[];
  loadHist().forEach(r=>(r.missing||[]).forEach(m=>rows.push({at:r.at,date:r.date,sheet:m.sheet,file:m.file,cells:m.cells,target:(r.target||[]).join(', ')})));
  return rows;
}
function paintHist(){
  const h=loadHist(), miss=allMissing();
  const dates=[...new Set(h.map(r=>r.date))].sort().reverse();
  const cur=$('#hDate').value;
  $('#hDate').innerHTML='<option value="">'+(T('fDate')||'كل التواريخ')+'</option>'+dates.map(d=>'<option>'+esc(d)+'</option>').join('');
  if(dates.indexOf(cur)>=0) $('#hDate').value=cur;
  $('#histKpis').innerHTML=
    '<div class="kpi"><div class="k">تشغيلات محفوظة</div><div class="v">'+h.length+'</div></div>'+
    '<div class="kpi"><div class="k">صفوف بدون MID</div><div class="v" style="color:var(--no)">'+miss.length+'</div></div>'+
    '<div class="kpi"><div class="k">آخر تشغيل</div><div class="v" style="font-size:15px;padding-top:9px">'+(h.length?esc(h[h.length-1].at):'—')+'</div></div>';
  const q=$('#hq').value.trim().toLowerCase(), fd=$('#hDate').value;
  const show=h.slice().reverse().filter(r=>{
    if(fd&&r.date!==fd) return false;
    if(!q) return true;
    const hay=(r.at+' '+(r.target||[]).join(' ')+' '+(r.portal||[]).join(' ')+' '+
      (r.missing||[]).map(m=>Object.values(m.cells).join(' ')).join(' ')).toLowerCase();
    return hay.indexOf(q)>=0;
  });
  let n=0; show.forEach(r=>n+=(r.missing||[]).length);
  $('#hCount').textContent=show.length+' '+(T('runsN')||'تشغيلة')+' · '+n+' '+(T('missN')||'صف بدون MID');
  if(!show.length){ $('#histList').innerHTML='<div class="empty">'+(T('noRuns')||'مفيش تشغيلات محفوظة لحد دلوقتي')+'</div>'; return; }
  if(!$('#histList').dataset.wired){ $('#histList').dataset.wired='1'; $('#histList').addEventListener('click',e=>{ const row=e.target.closest('.run-row'); if(!row||e.target.closest('.run-body')) return; row.classList.toggle('open'); }); }
  $('#histList').innerHTML=show.map(r=>{
    const cov=r.total?((r.exact+r.merchant+r.guess)/r.total*100).toFixed(1):0;
    const nm=(r.missing||[]).length;
    const keys=nm?Object.keys(r.missing[0].cells).slice(0,5):[];
    const body=nm?('<div class="scroll" style="max-height:230px"><table class="miniT"><thead><tr>'+
        keys.map(k=>'<th>'+esc(k)+'</th>').join('')+'<th>'+(T('colTab')||'التاب')+'</th></tr></thead><tbody>'+
        r.missing.slice(0,200).map(m=>'<tr>'+keys.map(k=>'<td>'+esc(m.cells[k]||'')+'</td>').join('')+'<td>'+esc(m.sheet)+'</td></tr>').join('')+
        '</tbody></table></div>'+(nm>200?'<div class="fcount" style="margin-top:8px">'+(T('showing')||'بيعرض أول 200 من')+' '+nm+' '+(T('exportLog')||'— صدّر السجل عشان تشوفهم كلهم')+'</div>':''))
      :'<div class="empty">'+(T('allMatched')||'كل الصفوف اتطابقت في التشغيلة دي')+'</div>';
    return '<div class="run-row">'+
      '<div class="run-head"><span class="d mono">'+esc(r.at)+'</span>'+
      '<span class="f">'+esc((r.target||[]).join(', '))+'</span>'+
      '<span class="s" style="color:var(--hi)">'+cov+'%</span>'+
      '<span class="s" style="color:var(--no)">'+nm+' '+(T('hMissing')||'بدون MID')+'</span></div>'+
      '<div class="run-body">'+
      '<div class="fcount" style="margin-bottom:9px">'+(T('mode')||'الوضع')+': '+esc(r.mode)+' · '+(T('portal')||'البورتال')+': '+r.portalRows+' '+(T('rowsW')||'صف')+
      (r.portalFrom?esc(' ('+r.portalFrom+' → '+r.portalTo+')'):'')+' · '+(T('matchedW')||'مطابق')+': '+r.exact+' '+(T('txW')||'معاملة')+' + '+r.merchant+' '+(T('merW')||'تاجر')+'</div>'+
      body+'</div></div>';
  }).join('');
}
$('#dlHist').onclick=()=>{
  const rows=allMissing();
  if(!rows.length){ alert(T('emptyLog')||'السجل فاضي.'); return; }
  const cols=[...new Set(rows.flatMap(r=>Object.keys(r.cells)))];
  const aoa=[[T('colDate')||'تاريخ التشغيل',T('colDay')||'اليوم',T('colFile')||'الملف',T('colTab')||'التاب'].concat(cols)];
  rows.forEach(r=>aoa.push([r.at,r.date,r.target,r.sheet].concat(cols.map(c=>r.cells[c]||''))));
  const runs=loadHist();
  const aoa2=[[T('hRun')||'تاريخ التشغيل',T('hMode')||'الوضع',T('hPortal')||'ملف البورتال',T('hTarget')||'الملف المستهدف',
    T('hTotal')||'إجمالي الصفوف',T('hExact')||'معاملة',T('hMer')||'تاجر',T('hGuess')||'تخمين',T('hMissing')||'بدون MID',
    T('hPRows')||'صفوف البورتال',T('hFrom')||'من',T('hTo')||'إلى']];
  runs.slice().reverse().forEach(r=>aoa2.push([r.at,r.mode,(r.portal||[]).join(', '),(r.target||[]).join(', '),
    r.total,r.exact,r.merchant,r.guess,(r.missing||[]).length,r.portalRows,r.portalFrom,r.portalTo]));
  saveBook([{name:'Missing MIDs',aoa},{name:'Runs',aoa:aoa2}],'MIDLink_history_'+today()+'.xlsx');
};
$('#clrHist').onclick=()=>{
  if(!confirm(T('confirmClear')||'هيتمسح كل السجل نهائياً. متأكد؟')) return;
  try{ localStorage.removeItem(HK); }catch(e){}
  histBadge(); paintHist();
};
histBadge();


/* ==================== wiring (no inline handlers: the page runs under a strict CSP) ==================== */
$('#navRun').addEventListener('click',()=>setView('run'));
$('#navHist').addEventListener('click',()=>setView('hist'));
$('#langAr').addEventListener('click',()=>applyLang('ar'));
$('#langEn').addEventListener('click',()=>applyLang('en'));
$('#q').addEventListener('input',()=>paintTable());
['#fKey','#fMid'].forEach(x=>$(x).addEventListener('change',()=>paintTable()));
$('#fMiss').addEventListener('click',()=>{ $('#fMiss').classList.toggle('on'); paintTable(); });
$('#hq').addEventListener('input',()=>paintHist());
$('#hDate').addEventListener('change',()=>paintHist());
(function(){ let l=''; try{ l=localStorage.getItem('midlink.lang'); }catch(e){} if(l==='en') applyLang('en'); else renderFiles(); })();
