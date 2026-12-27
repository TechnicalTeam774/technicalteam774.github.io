/* ============================================================
   deduct.js — Instant: take an amount a MID owes off its transfer
   A deduction belongs to the MID, not to one of the two files. The bank
   file, the breakdown and the totals are all built from the amounts after
   it, so whichever table it is entered from, the two always agree.
   The checks still read each uploaded file as it came.
   Loads after js/app.js and uses its globals.
   ============================================================ */
window.Deduct=(function(){
"use strict";

/* MID -> {p, why}. A resend has its own, so the files waiting behind it keep theirs. */
const now=()=>state.resend.length ? state.dedResend : state.ded;
const totalOf=(rows,mid)=>rows.reduce((s,r)=>r.mid===mid?s+Math.max(0,r.amountP):s,0);
const loaded=()=>Amounts.apply(allSources().flatMap(f=>f.rows));
/* The uploaded size decides who carries a deduction, so typing an amount never moves it. */
const size=r=>r.loadP===undefined ? r.amountP : r.loadP;

/* A deduction ends with the MID it was made for: it never waits for a later file. */
function tidy(rows){
  const d=now(), here=new Set(rows.map(r=>r.mid));
  for(const m in d) if(!here.has(m)) delete d[m];
  if(!state.resend.length) state.dedResend={};
}

/* The same rows with the deductions off. When a MID has several requests the largest
   one carries it first. src is the row as loaded; dedP is its share. */
function apply(rows){
  const d=now(), out=rows.map(r=>({...r, src:r.src||r, dedP:0, dedWhy:""}));
  for(const m in d){
    let left=d[m].p;
    for(const r of out.filter(x=>x.mid===m && x.amountP>0).sort((a,b)=>size(b)-size(a))){
      const cut=Math.min(left,r.amountP);
      if(!cut) break;
      r.amountP-=cut; r.dedP=cut; r.dedWhy=d[m].why; left-=cut;
    }
  }
  return out;
}
function checks(rows){
  const d=now();
  return Object.keys(d).map(m=>{
    const full=totalOf(rows,m), p={mid:m, store:(rows.find(r=>r.mid===m)||{}).store||"—", ded:P.fmt(d[m].p), full:P.fmt(full), net:P.fmt(full-d[m].p), why:d[m].why};
    return d[m].p>full ? ["block","mDedTooBig",p] : ["info","mDed",p];
  });
}

/* ---------------- the button in both tables ---------------- */
function button(mids){
  const list=mids.filter(Boolean), d=now(), cut=list.reduce((s,m)=>s+(d[m]?d[m].p:0),0);
  if(!list.length || (state.batch && state.done.has(state.batch.key))) return "";
  return `<button type="button" class="act ded${cut?" on":""}" data-m="${esc(JSON.stringify(list))}">${esc(t("dedBtn"))}${cut?` <bdi dir="ltr">−${P.fmt(cut)}</bdi>`:""}</button>`;
}
function wire(box){ box.querySelectorAll(".act.ded").forEach(b=>b.addEventListener("click",()=>open(JSON.parse(b.dataset.m)))); }

/* ---------------- the dialog ---------------- */
function open(mids){
  const rows=loaded(), names=new Map();
  for(const r of rows) if(r.mid && r.amountP>0 && (!mids||mids.includes(r.mid)) && !names.has(r.mid)) names.set(r.mid,r.store);
  const one=names.size===1;
  el("ded-mid").innerHTML=(one?"":`<option value="">${esc(t("dedPick"))}</option>`)
    +[...names].map(([m,s])=>`<option value="${esc(m)}">${esc([m,s,P.fmt(totalOf(rows,m))].filter(Boolean).join(" · "))}</option>`).join("");
  chosen();
  el("ded").showModal();
  el(one?"ded-amt":"ded-mid").focus();
}
function chosen(){
  const had=now()[el("ded-mid").value];
  el("ded-amt").value=had?P.fmt(had.p):""; el("ded-why").value=had?had.why:"";
  el("ded-drop").hidden=!had;
  err(""); sum();
}
function sum(){
  const m=el("ded-mid").value, full=m?totalOf(loaded(),m):0, cut=P.from(el("ded-amt").value);
  el("ded-full").textContent=m?P.fmt(full):"—";
  el("ded-net").textContent=m && cut>=0 && cut<=full ? P.fmt(full-cut) : "—";
}
function err(m){ el("ded-err").hidden=!m; el("ded-err").textContent=m; }
function save(e){
  e.preventDefault();
  const m=el("ded-mid").value, p=P.from(el("ded-amt").value);
  if(!m) return err(t("dedNoMid"));
  if(!(p>0)) return err(t("dedNoAmt"));
  const max=totalOf(loaded(),m);
  if(p>max) return err(t("dedTooBig",{max:P.fmt(max)}));
  now()[m]={p, why:normText(el("ded-why").value)};
  el("ded").close(); rebuild();
}
function drop(){ delete now()[el("ded-mid").value]; el("ded").close(); rebuild(); }

el("ded-open").addEventListener("click",()=>open());
el("ded-mid").addEventListener("change",chosen);
el("ded-amt").addEventListener("input",()=>{ err(""); sum(); });
el("ded-form").addEventListener("submit",save);
el("ded-drop").addEventListener("click",drop);
wireDialog(el("ded"),el("ded-x"));

return {apply, checks, tidy, button, wire, open};
})();
