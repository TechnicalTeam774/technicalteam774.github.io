
/* ==================================================================
   Spreadsheet I/O — self-contained, no external libraries.
   Reads Banque Misr statements in .xls (BIFF8 inside an OLE2
   compound file) and .xlsx / .csv. Writes multi-sheet .xlsx.
   ================================================================== */

/* ------------------------------ CFB (OLE2) ------------------------------ */
function cfbRead(buf){
  const dv=new DataView(buf), u8=new Uint8Array(buf);
  const sig=[0xD0,0xCF,0x11,0xE0,0xA1,0xB1,0x1A,0xE1];
  for(let i=0;i<8;i++) if(u8[i]!==sig[i]) throw new Error('not_ole2');
  const ssz=1<<dv.getUint16(30,true), mssz=1<<dv.getUint16(32,true);
  const nFat=dv.getUint32(44,true), dirStart=dv.getUint32(48,true);
  const miniCut=dv.getUint32(56,true), miniStart=dv.getUint32(60,true);
  const difStart=dv.getUint32(68,true), nDif=dv.getUint32(72,true);
  const sectOff=s=> (s+1)*ssz;

  // DIFAT -> list of FAT sectors
  const fatSecs=[];
  for(let i=0;i<109;i++){ const v=dv.getUint32(76+4*i,true); if(v<0xFFFFFFFA) fatSecs.push(v); }
  let ds=difStart, guard=0;
  while(ds<0xFFFFFFFA && guard++<nDif+64){
    const base=sectOff(ds), n=(ssz/4)-1;
    for(let i=0;i<n;i++){ const v=dv.getUint32(base+4*i,true); if(v<0xFFFFFFFA) fatSecs.push(v); }
    ds=dv.getUint32(base+4*n,true);
  }
  const fat=[];
  fatSecs.forEach(fs=>{ const b=sectOff(fs); for(let i=0;i<ssz/4;i++) fat.push(dv.getUint32(b+4*i,true)); });

  const chain=(start,tbl)=>{ const out=[]; let c=start, g=0;
    while(c<0xFFFFFFFA && g++<1e6){ out.push(c); c=tbl[c]; if(c===undefined) break; } return out; };
  const readSectors=(start,size)=>{
    const secs=chain(start,fat), out=new Uint8Array(secs.length*ssz);
    secs.forEach((s,i)=>out.set(u8.subarray(sectOff(s),sectOff(s)+ssz), i*ssz));
    return size!=null? out.subarray(0,size) : out;
  };

  // directory
  const dir=readSectors(dirStart,null), entries=[];
  for(let off=0; off+128<=dir.length; off+=128){
    const nl=dir[off+64]|(dir[off+65]<<8); if(nl<=0||nl>64) { entries.push(null); continue; }
    let name=''; for(let i=0;i<nl-2;i+=2) name+=String.fromCharCode(dir[off+i]|(dir[off+i+1]<<8));
    const type=dir[off+66];
    const start=dir[off+116]|(dir[off+117]<<8)|(dir[off+118]<<16)|(dir[off+119]<<24);
    const size =(dir[off+120]|(dir[off+121]<<8)|(dir[off+122]<<16)|(dir[off+123]<<24))>>>0;
    entries.push({name,type,start:start>>>0,size});
  }
  const root=entries.find(e=>e&&e.type===5);

  // miniFAT + mini stream (only built if needed)
  let miniFat=null, miniStream=null;
  const ensureMini=()=>{
    if(miniFat) return;
    miniFat=[]; const secs=chain(miniStart,fat);
    secs.forEach(s=>{ const b=sectOff(s); for(let i=0;i<ssz/4;i++) miniFat.push(dv.getUint32(b+4*i,true)); });
    miniStream=readSectors(root.start, root.size);
  };
  const readEntry=e=>{
    if(e.size>=miniCut || e===root) return readSectors(e.start,e.size);
    ensureMini();
    const secs=chain(e.start,miniFat), out=new Uint8Array(secs.length*mssz);
    secs.forEach((s,i)=>out.set(miniStream.subarray(s*mssz,(s+1)*mssz), i*mssz));
    return out.subarray(0,e.size);
  };
  return { entries:entries.filter(Boolean), read:readEntry };
}

