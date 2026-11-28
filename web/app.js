'use strict';
const $=id=>document.getElementById(id);
let questions=[],active=null,drafts=new Map(),lastResult=null,selectionVersion=0;
async function api(path,options){const r=await fetch(path,options);const data=await r.json();if(!r.ok)throw Error(data.error||`HTTP ${r.status}`);return data;}
function text(tag,value){const e=document.createElement(tag);e.textContent=value;return e;}
function renderList(){
  const query=$('search').value.trim().toLowerCase(),subject=$('subject').value;
  const filtered=questions.filter(q=>(subject==='all'||q.kind===subject)&&`${q.id} ${q.title} ${q.dataset||''}`.toLowerCase().includes(query)&&(typeof study==='undefined'||study.matches(q)));
  $('count').textContent=`${filtered.length} of ${questions.length} source-backed exercises`;
  $('question-list').replaceChildren(...filtered.map(q=>{const b=document.createElement('button');b.type='button';b.dataset.id=q.id;b.setAttribute('aria-current',String(active?.id===q.id));b.append(text('small',`${q.id.toUpperCase()} · ${q.kind==='sql'?'SQL':'EXCEL'}`),document.createTextNode(q.title));if(typeof study!=='undefined')b.append(text('small',study.label(q.id)));b.onclick=()=>typeof study==='undefined'?select(q.id,true):study.openQuestion(q.id);return b;}));
  $('empty').hidden=filtered.length!==0;
}
async function select(id,push=false){
  const q=questions.find(q=>q.id===id);
  if(!q){$('startup').hidden=false;$('startup').textContent='Question ID not found. Choose a material from the list.';$('exercise').hidden=true;return;}
  if(active)drafts.set(active.id,$('answer').value);
  active=q;const version=++selectionVersion;
  if(push&&location.hash!==`#${q.id}`)history.pushState(null,'',`#${q.id}`);
  $('startup').hidden=true;$('exercise').hidden=false;
  $('prompt').textContent=q.prompt;$('tag').textContent=`${q.kind==='sql'?'SQL / '+q.dataset:'EXCEL / NUMERIC RESULT'} · ${q.id}`;
  $('verification').textContent='Source-backed · local checks';$('source').textContent=q.source;
  document.querySelector('.experiment').hidden=q.kind!=='sql';
  $('answer').value=drafts.get(q.id)||'';
  $('answer-label').textContent=q.kind==='sql'?'Your SQL query':'Your numeric result';
  $('answer').placeholder=q.kind==='sql'?'Write a read-only SELECT query…':'Enter a number (decimal dot or decimal comma; no thousands separators)';
  $('input-help').textContent=q.kind==='sql'?'One read-only query · 500 returned rows maximum · bounded execution.':'Calculate in Excel, then enter the result. This checks the value, not your formula or workbook.';
  $('order').textContent=q.kind==='sql'?(q.ordered?'Row order matters.':'Row order ignored; duplicates and column order matter.'):(q.tolerance?`Allowed difference from the expected answer: ±${q.tolerance}`:'Exact answer required');
  const file=q.kind==='sql'?q.dataset+'.sqlite':q.download;
  $('download').hidden=!file;$('download').href=file?'/api/download?name='+encodeURIComponent(file):'#';
  $('feedback').textContent='';$('feedback').dataset.state='';$('solution').hidden=true;$('solution').textContent='';$('results').replaceChildren();lastResult=null;renderDiagnostic();
  $('schema').replaceChildren(text('p','Loading structure…'));renderList();
  if(typeof study!=='undefined')study.selected(q);
  if(q.kind==='sql'){
    try{const tables=await api('/api/schema?dataset='+encodeURIComponent(q.dataset));if(version!==selectionVersion)return;
      $('schema').replaceChildren(...tables.map(t=>{const block=document.createElement('div');block.append(text('strong',t.table),text('p',t.columns.map(c=>c.name+' '+c.type).join(' · ')));return block;}));
    }catch(e){if(version===selectionVersion)$('schema').textContent=e.message;}
  }else{$('schema').replaceChildren(text('p',q.data_preview?JSON.stringify(q.data_preview,null,2):'Download the source workbook and follow the sheet/cell references shown above.'));}
}
function renderDiagnostic(){
  const d=lastResult?.diagnostic;
  $('diagnostic').textContent=!$('diagnostics-enabled').checked?'Diagnostic disabled; the checker still runs.':d?`Expected: ${d.expected_rows} row(s) × ${d.expected_columns} column(s). Your result: ${d.actual_rows} row(s) × ${d.actual_columns} column(s). ${d.order_matters?'Row order is checked.':'Row order is ignored.'} If shape matches but values differ, inspect the filter population, join keys, aggregation and units.`:'';
}
function renderTable(columns,rows){
  $('results').replaceChildren();if(!columns)return;
  const table=document.createElement('table'),head=document.createElement('thead'),h=document.createElement('tr'),body=document.createElement('tbody');
  h.append(...columns.map(c=>text('th',c)));head.append(h);
  rows.forEach(row=>{const tr=document.createElement('tr');tr.append(...row.map(v=>text('td',v===null?'NULL':String(v))));body.append(tr);});table.append(head,body);$('results').append(table);
}
$('attempt').onsubmit=async event=>{
  event.preventDefault();if(!active||$('check').disabled)return;
  const id=active.id,version=selectionVersion,answer=$('answer').value;
  const current=()=>active?.id===id&&selectionVersion===version&&$('answer').value===answer;
  drafts.set(id,answer);$('check').disabled=true;$('feedback').textContent='Checking locally…';
  try{const r=await api('/api/check',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id,answer})});if(!current())return;
    lastResult=r;$('feedback').dataset.state=r.error?'error':r.correct?'correct':'wrong';$('feedback').textContent=r.error?`Cannot check: ${r.error}`:r.correct?`Matches. ${r.message}`:`Not yet. ${r.message}`;renderDiagnostic();renderTable(r.columns,r.rows||[]);if(typeof study!=='undefined')study.checked(id,r,answer);
  }catch(e){if(current()){$('feedback').dataset.state='error';$('feedback').textContent=`Local service error: ${e.message}. Your draft is unchanged; try again.`;}}
  finally{$('check').disabled=false;}
};
$('answer').oninput=()=>{
  if(active)drafts.set(active.id,$('answer').value);
  lastResult=null;$('feedback').dataset.state='';$('feedback').textContent='Draft changed — run the check again.';
  $('results').replaceChildren();renderDiagnostic();
};
$('reveal').onclick=async()=>{
  if(!active||(typeof study!=='undefined'&&study.isFollowUp()))return;const id=active.id,version=selectionVersion;
  const current=()=>active?.id===id&&selectionVersion===version;
  try{const s=await api('/api/solution?id='+encodeURIComponent(id));if(!current())return;
    $('solution').textContent=(s.reference_sql||`Reference result: ${s.answer}`)+'\n\n'+s.explanation+'\n\n'+(s.verification||'See source and verification evidence.');$('solution').hidden=false;if(typeof study!=='undefined')study.assisted(id);
  }catch(e){if(current())$('feedback').textContent=e.message;}
};
$('diagnostics-enabled').onchange=renderDiagnostic;
$('search').oninput=renderList;$('subject').onchange=renderList;
addEventListener('popstate',()=>{if(typeof study==='undefined')select(location.hash.slice(1)||questions[0]?.id);});
if(typeof document!=='undefined'&&!$('home'))api('/api/catalog').then(data=>{questions=data;renderList();select(location.hash.slice(1)||questions[0]?.id);}).catch(e=>{$('startup').textContent='Could not load local materials: '+e.message;});
