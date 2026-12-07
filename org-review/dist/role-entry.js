import {esc,icon,option} from './ui.js';
import {browserDemo} from './workspace-mode.js';
import {ROLE_LABELS,directoryActor,usableAccount} from './workflow.js';

const roleInfo={
  ministry:{glyph:'requests',detail:'요구 작성·제출'},
  reviewer:{glyph:'check',detail:'소관 부처의 차수별 검토'},
  collector:{glyph:'layers',detail:'담당 부서의 검토 건 취합'},
  lead:{glyph:'analysis',detail:'전체 취합 및 확정'},
  admin:{glyph:'settings',detail:'계정 권한과 소관 부서 배정'}
};
const steps=[
  ['요구','부처담당자'],['검토','검토담당자'],['부서 취합','취합담당자'],['총괄 취합','총괄담당자']
];
function scope(account) {
  if (account.role==='collector') return account.department;
  if (['ministry','reviewer'].includes(account.role)) return account.ministry;
  return '전체 부처';
}
function element(host,selector) { return host.querySelector(selector); }

export function renderEntry(host,{directory,onEnter}) {
  const selectedRole='ministry';
  host.innerHTML='<div class="role-gate"><header class="gate-top"><div class="gate-brand"><span class="brand-emblem" aria-hidden="true"><i></i><i></i><i></i></span><strong>정부조직 직제관리 시스템</strong></div></header>'+
    '<div class="gate-content"><section class="gate-intro"><div class="gate-intro-text"><p class="gate-kicker">조직·정원 관리</p><h1>정기직제 <br>업무 공간</h1><p class="gate-description">부처의 요구 한 건이 전체 취합에 이르기까지,<br>담당자별 업무를 이어서 처리합니다.</p></div>'+
    '<ol class="gate-flow" aria-label="처리 순서">'+steps.map(([title,role])=>'<li><span class="step-dot"></span><div><strong>'+title+'</strong><small>'+role+'</small></div></li>').join('')+'</ol></section>'+
    '<form class="gate-form"><header><span class="gate-mode">'+(browserDemo?'개별 시연 · 이 브라우저에 저장':'JSON 파일 · 프로토타입')+'</span><h2>담당 역할 선택</h2><p>역할과 소속을 선택해 업무를 시작하세요.</p></header>'+
    '<fieldset class="role-options"><legend class="gate-sr">담당 역할</legend>'+Object.entries(roleInfo).map(([key,info])=>{
      return '<label class="role-choice"><input type="radio" name="role" value="'+key+'"'+(key===selectedRole?' checked':'')+'><span class="role-tile"><span class="tile-icon">'+icon(info.glyph)+'</span><span><strong>'+ROLE_LABELS[key]+'</strong><small>'+info.detail+'</small></span><span class="tile-check" aria-hidden="true">'+icon('check')+'</span></span></label>';
    }).join('')+'</fieldset>'+
    '<label class="gate-account">소속 · 담당 계정<select name="account" required></select></label><p class="gate-scope" aria-live="polite"></p>'+
    '<p class="gate-message" role="alert"></p><button class="gate-enter" type="submit">업무 공간 입장</button></form></div></div>';
  const form=element(host,'.gate-form'), accountSelect=form.elements.account;
  const choose=()=>{
    const role=form.elements.role.value, accounts=directory.accounts.filter(a=>a.role===role && usableAccount(a,directory));
    accountSelect.innerHTML=accounts.length?accounts.map(a=>option(a.id,scope(a)+' · '+a.name,accountSelect.value)).join(''):'<option value="">사용 가능한 계정이 없습니다</option>';
    element(form,'.gate-enter').disabled=accounts.length===0;
    element(form,'.gate-message').textContent='';
    showScope();
  };
  const showScope=()=>{
    const account=directory.accounts.find(a=>a.id===accountSelect.value);
    const info=element(form,'.gate-scope');
    if (!account) info.textContent='권한 관리자에서 소속과 담당 계정을 배정하세요.';
    else if (['ministry','reviewer'].includes(account.role)) info.textContent='취합 부서 · '+directory.routes.find(r=>r.ministry===account.ministry)?.department;
    else if (account.role==='collector') info.textContent='소관 부처 · '+directory.routes.filter(r=>r.department===account.department && r.enabled!==false).map(r=>r.ministry).join(', ');
    else info.textContent=account.role==='admin' ? '등록된 부처의 소관 관계와 계정 권한을 관리합니다.' : '모든 부처의 취합 건을 확인하고 최종 확정합니다.';
  };
  form.querySelectorAll('[name=role]').forEach(input=>input.onchange=choose);
  accountSelect.onchange=showScope;
  form.onsubmit=async event=>{
    event.preventDefault();
    const submit=element(form,'.gate-enter');
    try {
      submit.disabled=true;
      const actor=directoryActor(accountSelect.value,directory);
      if (!actor || actor.role!==form.elements.role.value) throw new Error('계정 배정이 변경되었습니다. 역할을 다시 선택하세요.');
      await onEnter(actor);
    } catch(error) { element(form,'.gate-message').textContent=error.message; }
    finally { submit.disabled=false; }
  };
  choose();
}