/* ------------------------------ BIFF8 ------------------------------ */
function rkToNum(rk){
  const fx100=rk&1, fInt=rk&2, v=rk & 0xFFFFFFFC;
  let n;
  if(fInt){ n = (rk|0)>>2; }
  else { const b=new ArrayBuffer(8), d=new DataView(b);
         d.setUint32(0,0,true); d.setUint32(4,v>>>0,true); n=d.getFloat64(0,true); }
  return fx100? n/100 : n;
}
function biffString(dv,u8,pos,cch,rich,ext){
  // returns {text, next} handling CONTINUE boundaries is done by caller slicing
  let s='', p=pos;
  const grbit=u8[p++]; const wide=grbit&1, isRich=grbit&8, isExt=grbit&4;
  let cRun=0, cbExt=0;
  if(isRich){ cRun=dv.getUint16(p,true); p+=2; }
  if(isExt){ cbExt=dv.getInt32(p,true); p+=4; }
  for(let i=0;i<cch;i++){ if(wide){ s+=String.fromCharCode(dv.getUint16(p,true)); p+=2; } else { s+=String.fromCharCode(u8[p]); p+=1; } }
  p+=cRun*4+cbExt;
  return {text:s,next:p};
}
function parseXLS(buf){
  const cfb=cfbRead(buf);
  const wbe=cfb.entries.find(e=>e.name==='Workbook'||e.name==='Book');
  if(!wbe) throw new Error('no_workbook_stream');
  const raw=cfb.read(wbe);
  const u8=new Uint8Array(raw.buffer, raw.byteOffset, raw.length);
  const dv=new DataView(raw.buffer, raw.byteOffset, raw.length);

  // pass 1: records index, SST, boundsheets
  const recs=[];
  for(let off=0; off+4<=u8.length;){
    const id=dv.getUint16(off,true), len=dv.getUint16(off+2,true);
    recs.push({id,off:off+4,len}); off+=4+len;
    if(len<0) break;
  }
  // SST (+CONTINUE) — rebuild the shared string table
  const sst=[];
  for(let i=0;i<recs.length;i++){
    if(recs[i].id!==0x00FC) continue;
    // stitch SST with its CONTINUE records, remembering each chunk boundary
    const chunks=[{off:recs[i].off,len:recs[i].len}];
    let j=i+1; while(j<recs.length && recs[j].id===0x003C){ chunks.push({off:recs[j].off,len:recs[j].len}); j++; }
    // flat buffer + map of chunk starts so we can re-read the grbit after a break
    let total=0; chunks.forEach(c=>total+=c.len);
    const flat=new Uint8Array(total); const starts=[]; let w=0;
    chunks.forEach(c=>{ starts.push(w); flat.set(u8.subarray(c.off,c.off+c.len), w); w+=c.len; });
    const fdv=new DataView(flat.buffer);
    const nUnique=fdv.getInt32(4,true);
    let p=8;
    const inSameChunk=(a,b)=>{ // true if [a,b) does not cross a chunk boundary
      for(const s of starts) if(s>a && s<b) return false; return true; };
    const chunkEnd=a=>{ for(const s of starts) if(s>a) return s; return total; };
    for(let k=0;k<nUnique && p<total;k++){
      const cch=fdv.getUint16(p,true); p+=2;
      let grbit=flat[p++]; let wide=grbit&1; const isRich=grbit&8, isExt=grbit&4;
      let cRun=0, cbExt=0;
      if(isRich){ cRun=fdv.getUint16(p,true); p+=2; }
      if(isExt){ cbExt=fdv.getInt32(p,true); p+=4; }
      let s='', got=0;
      while(got<cch){
        const end=chunkEnd(p);
        const room=wide? Math.floor((end-p)/2) : (end-p);
        const take=Math.min(cch-got, room);
        for(let q=0;q<take;q++){ if(wide){ s+=String.fromCharCode(fdv.getUint16(p,true)); p+=2; } else { s+=String.fromCharCode(flat[p]); p+=1; } }
        got+=take;
        if(got<cch){ // crossed into a CONTINUE: a fresh grbit byte leads it
          p=end; grbit=flat[p++]; wide=grbit&1;
        }
      }
      p+=cRun*4+cbExt;
      sst.push(s);
    }
    break;
  }
  // boundsheets
  const sheets=[];
  recs.forEach(r=>{
    if(r.id!==0x0085) return;
    const pos=dv.getUint32(r.off,true);
    const cch=u8[r.off+6], grbit=u8[r.off+7]; let name='', p=r.off+8;
    for(let i=0;i<cch;i++){ if(grbit&1){ name+=String.fromCharCode(dv.getUint16(p,true)); p+=2; } else { name+=String.fromCharCode(u8[p]); p+=1; } }
    sheets.push({name, pos, rows:[]});
  });
  if(!sheets.length) sheets.push({name:'Sheet1',pos:-1,rows:[]});

  // pass 2: cells per worksheet substream
  const recAt=pos=>{ for(let i=0;i<recs.length;i++) if(recs[i].off-4===pos) return i; return -1; };
  sheets.forEach(sh=>{
    let i = sh.pos>=0? recAt(sh.pos) : 0;
    if(i<0) return;
    const grid=new Map(); let maxC=0;
    const put=(r,c,v)=>{ if(!grid.has(r)) grid.set(r,new Map()); grid.get(r).set(c,v); if(c>maxC) maxC=c; };
    for(i=i+1;i<recs.length;i++){
      const R=recs[i]; const o=R.off;
      if(R.id===0x000A) break;                       // EOF
      if(R.id===0x0809 && i>0) { /* nested BOF */ }
      switch(R.id){
        case 0x00FD:{ const r=dv.getUint16(o,true),c=dv.getUint16(o+2,true),isst=dv.getUint32(o+6,true);
          put(r,c,sst[isst]!==undefined? sst[isst] : ''); break; }
        case 0x027E:{ const r=dv.getUint16(o,true),c=dv.getUint16(o+2,true);
          put(r,c,rkToNum(dv.getUint32(o+6,true))); break; }
        case 0x00BD:{ const r=dv.getUint16(o,true); let c=dv.getUint16(o+2,true); let p=o+4;
          while(p+6<=o+R.len){ put(r,c,rkToNum(dv.getUint32(p+2,true))); p+=6; c++; } break; }
        case 0x0203:{ const r=dv.getUint16(o,true),c=dv.getUint16(o+2,true);
          put(r,c,dv.getFloat64(o+6,true)); break; }
        case 0x0201: case 0x00BE: break;              // BLANK / MULBLANK
        case 0x0204:{ const r=dv.getUint16(o,true),c=dv.getUint16(o+2,true);
          const cch=dv.getUint16(o+6,true); put(r,c,biffString(dv,u8,o+8,cch).text); break; }
        case 0x0006:{ const r=dv.getUint16(o,true),c=dv.getUint16(o+2,true);
          if(!(u8[o+12]===0xFF && u8[o+13]===0xFF)) put(r,c,dv.getFloat64(o+6,true)); break; }
      }
    }
    const maxR=grid.size? Math.max(...grid.keys()) : -1;
    for(let r=0;r<=maxR;r++){
      const row=[]; const g=grid.get(r);
      for(let c=0;c<=maxC;c++) row.push(g&&g.has(c)? g.get(c) : '');
      sh.rows.push(row);
    }
  });
  return { sheets:sheets.map(s=>({name:s.name, rows:s.rows})) };
}

