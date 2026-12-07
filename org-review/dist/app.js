import {parseWorkbook} from './importer.js';
import {browserDemo} from './workspace-mode.js';
import {initWorkspace,loadData,loadSheet,saveRecord,importBatch,getDirectory,saveAccount,saveRoute} from './json-store.js';
import {renderBackup} from './workspace-backup.js';
import {renderAnalysis} from './analysis.js';
import {renderSheets} from './sheet-view.js';
import {editRequest,addReview,showRecord} from './record-form.js';
import {dashboard} from './dashboard.js';
import {esc,number,option,button,empty,toast,modal,errorMessage} from './ui.js';
import {ROLE_LABELS,STAGE_LABELS,stageOf,canSee,canEditDraft,canReviewRow,nextStage,previousStage,moveRecord,assertSave,directoryActor} from './workflow.js';
import {renderEntry,renderAdmin} from './role-entry.js';
import {mountAttachments,summarizeRow,evidenceTypes} from './attachments.js';
import {renderInbox,progressRail,submitLabel} from './inbox.js';

const $=selector=>document.querySelector(selector);
const shell=$('.app-shell'), entry=$('#role-entry'), main=$('#app'), dialog=$('#modal');
const picker=$('#workbook-file'), evidencePicker=$('#evidence-file');
evidencePicker.accept=evidenceTypes;
const views={dashboard:'검토 현황',requests:'건별 업무함',analysis:'비교 분석',sheets:'원본 시트',admin:'권한 관리'};
const descriptions={dashboard:'부처 요구 규모와 검토 차수별 집계를 확인하세요.',requests:'요구 건을 선택해 담당 단계의 업무를 처리하세요.',analysis:'분류와 검토 차수를 선택해 정원·기구의 변화를 비교하세요.',sheets:'가져온 파일의 원본자료와 총괄표를 시트별로 조회하세요.',admin:'담당자의 역할과 부처별 소관 부서를 관리하세요.'};
let actor=null, directory={accounts:[],routes:[]}, records=[], sheets=[], year='', view='requests', metric='staff';
let localFiles=[], selectedId='', ready=false, generation=0, accessEpoch=0, filter=newFilter();
function newFilter(stage=''){return {q:'',ministry:'',stage,page:0};}
const selected=()=>records.find(r=>r.id===selectedId);
const routes=()=>directory.routes;
const canImport=()=>['ministry','lead'].includes(actor?.role);
const canArchive=()=>['lead','admin'].includes(actor?.role);
const allowView=name=>!!actor && (name!=='admin'||actor.role==='admin') && (name!=='sheets'||canArchive());
function guard(epoch=accessEpoch,dir=getDirectory()){
  const live=directoryActor(actor?.id,dir);
  if (!actor || epoch!==accessEpoch || !live || ['id','role','ministry','department'].some(k=>(live[k]||'')!==(actor[k]||''))) throw new Error('담당 권한이 변경되었습니다. 역할을 다시 선택하세요.');
}
function fail(err){
  const message=errorMessage(err);toast(message);
  if (!ready && actor) main.innerHTML='<div class="panel empty"><h2>자료를 열 수 없습니다</h2><p>'+esc(message)+'</p>'+button('retry','다시 불러오기')+'</div>';
}
async function choose(){
  const epoch=++accessEpoch;++generation;
  ready=false;actor=null;records=[];sheets=[];selectedId='';main.replaceChildren();
  if(dialog.open)dialog.close();
  shell.hidden=true;entry.hidden=false;
  entry.innerHTML=empty('업무 자료 JSON 파일을 여는 중입니다.');
  window.scrollTo(0,0);
  try {
    await initWorkspace();
    if(epoch!==accessEpoch)return;
    renderEntry(entry,{directory:getDirectory(),onEnter:enter});
  } catch(error) {
    if(epoch!==accessEpoch)return;
    entry.innerHTML='<div class="panel empty"><h2>업무 자료를 열 수 없습니다</h2><p role="alert">'+esc(errorMessage(error))+'</p>'+button('retry-entry','다시 불러오기')+'</div>';
  }
}
async function enter(picked){
  ++accessEpoch;actor=picked;year='';filter=newFilter();
  view=actor.role==='admin'?'admin':'requests';
  entry.hidden=true;shell.hidden=false;
  try{
    await reload();
  }catch(e){fail(e);}
  window.scrollTo(0,0);
}
async function reload(){
  const epoch=accessEpoch,tick=++generation;ready=false;
  main.innerHTML=empty('업무 자료를 불러오는 중입니다.');
  const data=await loadData();
  if(tick!==generation || !actor)return;
  directory=data.directory;
  try {guard(epoch,directory);} catch(error) {
    await choose();toast(errorMessage(error));return;
  }
  records=data.records.filter(r=>canSee(actor,r,directory.routes)).sort((a,b)=>String(b.updatedAt||'').localeCompare(String(a.updatedAt||''))||(a.sourceRow||0)-(b.sourceRow||0));
  sheets=canArchive()?data.sheets:[];
  const years=[...new Set(records.map(r=>String(r.year)))].sort().reverse();
  if(!years.includes(year))year=years[0]||'2027';
  ready=true;render();
}
function render(){
  if(!ready || !actor)return;
  const rows=records.filter(r=>String(r.year)===year);
  $('#page-crumb').textContent=views[view];
  $('#active-identity').textContent=[actor.ministry || actor.department,ROLE_LABELS[actor.role]].filter(Boolean).join(' · ');
  $('#import-btn').hidden=!canImport();
  document.querySelectorAll('[data-view]').forEach(item=>{
    item.hidden=!allowView(item.dataset.view);
    const active=item.dataset.view===view;item.classList.toggle('active',active);
    if(active)item.setAttribute('aria-current','page');else item.removeAttribute('aria-current');
  });
  const scoped=!['sheets','admin'].includes(view);
  const years=[...new Set([year,...records.map(r=>String(r.year))])].sort().reverse();
  main.innerHTML='<header class="page-head"><div><span class="eyebrow">'+esc(scoped?year+'년도 정기직제':ROLE_LABELS[actor.role])+'</span><h1>'+views[view]+'</h1><p>'+descriptions[view]+'</p></div><div class="actions">'+
    (scoped?'<select id="year" aria-label="직제 연도">'+years.map(y=>option(y,y+'년도',year)).join('')+'</select>':'')+
    (actor.role==='ministry' && ['requests','dashboard'].includes(view)?button('file-new','파일로 요구 작성','secondary','file')+button('new','요구 작성','primary','plus'):'')+'</div></header><div id="screen"></div>';
  const screen=$('#screen');
  if(view==='requests')renderInbox(screen,rows,actor,filter,routes());
  if(view==='dashboard')screen.innerHTML=dashboard(rows,metric);
  if(view==='analysis')renderAnalysis(screen,rows);
  if(view==='sheets')renderSheets(screen,sheets,loadSheet);
  if(view==='admin'){
    const epoch=accessEpoch;
    renderAdmin(screen,{actor,directory,onChange:reload,
      saveAccount:(value,before)=>{guard(epoch);return saveAccount(actor,value,before);},
      saveRoute:(value,before)=>{guard(epoch);return saveRoute(actor,value,before);}
    });
    renderBackup(screen.querySelector('.permission-panels'),{
      guard:()=>guard(epoch),onRestore:choose
    });
  }
  if($('#year'))$('#year').onchange=e=>{year=e.target.value;filter=newFilter();render();};
}
async function persist(before,next,epoch,attachment){
  guard(epoch);
  const saved=await saveRecord(next,before?.version??null,dir=>{
    guard(epoch,dir);assertSave(actor,before,next,dir.routes);
  },attachment);
  guard(epoch);year=String(next.year);await reload();
  return records.find(r=>r.id===next.id) || saved;
}
function editor(record=null,file=null){
  guard();
  if(actor.role!=='ministry' || (record && !canEditDraft(actor,record)))return;
  const epoch=accessEpoch;
  editRequest(record,{year,ministry:actor.ministry,lockedMinistry:true,initialTitle:file?.name.replace(/\.[^.]+$/,'')||'',fileName:file?.name||''},async r=>{
    if(!record)r.workflow={stage:'draft',history:[]};
    const saved=await persist(record,r,epoch);
    detail(saved,file);toast('요구 초안을 저장했습니다.');
  });
}
function historyView(r){
  const events=r.workflow?.history || [];
  return '<section class="history-section"><h3>처리 이력</h3>'+(events.length?'<ol>'+events.map(e=>'<li><strong>'+esc(STAGE_LABELS[e.from])+' → '+esc(STAGE_LABELS[e.to])+'</strong><small>'+esc(ROLE_LABELS[e.role]||e.role)+' · '+esc(e.actor)+' · '+esc(new Date(e.at).toLocaleString('ko-KR'))+'</small>'+(e.note?'<p>'+esc(e.note)+'</p>':'')+'</li>').join('')+'</ol>':'<p class="muted">등록된 단계 이동이 없습니다.</p>')+'</section>';
}
function detail(r,file=null){
  if(!r || !canSee(actor,r,routes()))return;
  selectedId=r.id;
  const epoch=accessEpoch;
  const editable=canEditDraft(actor,r),reviewable=canReviewRow(actor,r);
  const next=nextStage(actor,r,routes()),prev=previousStage(actor,r,routes());
  const acts=[editable?button('edit','초안 수정'):'',reviewable?button('review','검토 차수 추가','secondary','plus'):'',prev?button('return','보완 요청'):'',next?button('advance',submitLabel[next],'primary'):''].join('');
  const route=routes().find(x=>x.ministry===r.ministry && x.enabled!==false);
  const header=progressRail(stageOf(r))+'<small class="muted">소관 취합 부서 · '+esc(route?.department||'권한 관리에서 배정 필요')+'</small>';
  const el=showRecord(r,{actions:acts||button('close','닫기'),workflowHeader:header,history:historyView(r)});
  let attachmentRecord=r;
  mountAttachments(el.querySelector('#row-evidence'),r,{editable,initialFile:file,onSave:async (changed,attachment)=>{
    const saved=await persist(attachmentRecord,changed,epoch,attachment);attachmentRecord=saved;return saved;
  }});
  const summary=el.querySelector('#row-summary');
  const canSummarize=editable && !browserDemo;
  if(r.aiSummary || (canSummarize && r.sourceRow)){
    summary.innerHTML='<section class="review-card"><h3>요구 행 AI 요약</h3>'+(r.aiSummary?'<p class="review-note">'+esc(r.aiSummary.summary)+'</p><small>'+esc(r.aiSummary.model)+'</small>':'<p class="muted">이 요구 행의 내용과 수량만 BizRouter에 보내 요약합니다.</p>')+(canSummarize?button('summarize-row',r.aiSummary?'다시 요약':'BizRouter로 행 요약','secondary'):'')+'<p role="status"></p></section>';
    const b=summary.querySelector('button');
    if(b)b.onclick=async()=>{
      b.disabled=true;const feedback=summary.querySelector('[role=status]');feedback.textContent='BizRouter에서 요약 중입니다.';
      try{guard(epoch);const current=selected(),aiSummary=await summarizeRow(current);
        const saved=await persist(current,{...current,aiSummary},epoch);if(el.open && selectedId===saved.id)detail(saved);
      }catch(error){feedback.textContent=errorMessage(error);}finally{b.disabled=false;}
    };
  }
}
function transition(isReturn){
  const r=selected(),epoch=accessEpoch;
  const to=isReturn?previousStage(actor,r,routes()):nextStage(actor,r,routes());
  if(!to)throw new Error('현재 담당자가 처리할 수 없는 단계입니다.');
  if(!isReturn && stageOf(r)==='review' && !r.reviews?.length)throw new Error('검토 차수를 먼저 저장하세요.');
  const label=isReturn?'보완 요청':submitLabel[to];
  const el=modal(label,'<form id="handoff"><div class="dialog-body stack"><div class="form-context"><strong>'+esc(r.title)+'</strong><p>'+esc(STAGE_LABELS[stageOf(r)])+' → '+esc(STAGE_LABELS[to])+'</p></div><label class="field">'+(isReturn?'보완 사유 (필수)':'전달 의견 (선택)')+'<textarea name="note" maxlength="2000" '+(isReturn?'required':'')+'></textarea></label><p class="form-error" role="alert"></p></div><footer class="dialog-actions">'+button('detail','취소')+'<button type="submit" class="btn primary">'+label+'</button></footer></form>');
  el.querySelector('form').onsubmit=async e=>{
    e.preventDefault();const form=e.currentTarget,b=form.querySelector('[type=submit]');b.disabled=true;
    try{const note=form.elements.note.value.trim();const changed=moveRecord(actor,r,to,note,routes());
      const saved=await persist(r,changed,epoch);detail(saved);toast(label+' 처리가 완료됐습니다.');
    }catch(err){form.querySelector('.form-error').textContent=errorMessage(err);}finally{b.disabled=false;}
  };
}
async function readLocalFile(name){
  const res=await fetch('/local-workbooks/'+encodeURIComponent(name));
  if(!res.ok)throw new Error('프로젝트의 엑셀 파일을 열 수 없습니다.');
  return new File([await res.blob()],name);
}
function openImport(){
  guard();if(!canImport())return;
  if(!localFiles.length){picker.click();return;}
  const el=modal('정기직제 엑셀 가져오기','<div class="dialog-body stack"><h3>프로젝트의 data 폴더</h3>'+localFiles.map((n,i)=>'<button class="file-choice" data-file="'+i+'">'+esc(n)+'</button>').join('')+'</div><footer class="dialog-actions">'+button('browse','다른 파일 선택')+'</footer>');
  el.querySelectorAll('[data-file]').forEach(b=>b.onclick=()=>readLocalFile(localFiles[Number(b.dataset.file)]).then(previewImport).catch(fail));
}
async function previewImport(file){
  if(!canImport())return;
  const epoch=accessEpoch;modal('엑셀 읽는 중','<div class="dialog-body">요구 행과 부처를 확인하고 있습니다.</div>');
  try{
    const batch=await parseWorkbook(file);guard(epoch);if(!dialog.open)return;
    const ministry=actor.role==='ministry';
    if(ministry){
      batch.records=batch.records.filter(r=>r.ministry===actor.ministry).map(r=>({...r,reviews:[],workflow:{stage:'draft',history:[]}}));
      batch.sheets=[];
      if(!batch.records.length)throw new Error(actor.ministry+'의 요구 행이 없습니다. 원본자료의 부처 번호와 부처구분 시트를 확인하세요.');
      batch.fingerprint+=':'+actor.ministry;
    }else batch.records=batch.records.map(r=>({...r,workflow:{stage:'review',history:[]}}));
    const total=batch.records.reduce((n,r)=>n+r.requestedStaff,0);
    const importNote=ministry?'소속 부처 행을 각각 독립된 초안으로 등록합니다.':'요구·검토 차수와 원본 시트를 보관합니다. 각 요구 건은 검토 단계에서 이어집니다.';
    const storageLabel=browserDemo?'이 브라우저':'업무 자료 JSON 파일';
    const el=modal('가져오기 확인','<div class="dialog-body stack"><h3>'+esc(batch.name)+'</h3><div class="form-context"><strong>'+esc(batch.year)+'년도 · '+esc(ministry?actor.ministry:'전체 부처')+'</strong><p>요구 '+number(batch.records.length)+'건 · 정원 '+number(total)+'명</p></div><p>'+importNote+'</p><p class="muted">저장 위치 · '+storageLabel+'</p></div><footer class="dialog-actions"><span role="alert" class="form-error"></span>'+button('close','취소')+button('confirm-import','가져오기','primary')+'</footer>');
    const confirm=el.querySelector('[data-action="confirm-import"]');
    confirm.onclick=async()=>{
      confirm.disabled=true;
      try{guard(epoch);const result=await importBatch(batch,dir=>guard(epoch,dir));
        year=String(batch.year);view='requests';filter=newFilter(ministry?'draft':'review');await reload();el.close();
        toast(result.duplicate?'이미 가져온 파일입니다.':number(batch.records.length)+'건을 등록했습니다.');
      }catch(e){el.querySelector('.form-error').textContent=errorMessage(e);confirm.disabled=false;}
    };
  }catch(e){if(epoch===accessEpoch)modal('가져오기 실패','<div class="dialog-body form-error">'+esc(errorMessage(e))+'</div><footer class="dialog-actions">'+button('close','닫기')+'</footer>');}
}
picker.onchange=()=>{const file=picker.files[0];picker.value='';if(file)previewImport(file);};
evidencePicker.onchange=()=>{const file=evidencePicker.files[0];evidencePicker.value='';if(file)editor(null,file);};
document.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b)return;
  try{
    if(b.id==='switch-role' || b.dataset.action==='retry-entry'){choose();return;}
    if(b.dataset.action==='close'){dialog.close();return;}
    if(!ready)return;
    if(b.id==='import-btn'){openImport();return;}
    if(b.dataset.view && allowView(b.dataset.view)){view=b.dataset.view;render();window.scrollTo(0,0);return;}
    if(b.dataset.record){detail(records.find(r=>r.id===b.dataset.record));return;}
    if(b.dataset.metric){metric=b.dataset.metric;render();return;}
    switch(b.dataset.action){
      case 'browse':picker.click();break;
      case 'list':view='requests';filter=newFilter();render();break;
      case 'new':editor();break;
      case 'file-new':evidencePicker.click();break;
      case 'edit':editor(selected());break;
      case 'detail':detail(selected());break;
      case 'advance':transition(false);break;
      case 'return':transition(true);break;
      case 'review':{
        const r=selected(),epoch=accessEpoch;if(!canReviewRow(actor,r))break;
        addReview(r,async next=>{const saved=await persist(r,next,epoch);detail(saved);toast('검토 차수를 저장했습니다.');});break;
      }
    }
  }catch(error){fail(error);}
});
main.addEventListener('click',e=>{if(e.target.closest('[data-action=retry]'))reload().catch(fail);});
async function start(){
  if(browserDemo){
    $('.connection-copy strong').textContent='이 브라우저에 저장';
    $('.connection-copy small').textContent='개별 시연';
  }
  choose();
  if(!browserDemo && ['localhost','127.0.0.1'].includes(location.hostname)){
    try{const res=await fetch('/local-workbooks');if(res.ok && res.headers.get('Content-Type')?.includes('application/json'))localFiles=await res.json();}catch{/* File picker remains available. */}
  }
}
start().catch(fail);
