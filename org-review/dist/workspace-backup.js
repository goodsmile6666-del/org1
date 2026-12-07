import {button,esc,errorMessage,modal,number,toast} from './ui.js';
import {exportWorkspace,exportLegacyWorkspace,hasLegacyWorkspace,getRevision,replaceWorkspace,validateWorkspace} from './json-store.js';

function download(value,name) {
  const url=URL.createObjectURL(new Blob([JSON.stringify(value)],{type:'application/json'}));
  const link=document.createElement('a');
  link.href=url;link.download=name;
  document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

function counts(workspace) {
  return '요구 '+number(workspace.records.length)+'건 · 원본 시트 '+number(workspace.sheets.length)+'개 · 담당 계정 '+number(workspace.directory.accounts.length)+'개';
}

export function renderBackup(host,{guard,onRestore}) {
  const panel=document.createElement('section');
  panel.className='panel';
  panel.innerHTML='<header class="panel-head"><div><h2>업무 자료 백업</h2><p>요구·검토 이력, 원본 시트, 첨부 파일과 권한 설정을 JSON 파일 하나로 보관합니다.</p></div><div class="actions">'+
    button('json-download','JSON 내려받기')+button('json-restore','JSON 복원')+'</div></header>'+
    '<input type="file" id="workspace-file" accept=".json,application/json" hidden>';
  host.prepend(panel);
  const picker=panel.querySelector('input');
  async function saveCopy(trigger,legacy=false) {
    trigger.disabled=true;
    try {
      guard();
      const data=legacy?await exportLegacyWorkspace():await exportWorkspace();
      guard();
      download(data,legacy?'org-review-browser.json':'org-review.json');
    } catch(error){toast(errorMessage(error));}
    finally {trigger.disabled=false;}
  }
  const actions=panel.querySelector('.actions');
  const exportButton=actions.querySelector('[data-action=json-download]');
  exportButton.onclick=()=>saveCopy(exportButton);
  hasLegacyWorkspace().then(available=>{
    if(!available || !panel.isConnected)return;
    actions.insertAdjacentHTML('beforeend',button('json-legacy','이 브라우저의 이전 자료 내려받기'));
    const legacyButton=actions.querySelector('[data-action=json-legacy]');
    legacyButton.onclick=()=>saveCopy(legacyButton,true);
  }).catch(()=>{ /* Current backups are available without access to the previous browser store. */ });
  actions.querySelector('[data-action=json-restore]').onclick=()=>{
    try {guard();picker.click();} catch(error){toast(errorMessage(error));}
  };
  picker.onchange=async()=>{
    const file=picker.files[0];
    picker.value='';
    if(!file)return;
    try {
      guard();
      if(file.size>32*1024*1024)throw new Error('32 MiB 이하의 업무 자료 JSON 파일을 선택하세요.');
      let data;
      try {data=JSON.parse(await file.text());}
      catch {throw new Error('JSON 파일을 읽을 수 없습니다. 업무 자료 백업 파일을 선택하세요.');}
      validateWorkspace(data);
      const current=await exportWorkspace(), revision=getRevision();
      guard();
      const dialog=modal('업무 자료 복원','<div class="dialog-body stack"><p>현재 업무 자료 전체를 <strong>'+esc(file.name)+'</strong>의 내용으로 교체합니다.</p><div class="form-context"><strong>현재 자료</strong><p>'+counts(current)+'</p></div><div class="form-context"><strong>복원할 자료</strong><p>'+counts(data)+'</p></div><p class="form-error" role="alert"></p></div><footer class="dialog-actions">'+button('close','취소')+button('confirm-json-restore','이 파일로 복원','primary')+'</footer>');
      const confirm=dialog.querySelector('[data-action=confirm-json-restore]');
      confirm.onclick=async()=>{
        confirm.disabled=true;
        try {
          guard();await replaceWorkspace(data,revision);
          dialog.close();
          await onRestore();toast('업무 자료를 복원했습니다. 담당 역할을 선택하세요.');
        } catch(error) {
          dialog.querySelector('[role=alert]').textContent=errorMessage(error);
          confirm.disabled=false;
        }
      };
    } catch(error) {toast(errorMessage(error));}
  };
}