/* ------------------------------ ZIP / XLSX ------------------------------ */
async function unzip(buf){
  const u8=new Uint8Array(buf), dv=new DataView(buf);
  let eocd=-1;
  for(let i=u8.length-22;i>=0 && i>u8.length-66000;i--){
    if(dv.getUint32(i,true)===0x06054b50){ eocd=i; break; }
  }
  if(eocd<0) throw new Error('not_zip');
  const n=dv.getUint16(eocd+10,true); let p=dv.getUint32(eocd+16,true);
  const files={};
  for(let k=0;k<n;k++){
    const method=dv.getUint16(p+10,true), csize=dv.getUint32(p+20,true);
    const nlen=dv.getUint16(p+28,true), elen=dv.getUint16(p+30,true), clen=dv.getUint16(p+32,true);
    const lho=dv.getUint32(p+42,true);
    let name=''; for(let i=0;i<nlen;i++) name+=String.fromCharCode(u8[p+46+i]);
    const lnl=dv.getUint16(lho+26,true), lel=dv.getUint16(lho+28,true);
    const dstart=lho+30+lnl+lel;
    const comp=u8.subarray(dstart,dstart+csize);
    files[name]= method===0? comp.slice()
      : await new Response(new Blob([comp]).stream().pipeThrough(new DecompressionStream('deflate-raw')))
          .arrayBuffer().then(b=>new Uint8Array(b));
    p+=46+nlen+elen+clen;
  }
  const dec=new TextDecoder();
  const out={}; for(const k in files) out[k]=files[k];
  out.__text=k=>files[k]? dec.decode(files[k]) : null;
  return out;
}
function colToIdx(ref){ let s=ref.match(/^[A-Z]+/)[0], n=0;
  for(let i=0;i<s.length;i++) n=n*26+(s.charCodeAt(i)-64); return n-1; }
