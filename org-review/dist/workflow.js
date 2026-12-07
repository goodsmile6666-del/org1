export const ROLE_LABELS = Object.freeze({
  ministry: '부처담당자', reviewer: '검토담당자', collector: '취합담당자', lead: '총괄담당자', admin: '권한 관리자'
});
export const STAGE_LABELS = Object.freeze({
  draft: '요구 작성', review: '소관 검토', collect: '부서 취합', final: '총괄 취합', done: '취합 완료'
});
const stages = Object.keys(STAGE_LABELS);
const stageOwners = {draft:'ministry',review:'reviewer',collect:'collector',final:'lead'};
export function initialDirectory() {
  const routes = [
    {ministry:'교육부',department:'사회조직과',enabled:true},
    {ministry:'외교부',department:'행정조직과',enabled:true},
    {ministry:'재경부',department:'경제조직과',enabled:true}
  ];
  const accounts = [];
  const names = [['김서윤','박도현','이수민'],['한지우','최지안','정유진'],['윤하준','김다은','장서준']];
  for (const [i,route] of routes.entries()) {
    for (const [j,role] of ['ministry','reviewer','collector'].entries()) {
      accounts.push({id:'demo-'+role+'-'+i, name:names[i][j],role,
        ministry:role==='collector'?'':route.ministry, department:role==='collector'?route.department:'',enabled:true});
    }
  }
  accounts.push({id:'demo-lead',name:'신지현',role:'lead',ministry:'',department:'',enabled:true},
    {id:'demo-admin',name:'이정우',role:'admin',ministry:'',department:'',enabled:true});
  return {accounts,routes};
}

export function usableAccount(account,directory) {
  if (!account || account.enabled===false || !Object.hasOwn(ROLE_LABELS,account.role)) return false;
  const active=directory.routes.filter(route=>route.enabled!==false);
  if (['ministry','reviewer'].includes(account.role)) return active.some(route=>route.ministry===account.ministry);
  if (account.role==='collector') return active.some(route=>route.department===account.department);
  return true;
}
export function directoryActor(id,directory) {
  const account=directory.accounts.find(a=>a.id===id);
  return usableAccount(account,directory)?{...account}:null;
}
export const stageOf = row => row?.workflow?.stage ?? 'review';

