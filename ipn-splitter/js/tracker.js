/* ============================================================
   tracker.js — Instant: copy the request lines into the tracker sheet
   When settlement files are uploaded, the same rows the daily log shows
   (MID … Transferred amount) are appended to the team's Google tracker,
   with Date, Agent, Comment (Weekend on Friday/Saturday) and the email of
   who pressed. Every row of every uploaded file is added, also when the same
   row is there from before: what goes in the tracker is the person's call.
   A row is sent once per upload. A deduction made after that corrects the
   row this page added: Transferred amount and Comment, nothing else.
   Loads after js/app.js and uses its globals: state, el, esc, P, logRows,
   LANG, rebuild.
   ============================================================ */
(function(){
"use strict";

const CFG_KEY  = "ipn.tracker.v1";              // {sheetId, tab, auto}
const AGENT_KEY= "ipn.tracker.agent";
const TOK_KEY  = "ipn.gtok";                    // sessionStorage only
const PORTAL_TOK = "kfo.portal.tok";
const SCOPE = "https://www.googleapis.com/auth/spreadsheets";
const CLIENT = "70393119624-fcrkknbsubmp2td2o4memo81hp0hiu6r.apps.googleusercontent.com";
const API = "https://sheets.googleapis.com/v4/spreadsheets/";
const DEFAULT_TAB = "Instant SettlementTracker";
const BY_HEADER = "Uploaded by";

const L = (ar, en) => (typeof LANG!=="undefined" && LANG==="ar") ? ar : en;
const lsGet=(k,d)=>{ try{ const v=JSON.parse(localStorage.getItem(k)); return v==null?d:v; }catch(e){ return d; } };
const lsSet=(k,v)=>{ try{ localStorage.setItem(k,JSON.stringify(v)); }catch(e){} };

let cfg = Object.assign({sheetId:"", tab:DEFAULT_TAB, auto:true}, lsGet(CFG_KEY,{}));
const saveCfg=()=>lsSet(CFG_KEY,cfg);

/* ---------------- the tracker link, kept once for the team ----------------
   The link is team data, so it lives in the database (shared table, RLS:
   people with this tool read it, Owner/Admin change it), never in this public
   code. This browser keeps a copy so the tool also works when offline. */
const DB_KEY = "tracker-sheet";
const dbOn = () => { try{ return !!(window.KDB && KDB.session()); }catch(e){ return false; } };
const canShare = () => { const s=session(); return !!s && (s.role==="Owner" || s.role==="Admin"); };
let teamLink=null;                 // {sheetId, tab} from the database, once read
async function loadTeamLink(){
  if(!dbOn()) return;
  try{
    const r=await KDB.select("shared",{select:"value",tool:"eq.ipn-splitter",key:"eq."+DB_KEY});
    const v=r && r[0] && r[0].value;
    if(v && v.sheetId){
      teamLink=v;
      if(cfg.sheetId!==v.sheetId || cfg.tab!==(v.tab||DEFAULT_TAB)){ cfg.sheetId=v.sheetId; cfg.tab=v.tab||DEFAULT_TAB; saveCfg(); }
      if(lastMsg && lastMsg.kind!=="ok") lastMsg=null;
      const box=el("tr-cfg"); if(box && !box.hidden && !el("tr-url").value.trim()) box.hidden=true;
      render();
    } else if(cfg.sheetId && canShare()) await shareLink();     // first time: lift this browser's link into the database
  }catch(e){}
}
/* The link may arrive after this page opened: another tab saved it, or the
   database session came back. Look again before ever asking to paste it. */
function fromStore(){
  const v=lsGet(CFG_KEY,{});
  if(v && v.sheetId && v.sheetId!==cfg.sheetId){ cfg.sheetId=v.sheetId; cfg.tab=v.tab||DEFAULT_TAB; return true; }
  return false;
}
async function findLink(){
  if(fromStore()){ if(lastMsg && lastMsg.kind!=="ok") lastMsg=null; render(); }
  if(!cfg.sheetId) await loadTeamLink();
}
window.addEventListener("storage",e=>{
  if(e.key===CFG_KEY){ if(fromStore()){ lastMsg=null; render(); } }
  else if(e.key==="kfo.auth" && e.newValue && !cfg.sheetId) loadTeamLink();
});
document.addEventListener("visibilitychange",()=>{ if(!document.hidden && !cfg.sheetId) findLink(); });

async function shareLink(){
  if(!dbOn() || !canShare() || !cfg.sheetId) return false;
  try{ await KDB.upsert("shared",[{tool:"ipn-splitter",key:DB_KEY,value:{sheetId:cfg.sheetId,tab:cfg.tab}}],"tool,key"); teamLink={sheetId:cfg.sheetId,tab:cfg.tab}; return true; }
  catch(e){ return false; }
}
let busy=false, lastMsg=null;     // lastMsg: {kind:'ok'|'bad'|'info', text}

/* ---------------- who and when ---------------- */
function session(){ try{ return (window.KFO && KFO.session && KFO.session()) || null; }catch(e){ return null; } }
function myEmail(){ const s=session(); return s ? s.email : ""; }
function defaultAgent(){
  const saved=localStorage.getItem(AGENT_KEY);
  if(saved) return saved;
  const s=session();
  if(s && s.name) return s.name.split(/\s+/)[0].toLowerCase();
  if(s && s.email) return s.email.split("@")[0];
  return "";
}
/* The transfer date chosen in step 02, as a local calendar day. */
function tDate(){
  const v=el("tdate").value;
  return v ? new Date(v+"T00:00:00") : new Date();
}
const isWeekend = d => d.getDay()===5 || d.getDay()===6;     // Friday, Saturday
function sheetDate(d){ return `${String(d.getMonth()+1).padStart(2,"0")}/${String(d.getDate()).padStart(2,"0")}/${d.getFullYear()}`; }
function comment(){
  const typed=el("tr-comment").value.trim();
  if(typed) return typed;
  return isWeekend(tDate()) ? "Weekend" : "";
}

/* ---------------- keys for "already there" ---------------- */
const money = n => Math.round(Number(n)*100);
function numOf(v){
  if(typeof v==="number") return v;
  const s=String(v==null?"":v).replace(/[,\s]/g,"").replace(/EGP/i,"");
  const n=Number(s); return isFinite(n)?n:NaN;
}
/* A request is the MID, its transaction count, its amount and what was transferred. */
const keyOf = (mid, count, grossP, amountP) => [String(mid).trim().toUpperCase(), count==null||count===""?"":Number(count), grossP, amountP].join("|");
const plainN = p => Math.round(p)/100;

function sheetRow(r, date, agent, note, by){
  return [r.mid, r.store, r.declaredN==null?"":r.declaredN,
          plainN(r.grossP), plainN(r.settledP), plainN(r.extraP), plainN(r.transferP), plainN(r.vatP), plainN(r.amountP),
          sheetDate(date), agent, note, by];
}

/* ---------------- Google token ---------------- */
function readTok(store,key){
  try{ const t=JSON.parse(store.getItem(key)||"null");
       if(t && t.token && t.exp>Date.now()+60000 && String(t.scope||SCOPE).split(" ").indexOf(SCOPE)>=0) return t.token; }catch(e){}
  return null;
}
/* The portal's own sign-in is reused when the tool is open inside it (same tab). */
function token(){ return readTok(sessionStorage,PORTAL_TOK) || readTok(sessionStorage,TOK_KEY); }

let gisLoading=null;
function loadGis(){
  if(window.google && google.accounts && google.accounts.oauth2) return Promise.resolve();
  if(gisLoading) return gisLoading;
  gisLoading=new Promise((res,rej)=>{
    const s=document.createElement("script");
    s.src="https://accounts.google.com/gsi/client"; s.async=true;
    s.onload=()=>res(); s.onerror=()=>{ gisLoading=null; rej(new Error(L("Google sign-in ما اتحملش. اتأكد من النت.","Google sign-in did not load. Check the connection."))); };
    document.head.appendChild(s);
  });
  return gisLoading;
}
/* Must start from a click: it opens Google's window. */
async function connect(){
  await loadGis();
  return new Promise((res,rej)=>{
    const tc=google.accounts.oauth2.initTokenClient({
      client_id:CLIENT, scope:SCOPE,
      callback:r=>{
        if(r.error){ rej(new Error(r.error_description||r.error)); return; }
        const t={token:r.access_token, exp:Date.now()+(Number(r.expires_in)||3600)*1000, scope:r.scope||SCOPE};
        try{ sessionStorage.setItem(TOK_KEY,JSON.stringify(t)); }catch(e){}
        res(t.token);
      },
      error_callback:e=>rej(new Error(e && e.type==="popup_failed_to_open"
        ? L("المتصفح منع نافذة الدخول. اسمح بالـ pop-ups للموقع.","The browser blocked the sign-in window. Allow pop-ups for this site.")
        : L("الدخول على Google ما كملش.","Google sign-in was not completed.")))
    });
    tc.requestAccessToken({prompt:"", login_hint:myEmail()||undefined});
  });
}

/* ---------------- Sheets calls ---------------- */
async function api(tok, method, path, body){
  const r=await fetch(API+path,{method, headers:Object.assign({Authorization:"Bearer "+tok}, body?{"Content-Type":"application/json"}:{}), body:body?JSON.stringify(body):undefined});
  if(r.ok) return r.json();
  let msg=""; try{ msg=(await r.json()).error.message; }catch(e){}
  const err=new Error(
    r.status===401 ? L("الدخول على Google انتهى. دوس ابعت للتراكر تاني.","Google sign-in expired. Press Send to tracker again.")
  : r.status===403 ? L("حسابك مش Editor على شيت التراكر.","Your account cannot edit the tracker sheet.")
  : r.status===404 ? L("شيت التراكر مش موجود. راجع اللينك.","Tracker sheet not found. Check the link.")
  : r.status===400 && /Unable to parse range/i.test(msg) ? L(`مفيش تاب اسمه "${cfg.tab}" في الشيت.`,`No tab called "${cfg.tab}" in the sheet.`)
  : `Google Sheets (${r.status}): ${msg}`);
  err.status=r.status; throw err;
}
const rng = a1 => encodeURIComponent(`'${cfg.tab.replace(/'/g,"''")}'!${a1}`);

/* ---------------- the send ---------------- */
/* What this page has put in the tracker: loaded row -> {row, net, ded}. A file added
   again is a new upload, so its rows go again. */
const sent=new WeakMap();
const pending = () => logRows().filter(r=>!sent.has(r.src));
const dedText = r => r.dedP ? ("Deduct "+P.fmt(r.dedP)+(r.dedWhy?" "+r.dedWhy:"")) : "";
const noteOf = (note,r) => [note,dedText(r)].filter(Boolean).join(" - ");
/* Rows whose deduction changed after they were sent. */
const changed = () => logRows().filter(r=>{ const s=sent.get(r.src); return s && (s.net!==r.amountP || s.ded!==dedText(r)); });
function hasBlockers(){ return state.checks.some(c=>c[0]==="block"||c[0]==="pick"); }

async function send(opts){
  opts=opts||{};
  if(busy) return;
  if(!cfg.sheetId) await findLink();
  if(!cfg.sheetId){
    if(!dbOn()) say("bad",L("مش داخل على الداتابيز، فمش لاقي لينك التراكر المحفوظ. افتح البوابة وادخل، وارجع هنا.","Not signed in to the database, so the saved tracker link can't be read. Open the portal, sign in, then come back."));
    else { say("bad",L("مفيش لينك تراكر محفوظ للفريق. حطه مرة واحدة.","No tracker link is saved for the team. Paste it once.")); openCfg(); }
    return;
  }
  const rows=pending(), fix=opts.auto?[]:changed();
  if(!rows.length && !fix.length){ say("info",L("كل السطور اتبعتت للتراكر قبل كده.","Every row is already in the tracker.")); return; }
  const email=myEmail();
  if(!email){ say("bad",L("ادخل من البوابة الأول عشان نعرف مين اللي داس.","Sign in through the portal first, so the tracker knows who pressed.")); return; }
  const agent=el("agent").value.trim();
  if(!agent){ say("bad",L("اكتب اسم الـ Agent.","Type the Agent name.")); el("agent").focus(); return; }

  let tok=token();
  if(!tok){
    if(opts.auto){ say("info",L("دوس «ابعت للتراكر» عشان توصل Google مرة واحدة.","Press Send to tracker once to connect Google.")); return; }
    try{ tok=await connect(); }catch(e){ say("bad",e.message); return; }
  }

  busy=true; render(); say("info",L("بيبعت…","Sending…"));
  try{
    const meta=await api(tok,"GET",`${cfg.sheetId}?fields=sheets.properties(sheetId,title)`);
    const sh=(meta.sheets||[]).map(s=>s.properties).find(p=>p.title===cfg.tab);
    if(!sh) throw new Error(L(`مفيش تاب اسمه "${cfg.tab}" في الشيت.`,`No tab called "${cfg.tab}" in the sheet.`));
    const said=[];
    if(rows.length) said.push(await append(tok,sh,rows,agent,email));
    if(fix.length) said.push(await correct(tok,fix,email));
    say("ok",said.join(" · "));
  }catch(e){
    if(e.status===401){ try{ sessionStorage.removeItem(TOK_KEY); }catch(_){} }
    say("bad",e.message);
  }finally{ busy=false; render(); }
}

async function append(tok,sh,rows,agent,email){
  const date=tDate(), note=comment();
  // the "Uploaded by" header, once
  const head=(await api(tok,"GET",`${cfg.sheetId}/values/${rng("A1:M1")}?valueRenderOption=UNFORMATTED_VALUE`)).values||[];
  if(!(head[0]||[])[12]) await api(tok,"PUT",`${cfg.sheetId}/values/${rng("M1")}?valueInputOption=RAW`,{values:[[BY_HEADER]]});
  const res=await api(tok,"POST",`${cfg.sheetId}/values/${rng("A:M")}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
    {values:rows.map(r=>sheetRow(r,date,agent,noteOf(note,r),email))});
  // They are in: remember it before anything else can fail, or a second press would add them again.
  const m=/!([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?/.exec((res.updates&&res.updates.updatedRange)||"");
  rows.forEach((r,i)=>sent.set(r.src,{row:m?Number(m[2])+i:0, net:r.amountP, ded:dedText(r)}));
  if(m){                                       // same number formats as the rows above
    const r0=Number(m[2])-1, r1=Number(m[4]||m[2]);
    const fmt=(c0,c1,type,pattern)=>({repeatCell:{range:{sheetId:sh.sheetId,startRowIndex:r0,endRowIndex:r1,startColumnIndex:c0,endColumnIndex:c1},
      cell:{userEnteredFormat:{numberFormat:{type,pattern}}},fields:"userEnteredFormat.numberFormat"}});
    await api(tok,"POST",`${cfg.sheetId}:batchUpdate`,{requests:[fmt(3,9,"NUMBER","#,##0.00"),fmt(9,10,"DATE","mm/dd/yyyy")]});
  }
  const sum=rows.reduce((s,r)=>s+r.amountP,0), tail=`${P.fmt(sum)} · ${sheetDate(date)}`;
  if(window.KFO && KFO.log) KFO.log("Tracker", `${rows.length} rows · ${tail}`);
  return L(`اتضاف ${rows.length} سطر للتراكر · ${tail}${note?" · "+note:""}`,
           `Added ${rows.length} ${rows.length===1?"row":"rows"} to the tracker · ${tail}${note?" · "+note:""}`);
}

/* Correct rows this page added. The row is read again first and must still be ours; if
   people moved it, it is looked for, and with any doubt nothing is written. */
async function correct(tok,rows,email){
  const vals=(await api(tok,"GET",`${cfg.sheetId}/values/${rng("A1:M")}?valueRenderOption=UNFORMATTED_VALUE`)).values||[];
  const data=[], done=[];
  for(const r of rows){
    const s=sent.get(r.src), want=keyOf(r.mid,r.declaredN,r.grossP,s.net);
    const ours=v=>!!v && keyOf(v[0], v[2]===""||v[2]==null?"":numOf(v[2]), money(numOf(v[3])), money(numOf(v[8])))===want && v[12]===email
      && (!s.ded || String(v[11]||"").includes(s.ded));
    let at=s.row;
    if(!ours(vals[at-1])){
      const hits=vals.map((v,i)=>ours(v)?i+1:0).filter(Boolean);
      if(hits.length!==1) throw new Error(L(`سطر ${r.mid} في التراكر اتغيّر أو اتنقل. عدّله بإيدك: ${P.fmt(r.amountP)}.`,`The tracker row of ${r.mid} was changed or moved. Correct it by hand: ${P.fmt(r.amountP)}.`));
      at=hits[0];
    }
    let note=String(vals[at-1][11]||"");
    if(s.ded) note=note.replace(s.ded,"").replace(/\s*-\s*$/,"").trim();
    data.push({range:`'${cfg.tab.replace(/'/g,"''")}'!I${at}`,values:[[plainN(r.amountP)]]},
              {range:`'${cfg.tab.replace(/'/g,"''")}'!L${at}`,values:[[noteOf(note,r)]]});
    done.push([r,at]);
  }
  await api(tok,"POST",`${cfg.sheetId}/values:batchUpdate`,{valueInputOption:"USER_ENTERED",data});
  for(const [r,at] of done) sent.set(r.src,{row:at, net:r.amountP, ded:dedText(r)});
  if(window.KFO && KFO.log) KFO.log("Tracker", done.map(([r])=>`${r.mid} → ${P.fmt(r.amountP)} ${dedText(r)}`).join(" | "));
  return L(`اتعدّل في التراكر: ${done.map(([r])=>r.mid+" "+P.fmt(r.amountP)).join("، ")}`,`Corrected in the tracker: ${done.map(([r])=>r.mid+" "+P.fmt(r.amountP)).join(", ")}`);
}