async function parseXLSX(buf){
  const z=await unzip(buf);
  const wbXml=z.__text('xl/workbook.xml'); if(!wbXml) throw new Error('not_xlsx');
  const relsXml=z.__text('xl/_rels/workbook.xml.rels')||'';
  const rels={}; (relsXml.match(/<Relationship\b[^>]*>/g)||[]).forEach(r=>{
    const id=(r.match(/Id="([^"]+)"/)||[])[1], tg=(r.match(/Target="([^"]+)"/)||[])[1];
    if(id&&tg) rels[id]= tg.replace(/^\/?xl\//,'').replace(/^\//,'');
  });
  const shared=[]; const ssXml=z.__text('xl/sharedStrings.xml');
  if(ssXml){ (ssXml.match(/<si>[\s\S]*?<\/si>|<si\/>/g)||[]).forEach(si=>{
    const parts=si.match(/<t[^>]*>([\s\S]*?)<\/t>/g)||[];
    shared.push(parts.map(t=>t.replace(/<[^>]+>/g,'')).join('').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;/g,"'"));
  }); }
  const sheets=[];
  (wbXml.match(/<sheet\b[^>]*\/>/g)||[]).forEach(s=>{
    const name=(s.match(/name="([^"]*)"/)||[])[1]||'Sheet';
    const rid=(s.match(/r:id="([^"]+)"/)||[])[1];
    const path='xl/'+(rels[rid]||'');
    const xml=z.__text(path); if(xml==null) return;
    const rows=[];
    (xml.match(/<row\b[\s\S]*?(?:\/>|<\/row>)/g)||[]).forEach(rx=>{
      const rn=+((rx.match(/ r="(\d+)"/)||[])[1]||rows.length+1);
      const row=[];
      (rx.match(/<c\b[\s\S]*?(?:\/>|<\/c>)/g)||[]).forEach(cx=>{
        const ref=(cx.match(/ r="([A-Z]+\d+)"/)||[])[1];
        const ci=ref? colToIdx(ref) : row.length;
        const ty=(cx.match(/ t="([^"]+)"/)||[])[1]||'n';
        let v='';
        if(ty==='inlineStr'){ const m=cx.match(/<t[^>]*>([\s\S]*?)<\/t>/); v=m? m[1]:''; }
        else { const m=cx.match(/<v>([\s\S]*?)<\/v>/); const raw=m? m[1]:'';
               v = ty==='s' ? (shared[+raw]??'') : ty==='str' ? raw : (raw===''? '' : +raw); }
        if(typeof v==='string') v=v.replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;/g,"'");
        while(row.length<ci) row.push('');
        row[ci]=v;
      });
      while(rows.length<rn-1) rows.push([]);
      rows[rn-1]=row;
    });
    const w=Math.max(0,...rows.map(r=>r.length));
    sheets.push({name, rows:rows.map(r=>{ const c=r.slice(); while(c.length<w) c.push(''); return c; })});
  });
  return {sheets};
}
function parseCSVText(txt){
  const rows=[]; let row=[], cur='', q=false;
  for(let i=0;i<txt.length;i++){ const ch=txt[i];
    if(q){ if(ch==='"'){ if(txt[i+1]==='"'){cur+='"';i++;} else q=false; } else cur+=ch; }
    else if(ch==='"') q=true;
    else if(ch===','||ch==='\t'){ row.push(cur); cur=''; }
    else if(ch==='\n'){ row.push(cur); cur=''; rows.push(row); row=[]; }
    else if(ch!=='\r') cur+=ch;
  }
  if(cur!==''||row.length){ row.push(cur); rows.push(row); }
  const w=Math.max(0,...rows.map(r=>r.length));
  return {sheets:[{name:'CSV',rows:rows.map(r=>{const c=r.slice(); while(c.length<w)c.push(''); return c;})}]};
}
async function parseSpreadsheet(file){
  const buf=await file.arrayBuffer();
  const u8=new Uint8Array(buf);
  if(u8[0]===0xD0&&u8[1]===0xCF) return parseXLS(buf);
  if(u8[0]===0x50&&u8[1]===0x4B) return parseXLSX(buf);
  return parseCSVText(new TextDecoder().decode(buf));
}

