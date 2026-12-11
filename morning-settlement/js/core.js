
/* Morning Settlement — core engine (no DOM). Runs in the browser and in Node. */
const MSCore = (() => {
  'use strict';

  /* ------------------------------------------------------------------ */
  /*  Bytes, CRC, (de)compression                                        */
  /* ------------------------------------------------------------------ */
  const enc = new TextEncoder();
  const dec = new TextDecoder('utf-8');

  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c >>> 0;
    }
    return t;
  })();
  function crc32(u8) {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < u8.length; i++) c = CRC_TABLE[(c ^ u8[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }
  async function pipe(u8, ts) {
    const stream = new Blob([u8]).stream().pipeThrough(ts);
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  const inflateRaw = (u8) => pipe(u8, new DecompressionStream('deflate-raw'));
  const deflateRaw = (u8) => pipe(u8, new CompressionStream('deflate-raw'));
  const canDeflate = typeof CompressionStream !== 'undefined';

  /* ------------------------------------------------------------------ */
  /*  ZIP                                                                */
  /* ------------------------------------------------------------------ */
  async function unzip(buf) {
    const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    let eocd = -1;
    for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('This is not an .xlsx file. Export the sheet from the dashboard as Excel (.xlsx).');
    const count = dv.getUint16(eocd + 10, true);
    let p = dv.getUint32(eocd + 16, true);
    const files = new Map();
    for (let n = 0; n < count; n++) {
      if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('The file looks damaged (zip directory).');
      const method = dv.getUint16(p + 10, true);
      const csize = dv.getUint32(p + 20, true);
      const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
      const lho = dv.getUint32(p + 42, true);
      const name = dec.decode(u8.subarray(p + 46, p + 46 + nlen));
      files.set(name, { method, csize, lho });
      p += 46 + nlen + xlen + clen;
    }
    const names = [...files.keys()];
    const resolve = (n) => files.has(n) ? n : (names.find(x => x.toLowerCase() === n.toLowerCase()) || null);
    return {
      resolve,
      async text(name) {
        const key = resolve(name); if (!key) return null;
        const f = files.get(key);
        const lnl = dv.getUint16(f.lho + 26, true), lxl = dv.getUint16(f.lho + 28, true);
        const start = f.lho + 30 + lnl + lxl;
        const data = u8.subarray(start, start + f.csize);
        let out;
        if (f.method === 0) out = data;
        else if (f.method === 8) out = await inflateRaw(data);
        else throw new Error('Unsupported compression in this file.');
        return dec.decode(out);
      }
    };
  }

  async function zip(entries) {
    const now = new Date();
    const dosTime = ((now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)) & 0xFFFF;
    const dosDate = (((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xFFFF;
    const parts = [], central = [];
    let offset = 0;
    for (const e of entries) {
      const raw = typeof e.data === 'string' ? enc.encode(e.data) : e.data;
      const crc = crc32(raw);
      let method = 0, body = raw;
      if (canDeflate && raw.length > 128) {
        try { const c = await deflateRaw(raw); if (c.length < raw.length) { method = 8; body = c; } } catch (_) { /* keep stored */ }
      }
      const nb = enc.encode(e.name);
      const lh = new Uint8Array(30 + nb.length), l = new DataView(lh.buffer);
      l.setUint32(0, 0x04034b50, true); l.setUint16(4, 20, true); l.setUint16(6, 0x0800, true); l.setUint16(8, method, true);
      l.setUint16(10, dosTime, true); l.setUint16(12, dosDate, true); l.setUint32(14, crc, true);
      l.setUint32(18, body.length, true); l.setUint32(22, raw.length, true); l.setUint16(26, nb.length, true);
      lh.set(nb, 30);
      const ch = new Uint8Array(46 + nb.length), c = new DataView(ch.buffer);
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
      c.setUint16(10, method, true); c.setUint16(12, dosTime, true); c.setUint16(14, dosDate, true); c.setUint32(16, crc, true);
      c.setUint32(20, body.length, true); c.setUint32(24, raw.length, true); c.setUint16(28, nb.length, true);
      c.setUint32(42, offset, true);
      ch.set(nb, 46);
      parts.push(lh, body); central.push(ch);
      offset += lh.length + body.length;
    }
    const cdSize = central.reduce((s, x) => s + x.length, 0);
    const end = new Uint8Array(22), ed = new DataView(end.buffer);
    ed.setUint32(0, 0x06054b50, true); ed.setUint16(8, entries.length, true); ed.setUint16(10, entries.length, true);
    ed.setUint32(12, cdSize, true); ed.setUint32(16, offset, true);
    const out = new Uint8Array(offset + cdSize + 22);
    let q = 0;
    for (const x of parts) { out.set(x, q); q += x.length; }
    for (const x of central) { out.set(x, q); q += x.length; }
    out.set(end, q);
    return out;
  }

  /* ------------------------------------------------------------------ */
  /*  XML helpers                                                        */
  /* ------------------------------------------------------------------ */
  const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  function xmlUnesc(s) {
    return s.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (m, e) => {
      if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
      return ENT[e];
    });
  }
  const unescX = (s) => s.replace(/_x([0-9A-Fa-f]{4})_/g, (m, h) => String.fromCharCode(parseInt(h, 16)));
  function xmlEsc(s) {
    return String(s)
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function attrs(s) {
    const o = {};
    for (const m of s.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) o[m[1]] = xmlUnesc(m[2] ?? m[3] ?? '');
    return o;
  }
  function colFromRef(ref) {
    let n = 0;
    for (const ch of ref) {
      const c = ch.charCodeAt(0);
      if (c >= 65 && c <= 90) n = n * 26 + (c - 64);
      else if (c >= 97 && c <= 122) n = n * 26 + (c - 96);
      else break;
    }
    return n - 1;
  }
  function colName(i) {
    let s = ''; i += 1;
    while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); }
    return s;
  }
  function normPath(p) {
    const out = [];
    for (const seg of p.split('/')) { if (seg === '..') out.pop(); else if (seg && seg !== '.') out.push(seg); }
    return out.join('/');
  }

  /* ------------------------------------------------------------------ */
  /*  XLSX read                                                          */
  /* ------------------------------------------------------------------ */
  function parseSST(x) {
    const out = [];
    for (const m of x.matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g)) {
      if (m[1] === undefined) { out.push(''); continue; }
      const inner = m[1].replace(/<rPh\b[\s\S]*?<\/rPh>/g, '');
      let s = '';
      for (const t of inner.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)) s += xmlUnesc(t[1]);
      out.push(unescX(s));
    }
    return out;
  }
  function parseSheet(x, sst) {
    const rows = [];
    const sd = x.indexOf('<sheetData');
    if (sd < 0) return rows;
    const body = x.slice(sd);
    const rowRe = /<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g;
    let m, rIdx = -1;
    while ((m = rowRe.exec(body))) {
      const ra = attrs(m[1]);
      rIdx = ra.r ? parseInt(ra.r, 10) - 1 : rIdx + 1;
      const cells = [];
      if (m[2]) {
        const cRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
        let c, cIdx = -1;
        while ((c = cRe.exec(m[2]))) {
          const ca = attrs(c[1]);
          cIdx = ca.r ? colFromRef(ca.r) : cIdx + 1;
          const inner = c[2] || '';
          const t = ca.t || 'n';
          let v = null;
          if (t === 'inlineStr') {
            let s = '';
            for (const tt of inner.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)) s += xmlUnesc(tt[1]);
            v = unescX(s);
          } else {
            const vm = inner.match(/<v>([\s\S]*?)<\/v>/);
            if (vm) {
              const raw = xmlUnesc(vm[1]);
              if (t === 's') v = sst[parseInt(raw, 10)] ?? '';
              else if (t === 'str' || t === 'e') v = unescX(raw);
              else if (t === 'b') v = raw === '1';
              else { const n = Number(raw); v = Number.isFinite(n) ? n : raw; }
            }
          }
          cells[cIdx] = v;
        }
      }
      rows[rIdx] = cells;
    }
    for (let i = 0; i < rows.length; i++) if (!rows[i]) rows[i] = [];
    return rows;
  }
  async function readXlsx(buf) {
    const z = await unzip(buf);
    const wb = await z.text('xl/workbook.xml');
    if (!wb) throw new Error('This file is not an Excel workbook (.xlsx).');
    const rels = (await z.text('xl/_rels/workbook.xml.rels')) || '';
    const relMap = {};
    for (const m of rels.matchAll(/<Relationship\b([^>]*)>/g)) { const a = attrs(m[1]); if (a.Id) relMap[a.Id] = a.Target; }
    const sheets = [];
    for (const m of wb.matchAll(/<sheet\b([^>]*)>/g)) {
      const a = attrs(m[1]);
      const rid = a['r:id'] || (Object.entries(a).find(([k]) => /:id$/i.test(k)) || [])[1];
      let target = relMap[rid];
      if (!target) continue;
      target = target.startsWith('/') ? target.slice(1) : 'xl/' + target;
      sheets.push({ name: a.name || '', path: normPath(target) });
    }
    const ssx = await z.text('xl/sharedStrings.xml');
    const sst = ssx ? parseSST(ssx) : [];
    const out = [];
    for (const s of sheets) {
      const x = await z.text(s.path);
      if (x) out.push({ name: s.name, rows: parseSheet(x, sst) });
    }
    if (!out.length) throw new Error('No sheets found in this workbook.');
    return out;
  }

  /* ------------------------------------------------------------------ */
  /*  XLSX write                                                         */
  /* ------------------------------------------------------------------ */
  // spec: { sheetName, cols:[widths], rows:[[cell|null]], styles:{key:{font,size,bold,fill,numFmt,h}} }
  // cell: { v: string|number, s: styleKey, money?: true (v is cents) }
  function centsToXml(c) {
    const neg = c < 0; c = Math.abs(c);
    const ip = Math.floor(c / 100), fp = c % 100;
    let s = String(ip);
    if (fp) s += '.' + String(fp).padStart(2, '0').replace(/0$/, '');
    return (neg ? '-' : '') + s;
  }
  async function writeXlsx(spec) {
    const styleKeys = Object.keys(spec.styles || {});
    const fonts = [], fontIdx = {};
    const fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'], fillIdx = {};
    const fontXml = (f) => `<font>${f.bold ? '<b/>' : ''}<sz val="${f.size || 11}"/><color rgb="FF000000"/><name val="${xmlEsc(f.font || 'Calibri')}"/><family val="2"/></font>`;
    const getFont = (st) => { const x = fontXml(st); if (!(x in fontIdx)) { fontIdx[x] = fonts.length; fonts.push(x); } return fontIdx[x]; };
    const getFill = (rgb) => { if (!rgb) return 0; if (!(rgb in fillIdx)) { fillIdx[rgb] = fills.length; fills.push(`<fill><patternFill patternType="solid"><fgColor rgb="${rgb}"/><bgColor indexed="64"/></patternFill></fill>`); } return fillIdx[rgb]; };
    getFont({ font: spec.font || 'Calibri' });
    const xfs = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];
    const xfIdx = {};
    for (const k of styleKeys) {
      const st = Object.assign({ font: spec.font || 'Calibri' }, spec.styles[k]);
      const fid = getFont(st), flid = getFill(st.fill), nf = st.numFmt || 0;
      const al = st.h ? `<alignment horizontal="${st.h}"/>` : '';
      xfIdx[k] = xfs.length;
      xfs.push(`<xf numFmtId="${nf}" fontId="${fid}" fillId="${flid}" borderId="0" xfId="0"${nf ? ' applyNumberFormat="1"' : ''}${fid ? ' applyFont="1"' : ''}${flid ? ' applyFill="1"' : ''}${al ? ' applyAlignment="1">' + al + '</xf>' : '/>'}`);
    }
    const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="${fonts.length}">${fonts.join('')}</fonts><fills count="${fills.length}">${fills.join('')}</fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles><dxfs count="0"/><tableStyles count="0" defaultTableStyle="TableStyleMedium2" defaultPivotStyle="PivotStyleLight16"/></styleSheet>`;

    const sst = [], sstIdx = new Map();
    const si = (s) => { if (!sstIdx.has(s)) { sstIdx.set(s, sst.length); sst.push(s); } return sstIdx.get(s); };
    let maxCol = 0, refs = 0;
    const rowsXml = [];
    spec.rows.forEach((row, r) => {
      const cells = [];
      row.forEach((cell, c) => {
        if (!cell || cell.v === null || cell.v === undefined || cell.v === '') {
          if (cell && cell.s && cell.keepStyle) cells.push(`<c r="${colName(c)}${r + 1}" s="${xfIdx[cell.s] || 0}"/>`);
          return;
        }
        maxCol = Math.max(maxCol, c + 1); refs++;
        const ref = colName(c) + (r + 1);
        const s = cell.s ? ` s="${xfIdx[cell.s] || 0}"` : '';
        if (cell.money) cells.push(`<c r="${ref}"${s}><v>${centsToXml(cell.v)}</v></c>`);
        else if (typeof cell.v === 'number') cells.push(`<c r="${ref}"${s}><v>${cell.v}</v></c>`);
        else cells.push(`<c r="${ref}"${s} t="s"><v>${si(String(cell.v))}</v></c>`);
      });
      rowsXml.push(`<row r="${r + 1}">${cells.join('')}</row>`);
    });
    const lastCol = Math.max(maxCol, (spec.cols || []).length, 1);
    const dim = `A1:${colName(lastCol - 1)}${Math.max(spec.rows.length, 1)}`;
    const colsXml = (spec.cols || []).map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('');
    const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><dimension ref="${dim}"/><sheetViews><sheetView workbookViewId="0"/></sheetViews><sheetFormatPr defaultRowHeight="14.4"/>${colsXml ? '<cols>' + colsXml + '</cols>' : ''}<sheetData>${rowsXml.join('')}</sheetData><pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/></worksheet>`;
    const sstXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${refs}" uniqueCount="${sst.length}">${sst.map(s => `<si><t xml:space="preserve">${xmlEsc(s)}</t></si>`).join('')}</sst>`;
    const iso = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
    const files = [
      { name: '[Content_Types].xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>` },
      { name: '_rels/.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>` },
      { name: 'docProps/core.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:creator>Morning Settlement</dc:creator><cp:lastModifiedBy>Morning Settlement</cp:lastModifiedBy><dcterms:created xsi:type="dcterms:W3CDTF">${iso}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${iso}</dcterms:modified></cp:coreProperties>` },
      { name: 'docProps/app.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"><Application>Microsoft Excel</Application><DocSecurity>0</DocSecurity><ScaleCrop>false</ScaleCrop><HeadingPairs><vt:vector size="2" baseType="variant"><vt:variant><vt:lpstr>Worksheets</vt:lpstr></vt:variant><vt:variant><vt:i4>1</vt:i4></vt:variant></vt:vector></HeadingPairs><TitlesOfParts><vt:vector size="1" baseType="lpstr"><vt:lpstr>${xmlEsc(spec.sheetName)}</vt:lpstr></vt:vector></TitlesOfParts><LinksUpToDate>false</LinksUpToDate><SharedDoc>false</SharedDoc><HyperlinksChanged>false</HyperlinksChanged><AppVersion>16.0300</AppVersion></Properties>` },
      { name: 'xl/workbook.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView xWindow="0" yWindow="0" windowWidth="23040" windowHeight="9384"/></bookViews><sheets><sheet name="${xmlEsc(spec.sheetName)}" sheetId="1" r:id="rId1"/></sheets><calcPr calcId="191029"/></workbook>` },
      { name: 'xl/_rels/workbook.xml.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>` },
      { name: 'xl/worksheets/sheet1.xml', data: sheetXml },
      { name: 'xl/styles.xml', data: stylesXml },
      { name: 'xl/sharedStrings.xml', data: sstXml },
    ];
    return zip(files);
  }

  /* ------------------------------------------------------------------ */
  /*  Money, dates, text                                                 */
  /* ------------------------------------------------------------------ */
  function toStr(v) {
    if (v === null || v === undefined) return '';
    if (typeof v === 'number') return Number.isInteger(v) ? v.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 0 }) : String(v);
    if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
    return String(v);
  }
  function parseCents(v) {
    if (typeof v === 'number') {
      if (!Number.isFinite(v)) return null;
      const c = Math.round(v * 100);
      return { cents: c, extra: Math.abs(v * 100 - c) > 1e-6 };
    }
    let s = toStr(v).replace(/[,\s ]/g, '');
    if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
    const neg = s[0] === '-'; if (neg) s = s.slice(1);
    const [ip, fp = ''] = s.split('.');
    let c = Number(ip) * 100 + Number((fp + '00').slice(0, 2));
    let extra = false;
    if (fp.length > 2) { extra = /[1-9]/.test(fp.slice(2)); if (fp[2] >= '5') c += 1; }
    return { cents: neg ? -c : c, extra };
  }
  function fmtMoney(c) {
    const neg = c < 0; c = Math.abs(c);
    return (neg ? '-' : '') + Math.floor(c / 100).toLocaleString('en-US') + '.' + String(c % 100).padStart(2, '0');
  }
  const sum = (rows) => rows.reduce((s, r) => s + r.cents, 0);
  /** What the bank sheets pay: a merchant's row minus any part sent to another beneficiary by a manual row. */
  const sumPay = (rows) => rows.reduce((s, r) => s + (r.payCents ?? r.cents), 0);
  const BATCH_NAME = { B1: 'Batch One', B2: 'Batch Two', B3: 'All Batch' };

  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const dFromIso = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
  const isoFromD = (d) => d.toISOString().slice(0, 10);
  const addDays = (iso, k) => { const d = dFromIso(iso); d.setUTCDate(d.getUTCDate() + k); return isoFromD(d); };
  const weekday = (iso) => dFromIso(iso).getUTCDay();
  function dateLabel(iso, dot) {
    const d = dFromIso(iso);
    return `${String(d.getUTCDate()).padStart(2, '0')} ${MONTHS[d.getUTCMonth()]}${dot ? '.' : ''} ${d.getUTCFullYear()}`;
  }
  function parseDateCell(v) {
    if (typeof v === 'number' && v > 20000 && v < 80000) return isoFromD(new Date(Math.round((v - 25569) * 86400000)));
    const s = toStr(v).trim();
    let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
    m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/);
    if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    return '';
  }
  function todayIso() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  /* IPN calendar: Sunday shifts forward, every other IPN day shifts back, when it falls on a non-working day */
  function isWorkingDay(iso, cal) { return !cal.weekend.includes(weekday(iso)) && !cal.holidays.includes(iso); }
  function shiftWorking(iso, dir, cal) {
    let d = iso;
    for (let i = 0; i < 21; i++) { d = addDays(d, dir); if (isWorkingDay(d, cal)) return d; }
    return null;
  }
  function ipnFor(iso, cal) {
    if (!isWorkingDay(iso, cal)) return { active: false, scheduled: null };
    for (let k = -10; k <= 10; k++) {
      const s = addDays(iso, k);
      if (!cal.days.includes(weekday(s))) continue;
      const actual = isWorkingDay(s, cal) ? s : shiftWorking(s, weekday(s) === 0 ? 1 : -1, cal);
      if (actual === iso) return { active: true, scheduled: s };
    }
    return { active: false, scheduled: null };
  }
  function nextIpn(iso, cal) {
    for (let k = 1; k <= 21; k++) { const d = addDays(iso, k); if (ipnFor(d, cal).active) return d; }
    return null;
  }

  const HIDDEN_CHARS = /[​-‏‪-‮⁠-⁤⁦-⁩﻿­]/g;
  const GROUP_RANK = { priority: 0, card: 1, wallet: 2, '': 3 };
  /** "507, 5078" → ['507', '5078']: account-number prefixes that put a row in Batch One (Meeza cards). */
  function cardPrefixList(v) {
    const list = Array.isArray(v) ? v : String(v ?? '').split(/[\s,;]+/);
    return [...new Set(list.map(p => String(p).replace(/\D/g, '')).filter(Boolean))];
  }
  function cleanName(name, symbols) {
    const t = String(name).trim();
    if (!symbols) return t;
    const re = new RegExp('[' + symbols.replace(/[\\\]^-]/g, '\\$&') + ']', 'g');
    return t.replace(re, '');
  }
  function normBank(s) {
    return String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
  }
  const BANK_STOP = new Set(['s', 'a', 'e', 'sae', 'egypt', 'bank', 'of', 'the', 'b', 'c', 'plc', 'n', 'and']);
  function bankTokens(s) { return normBank(s).split(' ').filter(t => t && !BANK_STOP.has(t)); }

  /* ------------------------------------------------------------------ */
  /*  Input table                                                        */
  /* ------------------------------------------------------------------ */
  const TRANSFER_HEADERS = ['Merchant ID', 'Merchant Name', 'Account ID', 'Amount', 'Payment Method', 'Bank Name', 'Bank Branch', 'Account Holder Name', 'Account Number', 'Swift Code', 'Branch Code', 'Transfer Date', 'Transfer Time', 'User Email', 'Record Hash'];
  const FIELD = {
    'merchant id': 'mid', 'merchant name': 'merchantName', 'account id': 'accountId', 'amount': 'amount',
    'payment method': 'paymentMethod', 'bank name': 'bankName', 'bank branch': 'bankBranch',
    'account holder name': 'holder', 'account number': 'accountNumber', 'swift code': 'swift', 'swift': 'swift',
    'branch code': 'branchCode', 'transfer date': 'transferDate', 'date': 'date', 'transfer time': 'transferTime',
    'user email': 'userEmail', 'record hash': 'recordHash', 'source bank account': 'source'
  };
  const normHead = (h) => toStr(h).trim().toLowerCase().replace(/\s+/g, ' ');

  function findTable(sheets) {
    for (const sh of sheets) {
      for (let r = 0; r < Math.min(sh.rows.length, 25); r++) {
        const hs = (sh.rows[r] || []).map(normHead);
        if (hs.includes('merchant id') && hs.includes('account id') && hs.includes('amount')) return { sheet: sh, headerRow: r, heads: hs };
      }
    }
    return null;
  }

  /** Parse a TRANSFER (or balances) export into transfer records. */
  function parseTransfer(sheets) {
    const t = findTable(sheets);
    if (!t) throw new Error('Could not find the TRANSFER columns (Merchant ID, Account ID, Amount). Upload the TRANSFER export from the dashboard.');
    const map = {};
    t.heads.forEach((h, i) => { if (FIELD[h] && map[FIELD[h]] === undefined) map[FIELD[h]] = i; });
    const missing = ['mid', 'accountId', 'amount', 'holder', 'accountNumber'].filter(k => map[k] === undefined);
    if (missing.length) throw new Error('Missing columns: ' + missing.join(', ') + '.');
    const records = [], bad = [];
    for (let r = t.headerRow + 1; r < t.sheet.rows.length; r++) {
      const row = t.sheet.rows[r] || [];
      const get = (k) => map[k] === undefined ? null : row[map[k]];
      if (row.every(v => v === null || v === undefined || v === '')) continue;
      const amt = parseCents(get('amount'));
      const rec = {
        idx: records.length, sheetRow: r + 1,
        mid: toStr(get('mid')).trim(),
        merchantNameRaw: toStr(get('merchantName')),
        accountId: toStr(get('accountId')).trim(),
        amountRaw: get('amount'),
        cents: amt ? amt.cents : 0,
        amountOk: !!amt && amt.cents > 0,
        amountExtra: !!amt && amt.extra,
        paymentMethod: toStr(get('paymentMethod')).trim(),
        bankName: toStr(get('bankName')).trim(),
        bankBranch: toStr(get('bankBranch')),
        holderRaw: toStr(get('holder')),
        accountNumberRaw: toStr(get('accountNumber')),
        accountNumberIsNumber: typeof get('accountNumber') === 'number',
        swiftRaw: toStr(get('swift')).trim(),
        branchCode: toStr(get('branchCode')),
        transferDate: parseDateCell(get('transferDate') ?? get('date')),
        transferDateRaw: toStr(get('transferDate')),
        transferTime: toStr(get('transferTime')),
        userEmail: toStr(get('userEmail')),
        recordHash: toStr(get('recordHash')).trim(),
        source: toStr(get('source')).trim(),
        raw: TRANSFER_HEADERS.map(h => { const k = FIELD[h.toLowerCase()]; return k ? get(k) : null; })
      };
      rec.merchantName = rec.merchantNameRaw.trim();
      rec.isWallet = rec.paymentMethod.toLowerCase() === 'wallet' || rec.swiftRaw.toUpperCase() === 'MDIGEGCX';
      if (!rec.mid || !rec.accountId) bad.push(rec);
      records.push(rec);
    }
    if (!records.length) throw new Error('The file has the right columns but no rows.');
    const dates = {};
    records.forEach(r => { if (r.transferDate) dates[r.transferDate] = (dates[r.transferDate] || 0) + 1; });
    const date = Object.entries(dates).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
    return { records, date, dates, columns: Object.keys(map) };
  }

  /** Read a priority list (columns: mid / Merchant ID, and an optional name column). */
  function parsePriority(sheets) {
    const out = [], seen = new Set();
    for (const sh of sheets) {
      let midCol = -1, nameCol = -1, start = 0;
      for (let r = 0; r < Math.min(sh.rows.length, 10) && midCol < 0; r++) {
        const hs = (sh.rows[r] || []).map(normHead);
        hs.forEach((h, i) => {
          if (midCol < 0 && (h === 'mid' || h === 'merchant id' || h === 'mids')) { midCol = i; start = r + 1; }
          if (nameCol < 0 && (h === 'store name' || h === 'merchant name' || h === 'name')) nameCol = i;
        });
      }
      for (let r = start; r < sh.rows.length; r++) {
        const row = sh.rows[r] || [];
        const cand = midCol >= 0 ? [row[midCol]] : row;
        for (const v of cand) {
          const s = toStr(v).trim().toUpperCase();
          if (/^MID-\d+-\d+$/.test(s)) {
            if (!seen.has(s)) { seen.add(s); out.push({ mid: s, name: nameCol >= 0 ? toStr(row[nameCol]).trim() : '' }); }
            break;
          }
        }
      }
    }
    return out;
  }

  /* ------------------------------------------------------------------ */
  /*  SWIFT resolution                                                   */
  /* ------------------------------------------------------------------ */
  function buildSwiftResolver(records, refMap, customMap) {
    const learned = {};
    for (const r of records) {
      if (!r.swiftRaw || r.isWallet || !r.bankName) continue;
      const k = normBank(r.bankName);
      learned[k] = learned[k] || {};
      learned[k][r.swiftRaw] = (learned[k][r.swiftRaw] || 0) + 1;
    }
    const learnedBest = {};
    for (const [k, counts] of Object.entries(learned)) learnedBest[k] = Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
    const refKeys = Object.keys(refMap);
    return function resolve(bankName) {
      const k = normBank(bankName);
      if (!k) return null;
      if (customMap[k]) return { swift: customMap[k], how: 'your saved choice' };
      if (learnedBest[k]) return { swift: learnedBest[k], how: 'same bank in this file' };
      if (refMap[k]) return { swift: refMap[k], how: 'SWIFT reference' };
      const tk = bankTokens(bankName);
      if (!tk.length) return null;
      let best = null, bestScore = 0, tie = false;
      for (const rk of refKeys) {
        const rt = bankTokens(rk);
        const inter = tk.filter(x => rt.includes(x)).length;
        const score = inter / Math.max(tk.length, rt.length);
        if (score > bestScore) { best = rk; bestScore = score; tie = false; }
        else if (score === bestScore && best && refMap[rk] !== refMap[best]) tie = true;
      }
      if (best && bestScore >= 0.5 && !tie) return { swift: refMap[best], how: 'suggested', suggestion: true, matched: best };
      return null;
    };
  }

  /* ------------------------------------------------------------------ */
  /*  Analysis                                                           */
  /* ------------------------------------------------------------------ */
  /**
   * input: { parsed, fileTag, settings, daily, history, refMap, today }
   * settings: { priority:[{mid,name}], ipn:{mids:[], days:[0,4], label}, holidays:[], weekend:[5,6],
   *             forcedSwifts:[], nameSymbols:'', stripHidden:bool, customSwift:{},
   *             axis:{name, account, swift, feeRate} }
   * daily: { b1Bank:'NBE'|'BM'|null, additions:[], ipnOverride:null|bool, nbeAmount:cents|null, bmAmount:cents|null, axisAmount:cents|null,
   *          manual:[{id,target,mid,merchantName,beneficiary,account,swift,cents,comment}], rowPay:{idx:bool},
   *          approved:{groupKey: rowSignature}, swiftPick:{idx:code} }
   * The duplicate key is the Account ID (ACC-…): one bank account of one merchant, paid once a day.
   * An approval to pay an Account ID twice holds only for the exact rows it was given for.
   */
  function analyze(input) {
    const { parsed, settings, daily, refMap } = input;
    const history = input.history || [];
    const records = parsed.records;
    const date = parsed.date || input.today || todayIso();
    const cal = { days: settings.ipn.days, holidays: settings.holidays || [], weekend: settings.weekend || [5, 6] };
    const resolve = buildSwiftResolver(records, refMap, settings.customSwift || {});
    const symbols = settings.nameSymbols;
    const forced = new Set((settings.forcedSwifts || []).map(s => s.toUpperCase()));

    /* --- per-record derivations --- */
    const flags = { swiftFilled: [], swiftMissing: [], hiddenChars: [], acctFormat: [], acctNumeric: [], namesCleaned: [], badAmount: [], extraDecimals: [] };
    for (const r of records) {
      // SWIFT
      if (r.swiftRaw) { r.swift = r.swiftRaw; r.swiftHow = 'file'; }
      else if (daily.swiftPick && daily.swiftPick[r.idx]) { r.swift = daily.swiftPick[r.idx]; r.swiftHow = 'picked'; flags.swiftFilled.push(r); }
      else if (r.isWallet) { r.swift = 'MDIGEGCX'; r.swiftHow = 'wallet'; flags.swiftFilled.push(r); }
      else {
        const res = resolve(r.bankName);
        if (res && !res.suggestion) { r.swift = res.swift; r.swiftHow = res.how; flags.swiftFilled.push(r); }
        else { r.swift = ''; r.swiftHow = 'missing'; r.swiftSuggestion = res ? res.swift : ''; flags.swiftMissing.push(r); }
      }
      // account number
      let acct = r.accountNumberRaw;
      r.acctHidden = HIDDEN_CHARS.test(acct); HIDDEN_CHARS.lastIndex = 0;
      if (r.acctHidden) { flags.hiddenChars.push(r); if (settings.stripHidden) acct = acct.replace(HIDDEN_CHARS, ''); }
      acct = acct.trim();
      r.account = acct;
      const plain = acct.replace(HIDDEN_CHARS, '');
      if (!r.isWallet && !/^\d+$/.test(plain) && !/^EG\d{27}$/.test(plain)) flags.acctFormat.push(r);
      if (r.accountNumberIsNumber && plain.length > 15) flags.acctNumeric.push(r);
      // names
      r.creditorName = cleanName(r.holderRaw, symbols);
      if (r.creditorName !== r.holderRaw.trim()) flags.namesCleaned.push(r);
      if (!r.amountOk) flags.badAmount.push(r);
      if (r.amountExtra) flags.extraDecimals.push(r);
      r.comment = `${r.mid}/${r.accountId}`;
    }

    /* --- IPN today: the scheduled group (Haram El Hamam + MIDs kept for IPN days) when IPN is on, plus MIDs added for today only --- */
    const ipnGroup = new Set((settings.ipn.mids || []).map(m => String(m).toUpperCase()));
    const ipnExtra = new Set((settings.ipn.extra || []).map(e => String(e && e.mid ? e.mid : e).toUpperCase()));
    const ipnAdds = new Set((daily.ipnAdditions || []).map(m => String(m).toUpperCase()));
    const ipnAuto = ipnFor(date, cal);
    const ipnActive = daily.ipnOverride === null || daily.ipnOverride === undefined ? ipnAuto.active : !!daily.ipnOverride;
    // the day is paid either as two batches (morning Batch One + Batch Two) or all at once (batch 3)
    const allMode = daily.mode === 'all';
    const allBank = ['NBE', 'BM', 'BOTH'].includes(daily.allBank) ? daily.allBank : null;

    /* --- batch membership: priority list + Meeza cards (account starts with 507…) + every wallet; IPN rows go out in the morning too --- */
    const prio = new Set((settings.priority || []).map(p => p.mid.toUpperCase()));
    for (const m of daily.additions || []) prio.add(m.toUpperCase());
    const cardPrefixes = cardPrefixList(settings.cardPrefixes === undefined ? ['507'] : settings.cardPrefixes);
    for (const r of records) {
      const K = r.mid.toUpperCase();
      r.isPriority = prio.has(K);
      r.isIpn = ipnAdds.has(K) || (ipnActive && (ipnGroup.has(K) || ipnExtra.has(K)));
      r.ipnKind = !r.isIpn ? '' : ipnGroup.has(K) ? 'group' : 'extra';
      const digits = r.accountNumberRaw.replace(HIDDEN_CHARS, '').replace(/[\s-]/g, '');
      r.isCard = !r.isWallet && cardPrefixes.some(p => digits.startsWith(p));
      // the group decides the order of the Tool sheet: priority (and IPN merchants), then cards, then wallets
      r.group = r.isCard ? 'card' : (r.isPriority || r.isIpn) ? 'priority' : r.isWallet ? 'wallet' : '';
      r.batch = allMode ? 3 : r.group ? 1 : 2;
      r.hash16 = r.recordHash ? r.recordHash.slice(0, 16) : '';
    }

    /* --- history: rows already put in downloaded bank sheets --- */
    const hashLog = new Map(), accLog = new Map();
    for (const h of history) {
      if (h.h) { if (!hashLog.has(h.h)) hashLog.set(h.h, []); hashLog.get(h.h).push(h); }
      if (h.d === date && h.a) { const k = String(h.a).toUpperCase(); if (!accLog.has(k)) accLog.set(k, []); accLog.get(k).push(h); }
    }
    const fileHashes = new Set(records.map(r => r.hash16).filter(Boolean));
    const loggedToday = { B1: new Map(), B2: new Map(), B3: new Map() };
    for (const h of history) if (h.d === date && loggedToday[h.b]) loggedToday[h.b].set(h.h, h.t || '');
    for (const r of records) {
      r.history = null;
      const hs = r.hash16 ? (hashLog.get(r.hash16) || []) : [];
      const otherDay = hs.find(e => e.d !== date);
      const otherBatch = hs.find(e => e.d === date && e.b !== 'B' + r.batch);
      if (otherDay) r.history = { kind: 'day', at: otherDay };
      else if (otherBatch) r.history = { kind: 'batch', at: otherBatch };
      else if (!hs.length) {
        const as = r.accountId ? (accLog.get(r.accountId.toUpperCase()) || []).filter(e => !fileHashes.has(e.h)) : [];
        if (as.length) r.history = { kind: 'acc', at: as[0] };
      }
    }

    /* --- duplicate structure inside the file: an Account ID is paid once a day --- */
    const dupKey = (r) => r.accountId ? r.accountId.toUpperCase() : (r.recordHash ? 'ROW:' + r.recordHash : '');
    const wasLogged = (r) => !!(r.hash16 && loggedToday['B' + r.batch] && loggedToday['B' + r.batch].has(r.hash16));
    // which copy is paid: a valid amount first, then a row not held by history, then the copy already in a downloaded sheet, then file order
    const firstPaid = (a, b) => (b.amountOk - a.amountOk) || (!!a.history - !!b.history) || (wasLogged(b) - wasLogged(a)) || (a.idx - b.idx);
    const byAcc = new Map(), byHash = new Map();
    for (const r of records) {
      const k = dupKey(r);
      if (k) { if (!byAcc.has(k)) byAcc.set(k, []); byAcc.get(k).push(r); }
      if (r.recordHash) { if (!byHash.has(r.recordHash)) byHash.set(r.recordHash, []); byHash.get(r.recordHash).push(r); }
    }
    for (const r of records) { r.dupAccount = false; r.dupHash = false; r.dupRank = 0; }
    for (const list of byAcc.values()) if (list.length > 1) list.slice().sort(firstPaid).forEach((r, i) => { r.dupAccount = true; r.dupRank = i; });
    for (const list of byHash.values()) if (list.length > 1) list.slice().sort(firstPaid).forEach((r, i) => { r.dupHash = true; r.dupRank = Math.max(r.dupRank, i); });

    /* --- pay / hold --- */
    for (const r of records) {
      let pay = true, why = '';
      if (!r.amountOk) { pay = false; why = 'invalid amount'; }
      else if (r.history) {
        pay = false;
        why = r.history.kind === 'day' ? `already processed for ${dateLabel(r.history.at.d)}`
          : r.history.kind === 'batch' ? `already in ${BATCH_NAME[r.history.at.b] || 'other'} sheets (${r.history.at.t || 'earlier'})`
          : `Account ID already paid today from another file (${r.history.at.t || 'earlier'})`;
      }
      else if ((r.dupAccount || r.dupHash) && r.dupRank > 0) { pay = false; why = r.accountId ? 'repeated Account ID' : 'repeated row'; }
      r.defaultPay = pay; r.holdReason = why;
      if (daily.rowPay && Object.prototype.hasOwnProperty.call(daily.rowPay, r.idx)) r.pay = !!daily.rowPay[r.idx];
      else r.pay = pay;
      if (!r.amountOk) r.pay = false;
    }
    const active = records.filter(r => r.pay);
    const held = records.filter(r => !r.pay);

    /* --- manual rows; one can be taken out of a merchant's payout (the merchant's row is paid the rest) --- */
    const manual = (daily.manual || []).map(m => ({
      manual: true, id: m.id, target: m.target, mid: (m.mid || '').trim(), merchantName: (m.merchantName || '').trim(),
      creditorName: cleanName(m.beneficiary || '', symbols), account: (m.account || '').trim(), swift: (m.swift || '').trim().toUpperCase(),
      cents: m.cents || 0, payCents: m.cents || 0, comment: (m.comment || '').trim(), deductFrom: String(m.deductFrom || '').trim().toUpperCase(),
      batch: allMode ? 3 : (m.target === 'b1' || m.target === 'nbe1') ? 1 : 2, isWallet: false
    }));
    for (const r of records) r.deduct = 0;
    for (const m of manual) {
      if (!m.deductFrom) continue;
      const rows = active.filter(r => r.mid.toUpperCase() === m.deductFrom);
      if (rows.length !== 1) { m.deductError = rows.length ? `${m.deductFrom} has ${rows.length} rows today` : `${m.deductFrom} is not paid in today's file`; continue; }
      const t = rows[0];
      if (t.cents - t.deduct - m.cents <= 0) { m.deductError = `the amount is more than ${m.deductFrom}'s payout`; continue; }
      t.deduct += m.cents; m.deductRow = t;
      if (!m.merchantName) m.merchantName = t.merchantName;
      if (!m.mid) m.mid = t.mid;
    }
    for (const r of records) r.payCents = r.cents - r.deduct;
    const manualFor = (t) => manual.filter(m => m.target === t);

    const byAmountDesc = (a, b) => (b.payCents - a.payCents) || (a.idx - b.idx);
    const byTransferDesc = (a, b) => (b.cents - a.cents) || (a.idx - b.idx);
    const b1 = active.filter(r => r.batch === 1);
    const b2all = active.filter(r => r.batch === 2);
    const all = active.filter(r => r.batch === 3);
    const ipnRows = active.filter(r => r.isIpn).sort(byAmountDesc);
    const b1Bank = daily.b1Bank === 'NBE' || daily.b1Bank === 'BM' ? daily.b1Bank : null;
    const b1Rows = b1.filter(r => !r.isIpn).sort(byAmountDesc);
    const b2 = b2all.filter(r => !r.isIpn);
    const nbeAmt = daily.nbeAmount, bmAmt = daily.bmAmount;
    const has = (v) => v !== null && v !== undefined;
    // NBE takes the forced rows first, then other banks from the largest amount down while they fit; the rest goes to BM.
    // With only a BM balance, BM is filled first the same way and NBE takes the rest.
    function greedySplit(forcedRows, others, mNbe, mBm) {
      const out = { ready: false, mode: null, nbe: [], bm: [], gap: 0, nbeShort: 0, bmShort: 0 };
      if (has(nbeAmt)) {
        out.ready = true; out.mode = 'nbe';
        let room = nbeAmt - sumPay(forcedRows) - sumPay(mNbe);
        const sel = [], rest = [];
        for (const r of others) { if (r.payCents <= room) { sel.push(r); room -= r.payCents; } else rest.push(r); }
        out.nbe = forcedRows.concat(sel).sort(byAmountDesc);
        out.bm = rest;
        if (room < 0) { out.nbeShort = -room; out.gap = 0; } else out.gap = room;
        if (has(bmAmt)) { const need = sumPay(out.bm) + sumPay(mBm); if (need > bmAmt) out.bmShort = need - bmAmt; }
      } else if (has(bmAmt)) {
        out.ready = true; out.mode = 'bm';
        let room = bmAmt - sumPay(mBm);
        const sel = [], rest = [];
        for (const r of others) { if (r.payCents <= room) { sel.push(r); room -= r.payCents; } else rest.push(r); }
        out.bm = sel;
        out.nbe = forcedRows.concat(rest).sort(byAmountDesc);
        out.gap = Math.max(room, 0);
      }
      return out;
    }

    /* --- Batch Two split (wallets and NBE/BM accounts always through NBE) --- */
    const forcedRows = b2.filter(r => r.isWallet || forced.has(String(r.swift).toUpperCase()));
    const forcedSet = new Set(forcedRows);
    const others = b2.filter(r => !forcedSet.has(r)).sort(byAmountDesc);
    const mNbe2 = allMode ? [] : manualFor('nbe2'), mBm2 = allMode ? [] : manualFor('bm2');
    const split = greedySplit(forcedRows, others, mNbe2, mBm2);
    for (const r of b2) r.bank = split.ready ? (split.nbe.includes(r) ? 'NBE' : 'BM') : null;
    for (const r of b1) r.bank = r.isIpn ? 'IPN' : b1Bank;
    for (const r of b2all) if (r.isIpn) r.bank = 'IPN';

    /* --- All Batch: the whole file at once, from NBE only, BM only, or both (NBE/BM accounts through NBE, wallets like any other row) --- */
    const allRows = all.filter(r => !r.isIpn);
    const allForced = allBank === 'BOTH' ? allRows.filter(r => forced.has(String(r.swift).toUpperCase())) : [];
    const allForcedSet = new Set(allForced);
    const allOthers = allRows.filter(r => !allForcedSet.has(r)).sort(byAmountDesc);
    const mAll = allMode ? manual : [];
    const mAllNbe = allBank === 'NBE' ? mAll : allBank === 'BOTH' ? mAll.filter(m => m.target !== 'bm2') : [];
    const mAllBm = allBank === 'BM' ? mAll : allBank === 'BOTH' ? mAll.filter(m => m.target === 'bm2') : [];
    let allSplit = { ready: false, mode: null, nbe: [], bm: [], gap: 0, nbeShort: 0, bmShort: 0 };
    if (allMode && allBank === 'NBE') allSplit = { ready: true, mode: 'single', nbe: allRows.slice().sort(byAmountDesc), bm: [], gap: 0, nbeShort: 0, bmShort: 0 };
    else if (allMode && allBank === 'BM') allSplit = { ready: true, mode: 'single', nbe: [], bm: allRows.slice().sort(byAmountDesc), gap: 0, nbeShort: 0, bmShort: 0 };
    else if (allMode && allBank === 'BOTH') allSplit = greedySplit(allForced, allOthers, mAllNbe, mAllBm);
    if (allMode && allBank !== 'BOTH' && allBank) {
      const bal = allBank === 'NBE' ? nbeAmt : bmAmt, need = sumPay(allRows) + sumPay(mAll);
      if (has(bal)) { if (need > bal) allSplit[allBank === 'NBE' ? 'nbeShort' : 'bmShort'] = need - bal; else allSplit.gap = bal - need; }
    }
    allSplit.forced = allForced; allSplit.others = allOthers;
    for (const r of allRows) r.bank = allSplit.ready ? (allSplit.nbe.includes(r) ? 'NBE' : 'BM') : null;
    for (const r of all) if (r.isIpn) r.bank = 'IPN';

    /* --- repeated Account IDs (the duplicate key: one bank account of one merchant) --- */
    const normAcct = (x) => String(x || '').replace(HIDDEN_CHARS, '').replace(/[\s-]/g, '').toUpperCase();
    // an approval names the exact rows it covers; any change to them needs a new approval
    const rowSig = (rows) => rows.map(r => r.manual ? 'm:' + r.id : (r.hash16 || 'i' + r.idx)).sort().join(',');
    const approvedFor = (k, sig) => !!(daily.approved && daily.approved[k] === sig);
    const repeats = [];
    for (const [key, rows] of byAcc) {
      if (rows.length < 2) continue;
      const paidRows = rows.filter(r => r.pay), sig = rowSig(paidRows), twice = paidRows.length > 1;
      const approved = twice && approvedFor(key, sig);
      repeats.push({ key, kind: 'account', acc: rows[0].accountId, label: rows[0].accountId || rows[0].mid, mid: rows[0].mid, name: rows[0].merchantName,
        rows: rows.slice().sort(firstPaid), paid: paidRows.length, sig, approved, pending: twice && !approved });
    }
    // a manual transfer to an account number that the file (or another manual row) already pays
    const byNumber = new Map();
    for (const r of active.concat(manual)) { const n = normAcct(r.account); if (!n) continue; if (!byNumber.has(n)) byNumber.set(n, []); byNumber.get(n).push(r); }
    for (const [n, rows] of byNumber) {
      if (rows.length < 2 || !rows.some(r => r.manual)) continue;
      const fileRow = rows.find(r => !r.manual), sig = rowSig(rows), approved = approvedFor('acct:' + n, sig);
      repeats.push({ key: 'acct:' + n, kind: 'manual', acc: fileRow ? fileRow.accountId : '', label: rows[0].account, mid: (fileRow || rows[0]).mid,
        name: fileRow ? fileRow.merchantName : (rows[0].merchantName || rows[0].creditorName), rows: rows.filter(r => r.manual).concat(rows.filter(r => !r.manual)),
        paid: rows.length, sig, approved, pending: !approved });
    }
    const repRank = (g) => g.pending ? 0 : g.paid < 2 ? 1 : 2;
    repeats.sort((a, b) => (repRank(a) - repRank(b)) || a.label.localeCompare(b.label));
    // merchants with more than one Account ID: normal, listed for information only (held rows stay listed so they can be ticked back)
    const midGroups = new Map();
    for (const r of records) {
      const k = r.mid.toUpperCase();
      if (!midGroups.has(k)) midGroups.set(k, []);
      midGroups.get(k).push(r);
    }
    const multiAccount = [...midGroups.entries()]
      .filter(([, rows]) => new Set(rows.map(r => r.accountId.toUpperCase())).size > 1)
      .map(([mid, rows]) => ({ mid: rows[0].mid, rows: rows.slice().sort((a, b) => a.accountId.localeCompare(b.accountId) || a.idx - b.idx), name: rows[0].merchantName, accounts: new Set(rows.map(r => r.accountId.toUpperCase())).size }))
      .sort((a, b) => a.mid.localeCompare(b.mid));

    /* --- IPN info --- */
    // IPN merchants outside the Haram El Hamam group are named in the email; the file keeps the group's name when the group is in it
    const ipnGroupRows = ipnRows.filter(r => r.ipnKind === 'group'), ipnExtraRows = ipnRows.filter(r => r.ipnKind === 'extra');
    const extraNames = [...new Map(ipnExtraRows.map(r => [r.mid.toUpperCase(), r.merchantName || r.mid])).values()];
    const fileSafe = (s) => String(s).replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim();
    const ipn = {
      auto: ipnAuto.active, active: ipnActive, override: daily.ipnOverride ?? null, scheduled: ipnAuto.scheduled,
      shifted: !!(ipnAuto.active && ipnAuto.scheduled && ipnAuto.scheduled !== date),
      next: ipnActive ? null : nextIpn(date, cal), working: isWorkingDay(date, cal), rows: ipnRows,
      groupRows: ipnGroupRows, extraRows: ipnExtraRows, extraNames,
      label: ipnGroupRows.length || !ipnExtraRows.length ? (settings.ipn.label || 'IPN') : extraNames.length === 1 ? (fileSafe(extraNames[0]) || 'IPN') : 'IPN',
      emailLines: (ipnGroupRows.length ? [settings.ipn.emailName || settings.ipn.label || 'IPN'] : []).concat(extraNames).map(n => '- IPN ' + n)
    };

    /* --- AxisPay --- */
    const axis = { cents: daily.axisAmount || 0 };
    axis.fee = Math.round(axis.cents * (settings.axis.feeRate || 0) / 100);

    /* --- blocking --- */
    const pending = repeats.filter(g => g.pending);
    const missingSwiftActive = flags.swiftMissing.filter(r => r.pay);
    const blockFor = (rows) => {
      const set = new Set(rows);
      const reasons = [];
      const pend = pending.filter(g => g.rows.some(r => set.has(r)));
      if (pend.length) reasons.push(`${pend.length} repeated Account ID${pend.length > 1 ? 's' : ''} to approve`);
      const ms = missingSwiftActive.filter(r => set.has(r));
      if (ms.length) reasons.push(`${ms.length} missing SWIFT code${ms.length > 1 ? 's' : ''}`);
      const mm = rows.filter(r => r.manual && (!r.creditorName || !r.account || !r.swift || !(r.cents > 0)));
      if (mm.length) reasons.push('incomplete manual row');
      for (const m of rows.filter(r => r.manual && r.deductError)) reasons.push(`manual row: ${m.deductError}`);
      return reasons;
    };

    /* --- totals & reconciliation --- */
    const transferTotal = sum(records);
    const recon = {
      transferCount: records.length, transferTotal,
      b1Count: b1.length, b1Total: sum(b1), b2Count: b2all.length, b2Total: sum(b2all), allCount: all.length, allTotal: sum(all),
      heldCount: held.length, heldTotal: sum(held)
    };
    recon.ok = recon.b1Total + recon.b2Total + recon.allTotal + recon.heldTotal === transferTotal && recon.b1Count + recon.b2Count + recon.allCount + recon.heldCount === records.length;

    const allIpn = all.filter(r => r.isIpn);
    const files = {
      b1: allMode ? [] : manualFor('b1').concat(manualFor('nbe1'), b1Rows),
      ipn: ipnRows,
      tool1: b1.slice().sort((a, b) => (GROUP_RANK[a.group] - GROUP_RANK[b.group]) || byTransferDesc(a, b)),
      nbe2: split.ready ? mNbe2.concat(split.nbe) : [],
      bm2: split.ready ? mBm2.concat(split.bm) : [],
      tool2nbe: split.ready ? split.nbe.slice().sort(byTransferDesc) : [],
      tool2bm: split.ready ? split.bm.concat(b2all.filter(r => r.isIpn)).sort(byTransferDesc) : [],
      // All Batch: manual rows on top, then largest first; the Tool sheets carry IPN rows with the bank sheet they go out with
      allNbe: allSplit.ready ? mAllNbe.concat(allSplit.nbe) : [],
      allBm: allSplit.ready ? mAllBm.concat(allSplit.bm) : [],
      toolAllNbe: allSplit.ready ? allSplit.nbe.concat(allBank === 'NBE' ? allIpn : []).sort(byTransferDesc) : [],
      toolAllBm: allSplit.ready ? allSplit.bm.concat(allBank === 'NBE' ? [] : allIpn).sort(byTransferDesc) : []
    };
    const blocks = {
      b1: (b1Bank ? [] : ['Choose the bank for Batch One']).concat(blockFor(files.b1.concat(allMode ? [] : files.ipn).concat(b1))),
      b2: blockFor(b2all.concat(mNbe2, mBm2)),
      all: (allBank ? [] : ['Choose how to pay the All Batch']).concat(allBank === 'BOTH' && !allSplit.ready ? ['Type the NBE balance first'] : [], blockFor(all.concat(mAll)))
    };

    /* --- rows that joined a batch after its sheets were downloaded --- */
    const lateOf = (tag, rows) => {
      const log = loggedToday[tag];
      const inFile = [...log.keys()].filter(h => fileHashes.has(h));
      if (!inFile.length) return { downloaded: false, rows: [], at: '' };
      const at = inFile.map(h => log.get(h)).sort().pop() || '';
      return { downloaded: true, at, rows: rows.filter(r => r.hash16 && !log.has(r.hash16)) };
    };
    const late = { b1: lateOf('B1', b1), b2: split.ready ? lateOf('B2', b2all) : lateOf('B2', []), all: allSplit.ready ? lateOf('B3', all) : lateOf('B3', []) };

    return {
      date, dateLabel: date ? dateLabel(date) : '', dateLabelDot: date ? dateLabel(date, true) : '', weekday: date ? WEEKDAYS[weekday(date)] : '',
      today: input.today || todayIso(), records, active, held, b1, b2: b2all, b2split: b2, forcedRows, others, split, files, manual,
      repeats, pending, multiAccount, flags, ipn, axis, recon, blocks, late, b1Bank, allMode, allBank, all, allSplit
    };
  }

  /* ------------------------------------------------------------------ */
  /*  Output sheets                                                      */
  /* ------------------------------------------------------------------ */
  const C = (v, s) => (v === null || v === undefined || v === '') ? null : { v, s };
  const M = (cents, s) => ({ v: cents, s, money: true });

  function sheetNbe(rows) {
    return {
      sheetName: 'NBE', font: 'Calibri',
      cols: [12.33, 55.66, 30.78, 14.66, 17.55, 17.22, 17.33, 30.44],
      styles: { c: { h: 'center' }, m: { h: 'center', numFmt: 4 } },
      rows: [
        ['TransactionID', 'CreditorName', 'CreditorAccountNumber', 'CreditorBank', 'CreditorBankBranch', 'TransactionAmount', 'TransactionPurpose', 'Comments'].map(h => C(h, 'c')),
        ...rows.map(r => [null, C(r.creditorName, 'c'), C(r.account, 'c'), C(r.swift, 'c'), null, M(r.payCents ?? r.cents, 'm'), null, C(r.comment, 'c')])
      ]
    };
  }
  function sheetBm(rows) {
    const Y = 'FFFFFF00';
    return {
      sheetName: 'One', font: 'Calibri',
      cols: [11.55, 10.33, 9.78, 55, 30.78, 14.33, 17.55, 17.22, 17.33, 30.44, 5.44],
      styles: { c: { h: 'center' }, cy: { h: 'center', fill: Y }, hy: { h: 'center', fill: Y, numFmt: 4 }, ty: { h: 'center', fill: Y, numFmt: 49 }, my: { h: 'center', fill: Y, numFmt: 4 }, t: { h: 'center', numFmt: 49 } },
      rows: [
        [C('InstructionID', 'c'), C('EndtoEndId', 'c'), C('NationalID', 'c'), C('CreditorName', 'cy'), C('CreditorAccountNumber', 'cy'), C('CreditorBank', 'cy'), C('CreditorBankBranch', 'c'), C('TransactionAmount', 'hy'), C('TransactionPurpose', 'c'), C('Comments', 'c'), C('Email', 'c')],
        ...rows.map(r => [null, null, null, C(r.creditorName, 'ty'), C(r.account, 'ty'), C(r.swift, 'ty'), null, M(r.payCents ?? r.cents, 'my'), null, C(r.comment, 't'), null])
      ]
    };
  }
  function sheetBreakdown(rows) {
    return {
      sheetName: 'Balances', font: 'Calibri', cols: [15.33, 44.44, 14.66],
      styles: { c: { h: 'center' }, m: { h: 'center', numFmt: 4 } },
      rows: [['Merchant ID', 'Merchant Name', 'Amount'].map(h => C(h, 'c')), ...rows.map(r => [C(r.mid, 'c'), C(r.merchantName, 'c'), M(r.payCents ?? r.cents, 'm')])]
    };
  }
  function sheetTool(rows) {
    return {
      sheetName: 'Sheet1', font: 'Calibri',
      cols: [13.55, 28.33, 16.66, 11.66, 14.44, 26.89, 22.89, 53.44, 30.89, 14.89, 11.33, 11.78, 11.89, 18.66, 66],
      styles: { c: { h: 'center' }, m: { h: 'center', numFmt: 4 } },
      rows: [TRANSFER_HEADERS.map(h => C(h, 'c')), ...rows.map(r => r.raw.map((v, i) => {
        if (i === 3) return M(r.cents, 'm');
        if (i === 1) return C(r.merchantName, 'c');
        return C(toStr(v), 'c');
      }))]
    };
  }
  function sheetIpn(rows) {
    return {
      sheetName: 'Instant Bulk Payment', font: 'Calibri',
      cols: [31.33, 32.44, 20.66, 22.33, 21, 22.78, 14.33, 14.22, 5.78],
      styles: { t: { h: 'center', numFmt: 49 }, m: { h: 'center', numFmt: 4 } },
      rows: [
        ['BeneficiaryName', 'BeneficiaryAccount/IBANNumber', 'BeneficiaryCardNumber', 'BeneficiaryWalletNumber', 'BeneficiaryAccountBank', 'BeneficiaryBankSwiftCode', 'TransferAmount', 'PaymentReason', 'Banks'].map(h => C(h, 't')),
        ...rows.map(r => [C(r.creditorName, 't'), r.isWallet ? null : C(r.account, 't'), null, r.isWallet ? C(r.account, 't') : null, null, C(r.swift, 't'), M(r.payCents ?? r.cents, 'm'), C('Transfer', 't'), null])
      ]
    };
  }
  function sheetAxis(axisCfg, cents) {
    return {
      sheetName: 'Sheet1', font: 'Calibri', cols: [9.44, 30, 21, 14, 17.55, 16.78, 9.78, 5.44],
      styles: { t: { h: 'center', numFmt: 49 }, m: { h: 'center', numFmt: 4 } },
      rows: [
        ['NationalID', 'CreditorName', 'CreditorAccountNumber', 'CreditorBank', 'CreditorBankBranch', 'TransactionAmount', 'Comments', 'Email'].map(h => C(h, 't')),
        [null, C(axisCfg.name, 't'), C(axisCfg.account, 't'), C(axisCfg.swift, 't'), null, M(cents, 'm'), null, null]
      ]
    };
  }
  function sheetPriority(list) {
    return {
      sheetName: 'Sheet1', font: 'Calibri', cols: [18, 44], styles: { c: {} },
      rows: [[C('mid', 'c'), C('store name', 'c')], ...list.map(p => [C(p.mid, 'c'), C(p.name, 'c')])]
    };
  }

  /** File names, following the existing daily naming. */
  function fileNames(dl, ipnLabel, b1Bank) {
    const B = b1Bank || 'Bank';
    return {
      b1: `${B} Settlement ${dl} Batch One.xlsx`,
      bd1: `${B} Breakdown ${dl} Batch One.xlsx`,
      tool1: `Tool Batch One ${B} ${dl}.xlsx`,
      ipn: `${ipnLabel} ${dl} Batch IPN.xlsx`,
      ipnbd: `${ipnLabel} ${dl} BD IPN.xlsx`,
      axis: `Axispay transfer ${dl}.xlsx`,
      nbe2: `NBE Settlement ${dl} Batch Two.xlsx`,
      bd2: `NBE Breakdown ${dl} Batch Two.xlsx`,
      bm2: `BM Settlement ${dl} Batch Two.xlsx`,
      bmbd2: `BM Breakdown ${dl} Batch Two.xlsx`,
      tool2nbe: `Tool Batch Two NBE ${dl}.xlsx`,
      tool2bm: `Tool Batch Two BM ${dl}.xlsx`,
      allNbe: `NBE Settlement ${dl} All Batch.xlsx`,
      allNbeBd: `NBE Breakdown ${dl} All Batch.xlsx`,
      allBm: `BM Settlement ${dl} All Batch.xlsx`,
      allBmBd: `BM Breakdown ${dl} All Batch.xlsx`,
      toolAllNbe: `Tool All Batch NBE ${dl}.xlsx`,
      toolAllBm: `Tool All Batch BM ${dl}.xlsx`
    };
  }

  function amountWords(c) {
    if (c % 100000000 === 0) return (c / 100000000) + 'M';
    return fmtMoney(c).replace(/\.00$/, '');
  }

  return {
    readXlsx, writeXlsx, zip, parseTransfer, parsePriority, analyze, buildSwiftResolver,
    sheetNbe, sheetBm, sheetBreakdown, sheetTool, sheetIpn, sheetAxis, sheetPriority, fileNames,
    fmtMoney, parseCents, sum, sumPay, dateLabel, todayIso, addDays, weekday, ipnFor, nextIpn, isWorkingDay,
    normBank, cleanName, amountWords, cardPrefixList, WEEKDAYS, MONTHS, TRANSFER_HEADERS
  };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = MSCore;