export function canSee(actor,row,routes=[]) {
  if (!actor || actor.enabled===false || !row) return false;
  if (actor.role==='admin' || actor.role==='lead') return true;
  if (actor.role==='collector') return routes.some(r=>r.enabled!==false && r.department===actor.department && r.ministry===row.ministry);
  return ['ministry','reviewer'].includes(actor.role) && Boolean(actor.ministry) && actor.ministry===row.ministry;
}
export function canEditDraft(actor,row) {
  return actor?.role==='ministry' && canSee(actor,row) && stageOf(row)==='draft';
}
export function canReviewRow(actor,row) {
  return actor?.role==='reviewer' && canSee(actor,row) && stageOf(row)==='review';
}
function ownsStage(actor,row,routes) {
  return canSee(actor,row,routes) && stageOwners[stageOf(row)]===actor.role;
}
export function nextStage(actor,row,routes=[]) {
  if (!ownsStage(actor,row,routes)) return null;
  const stage=stageOf(row);
  if (stage==='review' && !row.reviews?.length) return null;
  return stages[stages.indexOf(stage)+1] || null;
}
export function previousStage(actor,row,routes=[]) {
  return ownsStage(actor,row,routes)?stages[stages.indexOf(stageOf(row))-1] || null:null;
}
export function moveRecord(actor,row,to,note='',routes=[]) {
  const next=nextStage(actor,row,routes), previous=previousStage(actor,row,routes);
  if (!to || (to!==next && to!==previous)) throw new Error('이 계정에서 처리할 수 없는 단계입니다.');
  const reason=String(note || '').trim();
  if (to===previous && !reason) throw new Error('이전 단계로 보낼 사유를 입력하세요.');
  const event={from:stageOf(row),to,at:new Date().toISOString(),role:actor.role,actor:actor.name || actor.email || actor.id,note:reason};
  return {...row,workflow:{...row.workflow,stage:to,history:[...(row.workflow?.history || []),event]}};
}
function equal(a,b) {
  if (a===b) return true;
  if (a===null || b===null || typeof a!=='object' || typeof b!=='object') return false;
  const keys=Object.keys(a);
  return keys.length===Object.keys(b).length && keys.every(k=>Object.hasOwn(b,k) && equal(a[k],b[k]));
}
function sameExcept(a,b,excluded) {
  return [...new Set([...Object.keys(a),...Object.keys(b)])].every(k=>excluded.includes(k) || equal(a[k],b[k]));
}
export function assertSave(actor,before,after,routes=[]) {
  if (!canSee(actor,after,routes)) throw new Error('이 요구를 수정할 권한이 없습니다.');
  if (!before) {
    if (!canEditDraft(actor,after) || after.reviews?.length || after.workflow?.history?.length) throw new Error('부처담당자는 자기 부처의 요구 초안을 등록할 수 있습니다.');
    return after;
  }
  if (!canSee(actor,before,routes) || before.id!==after.id || before.ministry!==after.ministry) throw new Error('기존 요구의 부처 또는 식별번호를 변경할 수 없습니다.');
  if (stageOf(before)!==stageOf(after)) {
    const history=after.workflow?.history || [], oldHistory=before.workflow?.history || [], event=history.at(-1);
    if (!event || !equal(oldHistory,history.slice(0,-1)) || !sameExcept(before,after,['workflow'])) throw new Error('단계 처리 시 기존 요구·검토 내용을 유지해 주세요.');
    const expected=moveRecord(actor,before,stageOf(after),event.note,routes).workflow.history.at(-1);
    if (!sameExcept(expected,event,['at']) || !Number.isFinite(Date.parse(event.at))) throw new Error('처리자와 단계 이력을 확인하세요.');
    return after;
  }
  if (!equal(before.workflow,after.workflow)) throw new Error('기존 단계 이력을 변경할 수 없습니다.');
  if (canEditDraft(actor,before) && equal(before.reviews || [],after.reviews || [])) return after;
  if (canReviewRow(actor,before) && sameExcept(before,after,['reviews'])) {
    const original=before.reviews || [], updated=after.reviews || [];
    if (updated.length===original.length+1 && new Set(updated.map(r=>r.round)).size===updated.length &&
        updated.every(r=>Number.isInteger(r.round) && r.round>0) && original.every(r=>updated.some(item=>equal(r,item)))) return after;
  }
  throw new Error('현재 단계에서는 이 내용을 수정할 수 없습니다.');
}

function assertAdmin(dir,actor) {
  if (directoryActor(actor?.id,dir)?.role!=='admin') throw new Error('권한 관리자 계정으로 다시 들어가세요.');
}
export function updateAccount(dir,actor,account,before) {
  assertAdmin(dir,actor);
  const index=dir.accounts.findIndex(a=>a.id===account.id);
  if (before && !equal(before,dir.accounts[index])) throw new Error('계정이 이미 변경되었습니다. 다시 열어 수정하세요.');
  if (index!==-1 && !before) throw new Error('같은 계정이 이미 있습니다.');
  if (!account.name.trim() || !Object.hasOwn(ROLE_LABELS,account.role)) throw new Error('담당자 이름과 역할을 확인하세요.');
  if (account.enabled && !usableAccount(account,dir)) throw new Error('활성화된 소관 부처 또는 취합 부서를 선택하세요.');
  const activeAdmin = a => a.role==='admin' && a.enabled!==false;
  if (!activeAdmin(account) && !dir.accounts.some(a=>a.id!==account.id && activeAdmin(a))) {
    throw new Error('사용 가능한 권한 관리자 계정을 한 개 이상 유지하세요.');
  }
  if (index===-1) dir.accounts.push(account); else dir.accounts[index]=account;
}
export function updateRoute(dir,actor,route,before) {
  assertAdmin(dir,actor);
  const index=dir.routes.findIndex(r=>r.ministry===route.ministry);
  if (!route.ministry.trim() || !route.department.trim()) throw new Error('부처와 취합 부서 이름을 입력하세요.');
  if (before && !equal(before,dir.routes[index])) throw new Error('소관 배정이 이미 변경되었습니다. 다시 열어 수정하세요.');
  if (index!==-1 && !before) throw new Error('이미 등록된 부처입니다. 목록에서 소관 배정을 변경하세요.');
  if (index===-1) dir.routes.push(route); else dir.routes[index]=route;
}
