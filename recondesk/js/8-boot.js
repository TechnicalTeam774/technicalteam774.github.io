
/* ================================ boot ================================ */
document.getElementById('langBtn').onclick=()=>{
  LANG = LANG==='ar'?'en':'ar';
  try{localStorage.setItem('rd.lang',LANG)}catch(e){}
  render();
};
document.getElementById('themeBtn').onclick=()=>{
  const cur=document.documentElement.dataset.ui==='light'?'light':'dark';
  const next=cur==='dark'?'light':'dark';
  document.documentElement.dataset.ui=next;
  try{localStorage.setItem('rd.ui',next)}catch(e){}
  render();
};
let rt; addEventListener('resize',()=>{ clearTimeout(rt); rt=setTimeout(()=>{ if(S.view==='dashboard') render(); },220); });
addEventListener('keydown',e=>{ if(e.key==='Escape') closeModal(); });

render();
initStore();
