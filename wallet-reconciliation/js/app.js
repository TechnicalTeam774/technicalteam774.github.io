
(function(){
  "use strict";
  var docs = [], batch = null, seq = 0;

  /* ---------- providers ---------- */
  var PROVIDERS = {
    orange:   { label:'Orange',   slug:'Orange',   brand:'Orange Wallet',
                mid:'10623877212', name:'Kashier Payment Solutions', keyword:'ORANGE',
                basis:'value-1', tol:'20' },
    etisalat: { label:'Etisalat', slug:'Etisalat', brand:'Etisalat Wallet',
                mid:'10945831384', name:'Kashier', keyword:'GEFU', basis:'description', tol:'1' }
  };
  var PROV_KEY = 'wallet-recon-provider';
  var CONF_KEY = 'wallet-recon-settings-v1';
  var provider = 'orange';
  var SETTING_IDS = ['f-hol','f-refund','f-sort','f-mdr','f-key','f-tol','f-basis','f-cur',
                     'f-mname','f-mnum','f-a1','f-a2'];

  function P(){ return PROVIDERS[provider]; }

  function loadConf(){
    try{ return JSON.parse(window.localStorage.getItem(CONF_KEY)) || {}; }catch(e){ return {}; }
  }
  function saveConf(){
    var all = loadConf(), one = {};
    SETTING_IDS.forEach(function(id){ one[id] = $(id).value; });
    all[provider] = one;
    try{ window.localStorage.setItem(CONF_KEY, JSON.stringify(all)); }catch(e){}
  }
  function applyConf(){
    var saved = loadConf()[provider];
    if(saved){
      SETTING_IDS.forEach(function(id){ if(saved[id] !== undefined) $(id).value = saved[id]; });
    } else {
      $('f-key').value = P().keyword;
      $('f-mnum').value = P().mid;
      $('f-mname').value = P().name;
      $('f-basis').value = P().basis;
      $('f-tol').value = P().tol;
    }
    $('f-stmt').value = '';
  }
  function setProvider(k, opts){
    opts = opts || {};
    if(!PROVIDERS[k] || k === provider) return;
    saveConf();
    var dropped = 0;
    if(!opts.keepDocs){        // reports belong to one provider — never mix them
      dropped = docs.length;
      docs = [];
    }
    provider = k;
    try{ window.localStorage.setItem(PROV_KEY, k); }catch(e){}
    Array.prototype.forEach.call(document.querySelectorAll('[data-prov]'), function(b){
      b.setAttribute('aria-pressed', String(b.dataset.prov === k));
    });
    applyConf();
    $('foot-prov').innerHTML = P().label + ' · join key <code>AMS.Original_Trancation = Report.System Reference</code>';
    renderRail();
    run();
    if(typeof renderLog === 'function') renderLog();
    if(opts.quiet) return;
    setStatus('Switched to ' + P().label + '. Its own settings and log entries are now in view.' +
      (dropped ? ' The ' + plural(dropped, 'file') + ' already loaded were cleared, since reports belong to one provider.' : ''));
  }
  var $ = function(id){ return document.getElementById(id); };
  var fmt2 = function(n){
    n = n || 0;
    if(Math.abs(n) < 0.005) n = 0;                 // never print a signed zero
    return n.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
  };
  var fmtI = function(n){ return (n||0).toLocaleString('en-US'); };
  var esc = function(s){ return String(s==null?'':s).replace(/[&<>"]/g,function(c){
    return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]; }); };

  function setStatus(m, err){ var s=$('status'); s.textContent=m; s.className='status'+(err?' err':''); }
  function busy(on){ $('prog').className='bar-progress'+(on?' on':''); }

  /* ---------- intake ---------- */
  function addFiles(list){
    var arr = Array.prototype.slice.call(list);
    if(!arr.length) return;
    busy(true); setStatus('Reading ' + arr.length + ' file(s)…');
    var pending = arr.length, bad = [];
    function done(){ if(--pending === 0) finish(bad); }

    arr.forEach(function(file){
      ingest(file).then(done).catch(function(e){
        bad.push(file.name + ' — ' + (e.message || 'could not be read')); done();
      });
    });
  }

  /* read one file, optionally forcing what it should be treated as */
  function ingest(file, forced){
    if(/\.xlsx$/i.test(file.name)){
      return file.arrayBuffer().then(function(buf){ return addWorkbook(file, new Uint8Array(buf), forced); });
    }
    return file.text().then(function(text){
      var rows = parseCSV(text);
      if(rows.length < 2) throw new Error('the file has no data rows');
      var kind = forced || detectShape(rows);
      if(!kind) throw new Error(describeUnknown(rows));
      return storeRows(file, kind, rows, true);
    });
  }

  /* what kind of report is this? decided on the columns, not the file name */
  var SHAPES = [
    { kind:'ams', min:4, marks:[[3,['original_trancation']],[2,['mdr']],[2,['net_amount']],[1,['consumer_amount','cr_dr']]] },
    { kind:'tr',  min:4, marks:[[3,['system reference']],[2,['networkreference']],[2,['mobile']],[1,['urn','payer scheme name']]] },
    { kind:'rec', min:4, marks:[[3,['transaction net value','trans. net value']],[2,['statement date']],
                                [1,['transaction date','tran. date']],[1,['merchant number','merchant name']]] },
    { kind:'bank',min:4, marks:[[2,['description','narrative','details','transaction details','remarks']],
                                [3,['debit/credit','dr/cr','debit credit','cr/dr','type of transaction']],
                                [3,['debit','credit']],[2,['value date','value dt']],
                                [1,['balance','running balance']],[1,['amount','transaction amount']]] }
  ];
  function normCell(c){ return String(c == null ? '' : c).replace(/\s+/g,' ').trim().toLowerCase(); }
  function scoreRow(cells, shape){
    var total = 0;
    shape.marks.forEach(function(m){
      var weight = m[0], names = m[1];
      if(names.length > 1 && weight === 3 && names[0] === 'debit'){
        if(cells.indexOf('debit') >= 0 && cells.indexOf('credit') >= 0) total += weight;
        return;
      }
      for(var i = 0; i < names.length; i++) if(cells.indexOf(names[i]) >= 0){ total += weight; return; }
    });
    return total;
  }
  function detectShape(rows){
    var best = null, bestScore = 0;
    var n = Math.min(rows.length, 80);
    for(var i = 0; i < n; i++){
      var cells = (rows[i] || []).map(normCell);
      if(!cells.length) continue;
      for(var k = 0; k < SHAPES.length; k++){
        var sc = scoreRow(cells, SHAPES[k]);
        if(sc >= SHAPES[k].min && sc > bestScore){ bestScore = sc; best = SHAPES[k].kind; }
      }
    }
    return best;
  }
  function describeUnknown(rows){
    var head = null, n = Math.min(rows.length, 80);
    for(var i = 0; i < n; i++){
      var cells = (rows[i] || []).filter(function(c){ return normCell(c); });
      if(cells.length >= 3){ head = cells; break; }
    }
    return 'the columns were not recognised' +
      (head ? ' — found: ' + head.slice(0, 8).map(normCell).join(', ') : '') +
      '. Use the dropdown on the file to set what it is.';
  }

  /* build the parsed document first; only swap it in once it parses cleanly,
     so a wrong role choice never loses the file */
  function storeRows(file, kind, rows, isText){
    var base = { id: ++seq, name: file.name, size: file.size, file: file }, doc;
    if(kind === 'ams' || kind === 'tr'){
      if(!isText) throw new Error('the AMS and transaction reports must be the .csv files as exported');
      var rep = readReport(rows);
      if(!rep.data.length) throw new Error('no transactions could be read');
      doc = Object.assign(base, { role: kind, day: rep.day, rep: rep });
    } else if(kind === 'bank'){
      var bank = readBankStatement(rows, bankOptions());
      doc = Object.assign(base, { role: 'bank', rows: rows, bank: bank, day: '' });
    } else {
      var acc = recAccumulator();
      rows.forEach(acc.push);
      var rec = acc.finish();
      if(!rec.days.length) throw new Error('no transaction dates could be read from the sheet');
      doc = Object.assign(base, { role: 'rec', rec: rec, day: rec.days[0], days: rec.days });
    }
    docs = docs.filter(function(d){ return d.name !== file.name; });
    docs.push(doc);
  }

  /* work out whether a workbook is the bank statement or the reconciliation sheet */
  function addWorkbook(file, bytes, forced){
    return readSheet(bytes, { maxRows: 80 }).then(function(peek){
      var kind = forced || detectShape(peek.rows);
      if(!kind) throw new Error(describeUnknown(peek.rows));
      if(kind === 'ams' || kind === 'tr')
        throw new Error('the AMS and transaction reports must be the .csv files as exported, not .xlsx');
      if(kind === 'bank'){
        return readSheet(bytes).then(function(full){
          var bank = readBankStatement(full.rows, bankOptions());
          var doc = { id: ++seq, name: file.name, size: file.size, role: 'bank',
                      rows: full.rows, bank: bank, day: '', file: file };
          docs = docs.filter(function(d){ return d.name !== file.name; });
          docs.push(doc);
        });
      }
      var acc = recAccumulator();
      return readSheet(bytes, { onRow: acc.push }).then(function(){
        var rec = acc.finish();
        if(!rec.days.length) throw new Error('no transaction dates could be read from the sheet');
        var doc = { id: ++seq, name: file.name, size: file.size, role: 'rec',
                    rec: rec, day: rec.days[0], days: rec.days, file: file };
        docs = docs.filter(function(d){ return d.name !== file.name; });
        docs.push(doc);
      });
    });
  }

  function bankOptions(){
    return { keyword: $('f-key').value.trim(), dateBasis: $('f-basis').value };
  }
  function finish(bad){
    busy(false); renderRail();
    var guess = detectProvider();
    if(guess && guess !== provider){
      setProvider(guess, { keepDocs: true, quiet: true });
      bad.unshift('These reports belong to ' + P().label + ', so the tool switched over.');
    } else {
      run();
    }
    if(bad.length) setStatus(bad.join(' · '), true);
  }

  /* which provider do the loaded reports belong to? */
  function detectProvider(){
    var seen = {};
    docs.forEach(function(d){
      if(d.role !== 'ams' && d.role !== 'tr') return;
      var m = reportMid(d.rep);
      if(m) seen[m] = 1;
    });
    var hit = '';
    Object.keys(PROVIDERS).forEach(function(k){ if(seen[PROVIDERS[k].mid]) hit = k; });
    return hit;
  }

  var drop = $('drop');
  drop.addEventListener('click', function(){ $('picker').click(); });
  ['dragenter','dragover'].forEach(function(e){
    drop.addEventListener(e, function(ev){ ev.preventDefault(); drop.classList.add('over'); }); });
  ['dragleave','drop'].forEach(function(e){
    drop.addEventListener(e, function(){ drop.classList.remove('over'); }); });
  drop.addEventListener('drop', function(ev){ ev.preventDefault(); addFiles(ev.dataTransfer.files); });
  document.addEventListener('dragover', function(e){ e.preventDefault(); });
  document.addEventListener('drop', function(e){ e.preventDefault(); });
  $('picker').addEventListener('change', function(e){ addFiles(e.target.files); e.target.value=''; });

  function renderRail(){
    var rail = $('rail');
    if(!docs.length){ rail.style.display='none'; drop.classList.remove('compact');
      drop.querySelector('h2').textContent='Drop the AMS and Transaction reports here'; return; }
    rail.style.display=''; drop.classList.add('compact');
    drop.querySelector('h2').textContent='Drop more reports here';
    docs.sort(function(a,b){ return a.day<b.day?-1:a.day>b.day?1:(a.role<b.role?-1:1); });
    var ROLES = [['ams','AMS report'],['tr','Transaction report'],['bank','Bank statement'],['rec','Reconciliation sheet']];
    rail.innerHTML = docs.map(function(d){
      var span;
      if(d.role==='bank') span = d.bank.matched + ' matching lines';
      else if(d.role==='rec') span = d.days.length>1 ? d.days[0]+' → '+d.days[d.days.length-1] : d.day;
      else span = d.rep.days.length>1 ? d.rep.days[0]+' → '+d.rep.days[d.rep.days.length-1] : d.day;
      var opts = ROLES.map(function(r){
        return '<option value="'+r[0]+'"'+(r[0]===d.role?' selected':'')+'>'+r[1]+'</option>'; }).join('');
      return '<span class="chip"><select class="role-pick" data-role="'+d.id+'" title="Change what this file is">'+opts+'</select>'+
        '<span class="dy">'+esc(span)+'</span>'+
        '<span class="nm" title="'+esc(d.name)+'">'+esc(d.name)+'</span>'+
        '<button class="x" data-rm="'+d.id+'" title="Remove this file">×</button></span>';
    }).join('') + '<button class="add" id="add-more">Add files</button>';
    $('add-more').addEventListener('click', function(){ $('picker').click(); });
    Array.prototype.forEach.call(rail.querySelectorAll('[data-rm]'), function(b){
      b.addEventListener('click', function(){
        docs = docs.filter(function(d){ return d.id !== +b.dataset.rm; });
        renderRail(); run();
      });
    });
    Array.prototype.forEach.call(rail.querySelectorAll('[data-role]'), function(sel){
      sel.addEventListener('change', function(){
        var d = docs.filter(function(x){ return x.id === +sel.dataset.role; })[0];
        if(!d || !d.file) return;
        busy(true); setStatus('Re-reading ' + d.name + '…');
        ingest(d.file, sel.value).then(function(){
          busy(false); setStatus(''); renderRail(); run();
        }).catch(function(e){
          busy(false); renderRail();
          setStatus(d.name + ' — ' + (e.message || 'could not be read as that'), true);
        });
      });
    });
  }

  /* ---------- settings ---------- */
  ['f-stmt'].concat(SETTING_IDS).forEach(function(id){
    $(id).addEventListener('change', function(){ saveConf(); run(); });
  });
  Array.prototype.forEach.call(document.querySelectorAll('[data-prov]'), function(b){
    b.addEventListener('click', function(){ setProvider(b.dataset.prov); });
  });
  function options(){
    return {
      merchantName: $('f-mname').value.trim(), merchantAddress1: $('f-a1').value.trim(),
      merchantAddress2: $('f-a2').value.trim(), merchantNumber: $('f-mnum').value.trim(),
      currency: $('f-cur').value.trim() || 'EGP',
      holidays: $('f-hol').value.split(/[,;\s]+/).filter(Boolean),
      sort: $('f-sort').value, refundCardHolder: $('f-refund').value,
      absCommission: $('f-mdr').value === 'abs', expectMid: $('f-mnum').value.trim(),
      statementDate: $('f-stmt').value
    };
  }

  /* ---------- run ---------- */
  function run(){
    batch = null;
    ['dl-all','dl-var','copy-refs'].forEach(function(id){ $(id).disabled = true; });
    $('dl-note').textContent = '';
    renderBank();
    if(!docs.filter(function(d){ return d.role==='ams'||d.role==='tr'; }).length){
      $('band').style.display='none'; $('notices').innerHTML='';
      $('days-table').innerHTML='<tbody><tr><td class="empty">No days loaded yet.</td></tr></tbody>';
      $('exc-table').innerHTML='<tbody><tr><td class="empty">No exceptions found.</td></tr></tbody>';
      $('tab-exc').textContent='';
      if(!docs.length) setStatus('Load one or more pairs of reports to begin.');
      else setStatus('');
      return;
    }
    var parts = {}, clashes = [];
    docs.filter(function(d){ return d.role==='ams' || d.role==='tr'; }).forEach(function(d){
      d.rep.days.forEach(function(day){
        var slot = parts[day] = parts[day] || {label:day, ams:[], tr:[], src:{ams:[],tr:[]}};
        slot[d.role].push(sliceDay(d.rep, day));
        slot.src[d.role].push(d.name);
      });
    });
    var byDay = {}, carried = [];
    Object.keys(parts).forEach(function(day){
      var slot = parts[day], out = { label: day };
      ['ams','tr'].forEach(function(role){
        if(!slot[role].length) return;
        var key = role === 'ams' ? 'Original_Trancation' : 'System Reference';
        out[role] = slot[role].length === 1 ? slot[role][0] : mergeSlices(slot[role], key);
        if(slot[role].length > 1){
          var late = out[role].sources.filter(function(x){ return x.fileDay && x.fileDay !== day && x.rows; });
          late.forEach(function(x){
            carried.push(plural(x.rows, 'transaction') + ' dated ' + day + ' were found in the ' +
              x.fileDay + ' ' + (role==='ams'?'settlement':'transaction') + ' report and counted against ' + day + '.');
          });
        }
      });
      byDay[day] = out;
    });
    var pairs = [], lonely = [];
    Object.keys(byDay).sort().forEach(function(k){
      var p = byDay[k];
      if(p.ams && p.tr) pairs.push(p);
      else lonely.push(k + ' (' + (p.ams ? 'Transaction Report' : 'AMS report') + ' missing)');
    });
    if(!pairs.length){
      $('band').style.display='none';
      setStatus('Waiting for the matching report — ' + lonely.join(', '), true);
      return;
    }
    busy(true); setStatus('Matching ' + pairs.length + ' day(s) on the reference key…');
    setTimeout(function(){
      try{ batch = reconcileBatch(pairs, options()); render(lonely, carried); renderBank();
            refreshCaptureButtons(); setStatus(''); }
      catch(e){ setStatus(e.message, true); }
      busy(false);
    }, 30);
  }

  /* ---------- render ---------- */
  function render(lonely, carried){
    carried = carried || [];
    var days = batch.days, ex = batch.exceptions;
    var matched = 0, uns = 0, notes = [];
    days.forEach(function(d){ if(d.ok){ matched += d.stats.matched; uns += d.stats.unsettled;
      d.notes.forEach(function(n){
        if(n.indexOf('minus sign removed') >= 0) return;   // shown in the day's own detail
        notes.push(d.day + ' — ' + n);
      }); } });

    $('band').style.display='';
    $('s-days').textContent = fmtI(days.length);
    $('s-matched').textContent = fmtI(matched);
    $('s-exc').textContent = fmtI(ex.length);
    $('s-uns').textContent = fmt2(uns);
    $('c-exc').className = 'cell ' + (ex.length ? 'flag' : 'good');
    $('c-uns').className = 'cell ' + (Math.abs(uns) > 0.004 ? 'flag' : 'good');
    $('tab-exc').textContent = ex.length ? '(' + ex.length + ')' : '';

    var n = [];
    lonely.forEach(function(l){ n.push(l.indexOf('appears in two') > 0 ? l : 'No pair for ' + l + ' — that day was skipped.'); });

    notes.forEach(function(x){ n.push(x); });
    days.forEach(function(d){ if(!d.ok) n.push(d.day + ' — ' + d.error); });
    var carryHtml = carried.length
      ? '<div class="notice ok"><h3>Carried over from a later report</h3><ul>' +
        carried.map(function(x){ return '<li>' + esc(x) + '</li>'; }).join('') +
        '<li>Nothing here needs to be reported — the transactions are settled, just written into the following day\u2019s file.</li>' +
        '</ul></div>'
      : '';
    if(n.length){
      $('notices').innerHTML = carryHtml + '<div class="notice"><h3>Check before sending</h3><ul>' +
        n.map(function(x){ return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>';
    } else if(!ex.length){
      $('notices').innerHTML = carryHtml + '<div class="notice ok"><h3>Controls</h3><ul>' +
        '<li>Every transaction matched on both sides across all ' + days.length + ' day(s).</li>' +
        '<li>Amount − Commission = Net Value on all ' + fmtI(matched) + ' rows.</li></ul></div>';
    } else {
      $('notices').innerHTML = carryHtml + '<div class="notice"><h3>Result</h3><ul><li>' + fmtI(ex.length) +
        ' transaction(s) appear on one side only, with an unsettled value of EGP ' + fmt2(uns) +
        '. See the Exceptions tab.</li></ul></div>';
    }

    // days table
    var h = '<thead><tr><th>Transaction date</th><th>Statement date</th><th style="text-align:right">Report txns</th>' +
      '<th style="text-align:right">Settlement txns</th><th style="text-align:right">Matched</th>' +
      '<th style="text-align:right">Unsettled (EGP)</th><th>Status</th><th></th></tr></thead><tbody>';
    days.forEach(function(d, i){
      if(!d.ok){
        h += '<tr><td class="m">'+esc(d.day)+'</td><td colspan="6">'+esc(d.error)+'</td><td></td></tr>';
        return;
      }
      var s = d.stats, bad = s.exceptions > 0;
      h += '<tr class="clickable" data-day="'+i+'"><td class="m">'+esc(d.day)+'</td><td class="m">'+esc(s.statementDate)+'</td>' +
        '<td class="n">'+fmtI(s.trRows)+'</td><td class="n">'+fmtI(s.amsRows)+'</td><td class="n">'+fmtI(s.matched)+'</td>' +
        '<td class="n'+(Math.abs(s.unsettled)>0.004?' neg':'')+'">'+fmt2(s.unsettled)+'</td>' +
        '<td><span class="pill '+(bad?'bad':'ok')+'">'+(bad? s.exceptions+' exception'+(s.exceptions>1?'s':'') :'Balanced')+'</span></td>' +
        '<td style="text-align:right"><button class="iconbtn" data-dl="'+i+'">↓ Tool file</button></td></tr>';
      h += '<tr class="detail" id="det-'+i+'" hidden><td colspan="8"><div class="detailgrid">' +
        kv('Report gross (signed)', fmt2(s.trGross)) + kv('Settlement gross', fmt2(s.amsGross)) +
        kv('Variance', fmt2(s.variance)) + kv('Commission (MDR)', fmt2(s.amsMdr)) +
        kv('Net settled', fmt2(s.amsNet)) + refundCells(s) +
        (s.carried ? kv('Carried from a later file', plural(s.carried, 'row') + ' · ' + s.carriedFrom.join(', ')) : '') +
        '</div>' + (d.notes.length ? '<div class="detailnote' + (d.notes.join(' ').indexOf('carried into') >= 0 ? ' calm' : '') + '">' +
          esc(d.notes.join(' · ')) + '</div>' : '') + '</td></tr>';
    });
    $('days-table').innerHTML = h + '</tbody>';
    Array.prototype.forEach.call($('days-table').querySelectorAll('[data-day]'), function(tr){
      tr.addEventListener('click', function(e){
        if(e.target.dataset.dl) return;
        var d = $('det-' + tr.dataset.day); d.hidden = !d.hidden;
      });
    });
    Array.prototype.forEach.call($('days-table').querySelectorAll('[data-dl]'), function(b){
      b.addEventListener('click', function(e){ e.stopPropagation(); downloadDay(+b.dataset.dl); });
    });

    // exceptions table
    if(ex.length){
      var loadedAms = {};
      docs.forEach(function(d){ if(d.role === 'ams') d.rep.days.forEach(function(x){ loadedAms[x] = 1; }); });
      var unchecked = [];
      ex.forEach(function(x){
        if(x.side !== 'Transaction report only') return;
        var next = new Date(Date.UTC(+x.dayKey.slice(0,4), +x.dayKey.slice(5,7)-1, +x.dayKey.slice(8,10)) + 86400000)
          .toISOString().slice(0,10);
        if(!loadedAms[next] && unchecked.indexOf(next) < 0) unchecked.push(next);
      });
      $('exc-note').innerHTML = unchecked.length
        ? '<div class="warnbox">A transaction processed late is written into the <b>next day\u2019s</b> settlement report while ' +
          'keeping its own date, so it looks missing until that report is loaded. Load the settlement report for ' +
          unchecked.sort().join(', ') + ' before reporting anything below.</div>'
        : '<div class="notice ok" style="margin:0 0 16px"><h3>Checked against the next day</h3><ul><li>' +
          'The settlement report for the day after each exception is loaded, so these are genuinely absent from both files.' +
          '</li></ul></div>';
      var e2 = '<thead><tr><th>Date</th><th>Time</th><th>Present in</th><th>System Reference</th><th>Scheme</th>' +
        '<th>Customer mobile</th><th style="text-align:right">Amount (EGP)</th><th>Network Reference</th></tr></thead><tbody>';
      ex.forEach(function(x){
        e2 += '<tr><td class="m">'+esc(x.date)+'</td><td class="m">'+esc(x.time)+'</td>' +
          '<td>'+(x.side==='Transaction report only'?'Transaction report':'Settlement report')+' only</td>' +
          '<td class="m">'+esc(x.sysRef)+'</td><td>'+esc(x.scheme||'—')+'</td><td class="m">'+esc(x.mobile||'—')+'</td>' +
          '<td class="n'+(x.amount<0?' neg':'')+'">'+fmt2(x.amount)+'</td><td class="m">'+esc(x.networkRef||'—')+'</td></tr>';
      });
      $('exc-table').innerHTML = e2 + '</tbody>';
      $('dl-var').disabled = false; $('copy-refs').disabled = false;
    } else {
      $('exc-table').innerHTML = '<tbody><tr><td class="empty">No exceptions — every transaction matched on both sides.</td></tr></tbody>';
      $('exc-note').innerHTML = '';
    }

    $('dl-all').disabled = !days.some(function(d){ return d.ok && d.rows.length; });
  }
  function kv(k, v){ return '<div><div class="dk">'+k+'</div><div class="dv">'+v+'</div></div>'; }

  var bankCmp = null;
  function renderBank(){
    bankCmp = null;
    $('dl-bank').disabled = true; $('copy-bank').disabled = true; $('bank-count').textContent = '';
    var bankDoc = docs.filter(function(d){ return d.role==='bank'; })[0];
    var recDoc  = docs.filter(function(d){ return d.role==='rec'; })[0];
    var tbl = $('bank-table');
    if(!bankDoc && !recDoc){
      tbl.innerHTML = '<tbody><tr><td class="empty">Drop the bank statement and the reconciliation sheet (.xlsx) to compare them.</td></tr></tbody>';
      return;
    }
    if(!bankDoc || !recDoc){
      tbl.innerHTML = '<tbody><tr><td class="empty">Waiting for the ' +
        (bankDoc ? 'reconciliation sheet' : 'bank statement') + '.</td></tr></tbody>';
      return;
    }
    var bank;
    try{ bank = readBankStatement(bankDoc.rows, bankOptions()); }
    catch(e){ tbl.innerHTML = '<tbody><tr><td class="empty">' + esc(e.message) + '</td></tr></tbody>'; return; }
    if(bank.skippedNoDate && bank.matched === 0){
      tbl.innerHTML = '<tbody><tr><td class="empty">' + fmtI(bank.skippedNoDate) +
        ' matching bank line(s) had no date in the description. Change the bank date basis in Settings.</td></tr></tbody>';
      return;
    }
    if(!bank.matched){
      tbl.innerHTML = '<tbody><tr><td class="empty">No bank line contains "' +
        esc($('f-key').value.trim()) + '". Change the keyword in Settings.</td></tr></tbody>';
      return;
    }
    var known = {}, checked = {};
    if(batch) batch.days.forEach(function(d){
      if(!d.ok) return;
      checked[d.day] = true;
      if(!d.stats.unsettledCount) return;
      // the bank settles net of commission, so discount the gross by the day's own effective rate
      var rate = d.stats.amsGross ? d.stats.amsMdr / d.stats.amsGross : 0;
      known[d.day] = { count: d.stats.unsettledCount, gross: d.stats.unsettled,
                       net: d.stats.unsettled * (1 - rate) };
    });
    var tol = parseFloat($('f-tol').value) || 0;
    bankCmp = compareBank(bank, recDoc.rec, { tolerance: tol, exceptionsByDay: known,
                                              checkedDays: checked, holidays: options().holidays });

    var flagged = 0;
    var h = '<thead><tr><th>Statement date</th><th>Transaction date</th><th style="text-align:right">Bank statement</th>' +
      '<th style="text-align:right">Reconciliation sheet</th><th style="text-align:right">Variance</th>' +
      '<th>Missing records (AMS)</th><th style="text-align:right">Residual variance</th><th>Status</th></tr></thead><tbody>';
    bankCmp.rows.forEach(function(r){
      var off = r.status === 'Bank higher' || r.status === 'Sheet higher' || r.status === 'Not checked';
      if(off) flagged++;
      r.missingLabel = missingLabel(r);
      r.note = noteFor(r);
      h += '<tr><td class="m">'+esc(r.statementDate)+'</td><td class="m">'+esc(r.tranDate)+'</td>' +
        '<td class="n">'+(r.bankNet==null?'—':fmt2(r.bankNet))+'</td>' +
        '<td class="n">'+(r.recNet==null?'—':fmt2(r.recNet))+'</td>' +
        '<td class="n'+(r.diff!=null&&Math.abs(r.diff)>parseFloat($('f-tol').value||0)?' neg':'')+'">'+(r.diff==null?'—':fmt2(r.diff))+'</td>' +
        '<td'+(r.known?'':' style="color:var(--ink-faint)"')+'>'+esc(r.missingLabel)+'</td>' +
        '<td class="n'+(off?' neg':'')+'">'+((r.residual==null||!r.checked)?'—':fmt2(r.residual))+'</td>' +
        '<td><span class="pill '+(off?'bad':(r.diff==null?'neutral':'ok'))+'">'+esc(r.status)+'</span></td></tr>';
      if(r.status !== 'Within tolerance' && r.diff != null)
        h += '<tr class="subnote'+(off?' warn':'')+'"><td colspan="8">'+esc(r.note)+'</td></tr>';
    });
    tbl.innerHTML = h + '</tbody>';
    $('bank-count').textContent = flagged ? '(' + flagged + ')' : '';
    $('dl-bank').disabled = false; $('copy-bank').disabled = false;
    refreshCaptureButtons();
  }

  function missingLabel(r){
    if(r.bankNet == null || r.recNet == null) return '—';
    if(!r.checked) return 'Not checked';
    if(!r.known) return 'None found';
    return r.known.count + ' txn · ' + fmt2(r.known.net) + ' net';
  }

  function noteFor(r){
    if(r.bankNet == null) return 'No matching bank line for this date.';
    if(r.recNet == null) return 'This date is not covered by the reconciliation sheet.';
    var bits = [];
    if(r.status === 'Explained')
      bits.push('The variance is accounted for by ' + r.known.count + ' transaction(s) missing from the AMS report (EGP ' +
        fmt2(r.known.gross) + ' gross, about ' + fmt2(r.known.net) + ' net of commission). Nothing else is outstanding.');
    if(r.status === 'Not checked')
      bits.push('The AMS and transaction reports for ' + r.tranDate + ' have not been loaded, so it is not yet known whether missing records explain this variance. Do not report this figure until they are checked.');
    if(r.status === 'Bank higher')
      bits.push('Still about EGP ' + fmt2(r.residual) + ' more in the bank than the sheet accounts for, after allowing for the missing records.');
    if(r.status === 'Sheet higher')
      bits.push('The bank settled about EGP ' + fmt2(Math.abs(r.residual)) + ' less than the sheet claims — check for transactions that were not settled.');
    if(r.bankRows) bits.push('Bank side: credit ' + fmt2(r.bankCredit) + ' less refunds ' + fmt2(r.bankDebit) +
      ', taken from ' + r.bankRows + ' statement line' + (r.bankRows > 1 ? 's' : '') + '.');
    return bits.join(' ');
  }

  $('dl-bank').addEventListener('click', function(){
    var rows = bankCmp.rows, tol = parseFloat($('f-tol').value) || 0;
    var basis = $('f-basis').options[$('f-basis').selectedIndex].text;
    var meta = {
      line2: 'Bank statement lines containing "' + $('f-key').value.trim() + '"  |  credits less debits  |  amounts in EGP',
      line3: 'Date basis: ' + basis + '  |  accepted difference: ' + fmt2(tol),
      brand: P().brand,
      notes: [
        '1.  Bank statement amount = credits less debits of the matching bank lines for the same transaction day.',
        '2.  Reconciliation amount = total Transaction Net Value in the reconciliation sheet, refunds already negative.',
        '3.  Variance = bank statement amount less reconciliation amount. A positive figure means the bank settled more than the sheet claims.',
        '4.  Missing records (AMS) = transactions found in the transaction report but absent from the AMS report for the same day, shown net of commission. "Not checked" means those two reports were not loaded for that day.',
        '5.  Residual variance = variance less missing records. This is the figure to report; the raw variance on its own overstates the difference whenever records are missing.',
        '6.  A residual within EGP ' + fmt2(tol) + ' is treated as the known recurring difference.'
      ]
    };
    busy(true); setStatus('Writing the comparison…');
    buildBankXlsx(rows, meta).then(function(parts){
      var nm = P().slug + '_Wallet_Bank_vs_Sheet.xlsx';
      save(parts, nm, XLSX_MIME);
      busy(false); setStatus('Saved ' + nm + ' — ' + rows.length + ' day(s).');
    }).catch(function(e){ busy(false); setStatus('Could not write the file: ' + e.message, true); });
  });

  $('copy-bank').addEventListener('click', function(){
    var lines = ['Statement Date\tTransaction Date\tBank statement amount\tReconciliation amount\tVariance\tMissing records (AMS)\tResidual variance\tStatus'];
    bankCmp.rows.forEach(function(r){
      lines.push([r.statementDate, r.tranDate, r.bankNet==null?'':fmt2(r.bankNet),
        r.recNet==null?'':fmt2(r.recNet), r.diff==null?'':fmt2(r.diff),
        r.missingLabel||'', (r.residual==null||!r.checked)?'':fmt2(r.residual), r.status].join('\t'));
    });
    var ta = document.createElement('textarea');
    ta.value = lines.join('\n'); ta.style.position='fixed'; ta.style.opacity='0';
    document.body.appendChild(ta); ta.select();
    try{ document.execCommand('copy'); setStatus('Comparison copied — paste it straight into the email.'); }
    catch(e){ setStatus('Copy failed — use the export instead.', true); }
    document.body.removeChild(ta);
  });
  function refundCells(s){
    var same = s.trRefundCount === s.amsRefundCount && Math.abs(s.trRefund - s.amsRefund) < 0.005;
    if(same) return kv('Refunds — both sides', s.trRefundCount + ' / ' + fmt2(s.trRefund));
    return kv('Refunds — report', s.trRefundCount + ' / ' + fmt2(s.trRefund)) +
           kv('Refunds — settlement', s.amsRefundCount + ' / ' + fmt2(s.amsRefund));
  }

  /* ---------- tabs ---------- */
  Array.prototype.forEach.call(document.querySelectorAll('[data-tab]'), function(b){
    b.addEventListener('click', function(){
      Array.prototype.forEach.call(document.querySelectorAll('[data-tab]'), function(o){
        o.setAttribute('aria-selected', String(o === b));
        $('tab-' + o.dataset.tab).hidden = (o !== b);
      });
    });
  });

  /* ---------- downloads ---------- */
  function save(parts, name, type){
    var blob = new Blob(parts, {type: type});
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function(){ URL.revokeObjectURL(a.href); }, 5000);
    return blob.size;
  }
  var XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  function toolName(day){
    var p = day.split('-');
    return 'Wallet_' + P().slug + '_' + Number(p[2]) + '_' + MONTH_NAMES[Number(p[1])-1] + '_' + p[0] + '_Tool.xlsx';
  }

  function downloadDay(i){
    var d = batch.days[i];
    busy(true); setStatus('Writing ' + toolName(d.day) + '…');
    buildToolXlsx(d.rows, options().currency).then(function(parts){
      var kb = save(parts, toolName(d.day), XLSX_MIME);
      busy(false); setStatus('Saved ' + toolName(d.day) + ' — ' + fmtI(d.rows.length) + ' rows, ' + (kb/1048576).toFixed(1) + ' MB.');
    }).catch(function(e){ busy(false); setStatus('Could not write the file: ' + e.message, true); });
  }

  $('dl-all').addEventListener('click', function(){
    var usable = batch.days.filter(function(d){ return d.ok && d.rows.length; });
    if(usable.length === 1) return downloadDay(batch.days.indexOf(usable[0]));
    busy(true); setStatus('Writing ' + usable.length + ' workbooks…');
    var cur = options().currency, made = [], i = 0;
    (function next(){
      if(i >= usable.length){
        bundleZip(made).then(function(parts){
          var sz = save(parts, 'Wallet_' + P().slug + '_Tool_Files.zip', 'application/zip');
          busy(false);
          setStatus('Saved Wallet_' + P().slug + '_Tool_Files.zip — ' + made.length + ' workbooks, ' + (sz/1048576).toFixed(1) + ' MB.');
        });
        return;
      }
      var d = usable[i++];
      setStatus('Writing ' + i + ' of ' + usable.length + '…');
      buildToolXlsx(d.rows, cur).then(function(parts){
        var total = parts.reduce(function(s,p){ return s + p.length; }, 0);
        var buf = new Uint8Array(total), off = 0;
        parts.forEach(function(p){ buf.set(p, off); off += p.length; });
        made.push({ name: toolName(d.day), bytes: buf });
        setTimeout(next, 0);
      }).catch(function(e){ busy(false); setStatus('Failed on ' + d.day + ': ' + e.message, true); });
    })();
  });

  $('dl-var').addEventListener('click', function(){
    var ex = batch.exceptions, days = batch.days.filter(function(d){ return d.ok; });
    var first = ex[0] || {};
    var period = days.length ? (days[0].day + ' to ' + days[days.length-1].day) : '';
    var lateCount = ex.filter(function(x){ return x.time === '23:59:59'; }).length;
    var notes = ['1.  All transactions listed carry the response "0 - Approved" in the Transaction Report and do not appear in the AMS Transactions Report of the same day.'];
    var k = 2;
    if(lateCount) notes.push(k++ + '.  ' + lateCount + ' of ' + ex.length + ' transaction(s) are timestamped 11:59:59 PM, at the daily cut-off.');
    days.forEach(function(d){
      if(!d.stats.exceptions) return;
      notes.push(k++ + '.  Control check — ' + d.day + ':  Transaction Report ' + fmtI(d.stats.trRows) +
        ' transactions  vs.  Settlement Report ' + fmtI(d.stats.amsRows) +
        ' transactions  =  variance of EGP ' + fmt2(d.stats.unsettled) + '.');
    });
    notes.push(k + '.  Amounts are gross transaction values before MDR. Refunds are shown as negative values.');
    var meta = {
      line2: 'Merchant: ' + (first.merchantName || options().merchantName || '—') +
             '  |  MID: ' + (first.merchantId || options().merchantNumber || '—') +
             (first.terminal ? '  |  Terminal: ' + first.terminal : ''),
      line3: 'Period: ' + period + '  |  Matched on System Reference = Original_Trancation  |  Amounts in EGP',
      brand: P().brand,
      notes: notes
    };
    busy(true); setStatus('Writing the variance sheet…');
    buildVarianceXlsx(ex, meta).then(function(parts){
      var nm = P().slug + '_Wallet_Variance.xlsx';
      save(parts, nm, XLSX_MIME);
      busy(false); setStatus('Saved ' + nm + ' — ' + plural(ex.length, 'transaction') + '.');
    }).catch(function(e){ busy(false); setStatus('Could not write the sheet: ' + e.message, true); });
  });

  $('copy-refs').addEventListener('click', function(){
    var text = batch.exceptions.map(function(x){
      return [x.date, x.time, x.sysRef, x.networkRef, fmt2(x.amount)].join('\t'); }).join('\n');
    var ta = document.createElement('textarea');
    ta.value = 'Date\tTime\tSystem Reference\tNetwork Reference\tAmount\n' + text;
    ta.style.position='fixed'; ta.style.opacity='0';
    document.body.appendChild(ta); ta.select();
    try{ document.execCommand('copy'); setStatus('Copied ' + plural(batch.exceptions.length, 'reference') + ' to the clipboard.'); }
    catch(e){ setStatus('Copy failed — use the export instead.', true); }
    document.body.removeChild(ta);
  });

  /* ==========================================================
     Case log — a lasting record of the days that had a problem
     ========================================================== */
  var LOG_KEY = 'wallet-recon-log-v1';
  var THEME_KEY = 'wallet-recon-theme';
  var entries = [], storageOK = true, openId = null, stripPick = '';
  var MONTH_SHORT = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

  function loadLog(){
    try{
      var raw = window.localStorage.getItem(LOG_KEY);
      entries = raw ? JSON.parse(raw) : [];
      if(!Array.isArray(entries)) entries = [];
      storageOK = true;
    }catch(e){ entries = []; storageOK = false; }
    // entries saved before the tool knew about providers were all Orange
    var migrated = 0;
    entries.forEach(function(e){ if(!e.provider){ e.provider = 'orange'; migrated++; } });
    if(migrated) persist();
  }
  function persist(){
    try{ window.localStorage.setItem(LOG_KEY, JSON.stringify(entries)); return true; }
    catch(e){ storageOK = false; renderLog(); return false; }
  }
  function stamp(){ return new Date().toISOString().slice(0,10); }
  function plural(n, one, many){ return n + ' ' + (n === 1 ? one : (many || one + 's')); }
  function r2(v){ return v == null || !isFinite(v) ? v : Math.round(v * 100) / 100; }
  function byDate(a,b){ return a.tranDate < b.tranDate ? 1 : a.tranDate > b.tranDate ? -1 : 0; }

  /* ---------- theme ---------- */
  var SUN = '<svg width="15" height="15" viewBox="0 0 20 20" fill="none" aria-hidden="true">' +
    '<circle cx="10" cy="10" r="4.2" stroke="currentColor" stroke-width="1.5"/>' +
    '<path d="M10 1.6v2.2M10 16.2v2.2M18.4 10h-2.2M3.8 10H1.6M15.9 4.1l-1.6 1.6M5.7 14.3l-1.6 1.6M15.9 15.9l-1.6-1.6M5.7 5.7L4.1 4.1" ' +
    'stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';
  var MOON = '<svg width="15" height="15" viewBox="0 0 20 20" fill="none" aria-hidden="true">' +
    '<path d="M16.5 12.3A7 7 0 0 1 7.7 3.5a7 7 0 1 0 8.8 8.8Z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>';
  function applyTheme(t){
    var dark = t === 'dark';
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    var b = $('theme');
    b.innerHTML = dark ? SUN : MOON;
    b.title = dark ? 'Switch to the light theme' : 'Switch to the dark theme';
    b.setAttribute('aria-label', b.title);
    try{ window.localStorage.setItem(THEME_KEY, t); }catch(e){}
  }
  (function initTheme(){
    var saved = null;
    try{ saved = window.localStorage.getItem(THEME_KEY); }catch(e){}
    if(!saved) saved = (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light';
    applyTheme(saved);
  })();
  $('theme').addEventListener('click', function(){
    applyTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
  });

  /* ---------- capture ---------- */
  /* Build a candidate record for every day that needs attention. */
  function candidates(){
    var out = {};
    if(batch) batch.days.forEach(function(d){
      if(!d.ok || !d.stats.unsettledCount) return;
      var refs = d.exceptions.filter(function(e){ return e.side === 'Transaction report only'; })
        .map(function(e){
          return { date:e.date, time:e.time, sysRef:e.sysRef, networkRef:e.networkRef,
                   urn:e.urn, scheme:e.scheme, mobile:e.mobile, amount:e.amount };
        });
      out[d.day] = {
        provider: provider,
        tranDate: d.day, statementDate: d.stats.statementDate, kind: 'missing',
        missingCount: d.stats.unsettledCount, missingGross: r2(d.stats.unsettled),
        refs: refs, bankNet: null, recNet: null, variance: null, residual: null
      };
    });
    if(bankCmp) bankCmp.rows.forEach(function(r){
      var off = r.status === 'Bank higher' || r.status === 'Sheet higher' || r.status === 'Not checked';
      if(!off && !out[r.tranDate]) return;          // clean day with nothing else against it
      if(r.bankNet == null || r.recNet == null) return;
      var c = out[r.tranDate] || { provider: provider, tranDate:r.tranDate, statementDate:r.statementDate,
                                   kind:'variance', missingCount:0, missingGross:0, refs:[] };
      c.statementDate = r.statementDate || c.statementDate;
      c.bankNet = r2(r.bankNet); c.recNet = r2(r.recNet); c.variance = r2(r.diff);
      c.residual = r.checked ? r2(r.residual) : null;
      c.kind = c.missingCount ? 'both' : 'variance';
      c.checked = r.checked;
      out[r.tranDate] = c;
    });
    return Object.keys(out).sort().map(function(k){ return out[k]; });
  }

  function captureFlagged(){
    var found = candidates();
    if(!found.length){ setLogStatus('Nothing to record — no day is currently flagged.'); return; }
    var added = 0, updated = 0;
    found.forEach(function(c){
      var held = null;
      for(var i=0;i<entries.length;i++)
        if(entries[i].tranDate === c.tranDate && (entries[i].provider || 'orange') === provider){ held = entries[i]; break; }
      if(!held){
        entries.push(Object.assign({ id: 'e' + Date.now() + Math.random().toString(36).slice(2,7),
          provider: provider, status:'open', note:'', reportedOn:'', createdAt: stamp(), updatedAt: stamp() }, c));
        added++;
        return;
      }
      if(held.status === 'resolved') return;      // never reopen a closed case silently
      var before = JSON.stringify([held.missingCount, held.variance, held.residual, held.refs.length]);
      held.statementDate = c.statementDate || held.statementDate;
      held.kind = c.kind; held.missingCount = c.missingCount; held.missingGross = c.missingGross;
      if(c.refs.length) held.refs = c.refs;
      if(c.bankNet != null){ held.bankNet = c.bankNet; held.recNet = c.recNet;
                             held.variance = c.variance; held.residual = c.residual; }
      if(JSON.stringify([held.missingCount, held.variance, held.residual, held.refs.length]) !== before){
        held.updatedAt = stamp(); updated++;
      }
    });
    entries.sort(byDate);
    persist(); renderLog(); refreshCaptureButtons();
    var msg = [];
    if(added) msg.push(added + ' day' + (added>1?'s':'') + ' added');
    if(updated) msg.push(updated + ' updated');
    if(!msg.length) msg.push('Already up to date — nothing changed');
    setLogStatus(msg.join(', ') + '.');
    setStatus(msg.join(', ') + ' in the case log.');
  }

  function refreshCaptureButtons(){
    var n = candidates().length;
    ['log-days','log-bank'].forEach(function(id){
      var b = $(id);
      b.disabled = !n;
      b.textContent = n ? 'Save ' + n + ' flagged day' + (n>1?'s':'') + ' to the log' : 'Save flagged days to the log';
    });
  }
  $('log-days').addEventListener('click', captureFlagged);
  $('log-bank').addEventListener('click', captureFlagged);

  /* ---------- filters ---------- */
  function filters(){
    return { status:$('lf-status').value, kind:$('lf-kind').value, prov:$('lf-prov').value,
             from:$('lf-from').value, to:$('lf-to').value,
             q:$('lf-q').value.trim().toLowerCase() };
  }
  function visible(){
    var f = filters();
    return entries.filter(function(e){
      if(f.prov !== 'all' && (e.provider || 'orange') !== provider) return false;
      if(f.status === 'unresolved'){ if(e.status === 'resolved') return false; }
      else if(f.status !== 'all' && e.status !== f.status) return false;
      if(f.kind !== 'all' && e.kind !== f.kind) return false;
      if(f.from && e.tranDate < f.from) return false;
      if(f.to && e.tranDate > f.to) return false;
      if(stripPick && e.tranDate !== stripPick) return false;
      if(f.q){
        var hay = [e.tranDate, e.statementDate, e.note, e.status, e.reportedOn]
          .concat(e.refs.map(function(r){ return r.sysRef + ' ' + r.networkRef + ' ' + r.urn + ' ' + r.mobile; }))
          .join(' ').toLowerCase();
        if(hay.indexOf(f.q) < 0) return false;
      }
      return true;
    });
  }
  ['lf-status','lf-kind','lf-prov','lf-from','lf-to'].forEach(function(id){
    $(id).addEventListener('change', function(){ stripPick=''; renderLog(); });
  });
  $('lf-q').addEventListener('input', function(){ stripPick=''; renderLog(); });
  $('lf-clear').addEventListener('click', function(){
    $('lf-status').value='all'; $('lf-kind').value='all'; $('lf-prov').value='current';
    $('lf-from').value=''; $('lf-to').value=''; $('lf-q').value='';
    stripPick=''; renderLog();
  });

  /* ---------- render ---------- */
  var KIND_LABEL = { missing:'Missing records', variance:'Bank variance', both:'Missing + variance' };

  function renderLog(){
    $('log-warn').innerHTML = storageOK ? '' :
      '<div class="warnbox">This browser is not letting the tool save the log, so entries will disappear when you close the page. ' +
      'Back up to a file to keep them.</div>';

    var mine = entries.filter(function(e){ return (e.provider || 'orange') === provider; });
    var openCount = mine.filter(function(e){ return e.status !== 'resolved'; }).length;
    $('log-count').textContent = openCount ? '(' + openCount + ')' : '';
    $('log-xlsx').disabled = !entries.length;
    $('log-refs').disabled = !entries.some(function(e){ return e.status !== 'resolved' && e.refs.length; });
    $('log-backup').disabled = !entries.length;
    $('log-wipe').disabled = !entries.length;

    renderStrip();

    var rows = visible().slice().sort(byDate);
    var t = $('log-table');
    if(!entries.length){
      t.innerHTML = '<tbody><tr><td class="empty">Nothing recorded yet. Reconcile a day, then use “Save flagged days to the log”.</td></tr></tbody>';
      return;
    }
    if(!rows.length){
      t.innerHTML = '<tbody><tr><td class="empty">No entry matches these filters.</td></tr></tbody>';
      return;
    }
    var h = '<thead><tr><th>Transaction date</th><th>Statement date</th><th>Issue</th>' +
      '<th style="text-align:right">Missing</th><th style="text-align:right">Variance</th>' +
      '<th style="text-align:right">Residual</th><th>Status</th><th>Updated</th><th></th></tr></thead><tbody>';
    rows.forEach(function(e){
      var pill = e.status === 'open' ? 'bad' : e.status === 'reported' ? 'warn' : 'ok';
      h += '<tr class="logrow ' + e.status + ' clickable" data-open="' + e.id + '">' +
        '<td class="m">' + esc(e.tranDate) + '</td>' +
        '<td class="m mute">' + esc(e.statementDate || '—') + '</td>' +
        '<td>' + esc(KIND_LABEL[e.kind] || e.kind) + '</td>' +
        '<td class="n">' + (e.missingCount ? e.missingCount + ' · ' + fmt2(e.missingGross) : '—') + '</td>' +
        '<td class="n">' + (e.variance == null ? '—' : fmt2(e.variance)) + '</td>' +
        '<td class="n' + (e.residual != null && Math.abs(e.residual) > 20 ? ' neg' : '') + '">' +
          (e.residual == null ? '—' : fmt2(e.residual)) + '</td>' +
        '<td><span class="pill ' + pill + '">' + esc(e.status) + '</span></td>' +
        '<td class="m mute">' + esc(e.updatedAt) + '</td>' +
        '<td style="text-align:right"><button class="iconbtn" data-open="' + e.id + '">' +
          (openId === e.id ? 'Hide' : 'Details') + '</button></td></tr>';
      if(openId === e.id) h += '<tr class="detail"><td colspan="9">' + editor(e) + '</td></tr>';
    });
    t.innerHTML = h + '</tbody>';

    Array.prototype.forEach.call(t.querySelectorAll('[data-open]'), function(el){
      el.addEventListener('click', function(ev){
        ev.stopPropagation();
        openId = openId === el.dataset.open ? null : el.dataset.open;
        renderLog();
      });
    });
    wireEditor();
  }

  function editor(e){
    var h = '<div class="editor">';
    if(e.refs.length){
      h += '<div class="refs"><table><thead><tr><th>Time</th><th>System Reference</th><th>Network Reference</th>' +
        '<th>Scheme</th><th>Customer mobile</th><th style="text-align:right">Amount</th></tr></thead><tbody>';
      e.refs.forEach(function(r){
        h += '<tr><td class="m">' + esc(r.time) + '</td><td class="m">' + esc(r.sysRef) + '</td>' +
          '<td class="m mute">' + esc(r.networkRef) + '</td><td>' + esc(r.scheme || '—') + '</td>' +
          '<td class="m">' + esc(r.mobile || '—') + '</td><td class="n">' + fmt2(r.amount) + '</td></tr>';
      });
      h += '</tbody></table></div>';
    }
    if(e.bankNet != null){
      h += '<div class="detailgrid" style="border:1px solid var(--line);border-radius:4px;overflow:hidden">' +
        '<div><div class="dk">Bank statement</div><div class="dv">' + fmt2(e.bankNet) + '</div></div>' +
        '<div><div class="dk">Reconciliation sheet</div><div class="dv">' + fmt2(e.recNet) + '</div></div>' +
        '<div><div class="dk">Variance</div><div class="dv">' + fmt2(e.variance) + '</div></div>' +
        '<div><div class="dk">Residual</div><div class="dv">' + (e.residual == null ? 'not checked' : fmt2(e.residual)) + '</div></div>' +
        '</div>';
    }
    h += '<div><label class="eyebrow" for="note-' + e.id + '" style="display:block;margin-bottom:6px">What happened, and what you sent</label>' +
      '<textarea id="note-' + e.id + '" data-note="' + e.id + '" placeholder="e.g. included in the email sent on 12 August, ticket ORG-4471">' +
      esc(e.note || '') + '</textarea></div>';
    h += '<div class="row">' +
      '<button class="iconbtn" data-set="open|' + e.id + '">Mark open</button>' +
      '<button class="iconbtn" data-set="reported|' + e.id + '">Mark reported today</button>' +
      '<button class="iconbtn" data-set="resolved|' + e.id + '">Mark resolved</button>' +
      '<span class="mute" style="font-size:11.5px;color:var(--ink-3)">' +
        'Recorded ' + esc(e.createdAt) + (e.reportedOn ? ' · reported ' + esc(e.reportedOn) : '') + '</span>' +
      '<span class="spacer"></span>' +
      '<button class="iconbtn" data-copy="' + e.id + '">Copy references</button>' +
      '<button class="iconbtn" data-del="' + e.id + '">Delete</button></div>';
    return h + '</div>';
  }

  function find(id){ for(var i=0;i<entries.length;i++) if(entries[i].id === id) return entries[i]; return null; }

  function wireEditor(){
    var t = $('log-table');
    Array.prototype.forEach.call(t.querySelectorAll('[data-note]'), function(el){
      el.addEventListener('click', function(ev){ ev.stopPropagation(); });
      el.addEventListener('change', function(){
        var e = find(el.dataset.note); if(!e) return;
        e.note = el.value; e.updatedAt = stamp();
        if(persist()) setLogStatus('Note saved for ' + e.tranDate + '.');
      });
    });
    Array.prototype.forEach.call(t.querySelectorAll('[data-set]'), function(b){
      b.addEventListener('click', function(ev){
        ev.stopPropagation();
        var parts = b.dataset.set.split('|'), e = find(parts[1]);
        if(!e) return;
        e.status = parts[0];
        if(parts[0] === 'reported') e.reportedOn = stamp();
        if(parts[0] === 'open') e.reportedOn = '';
        e.updatedAt = stamp();
        persist(); renderLog();
        setLogStatus(e.tranDate + ' marked ' + parts[0] + '.');
      });
    });
    Array.prototype.forEach.call(t.querySelectorAll('[data-del]'), function(b){
      b.addEventListener('click', function(ev){
        ev.stopPropagation();
        var e = find(b.dataset.del); if(!e) return;
        if(!window.confirm('Delete the record for ' + e.tranDate + '? This cannot be undone.')) return;
        entries = entries.filter(function(x){ return x.id !== e.id; });
        openId = null; persist(); renderLog(); refreshCaptureButtons();
        setLogStatus('Deleted the record for ' + e.tranDate + '.');
      });
    });
    Array.prototype.forEach.call(t.querySelectorAll('[data-copy]'), function(b){
      b.addEventListener('click', function(ev){
        ev.stopPropagation();
        var e = find(b.dataset.copy); if(!e || !e.refs.length){ setLogStatus('That day has no references to copy.'); return; }
        var lines = ['Date\tTime\tSystem Reference\tNetwork Reference\tScheme\tCustomer mobile\tAmount'];
        e.refs.forEach(function(r){
          lines.push([r.date, r.time, r.sysRef, r.networkRef, r.scheme, r.mobile, fmt2(r.amount)].join('\t'));
        });
        clip(lines.join('\n'), plural(e.refs.length, 'reference') + ' copied.');
      });
    });
  }

  function clip(text, okMsg){
    var ta = document.createElement('textarea');
    ta.value = text; ta.style.position='fixed'; ta.style.opacity='0';
    document.body.appendChild(ta); ta.select();
    try{ document.execCommand('copy'); setLogStatus(okMsg); }
    catch(e){ setLogStatus('Copy failed — use the export instead.', true); }
    document.body.removeChild(ta);
  }
  function setLogStatus(m, err){
    var s = $('log-status'); s.textContent = m || ''; s.className = 'status' + (err ? ' err' : '');
  }

  /* ---------- day strip ---------- */
  function renderStrip(){
    var body = $('strip-body');
    if(!visible().length && !entries.length){
      body.innerHTML = '<div style="color:var(--ink-3);font-size:12.5px">' +
        'Once days are recorded they appear here, one cell per day, so a whole month reads at a glance.</div>';
      return;
    }
    var byMonth = {};
    entries.filter(function(e){
      return $('lf-prov').value === 'all' || (e.provider || 'orange') === provider;
    }).forEach(function(e){
      var k = e.tranDate.slice(0,7);
      (byMonth[k] = byMonth[k] || {})[+e.tranDate.slice(8,10)] = e;
    });
    var months = Object.keys(byMonth).sort();
    var h = '';
    months.forEach(function(k){
      var y = +k.slice(0,4), m = +k.slice(5,7);
      var last = new Date(Date.UTC(y, m, 0)).getUTCDate();
      h += '<div class="month"><span class="mlab">' + MONTH_SHORT[m-1] + ' ' + y + '</span><span class="days">';
      for(var d = 1; d <= last; d++){
        var e = byMonth[k][d];
        var key = k + '-' + String(d).padStart(2,'0');
        h += e
          ? '<button class="day has ' + e.status + (stripPick === key ? ' sel' : '') + '" data-day="' + key +
            '" title="' + esc(key + ' — ' + (KIND_LABEL[e.kind]||e.kind) + ', ' + e.status) + '">' + d + '</button>'
          : '<span class="day" title="' + key + '">' + d + '</span>';
      }
      h += '</span></div>';
    });
    body.innerHTML = h;
    Array.prototype.forEach.call(body.querySelectorAll('[data-day]'), function(b){
      b.addEventListener('click', function(){
        stripPick = stripPick === b.dataset.day ? '' : b.dataset.day;
        renderLog();
        setLogStatus(stripPick ? 'Showing ' + stripPick + ' only. Click the day again to show everything.' : '');
      });
    });
  }

  /* ---------- exports ---------- */
  var LOG_HEAD = ['Transaction Date','Statement Date','Issue','Missing records','Missing value (EGP)',
    'Bank statement','Reconciliation sheet','Variance','Residual variance','Status','Reported on','Recorded on','Notes'];
  var LOG_WIDTH = [17,16,20,15,19,18,20,14,17,13,14,14,50];

  function logRowsXlsx(list){
    return list.map(function(e){
      return [(PROVIDERS[e.provider || 'orange'] || {label:e.provider}).label,
        e.tranDate, e.statementDate || '', KIND_LABEL[e.kind] || e.kind,
        e.missingCount || '', e.missingCount ? e.missingGross : '',
        e.bankNet == null ? '' : e.bankNet, e.recNet == null ? '' : e.recNet,
        e.variance == null ? '' : e.variance, e.residual == null ? '' : e.residual,
        e.status.charAt(0).toUpperCase() + e.status.slice(1), e.reportedOn || '', e.createdAt, e.note || ''];
    });
  }

  $('log-xlsx').addEventListener('click', function(){
    var list = visible().slice().sort(function(a,b){ return a.tranDate < b.tranDate ? -1 : 1; });
    if(!list.length){ setLogStatus('No entry matches these filters.'); return; }
    var open = list.filter(function(e){ return e.status !== 'resolved'; });
    var meta = {
      line2: 'Merchant: ' + ($('f-mname').value.trim() || '—') + '  |  MID: ' + ($('f-mnum').value.trim() || '—') +
             '  |  ' + plural(list.length, 'day') + ' on record, ' + open.length + ' still open',
      line3: 'Period: ' + list[0].tranDate + ' to ' + list[list.length-1].tranDate + '  |  amounts in ' + ($('f-cur').value.trim() || 'EGP'),
      brand: P().brand,
      notes: [
        '1.  Each row is one transaction day where the reconciliation did not close cleanly.',
        '2.  Missing records are transactions present in the transaction report but absent from the AMS report of the same day.',
        '3.  Variance is the bank statement less the reconciliation sheet; residual variance is that figure after allowing for the missing records.',
        '4.  Status is maintained by hand: open means unreported, reported means raised with the provider, resolved means closed.'
      ]
    };
    busy(true); setLogStatus('Writing the log…');
    buildLogXlsx(logRowsXlsx(list), meta).then(function(parts){
      var nm = P().slug + '_Wallet_Case_Log.xlsx';
      save(parts, nm, XLSX_MIME);
      busy(false); setLogStatus('Saved ' + nm + ' — ' + plural(list.length, 'day') + '.');
    }).catch(function(e){ busy(false); setLogStatus('Could not write the file: ' + e.message, true); });
  });

  $('log-refs').addEventListener('click', function(){
    var refs = [];
    visible().filter(function(e){ return e.status !== 'resolved'; })
      .sort(function(a,b){ return a.tranDate < b.tranDate ? -1 : 1; })
      .forEach(function(e){ e.refs.forEach(function(r){
        refs.push({ date:r.date, time:r.time, merchantId:$('f-mnum').value.trim(),
          merchantName:$('f-mname').value.trim(), terminal:'', sysRef:r.sysRef, networkRef:r.networkRef,
          urn:r.urn, scheme:r.scheme, mobile:r.mobile, amount:r.amount,
          status:'Approved', side:'Transaction report only' });
      }); });
    if(!refs.length){ setLogStatus('No open day has references to export.'); return; }
    var days = {}; refs.forEach(function(r){ days[r.date] = 1; });
    var meta = {
      line2: 'Merchant: ' + ($('f-mname').value.trim() || '—') + '  |  MID: ' + ($('f-mnum').value.trim() || '—'),
      line3: 'Open days from the case log  |  ' + plural(refs.length, 'transaction') + ' across ' + plural(Object.keys(days).length, 'day') + '  |  amounts in EGP',
      brand: P().brand,
      notes: [
        '1.  All transactions listed carry the response "0 - Approved" in the Transaction Report and do not appear in the AMS Transactions Report of the same day.',
        '2.  These are the days still open in our reconciliation log; days already resolved are not included.',
        '3.  Amounts are gross transaction values before MDR.'
      ]
    };
    busy(true); setLogStatus('Writing the variance sheet…');
    buildVarianceXlsx(refs, meta).then(function(parts){
      var nm = P().slug + '_Wallet_Open_Variances.xlsx';
      save(parts, nm, XLSX_MIME);
      busy(false); setLogStatus('Saved ' + nm + ' — ' + plural(refs.length, 'transaction') + '.');
    }).catch(function(e){ busy(false); setLogStatus('Could not write the file: ' + e.message, true); });
  });

  $('log-backup').addEventListener('click', function(){
    var blob = new Blob([JSON.stringify({ version:1, savedAt:new Date().toISOString(), entries:entries }, null, 2)],
      { type:'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'wallet_case_log_' + stamp() + '.json';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function(){ URL.revokeObjectURL(a.href); }, 4000);
    setLogStatus('Backed up ' + plural(entries.length, 'entry', 'entries') + '.');
  });

  $('log-restore').addEventListener('click', function(){ $('restore-picker').click(); });
  $('restore-picker').addEventListener('change', function(ev){
    var file = ev.target.files[0]; ev.target.value = '';
    if(!file) return;
    file.text().then(function(text){
      var data = JSON.parse(text);
      var list = Array.isArray(data) ? data : data.entries;
      if(!Array.isArray(list)) throw new Error('this file has no entries');
      var seen = {}; entries.forEach(function(e){ seen[(e.provider || 'orange') + '|' + e.tranDate] = e; });
      var added = 0, merged = 0;
      list.forEach(function(e){
        if(!e || !e.tranDate) return;
        e.provider = e.provider || 'orange';
        e.refs = e.refs || []; e.status = e.status || 'open';
        e.createdAt = e.createdAt || stamp(); e.updatedAt = e.updatedAt || stamp();
        e.id = e.id || 'e' + Date.now() + Math.random().toString(36).slice(2,7);
        var key = e.provider + '|' + e.tranDate, held = seen[key];
        if(!held){ entries.push(e); seen[key] = e; added++; return; }
        if((e.updatedAt || '') > (held.updatedAt || '')){
          entries = entries.map(function(x){ return x.id === held.id ? e : x; });
          seen[key] = e; merged++;
        }
      });
      entries.sort(byDate); persist(); renderLog(); refreshCaptureButtons();
      setLogStatus('Restored — ' + added + ' added, ' + merged + ' updated, the rest already matched.');
    }).catch(function(e){ setLogStatus('That file could not be read: ' + e.message, true); });
  });

  $('log-wipe').addEventListener('click', function(){
    if(!window.confirm('Erase all ' + plural(entries.length, 'entry', 'entries') + '? Back up first if you might need them.')) return;
    entries = []; openId = null; persist(); renderLog(); refreshCaptureButtons();
    setLogStatus('The log is empty.');
  });

  (function initProvider(){
    var saved = null;
    try{ saved = window.localStorage.getItem(PROV_KEY); }catch(e){}
    provider = PROVIDERS[saved] ? saved : 'orange';
    Array.prototype.forEach.call(document.querySelectorAll('[data-prov]'), function(b){
      b.setAttribute('aria-pressed', String(b.dataset.prov === provider));
    });
    applyConf();
    $('foot-prov').innerHTML = P().label + ' · join key <code>AMS.Original_Trancation = Report.System Reference</code>';
  })();

  loadLog();
  renderLog();
  refreshCaptureButtons();

})();