function accountRows(accounts) {
  return accounts.map(a=>'<tr><td><strong>'+esc(a.name || a.id)+'</strong></td><td>'+esc(ROLE_LABELS[a.role] || a.role)+'</td><td>'+esc(scope(a))+'</td><td><span class="badge '+(a.enabled===false?'neutral':'green')+'">'+(a.enabled===false?'사용 중지':'사용 중')+'</span></td><td><button type="button" class="btn small" data-account="'+esc(a.id)+'">권한 수정</button></td></tr>').join('');
}
function routeRows(routes) {
  return routes.map(r=>'<tr><td>'+esc(r.ministry)+'</td><td>'+esc(r.department)+'</td><td>'+(r.enabled===false?'중지':'사용 중')+'</td><td><button type="button" class="btn small" data-route="'+esc(r.ministry)+'">배정 변경</button></td></tr>').join('');
}
function editor(title) {
  const dialog=document.createElement('dialog');
  dialog.className='permission-dialog';
  dialog.setAttribute('aria-label',title);
  dialog.innerHTML='<header class="dialog-head"><h2>'+esc(title)+'</h2><button type="button" class="btn ghost" data-dismiss aria-label="닫기">'+icon('close')+'</button></header><form><div class="dialog-body form-grid"></div><footer class="dialog-actions"><span class="form-error" role="alert"></span><button type="button" class="btn" data-dismiss>취소</button><button type="submit" class="btn primary">저장</button></footer></form>';
  document.body.append(dialog);
  dialog.querySelectorAll('[data-dismiss]').forEach(b=>b.onclick=()=>dialog.close());
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  return dialog;
}
function bindForm(dialog,save,afterSave) {
  const form=element(dialog,'form'), submit=element(form,'[type=submit]'), errorMessage=element(form,'[role=alert]');
  form.onsubmit=async e=>{
    e.preventDefault();
    if (submit.disabled) return;
    submit.disabled=true; errorMessage.textContent='';
    try { await save(new FormData(form)); dialog.close(); await afterSave(); }
    catch(err){errorMessage.textContent=err.message;}
    finally {submit.disabled=false;}
  };
  dialog.showModal();
}
function openAccount({account,directory,save,onChange}) {
  const dialog=editor(account?'계정 권한 수정':'계정 권한 추가'), form=element(dialog,'form');
  const grid=element(dialog,'.form-grid');
  const a=account || {name:'',role:'ministry',ministry:'',department:'',enabled:true};
  grid.innerHTML='<label class="full">담당자 이름<input name="name" required maxlength="80" value="'+esc(a.name)+'" autocomplete="off"></label>'+
    '<label>역할<select name="role">'+Object.entries(ROLE_LABELS).map(([r,name])=>option(r,name,a.role)).join('')+'</select></label>'+
    '<label class="account-state">상태<select name="enabled">'+option('yes','사용 중',a.enabled===false?'no':'yes')+option('no','사용 중지',a.enabled===false?'no':'yes')+'</select></label>'+
    '<label data-scope class="full"></label>';
  const enabled=element(form,'[name=enabled]');
  function scopeField() {
    const role=form.elements.role.value, target=element(form,'[data-scope]');
    const column=role==='collector'?'department':(['ministry','reviewer'].includes(role)?'ministry':'');
    target.hidden=!column;
    if (!column) { target.innerHTML=''; return; }
    const items=new Set(directory.routes.filter(r=>r.enabled!==false).map(r=>r[column]));
    if (a[column]) items.add(a[column]);
    target.innerHTML=(column==='ministry'?'담당 부처':'취합 부서')+'<select name="scope"'+(enabled.value==='no'?'':' required')+'>'+option('','선택하세요',a[column])+[...items].map(value=>option(value,value,a[column])).join('')+'</select>';
  }
  form.elements.role.onchange=scopeField; enabled.onchange=scopeField; scopeField();
  bindForm(dialog,async data=>{
    const id=account?.id || crypto.randomUUID();
    const role=String(data.get('role')), value=String(data.get('scope') || '').trim();
    const name=String(data.get('name') || '').trim();
    if (!name) throw new Error('담당자 이름을 입력하세요.');
    await save({id,name,role,ministry:['reviewer','ministry'].includes(role)?value:'',department:role==='collector'?value:'',enabled:data.get('enabled')!=='no'},account);
  },onChange);
}
function openRoute({route,directory,save,onChange}) {
  const dialog=editor(route?'소관 부서 변경':'소관 부처 추가');
  element(dialog,'.form-grid').innerHTML='<label class="full">부처명<input required maxlength="100" name="ministry" value="'+esc(route?.ministry)+'"'+(route?' readonly':'')+'></label>'+
    '<label class="full">취합 부서명<input required maxlength="100" name="department" list="permission-departments" value="'+esc(route?.department)+'"><datalist id="permission-departments">'+[...new Set(directory.routes.map(r=>r.department))].map(v=>option(v,v)).join('')+'</datalist></label>'+
    '<label class="full">배정 상태<select name="enabled">'+option('yes','사용 중',route?.enabled===false?'no':'yes')+option('no','사용 중지',route?.enabled===false?'no':'yes')+'</select></label>';
  bindForm(dialog,data=>save({ministry:String(data.get('ministry')).trim(),department:String(data.get('department')).trim(),enabled:data.get('enabled')!=='no'},route),onChange);
}

