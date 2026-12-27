/* ============================================================
   amounts.js — Instant: type the amount straight into the table
   The Amount cell of the bank file and of the breakdown can be written in.
   A change belongs to the loaded request, so the other table and the totals
   follow it. The daily log and the tracker do not: they keep the amount the
   request was uploaded with.
   Loads after js/app.js and before js/deduct.js; uses app.js's globals.
   ============================================================ */
window.Amounts=(function(){
"use strict";

/* Loaded request -> its amount before any deduction. A file added again is new rows,
   so a change never follows the MID to a later batch. */
const typed=new WeakMap();
/* First request of a split transfer -> its parts, once one of them was typed. */
const pins=new WeakMap();
let bad="", focus=null;

const srcOf=r=>r.src||r;
/* loadP is the amount as uploaded. */
const apply=rows=>rows.map(r=>({...r, src:srcOf(r), loadP:r.amountP, amountP:typed.has(srcOf(r))?typed.get(srcOf(r)):r.amountP}));

/* The parts of one bank record: the typed ones while they still add up and fit. */
function parts(g, capP, mode){
  const pin=pins.get(g.rows[0].src);
  return pin && pin.mode===mode && pin.parts.reduce((s,p)=>s+p,0)===g.totalP && pin.parts.every(p=>capP<=0||p<=capP)
    ? pin.parts : splitAmount(g.totalP,capP,mode);
}

/* Move the net of these requests by d. The largest one takes it; a cut bigger than it
   goes on to the next. */
function shift(rows, d){
  const big=[...rows].sort((a,b)=>b.amountP-a.amountP);
  for(const r of rows) pins.delete(r.src);
  for(const r of big){
    const step=d>0 ? d : -Math.min(-d,r.amountP), next=r.amountP+step+r.dedP;
    if(next===r.loadP) typed.delete(r.src); else typed.set(r.src,next);
    d-=step;
    if(!d) break;
  }
}
/* "4,259.59" -> piastres; null when it is not plainly an amount above zero. */
function read(v){
  const s=String(v).replace(/[٠-٩]/g,c=>"٠١٢٣٤٥٦٧٨٩".indexOf(c)).replace(/٫/g,".").replace(/٬/g,",").replace(/EGP|\s/gi,"");
  if(!/^(\d+|\d{1,3}(,\d{3})+)(\.\d{1,2})?$/.test(s)) return null;
  const p=P.from(s);
  return p>0 && Number.isSafeInteger(p) ? p : null;
}

const closed=()=>!!state.batch && (state.batch.status==="transferred" || state.done.has(state.batch.key));
const changed=rows=>rows.some(r=>typed.has(r.src));

/* ---------------- the cell in both tables ---------------- */
function cell(r, i){
  if(closed()) return P.fmt(r.amountP);
  const undo=changed(r.rows) || r.pinned ? `<button type="button" class="undo" data-i="${i}" title="${esc(t("amtUndo"))}" aria-label="${esc(t("amtUndo"))}">↺</button>` : "";
  return `${undo}<input class="amt" type="text" inputmode="decimal" autocomplete="off" dir="ltr" size="${Math.max(9,P.fmt(r.amountP).length)}" data-i="${i}" value="${P.fmt(r.amountP)}" aria-label="${esc(t("amtEdit"))}">`;
}
const note=()=>bad ? `<div class="merr" role="alert">${esc(bad)}</div>` : "";

function wire(box, list, which){
  const cells=[...box.querySelectorAll(".amt")];
  cells.forEach((n,at)=>{
    let left=false;
    n.addEventListener("focus",()=>n.select());
    n.addEventListener("keydown",e=>{
      if(e.key==="Enter"){ e.preventDefault(); n.blur(); }
      else if(e.key==="Escape"){ n.value=n.defaultValue; n.blur(); }
      else if(e.key==="Tab" && n.value!==n.defaultValue){      // after typing, on to the next amount
        const next=cells[at+(e.shiftKey?-1:1)];
        if(next){ e.preventDefault(); next.focus(); }
      }
    });
    n.addEventListener("blur",e=>{
      if(left || n.value===n.defaultValue) return;
      left=true;                                 // the redraw below removes this cell
      const to=cells.indexOf(e.relatedTarget);
      focus=to>=0 && to!==at ? {which,to} : null;
      save(list[+n.dataset.i],n.value);
    });
  });
  box.querySelectorAll(".undo").forEach(b=>b.addEventListener("click",()=>{ bad=""; undo(list[+b.dataset.i]); rebuild(); }));
  if(focus && focus.which===which){ const n=cells[focus.to]; focus=null; if(n) n.focus(); }
}
function save(r, v){
  const p=read(v);
  bad=p===null ? t("amtBad",{v:String(v).trim()||"—"}) : "";
  if(p!==null && p!==r.amountP){
    const keep=r.parts>1 ? state.bank.filter(b=>b.rows===r.rows).map(b=>b===r?p:b.amountP) : null;
    shift(r.rows, p-r.amountP);
    if(keep) pins.set(r.rows[0].src,{parts:keep, mode:el("splitmode").value});
    if(window.KFO && KFO.log) KFO.log("Amount", `${(r.mids||[r.mid]).join(", ")} ${P.fmt(r.amountP)} → ${P.fmt(p)}`);
  }
  rebuild();
}
/* Back to the uploaded amount, for every request behind this line, one cut to zero included. */
function undo(r){
  const mids=new Set(r.mids||[r.mid]), byAccount=!!r.acct && el("grouping").value==="account";
  for(const x of apply(allSources().flatMap(f=>f.rows)))
    if(byAccount ? (x.isWallet?"W|"+x.wallet:x.acct)===r.acct : mids.has(x.mid)){ typed.delete(x.src); pins.delete(x.src); }
}

/* One line per MID whose amount was typed. */
function checks(rows){
  const by=new Map();
  for(const r of rows){
    if(!typed.has(r.src)) continue;
    const m=by.get(r.mid)||{store:r.store,was:0,now:0}; m.was+=r.loadP; m.now+=r.amountP; by.set(r.mid,m);
  }
  return [...by].map(([mid,m])=>[m.now>m.was?"warn":"info", m.now>m.was?"mAmtUp":"mAmt",
    {mid:mid||"—", store:m.store||"—", was:P.fmt(m.was), now:P.fmt(m.now), diff:P.fmt(Math.abs(m.now-m.was))}]);
}

return {apply, parts, cell, note, wire, checks};
})();