/* ------------------------------ XLSX writer ------------------------------ */
const CRC_T=(()=>{ const t=new Uint32Array(256);
  for(let n=0;n<256;n++){ let c=n; for(let k=0;k<8;k++) c=c&1? 0xEDB88320^(c>>>1) : c>>>1; t[n]=c>>>0; } return t; })();
function crc32(u8){ let c=0xFFFFFFFF; for(let i=0;i<u8.length;i++) c=CRC_T[(c^u8[i])&0xFF]^(c>>>8); return (c^0xFFFFFFFF)>>>0; }
function zipStore(files){ // [{name, data:Uint8Array}] -> Blob (stored, no compression)
  const enc=new TextEncoder(); const locals=[], central=[]; let off=0;
  files.forEach(f=>{
    const nm=enc.encode(f.name), crc=crc32(f.data), sz=f.data.length;
    const lh=new Uint8Array(30+nm.length); const ld=new DataView(lh.buffer);
    ld.setUint32(0,0x04034b50,true); ld.setUint16(4,20,true); ld.setUint16(6,0,true);
    ld.setUint16(8,0,true); ld.setUint16(10,0,true); ld.setUint16(12,0,true);
    ld.setUint32(14,crc,true); ld.setUint32(18,sz,true); ld.setUint32(22,sz,true);
    ld.setUint16(26,nm.length,true); ld.setUint16(28,0,true); lh.set(nm,30);
    locals.push(lh,f.data);
    const ch=new Uint8Array(46+nm.length); const cd=new DataView(ch.buffer);
    cd.setUint32(0,0x02014b50,true); cd.setUint16(4,20,true); cd.setUint16(6,20,true);
    cd.setUint16(8,0,true); cd.setUint16(10,0,true); cd.setUint16(12,0,true); cd.setUint16(14,0,true);
    cd.setUint32(16,crc,true); cd.setUint32(20,sz,true); cd.setUint32(24,sz,true);
    cd.setUint16(28,nm.length,true); cd.setUint32(42,off,true); ch.set(nm,46);
    central.push(ch);
    off+=lh.length+sz;
  });
  let cs=0; central.forEach(c=>cs+=c.length);
  const eo=new Uint8Array(22); const ed=new DataView(eo.buffer);
  ed.setUint32(0,0x06054b50,true); ed.setUint16(8,files.length,true); ed.setUint16(10,files.length,true);
  ed.setUint32(12,cs,true); ed.setUint32(16,off,true);
  return new Blob([...locals,...central,eo],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
}
const xe = s => String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
function safeSheetName(n){ return String(n).replace(/[\[\]\*\/\\\?:]/g,'-').slice(0,31); }
function buildXLSX(sheets){ // [{name, rows:[[v,...]]}]
  const enc=new TextEncoder(), files=[];
  const A=i=>{ let s='',n=i+1; while(n>0){ const m=(n-1)%26; s=String.fromCharCode(65+m)+s; n=(n-1-m)/26; } return s; };
  const used=new Set();
  const names=sheets.map(s=>{ let n=safeSheetName(s.name),i=2;
    while(used.has(n.toLowerCase())){ n=safeSheetName(s.name).slice(0,28)+'('+(i++)+')'; } used.add(n.toLowerCase()); return n; });
  files.push({name:'[Content_Types].xml', data:enc.encode(
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'+
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'+
    '<Default Extension="xml" ContentType="application/xml"/>'+
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'+
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'+
    sheets.map((s,i)=>'<Override PartName="/xl/worksheets/sheet'+(i+1)+'.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('')+
    '</Types>')});
  files.push({name:'_rels/.rels', data:enc.encode(
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'+
    '</Relationships>')});
  files.push({name:'xl/workbook.xml', data:enc.encode(
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '+
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>'+
    names.map((n,i)=>'<sheet name="'+xe(n)+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join('')+
    '</sheets></workbook>')});
  files.push({name:'xl/_rels/workbook.xml.rels', data:enc.encode(
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+
    sheets.map((s,i)=>'<Relationship Id="rId'+(i+1)+'" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet'+(i+1)+'.xml"/>').join('')+
    '<Relationship Id="rIdS" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'+
    '</Relationships>')});
  files.push({name:'xl/styles.xml', data:enc.encode(
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'+
    '<numFmts count="1"><numFmt numFmtId="164" formatCode="dd-mmm-yyyy"/></numFmts>'+
    '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font>'+
    '<font><b/><sz val="11"/><name val="Calibri"/></font></fonts>'+
    '<fills count="2"><fill><patternFill patternType="none"/></fill>'+
    '<fill><patternFill patternType="gray125"/></fill></fills>'+
    '<borders count="1"><border/></borders>'+
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'+
    '<cellXfs count="4">'+
      '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'+
      '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>'+
      '<xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>'+
      '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>'+
    '</cellXfs>'+
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'+
    '</styleSheet>')});
  const serial=d=>{ const t=Date.parse(d+'T00:00:00Z'); return isNaN(t)? null : t/86400000+25569; };
  sheets.forEach((s,si)=>{
    const cs=s.colStyle||[];           // 1 = date, 2 = amount, 0/absent = general
    const hb=s.boldHeader!==false;
    const rows=s.rows.map((row,ri)=>{
      const cells=row.map((v,ci)=>{
        if(v===null||v===undefined||v==='') return '';
        const ref=A(ci)+(ri+1);
        let st = (ri===0&&hb)? 3 : (cs[ci]||0);
        if(ri>0 && st===1 && typeof v==='string'){
          const n=serial(v);
          if(n!==null) return '<c r="'+ref+'" s="1"><v>'+n+'</v></c>';
          st=0;
        }
        if(typeof v==='number' && isFinite(v))
          return '<c r="'+ref+'"'+(st?' s="'+st+'"':'')+'><v>'+v+'</v></c>';
        return '<c r="'+ref+'"'+((ri===0&&hb)?' s="3"':'')+' t="inlineStr"><is><t>'+xe(v)+'</t></is></c>';
      }).join('');
      return '<row r="'+(ri+1)+'">'+cells+'</row>';
    }).join('');
    files.push({name:'xl/worksheets/sheet'+(si+1)+'.xml', data:enc.encode(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'+rows+'</sheetData></worksheet>')});
  });
  return zipStore(files);
}