/* Called by app.js after files are read. */
function onUpload(){
  if(!cfg.auto || !cfg.sheetId) { render(); return; }
  if(!pending().length) { render(); return; }
  if(hasBlockers()){ say("info",L("فيه ملحوظة حمرا، فمفيش حاجة اتبعتت لوحدها. دوس «ابعت للتراكر» لو عايز كل السطور تتضاف برضو.","Something here needs a look, so nothing was sent by itself. Press Send to tracker to add every row anyway.")); return; }
  send({auto:true});
}

/* ---------------- UI ---------------- */
function say(kind,text){ lastMsg={kind,text}; render(); }
function render(){
  const box=el("tr-status"); if(!box) return;
  const n=logRows().length, left=n?pending().length:0, fix=n?changed().length:0;
  const btn=el("tr-send");
  btn.disabled = busy || !(left||fix);
  btn.textContent = busy ? L("بيبعت…","Sending…") : left ? L(`ابعت للتراكر (${left})`,`Send to tracker (${left})`) : fix ? L(`عدّل في التراكر (${fix})`,`Update tracker (${fix})`) : L("ابعت للتراكر","Send to tracker");
  el("tr-sheet").textContent = cfg.sheetId ? `${cfg.tab}` : L("مفيش شيت متحدد","No sheet set");
  el("tr-comment").placeholder = isWeekend(tDate()) ? "Weekend" : L("للأعياد","for holidays");
  const line = state.resend.length ? {kind:"info", text:L("إعادة التحويل مش بتضيف سطر في التراكر، لأن الطلب متسجل قبل كده.","A resend adds no tracker row: the request is already there.")}
    : fix && !busy && !(lastMsg && lastMsg.kind==="bad") ? {kind:"info", text:L("السطر اتبعت للتراكر قبل الخصم. دوس «عدّل في التراكر» عشان المبلغ والـ Comment يتظبطوا.","The row went to the tracker before the deduction. Press Update tracker to correct its amount and comment.")}
    : lastMsg ? lastMsg : (n && !left ? {kind:"ok", text:L("سطور الرفعة دي كلها في التراكر.","All rows of this upload are in the tracker.")} : null);
  box.className="card tr-status"+(line?" "+line.kind:"");
  box.textContent=line?line.text:"";
}
function openCfg(){
  el("tr-url").value = cfg.sheetId ? "https://docs.google.com/spreadsheets/d/"+cfg.sheetId : "";
  el("tr-tab").value = cfg.tab;
  el("tr-auto").checked = !!cfg.auto;
  el("tr-cfg").hidden=false; el("tr-url").focus();
}
function saveCfgUI(){
  const v=el("tr-url").value.trim();
  const m=/\/d\/([A-Za-z0-9_-]{20,})/.exec(v);
  const id=m?m[1]:(/^[A-Za-z0-9_-]{20,}$/.test(v)?v:"");
  if(v && !id){ say("bad",L("اللينك ده مش لينك Google Sheet.","That is not a Google Sheets link.")); return; }
  cfg.sheetId=id; cfg.tab=el("tr-tab").value.trim()||DEFAULT_TAB; cfg.auto=el("tr-auto").checked;
  saveCfg(); el("tr-cfg").hidden=true; lastMsg=null; render();
  if(!id) return;
  if(teamLink && teamLink.sheetId===cfg.sheetId && (teamLink.tab||DEFAULT_TAB)===cfg.tab) return;
  shareLink().then(ok=>{
    lastMsg = ok ? {kind:"ok", text:L("اللينك اتحفظ في الداتابيز للفريق كله. مش هتحتاج تحطه تاني.","Link saved in the database for the whole team. No need to paste it again.")}
                 : {kind:"info", text:L("اللينك اتحفظ على المتصفح ده بس. صاحب البوابة أو الأدمن يقدر يحفظه للفريق.","Link saved on this browser only. The portal owner or an admin can save it for the team.")};
    render();
  });
}

function init(){
  if(!el("tr-send")) return;
  const a=defaultAgent(); if(a) el("agent").value=a;
  el("agent").addEventListener("change",()=>{ const v=el("agent").value.trim(); if(v) localStorage.setItem(AGENT_KEY,v); });
  el("tr-send").addEventListener("click",()=>send());
  el("tr-edit").addEventListener("click",()=>{ el("tr-cfg").hidden ? openCfg() : (el("tr-cfg").hidden=true); });
  el("tr-save").addEventListener("click",saveCfgUI);
  el("tdate").addEventListener("change",render);
  if(!cfg.sheetId) lastMsg={kind:"info", text:L("حط لينك شيت التراكر مرة واحدة من «تغيير».","Paste the tracker sheet link once, under Change.")};
  render();
  loadTeamLink();
}

window.Tracker={onUpload, render, send, left:()=>pending().length+changed().length, clear(){ lastMsg=null; }};
init();
})();