export function renderAdmin(host,options) {
  const {actor,directory,onChange}=options;
  if (actor?.role!=='admin') {host.textContent='권한 관리자로 접속하세요.';return;}
  const accounts=directory.accounts || [], routes=directory.routes || [];
  const ctx={directory,onChange};
  host.innerHTML='<div class="permission-panels"><section class="panel"><header class="panel-head"><div><h2>부처별 소관 배정</h2><p>소관 부처의 검토 건이 지정한 부서 취합함으로 전달됩니다.</p></div><button class="btn secondary" data-add-route>'+icon('plus')+'부처 추가</button></header><div class="table-wrap"><table><thead><tr><th>요구 부처</th><th>취합 부서</th><th>배정 상태</th><th>관리</th></tr></thead><tbody>'+routeRows(routes)+'</tbody></table></div></section>'+
    '<section class="panel"><header class="panel-head"><div><h2>담당 계정 <span class="badge">'+accounts.length+'개</span></h2><p>역할 선택 화면에서 사용할 시연 계정과 담당 범위를 관리합니다.</p></div><button class="btn primary" data-add-account>'+icon('plus')+'계정 권한 추가</button></header><div class="table-wrap"><table><thead><tr><th>담당 계정</th><th>역할</th><th>담당 범위</th><th>상태</th><th>관리</th></tr></thead><tbody>'+accountRows(accounts)+'</tbody></table></div></section></div>';
  const showRoute=route=>openRoute({...ctx,route,save:options.saveRoute});
  const showAccount=account=>openAccount({...ctx,account,save:options.saveAccount});
  element(host,'[data-add-route]').onclick=()=>showRoute(null);
  element(host,'[data-add-account]').onclick=()=>showAccount(null);
  host.querySelectorAll('[data-route]').forEach(b=>b.onclick=()=>showRoute(routes.find(r=>r.ministry===b.dataset.route)));
  host.querySelectorAll('[data-account]').forEach(b=>b.onclick=()=>showAccount(accounts.find(a=>a.id===b.dataset.account)));
}
