/* ============================================================
   resend.js — Instant: send one rejected or returned transfer again
   Every transfer that reaches the bank file is kept in this browser for
   60 days, one record per line of that file. One of them can be picked by
   its amount, name, MID or account and sent again, alone: none of the
   others from its batch come with it.
   The original stays in the ledger as transferred. A resend gets its own
   ledger entry, RE-<transfer>-<attempt>, so sending the same resend twice
   is stopped like any other repeat.
   Loads after js/app.js and uses its globals; starts the page.
   ============================================================ */
window.Resend=(function(){
"use strict";

/* kfo.* keys stay in this browser: account numbers are not copied to the team sheet. */
const KEY="kfo.ipn.transfers.v1", KEEP_DAYS=60, LIST_MAX=60;

let store={};                      // batch key -> [transfer]
const read=()=>{ try{ return JSON.parse(localStorage.getItem(KEY))||{}; }catch(e){ return {}; } };
const write=()=>{ try{ localStorage.setItem(KEY,JSON.stringify(store)); }catch(e){} };

/* The same transfer has the same id whether it is found in the saved list or in its file. */
function rootOf(b){
  const src=[b.acct,b.amountP,b.part,b.parts, b.tx.length ? [...b.tx].sort().join(",") : b.mids.join(",")+"@"+b.srcs.join(",")].join("|");
  let h1=5381, h2=52711;
  for(let i=0;i<src.length;i++){ const c=src.charCodeAt(i); h1=((h1*33)^c)>>>0; h2=((h2*31)+c)>>>0; }
  return h1.toString(36)+h2.toString(36);
}
const slim=b=>({root:b.root||rootOf(b), name:b.name, isWallet:b.isWallet, account:b.isWallet?b.wallet:b.account,
  bank:b.isWallet?"":(b.bankName||matchBank(b.bankRaw).name||b.bankRaw||""), swift:b.swiftRaw||"", amountP:b.amountP,
  part:b.part, parts:b.parts, tx:b.tx, byMid:b.byMid, srcs:b.srcs});

/* Called on every rebuild. What a decided batch sent is history and is not rewritten. */
function keep(batch, bank){
  if(batch.status!=="pending" && store[batch.key]) return;
  store[batch.key]=bank.map(slim);
  tidy(); write();
}
function forget(key){ delete store[key]; write(); }
function tidy(){
  const from=Date.now()-KEEP_DAYS*864e5, live=new Map(state.ledger.batches.map(b=>[b.key,b]));
  for(const k in store){ const b=live.get(k); if(!b || Date.parse(b.seen)<from) delete store[k]; }
}

/* ---------------- what has already been sent again ---------------- */
const idFor=(root,n)=>`RE-${root}-${n}`;
/* The last resend of this transfer that was not marked "not transferred". */
function lastResend(rec){
  const tx=new Set(rec.tx);
  let hit=null;
  for(const b of state.ledger.batches){
    if(!b.resend || b.status==="not") continue;
    const same=b.ids.some(id=>id.startsWith(`RE-${rec.root}-`))
      || (store[b.key]||[]).some(r=>r.part===rec.part && r.parts===rec.parts && r.tx.some(id=>tx.has(id)));
    if(same) hit=b;
  }
  return hit;
}
function attempt(root){
  let n=1;
  for(const b of state.ledger.batches) if(b.status==="transferred")
    for(const id of b.ids) if(id.startsWith(`RE-${root}-`)) n=Math.max(n,Number(id.split("-").pop())+1);
  return n;
}
const day=s=>String(s||"").slice(0,10);

/* ---------------- finding it ---------------- */
function found(){
  const by=new Map(), live=new Map(state.ledger.batches.map(b=>[b.key,b]));
  const shown=state.resend.length ? null : state.batch;
  for(const [k,b] of live){
    if(b.status==="not") continue;
    for(const r of store[k]||[]){
      const old=by.get(r.root);
      if(old && old.when>b.seen) continue;
      by.set(r.root,{...r, when:b.seen, batch:k, no:b.no, here:!!shown && k===shown.key});
    }
  }
  // The loaded file, for a transfer that is not in the saved list.
  if(!state.resend.length) for(const b of state.bank){
    const r=slim(b);
    if(!by.has(r.root)) by.set(r.root,{...r, when:new Date().toISOString(), batch:shown?shown.key:"", here:true});
  }
  const taken=new Set(state.resend.map(r=>r.root));
  return [...by.values()].filter(r=>!taken.has(r.root)).sort((a,b)=>a.when<b.when?1:-1);
}
function match(r,q){
  q=q.trim().toLowerCase(); if(!q) return true;
  const text=[r.name,r.account,...r.byMid.flatMap(m=>[m.mid,m.store])].join(" ").toLowerCase();
  if(text.includes(q)) return true;
  // An amount: 50000, 50,000 and 50,000.00 all find the same transfer.
  const n=q.replace(/[,\s]/g,"").replace(/egp$/,"");
  return /^\d+(\.\d*)?$/.test(n) && ((r.amountP/100).toFixed(2).startsWith(n) || r.byMid.some(m=>(m.amountP/100).toFixed(2).startsWith(n)));
}

let only="", rec=null;
function list(){
  const all=found(), q=el("rs-q").value, box=el("rs-list");
  const hits=all.filter(r=>(!only||r.batch===only) && match(r,q)).slice(0,LIST_MAX);
  if(!hits.length){ box.innerHTML=`<div class="empty">${esc(t(all.length?"rsNone":"rsEmpty"))}</div>`; return; }
  box.innerHTML=hits.map((r,i)=>{
    const again=lastResend(r);
    const bits=[r.byMid.map(m=>m.mid).filter(Boolean).join(", "), r.account, r.isWallet?t("mfKindWallet"):r.bank,
      r.parts>1?t("partOf",{i:r.part,n:r.parts}):"", r.here?t("rsHere"):day(r.when)+(r.no?" · B"+r.no:"")];
    return `<button type="button" class="rs-row" data-i="${i}"><b><bdi>${esc(r.name||"—")}</bdi></b><span class="a">${P.fmt(r.amountP)}</span>
      <small>${bits.filter(Boolean).map(x=>`<bdi>${esc(x)}</bdi>`).join(" · ")}${again?` · <span class="again">${esc(t("rsAgain",{when:day(again.seen),why:again.resend}))}</span>`:""}</small></button>`;
  }).join("");
  box.querySelectorAll(".rs-row").forEach(b=>b.addEventListener("click",()=>pick(hits[+b.dataset.i])));
}
function open(batchKey){
  only=typeof batchKey==="string"?batchKey:""; rec=null;
  el("rs-q").value=""; step(false); list();
  if(!el("rs").open) el("rs").showModal();
  el("rs-q").focus();
}
function step(two){ el("rs-find").hidden=two; el("rs-form").hidden=!two; }

function pick(r){
  rec=r; step(true); err("");
  el("rs-sel").innerHTML=`<div class="rs-row"><b><bdi>${esc(r.name||"—")}</bdi></b><span class="a">${P.fmt(r.amountP)}</span><small><bdi>${esc(r.byMid.map(m=>[m.mid,m.store].filter(Boolean).join(" ")).join(", "))}</bdi></small></div>`;
  document.querySelectorAll("[name=rs-why]").forEach(x=>{ x.checked=false; });
  el("rs-name").value=r.name; el("rs-acct").value=r.account;
  el("rs-bankw").hidden=r.isWallet;
  el("rs-bank").innerHTML=`<option value="">${esc(t("pickPlaceholder"))}</option>`+BANK_LIST.map(b=>`<option>${esc(b)}</option>`).join("");
  el("rs-bank").value=matchBank(r.bank).name||"";
  const again=lastResend(r), from=state.ledger.batches.find(b=>b.key===r.batch), warn=[];
  if(again) warn.push(t("rsTwice",{when:day(again.seen),why:again.resend}));
  if(from && from.status!=="transferred" && !covered(from.ids,from.key)) warn.push(t("rsMarks"));
  el("rs-warn").hidden=!warn.length; el("rs-warn").textContent=warn.join(" ");
}
function err(m){ el("rs-err").hidden=!m; el("rs-err").textContent=m; }

/* ---------------- sending it ---------------- */
/* Are all these transactions in batches that already went out? */
function covered(ids,but){
  const paid=new Set(state.ledger.batches.filter(b=>b.status==="transferred"&&b.key!==but).flatMap(b=>b.ids));
  return ids.length>0 && ids.every(id=>paid.has(id));
}
function mark(b){ b.status="transferred"; b.marked=new Date().toISOString(); }

/* A rejected transfer went out with its batch, so that batch is transferred. The file
   it came from leaves the screen; other loaded files stay for after the resend. */
function settleSource(r){
  const want=new Set(r.tx), led=state.ledger;
  const from=led.batches.find(b=>b.key===r.batch);
  const gone=r.manual||!state.files.length ? [] : state.files.filter(f=>f.ok && (r.tx.length
    ? f.rows.some(x=>x.trxIds.some(id=>want.has(id))) : r.here && r.srcs.includes(f.name)));
  const ids=[...new Set(gone.flatMap(f=>f.rows.flatMap(x=>x.trxIds)))], names=new Set(gone.map(f=>f.name));
  const cur=state.resend.length ? null : state.batch;
  if(gone.length && cur && cur.status!=="transferred"){
    const goneIds=new Set(ids), whole=cur.ids.every(id=>goneIds.has(id)), known=covered(ids,cur.key);
    if(whole && !known) mark(cur);
    else{
      led.batches=led.batches.filter(b=>b!==cur);
      if(!known && ids.length){
        const now=new Date().toISOString(), key=batchKeyOf(ids), mine=state.bank.filter(b=>b.srcs.some(s=>names.has(s)));
        led.batches=led.batches.filter(b=>b.key!==key);
        led.batches.push({key, ids, files:[...names], mids:[...new Set(gone.flatMap(f=>f.rows.map(x=>x.mid)))],
          totalP:gone.reduce((s,f)=>s+f.rows.reduce((n,x)=>n+Math.max(0,x.amountP),0),0),
          n:ids.length, status:"transferred", session:SESSION, seen:now, touched:now, marked:now});
        store[key]=mine.map(slim);
      }
    }
  } else if(from && from.status==="pending"){
    mark(from);
    // Typed by hand and still on screen: it went out, so it leaves the screen too.
    if(cur && cur.key===from.key) state.manual=[];
  }
  if(gone.length){ state.files=state.files.filter(f=>!gone.includes(f)); renderFiles(); }
  renderManual();
  tidy(); write(); ledgerSave();
}

function add(e){
  e.preventDefault();
  const why=(document.querySelector("[name=rs-why]:checked")||{}).value;
  if(!why) return err(t("rsNeedWhy"));
  const name=normText(el("rs-name").value), account=normText(el("rs-acct").value), bank=rec.isWallet?"":el("rs-bank").value;
  if(!name) return err(t("mfName"));
  if(!account) return err(t(rec.isWallet?"mfWallet":"rsNoAccount"));
  if(rec.isWallet && !WALLET_RE.test(walletDigits(account))) return err(t("mfWalletBad"));
  if(!rec.isWallet && !bank) return err(t("mfBank"));
  const before=lastResend(rec), sameBank=rec.isWallet || bank===matchBank(rec.bank).name;
  settleSource(rec);
  state.resend.push({...rec, byMid:rec.byMid.map(m=>({...m})), name, account, bank, why, swift:sameBank?rec.swift:"", id:idFor(rec.root,attempt(rec.root)),
    before:before?{when:day(before.seen),why:before.resend,key:before.key}:null});
  el("rs").close(); showTab("bank"); rebuild();
}
/* A resend taken back before its file was downloaded never happened: no entry stays behind. */
function takeBack(){
  const b=state.batch;
  if(b && b.resend && b.status==="pending" && !b.no){ state.ledger.batches=state.ledger.batches.filter(x=>x!==b); forget(b.key); ledgerSave(); }
}
function remove(i){ takeBack(); state.resend.splice(i,1); rebuild(); }

/* The picked transfers, shaped like one more loaded file. */
function file(){
  const rows=state.resend.flatMap(r=>{
    const lines=r.parts===1 ? r.byMid
      : [{mid:r.byMid.map(m=>m.mid).join(" / "), store:r.byMid.map(m=>m.store).filter(Boolean).join(" / "), amountP:r.amountP, src:r}];
    return lines.map(m=>({
      mid:m.mid, store:m.store, amountP:m.amountP, holder:r.name,
      acctRaw:r.isWallet?"":r.account, acct:r.isWallet?"":normKey(r.account),
      bankName:r.bank, abbrev:"", swift:r.isWallet?"":r.swift, payout:r.isWallet?"wallet":"bankAccount",
      isWallet:r.isWallet, wallet:r.isWallet?walletDigits(r.account):"", walletRaw:r.account, walletSwift:r.isWallet?r.swift:"",
      source:label(r), grossP:0, settledP:0, extraP:0, transferP:0, vatP:0, trxP:null, trxN:0, declaredN:null,
      trxIds:[r.id], tx:r.tx, root:r.root, src:m.src||m
    }));
  });
  return {name:state.resend.map(label).join(", "), ok:true, resend:true, rows};
}
const label=r=>`Resend ${r.why} · ${r.name}`;
function checks(r){
  const p={name:r.name, acct:r.account, total:P.fmt(r.amountP), why:r.why, when:day(r.when)};
  const out=[["info","mResend",p]];
  if(r.before && !(state.batch && r.before.key===state.batch.key)) out.push(["warn","mResentBefore",{...p, when:r.before.when, why:r.before.why}]);
  return out;
}

/* The strip above the buttons while a resend is on. */
function bar(){
  const on=state.resend.length>0;
  el("rs-bar").hidden=!on;
  el("rs-stop").disabled=el("rs-more").disabled=false;
  if(!on) return;
  const done=state.batch && state.batch.status==="transferred";
  el("rs-stop").hidden=el("rs-more").hidden=!!done;
  el("rs-items").innerHTML=state.resend.map((r,i)=>`<span class="rs-item"><span><bdi>${esc(r.name)}</bdi> · <bdi dir="ltr">${P.fmt(r.amountP)}</bdi> · <bdi>${esc(r.why)}</bdi></span>${
    done?"":`<button type="button" class="xb" data-i="${i}" aria-label="${esc(t("btnForget"))} ${esc(r.name)}">×</button>`}</span>`).join("");
  el("rs-items").querySelectorAll(".xb").forEach(b=>b.addEventListener("click",()=>remove(+b.dataset.i)));
}
function stop(){ takeBack(); state.resend=[]; rebuild(); }

store=read();
el("rs-open").addEventListener("click",()=>open());
el("rs-more").addEventListener("click",()=>open());
el("rs-stop").addEventListener("click",stop);
el("rs-q").addEventListener("input",()=>{ only=""; list(); });
el("rs-back").addEventListener("click",()=>{ step(false); list(); });
el("rs-form").addEventListener("submit",add);
wireDialog(el("rs"),el("rs-x"));

return {keep, forget, file, checks, bar, open};
})();
start();
