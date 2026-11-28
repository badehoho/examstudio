'use strict';
const study=(()=>{
  const topics={
    count:['Counting records','Decide what one row represents before counting. A row can represent a whole invoice or one item on it.','One invoice with three line items is one invoice and three line items.','chinook-04','chinook-16','chinook-10','excel-pwc-q01'],
    distinct:['Distinct values','Count each different value once. SQL skips NULL in a distinct count; in Excel exclude blanks if the question calls for populated values.','Ten permits with the same event type contribute one unique type.','chinook-17','excel-pwc-q08'],
    filters:['Filtering the right records','Translate the question into conditions before counting or listing. Decide whether every condition must hold (AND) or whether any is enough (OR). Check strict bounds.','An invoice for exactly $20 is not greater than $20.','chinook-05','chinook-06','chinook-07','songs-04','excel-pwc-q11'],
    missing:['Missing values','Distinguish SQL NULL, an empty spreadsheet cell and a text marker such as N/A. They are not automatically equivalent.','A ZIP code stored as the literal text N/A is not a blank cell.','excel-pwc-q03','chinook-09'],
    patterns:['Matching text','A prefix matches the beginning of text; a substring can occur anywhere. In SQL LIKE, % matches zero or more characters.','C% matches Canada but not Mexico; %feat.% finds the marker within a song name.','chinook-08','songs-08'],
    fields:['Selecting and ordering fields','Return only the requested columns. For ranking, choose the right measurement and direction before limiting the number of results.','The fastest song by tempo need not be the longest by duration.','songs-02','songs-03','songs-01'],
    aggregates:['Averages','Add the observed values and divide by their count. SQL AVG ignores NULL; a zero value, unlike NULL, contributes to the average.','Tempos of 90 and 120 beats per minute average to 105.','songs-05'],
    textlength:['Measuring text','Measure the number of characters in each string before finding the maximum. Sorting the strings alphabetically answers a different question.','Lee has 3 characters and Smith has 5, so the larger length is 5.','chinook-12'],
    weekdays:['Working with weekdays','Extract the weekday from a date before filtering. SQLite’s %w convention represents Sunday as 0 and Saturday as 6.','The date 2024-01-07 gives 0 in that convention.','chinook-13'],
    joins:['Linking tables','Choose a key that connects the entities. Use names to find a record, not to guess its ID.','Find the artist by name, then match artists.id to songs.artist_id.','songs-06','songs-07'],
    duration:['Date arithmetic and units','Subtract the start time from the end time. Excel stores the difference in days, so convert before reporting minutes or hours.','A difference of 0.5 days is 12 hours, or 720 minutes.','excel-pwc-q17'],
    rounding:['Averaging and rounding in Excel','Filter to the requested records, calculate the duration for each, then take the average. Round the final average, not each observation.','An average of 2.3 hours rounded to the nearest half hour is 2.5 hours.','excel-pwc-q16']
  };
  const syntax={count:'SQL: COUNT(*)\nExcel: COUNTA(A2:A101) if the ID column is filled for every record',distinct:'SQL: COUNT(DISTINCT column)',filters:'SQL: WHERE amount > 10 AND amount < 20\nSQL: WHERE country IN (\'Brazil\', \'Chile\')',missing:'SQL: company IS NOT NULL\nExcel: =COUNTIF(A2:A101,"N/A")',patterns:"SQL: WHERE country LIKE 'C%'\nSQL: WHERE name LIKE '%feat.%'",fields:'SQL: ORDER BY duration_ms DESC LIMIT 3',aggregates:'Mean = sum of observed values ÷ number of observed values\nSQL: AVG(tempo)\nExcel: =AVERAGE(A2:A101)',textlength:'SQL: MAX(LENGTH(LastName))',weekdays:"SQLite: strftime('%w', date_column) = '0'",joins:'SQL: JOIN artists ON artists.id = songs.artist_id',duration:'Excel hours: =(B2-A2)*24\nExcel minutes: =(B2-A2)*1440',rounding:'Excel: =MROUND(AVERAGE(C2:C101),0.5)\nC contains hours for the eligible records only.'};
  const summaries={count:'Count rows at the right level: invoices or line items.',distinct:'Count unique values without counting repeats.',filters:'Keep only records that meet the task’s conditions.',missing:'Tell blanks, SQL NULLs and text markers apart.',patterns:'Find text at the start or anywhere in a field.',fields:'Choose columns, sort results and return the top rows.',aggregates:'Turn a list of values into one mean.',textlength:'Count characters and find the longest value.',weekdays:'Extract a weekday from a date and filter on it.',joins:'Match records from two tables using a shared key.',duration:'Convert a date difference to hours or minutes.',rounding:'Average eligible records, then round the result.'};
  const hints={
    'chinook-04':'What does one row in Invoice represent? How can you turn those rows into one count?',
    'chinook-16':'A single invoice can contain several items. Which table has one row per item, not per invoice?',
    'chinook-17':'Should two line items with the same price contribute one value or two?',
    'chinook-10':'Which table contains one row per employee rather than one row per transaction?',
    'chinook-05':'Should an invoice for exactly $20 be counted? Apply the condition before counting.',
    'chinook-06':'Which two conditions must be true at the same time? Do the endpoints count?',
    'chinook-07':'Should an invoice match all three countries, or just one of them?',
    'chinook-08':'You need a prefix, not a country name that contains C anywhere. Which column identifies the billing country?',
    'chinook-09':'Look for customers with a company value. How does SQL represent a value that was not provided?',
    'chinook-12':'Do you need the surname that sorts last, or the greatest number of characters?',
    'chinook-13':'Check how SQLite represents the weekday of a date. Which date field is relevant?',
    'songs-01':'Which two columns are requested? Does the question ask for a filter or every row?',
    'songs-02':'Which field measures tempo? Does decreasing order put the fastest or slowest first?',
    'songs-03':'Which field measures duration? Apply the limit after putting the longest songs first.',
    'songs-04':'Should a song pass if just one metric exceeds 0.6? Check the threshold for each metric.',
    'songs-05':'The question asks for one average, not a tempo for every song. How can you combine the values into one result?',
    'songs-06':'Where is the artist name stored, and which key connects that artist to a song?',
    'songs-07':'First find the artist by name. Which songs should contribute to the average?',
    'songs-08':'Look for the text feat. inside the song name rather than in the artist name.',
    'excel-pwc-q01':'Count records, not the column headers. Which field identifies a populated record?',
    'excel-pwc-q03':'A text marker is not necessarily an empty cell. Which marker does this workbook use?',
    'excel-pwc-q08':'If the same event type appears in ten rows, how many different types does that add?',
    'excel-pwc-q11':'Which records satisfy both the permit-type restriction and the student-film condition?',
    'excel-pwc-q16':'Filter to shooting permits first. In what unit is Excel’s date difference, and when should you round?',
    'excel-pwc-q17':'Filter to shooting permits. Are your duration values in minutes before you report the shortest?'
  };
  // Curated pairs only, not arbitrary questions from the same category.
  const pairs={'chinook-04':['chinook-16','chinook-10'],'chinook-16':['chinook-04','chinook-10'],'chinook-10':['chinook-04','chinook-16'],'chinook-05':['chinook-06'],'chinook-06':['chinook-05'],'songs-02':['songs-03'],'songs-03':['songs-02'],'songs-05':['songs-07'],'songs-07':['songs-05'],'excel-pwc-q16':['excel-pwc-q17'],'excel-pwc-q17':['excel-pwc-q16']};
  const labels={new:'Not attempted',wrong:'Incorrect',passed:'Passed',assisted:'Passed with a hint'};
  function load(key){try{const value=JSON.parse(localStorage.getItem(key));return value&&typeof value==='object'&&!Array.isArray(value)?Object.assign(Object.create(null),value):Object.create(null);}catch{return Object.create(null);}}
  const progress=load('examstudio.progress.v1'),known=load('examstudio.known.v1');
  function save(key,value){try{localStorage.setItem(key,JSON.stringify(value));}catch{$('storage-note').hidden=false;}}
  const byId=id=>questions.find(q=>q.id===id);
  const topicOf=id=>Object.keys(topics).find(k=>topics[k].slice(3).includes(id))||byId(id)?.concept;
  const status=id=>Object.hasOwn(labels,progress[id]?.status)?progress[id].status:'new';
  const label=id=>labels[status(id)];
  let follow=null, hintOpen=false, ready=false;
  const isFollowUp=()=>!!follow&&follow===active?.id;
  function matches(q){const c=$('concept-filter').value,s=$('progress-filter').value;return (c==='all'||c===topicOf(q.id))&&(s==='all'||s===status(q.id));}
  function panels(mode){for(const name of ['home','practice','knowledge','exam']){const on=name===mode;$(name).hidden=!on;const nav=$('nav-'+name);if(on)nav.setAttribute('aria-current','page');else nav.removeAttribute('aria-current');}}
  function clearFilters(){for(const id of ['subject','concept-filter','progress-filter'])$(id).value='all';$('search').value='';}
  function openQuestion(id,unassisted=false){follow=unassisted?id:null;panels('practice');if(unassisted){drafts.delete(id);clearFilters();}select(id,true);}
  function route(){
    const id=location.hash.slice(1);
    if(id!=='exam'&&examActive()){
      if(!confirmExit()){history.replaceState(null,'','#exam');panels('exam');return;}
    }
    if(id==='exam'){panels('exam');return;}
    if(id==='knowledge'||Object.keys(topics).some(k=>`topic-${k}`===id)){panels('knowledge');$('knowledge-topics').hidden=id!=='knowledge';for(const k of Object.keys(topics))$('topic-'+k).hidden=id!=='topic-'+k;if(id!=='knowledge')$('knowledge-detail').scrollIntoView({block:'nearest'});return;}
    if(!id||id==='home'||id==='main-tools'){panels('home');return;}
    panels('practice');if(!ready)return;
    const next=id==='practice'?(active?.id||questions[0]?.id):id;
    if(next){if(follow!==next)follow=null;select(next);}
  }
  function update(){
    if(!active)return;const id=active.id, state=status(id), solo=isFollowUp();
    $('practice-status').textContent=label(id);$('practice-status').dataset.state=state;
    $('hint-button').hidden=solo||hintOpen||!hintFor(active);
    $('reveal').hidden=solo;$('practice-rule').hidden=solo;
    document.querySelector('.experiment').hidden=solo||active.kind!=='sql';
    $('hint-text').hidden=solo||!hintOpen;
    const pair=state==='assisted'&&!solo?(pairs[id]||[]).find(x=>byId(x)&&status(x)==='new'&&!progress[x]?.aid):null;
    $('follow-up').hidden=!pair;$('follow-up').onclick=pair?()=>openQuestion(pair,true):null;
    $('pair-note').hidden=state!=='assisted'||!!pair||solo;
    $('pair-note').textContent='No unattempted related question is available yet.';
    $('follow-up-note').hidden=!solo;
    $('follow-up-rule').hidden=!topicOf(id)||!(hintOpen||solo);
    const group=topicOf(id);
    const listed=topics[group]?.slice(3)||[];
    const members=[...new Set([...listed,...questions.filter(q=>q.concept===group).map(q=>q.id)])];
    const position=members.indexOf(id);
    const alternatives=[...members.slice(position+1),...members.slice(0,position)].map(byId).filter(Boolean);
    const next=alternatives.find(q=>q.kind===active.kind);
    nextTopic.hidden=solo;nextTopic.disabled=!next;nextTopic.title=next?'':'No other question on this topic in this subject';
    nextTopic.textContent=next?'Next question on this topic →':'No other question in this topic and subject';
    nextTopic.onclick=next?()=>openQuestion(next.id):null;
  }
  const hintFor=q=>q?.hint||hints[q?.id];
  function selected(q){hintOpen=false;$('hint-text').textContent=hintFor(q)||'';
    $('scratch-input').value='';$('scratch-result').textContent='';
    $('scratch-label').textContent=q.kind==='sql'?'Try a SQL query':'Try an Excel formula';
    $('scratch-help').textContent=q.kind==='sql'?'Preview the result without grading. Copy the query to Your SQL query when you want to check it.':'Uses the film-permit workbook. Supports arithmetic, A1 ranges, SUM, AVERAGE, MIN, MAX, COUNT, COUNTA, COUNTBLANK, COUNTIF and COUNTIFS. Copy the number to Your numeric result. Other formulas can be run in Excel.';
    $('follow-up-note').textContent='Try this question without hints. If you review the concept, your next correct answer counts as assisted.';
    const group=topicOf(q.id);
    $('practice-time').textContent=`Suggested time: ${q.kind==='number'||group==='joins'?'2–3':'1–2'} min`;
    $('practice-rule').href=group?'#topic-'+group:'#knowledge';$('follow-up-rule').href=$('practice-rule').getAttribute('href');update();}
  function store(id,record){progress[id]=record;save('examstudio.progress.v1',progress);}
  function assisted(id){if(isFollowUp())return;store(id,{status:status(id),aid:true});update();}
  function checked(id,result,answer){if(!answer.trim())return;const aid=!!progress[id]?.aid;
    store(id,{aid,status:result.correct?(aid?'assisted':'passed'):'wrong'});
    renderList();update();}
  $('hint-button').onclick=()=>{if(!active||!hintFor(active)||isFollowUp())return;hintOpen=true;assisted(active.id);if(!$('follow-up-rule').hidden)$('follow-up-rule').focus();};
  const nextTopic=text('button','Next question on this topic →');nextTopic.id='next-topic';nextTopic.type='button';$('follow-up').before(nextTopic);
  const followRule=$('follow-up-rule');
  followRule.onclick=()=>{if(isFollowUp()&&status(active.id)!=='passed')store(active.id,{status:status(active.id),aid:true});};
  for(const id of ['concept-filter','progress-filter','subject'])$(id).onchange=()=>{renderList();update();};
  function buildKnowledge(){const detail=text('div','');detail.id='knowledge-detail';$('knowledge').append(detail);for(const [id,[title,rule,example,exercise]] of Object.entries(topics)){
    $('concept-filter').append(new Option(title,id));
    const card=text('article','');card.className='topic';card.id='topic-'+id;
    const box=document.createElement('input');box.type='checkbox';box.id='known-'+id;box.checked=known[id]===true;
    const tile=text('a','');tile.href='#topic-'+id;tile.className='topic-tile';const titleLine=text('strong',title);const mark=text('span','✓');mark.className='topic-mark';mark.setAttribute('aria-hidden','true');titleLine.append(mark);
    const updateMark=()=>{tile.dataset.known=String(box.checked);mark.hidden=!box.checked;tile.setAttribute('aria-label',title+(box.checked?' (marked as known)':'')+': '+summaries[id]);};updateMark();
    const ids=topics[id].slice(3);const hasSql=ids.some(x=>!x.startsWith('excel-')),hasExcel=ids.some(x=>x.startsWith('excel-'));
    const badge=text('span',hasSql&&hasExcel?'SQL + Excel':hasSql?'SQL':'Excel');badge.className='topic-subject';
    tile.append(titleLine,text('small',summaries[id]),badge);$('knowledge-topics').append(tile);
    box.onchange=()=>{known[id]=box.checked;save('examstudio.known.v1',known);updateMark();};
    const lab=text('label','');lab.append(box,document.createTextNode('I know this topic'));
    const link=text('a','Try a real exercise');link.id='example-'+id;link.href='#'+exercise;link.className='example-link';
    link.onclick=()=>{clearFilters();};
    const back=text('a','← All topics');back.href='#knowledge';
    card.hidden=true;card.append(back,text('h3',title),text('h4','In plain words'),text('p',rule),text('h4','Formula or syntax'),text('pre',syntax[id]),text('h4','Example'),text('p',example),link,lab);detail.append(card);
  }}
  // Each ticket has three fixed slots: Chinook SQL count, Songs SQL average, Excel numeric count.
  const pools=[['chinook-04','chinook-16','chinook-10','chinook-17','chinook-05'],['songs-05','songs-07'],['excel-pwc-q01','excel-pwc-q08','excel-pwc-q03','excel-pwc-q11']];
  const combinations=[...pools[0],'extra-chinook-playlist-count','extra-chinook-invoice-band'].flatMap(a=>[...pools[1],'extra-songs-mean-valence'].flatMap(b=>[...pools[2],'extra-excel-borough-variety'].map(c=>[a,b,c])));
  const tickets=pools[0].flatMap((a,i)=>pools[1].map((b,j)=>[a,b,pools[2][(i+j)%pools[2].length]]));
  const signature=ids=>ids.join('|');
  const ticketKeys=new Set(tickets.map(signature));
  const randomPool=combinations.filter(ids=>!ticketKeys.has(signature(ids)));
  let examIds=tickets[0],selectedTicket=0;
  let exam=null,timerId=null;
  const examActive=()=>['running','paused'].includes(exam?.phase);
  function confirmExit(){if(!window.confirm('Leave this exam? Your attempt will end without a score. You will need to start again.'))return false;abandonExam();return true;}
  for(const id of ['nav-home','nav-practice','nav-knowledge'])$(id).onclick=event=>{if(examActive()&&!confirmExit())event.preventDefault();};
  const examNav=text('nav','');examNav.id='exam-navigation';examNav.setAttribute('aria-label','Exam questions');
  const examForm=$('exam-form');examForm.prepend(examNav);$('exam-timer').before($('exam-start'));
  const prep=text('div','');prep.id='exam-prep';$('exam-start').before(prep);
  const choices=text('div','');choices.id='exam-choices';prep.before(choices);
  const ticketLabel=text('label','Choose a ticket');ticketLabel.htmlFor='exam-ticket';
  const ticketSelect=text('select','');ticketSelect.id='exam-ticket';
  const ticketName=i=>`Ticket ${String(i+1).padStart(2,'0')}`;
  tickets.forEach((_,i)=>ticketSelect.append(new Option(ticketName(i),String(i+1))));
  ticketSelect.hidden=true;ticketLabel.hidden=true;
  const ticketGrid=text('div','');ticketGrid.id='exam-ticket-grid';ticketGrid.setAttribute('role','group');ticketGrid.setAttribute('aria-label','Choose a ticket');
  const tiles=tickets.map((_,i)=>{const tile=text('button','');tile.type='button';tile.className='exam-ticket-tile';tile.append(text('strong',ticketName(i)),text('small','3 questions · 6 min'));tile.onclick=()=>chooseTicket(i);ticketGrid.append(tile);return tile;});
  const randomButton=text('button','Generate random test');randomButton.id='exam-random';randomButton.type='button';
  const choiceLabel=text('p','');choiceLabel.id='exam-choice';choiceLabel.setAttribute('role','status');
  choices.append(text('h3','Choose a ticket'),ticketGrid,ticketLabel,ticketSelect,randomButton,choiceLabel);
  const controls=text('div','');controls.id='exam-clock';$('exam-timer').before(controls);controls.append($('exam-timer'));
  const pause=text('button','Pause timer');pause.id='exam-pause';pause.type='button';controls.append(pause);controls.hidden=true;
  const paused=text('p','Timer paused. Resume when ready to return to your questions.');paused.id='exam-paused';paused.hidden=true;controls.after(paused);
  const fileFor=q=>q.kind==='sql'?q.dataset+'.sqlite':q.download;
  function buildPrep(){choiceLabel.textContent=(selectedTicket===null?'Random set':ticketName(selectedTicket))+' · Chinook count / Songs average / Excel count';
    tiles.forEach((tile,i)=>tile.setAttribute('aria-pressed',String(selectedTicket===i)));
    randomButton.setAttribute('aria-pressed',String(selectedTicket===null));
    $('exam-start').disabled=examIds.some(id=>!byId(id));prep.replaceChildren(text('strong','Get your files ready first'));const files=text('ul','');for(const file of new Set(examIds.map(byId).filter(Boolean).map(fileFor))){const link=text('a',file);link.href='/api/download?name='+encodeURIComponent(file);const item=text('li','');item.append(link);files.append(item);}prep.append(files);}
  function chooseTicket(index){selectedTicket=index;examIds=tickets[index];ticketSelect.value=String(index+1);buildPrep();}
  ticketSelect.onchange=()=>chooseTicket(Number(ticketSelect.value)-1);
  randomButton.onclick=()=>{const available=randomPool.filter(ids=>signature(ids)!==signature(examIds)&&ids.every(byId));if(!available.length)return;
    examIds=available[Math.floor(Math.random()*available.length)];selectedTicket=null;ticketSelect.selectedIndex=-1;buildPrep();};
  function showExamQuestion(index,focus=false){
    exam.inputs.forEach(({card,button},i)=>{card.hidden=i!==index;if(i===index)button.setAttribute('aria-current','step');else button.removeAttribute('aria-current');});
    if(focus)exam.inputs[index].card.querySelector('h3').focus();
  }
  function tick(){if(exam?.phase!=='running')return;const seconds=Math.max(0,Math.ceil((exam.end-Date.now())/1000));
    $('exam-timer').textContent=`Time left: ${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`;
    if(Date.now()>=exam.end)finish();}
  function abandonExam(){
    clearInterval(timerId);timerId=null;exam=null;
    examForm.hidden=true;controls.hidden=true;paused.hidden=true;$('exam-timer').hidden=true;
    $('exam-questions').replaceChildren();$('exam-errors').replaceChildren();$('exam-errors').hidden=true;$('exam-review').hidden=true;
    prep.hidden=false;choices.hidden=false;$('exam-start').hidden=false;$('exam-summary').textContent='Exam ended without a score. Start a new attempt when you are ready.';
  }
  window.addEventListener('beforeunload',event=>{if(examActive()){event.preventDefault();event.returnValue=true;}});
  pause.onclick=()=>{if(exam?.phase==='running'){
    exam.remaining=exam.end-Date.now();if(exam.remaining<=0){finish();return;}
    exam.phase='paused';clearInterval(timerId);timerId=null;examForm.hidden=true;paused.hidden=false;pause.textContent='Resume timer';
  }else if(exam?.phase==='paused'){
    exam.end=Date.now()+exam.remaining;exam.phase='running';examForm.hidden=false;paused.hidden=true;pause.textContent='Pause timer';timerId=setInterval(tick,250);tick();
  }};
  function start(){if(['running','paused','grading'].includes(exam?.phase))return;
    const items=examIds.map(byId);if(items.some(x=>!x))return;
    exam={phase:'running',end:Date.now()+360000,inputs:[]};$('exam-start').hidden=true;prep.hidden=true;choices.hidden=true;controls.hidden=false;paused.hidden=true;pause.textContent='Pause timer';$('exam-review').hidden=true;$('exam-errors').hidden=true;$('exam-summary').textContent='';
    examNav.replaceChildren(text('strong','Questions'));
    $('exam-questions').replaceChildren(...items.map((q,i)=>{
      const card=text('article','');card.className='exam-question';const label=text('label',q.kind==='sql'?'Your SQL query':'Your numeric answer');label.htmlFor='exam-answer-'+i;
      const heading=text('h3',q.prompt);heading.tabIndex=-1;
      const kind=q.kind==='sql'?'SQL':'Excel';const button=text('button','');button.type='button';button.className='exam-step';const progressLabel=text('small','Blank');button.append(text('span',`${i+1} · ${kind}`),progressLabel);button.onclick=()=>showExamQuestion(i,true);examNav.append(button);
      const input=text('textarea','');input.id=label.htmlFor;input.rows=3;input.maxLength=12000;input.spellcheck=false;
      const link=text('a','Download dataset');link.href='/api/download?name='+encodeURIComponent(fileFor(q));
      const entry={q,answer:'',card,button};exam.inputs.push(entry);input.oninput=()=>{if(exam.phase!=='running')return;if(Date.now()>=exam.end){finish();return;}entry.answer=input.value;progressLabel.textContent=entry.answer.trim()?'Answered':'Blank';};
      card.append(text('p',`QUESTION ${i+1} OF ${items.length} · ${kind.toUpperCase()}`),heading,link,label,input);
      if(i<items.length-1){const next=text('button','Next question →');next.type='button';next.onclick=()=>showExamQuestion(i+1,true);card.append(next);}
      return card;
    }));showExamQuestion(0);$('exam-form').hidden=false;$('exam-timer').hidden=false;timerId=setInterval(tick,250);tick();}
  const requestCheck=(id,answer)=>api('/api/check',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id,answer})});
  $('scratch-form').onsubmit=async event=>{
    event.preventDefault();if(!active)return;
    const id=active.id,version=selectionVersion,answer=$('scratch-input').value;
    const current=()=>active?.id===id&&selectionVersion===version&&$('scratch-input').value===answer;
    $('scratch-run').disabled=true;$('scratch-result').textContent='Calculating locally…';
    try{const r=await api('/api/calculate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id,answer})});if(!current())return;
      $('scratch-result').textContent=r.error?'Cannot calculate: '+r.error:r.columns?[r.columns.join(' | '),...r.rows.map(row=>row.map(value=>value??'NULL').join(' | ')),...(r.row_count>r.rows.length?[`Showing the first ${r.rows.length} of ${r.row_count} rows.`]:[])].join('\n'):String(r.value);
    }catch(error){if(current())$('scratch-result').textContent=error.message;}
    finally{$('scratch-run').disabled=false;}
  };
  $('scratch-input').oninput=()=>{$('scratch-result').textContent='';};

  async function finish(){if(exam?.phase!=='running')return;
    const current=exam;current.phase='grading';clearInterval(timerId);timerId=null;
    const entries=current.inputs;
    $('exam-form').hidden=true;$('exam-timer').hidden=true;controls.hidden=true;$('exam-summary').textContent='Checking your exam locally…';
    const results=await Promise.all(entries.map(async ({q,answer})=>{
      if(!answer.trim())return {q,answer,state:'Unanswered'};
      try{const r=await requestCheck(q.id,answer);return {q,answer,state:r.correct?'Correct':r.error?'Invalid answer':'Incorrect',reason:r.error};}
      catch{return {q,answer,state:'Not checked',reason:'Local checker unavailable.'};}
    }));
    // An unavailable checker is not a failed answer.
    const unavailable=results.filter(r=>r.state==='Not checked').length;
    const correct=results.filter(r=>r.state==='Correct').length;
    $('exam-summary').textContent=`${correct} / ${results.length} correct${unavailable?` · ${unavailable} could not be checked`:''}. This score checks results, not reasoning.`;
    $('exam-errors').replaceChildren(...results.map(r=>{
      const card=text('article','');card.className='exam-review-item';card.dataset.result=r.state==='Correct'?'correct':r.state==='Not checked'?'neutral':'wrong';
      card.append(text('h3',r.state+' · '+r.q.title));if(r.answer.trim())card.append(text('pre',r.answer));if(r.reason)card.append(text('p',r.reason));
      if(r.state!=='Correct'){const link=text('a','Review the concept');link.href=topicOf(r.q.id)?'#topic-'+topicOf(r.q.id):'#knowledge';
        card.append(text('p',hints[r.q.id]||'Compare your method with the worked solution.'),link);
        api('/api/solution?id='+encodeURIComponent(r.q.id)).then(s=>{const d=document.createElement('details');d.append(text('summary','Worked solution'),text('pre',(s.reference_sql||`Reference result: ${s.answer}`)+'\n'+s.explanation));card.append(d);}).catch(()=>card.append(text('p','Worked solution unavailable.')));
      }return card;
    }));
    current.phase='done';$('exam-start').textContent='Start timer';$('exam-start').hidden=false;prep.hidden=false;choices.hidden=false;$('exam-review').textContent='Show errors & explanations';$('exam-review').hidden=false;
  }
  $('exam-start').onclick=start;$('exam-form').onsubmit=e=>{e.preventDefault();finish();};
  $('exam-review').onclick=()=>{$('exam-errors').hidden=!$('exam-errors').hidden;$('exam-review').textContent=$('exam-errors').hidden?'Show errors & explanations':'Hide review';};
  addEventListener('hashchange',route);
  buildKnowledge();route();
  api('/api/catalog').then(data=>{questions=data;ready=true;$('exam-start').disabled=examIds.some(id=>!byId(id));buildPrep();renderList();route();}).catch(e=>{$('startup').textContent='Could not load local materials: '+e.message;$('exam-summary').textContent='Question bank could not be loaded.';});
  return {matches,label,openQuestion,selected,checked,assisted,isFollowUp};
})();
