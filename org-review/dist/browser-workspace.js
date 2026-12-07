import {validateWorkspace} from './workspace-format.js';

const storeName='workspace';
const key='org-review.json';
let connection;

function database(){
  if(!connection){
    connection=new Promise((resolve,reject)=>{
      const open=indexedDB.open('org-review-vercel-demo-v1',1);
      open.onupgradeneeded=()=>open.result.createObjectStore(storeName);
      open.onsuccess=()=>{
        const db=open.result;
        db.onversionchange=()=>{db.close();connection=null;};
        resolve(db);
      };
      open.onerror=()=>reject(new Error('브라우저 저장소를 열 수 없습니다. 이 사이트의 저장 권한을 확인하세요.'));
    }).catch(error=>{connection=null;throw error;});
  }
  return connection;
}

export async function readBrowserWorkspace(){
  const db=await database();
  return new Promise((resolve,reject)=>{
    const req=db.transaction(storeName).objectStore(storeName).get(key);
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(req.error);
  });
}

export async function writeBrowserWorkspace(data,expected){
  validateWorkspace(data);
  const text=JSON.stringify(data);
  if(new Blob([text]).size>32*1024*1024)throw new Error('첨부를 포함한 업무 JSON 파일은 최대 32 MiB까지 저장할 수 있습니다.');
  const db=await database();
  return new Promise((resolve,reject)=>{
    // Compare and replace in a single transaction so two tabs cannot lose a change.
    const tx=db.transaction(storeName,'readwrite');
    const store=tx.objectStore(storeName), req=store.get(key);
    let revision=null;
    req.onsuccess=()=>{
      if((req.result?.revision??null)!==expected)return;
      revision=crypto.randomUUID();
      store.put({revision,text},key);
    };
    tx.oncomplete=()=>resolve(revision);
    tx.onabort=()=>reject(new Error(tx.error?.name==='QuotaExceededError'
      ?'브라우저 저장 공간이 부족합니다. 첨부 크기를 줄인 뒤 다시 시도하세요.'
      :'업무 JSON을 이 브라우저에 저장할 수 없습니다.'));
  });
}
