import { parseWorkbook, zipEntries } from './importer.js';
import { getAttachment } from './json-store.js';
import {browserDemo} from './workspace-mode.js';

import {normalizeGrades} from './request-grades.js';
export const evidenceTypes = '.txt,.md,.csv,.docx,.hwpx,.pdf,.xlsx';
const supported = new Set(evidenceTypes.split(',').map(ext=>ext.slice(1)));
const maxFile = 8 * 1024 * 1024;
const maxText = 48000;
const extension = name=>String(name).toLowerCase().split('.').at(-1);
function assertFile(file) {
  if (!file?.size) throw new Error('내용이 있는 파일을 선택하세요.');
  if (file.size > maxFile) throw new Error('파일 한 개의 최대 크기는 8MB입니다.');
  if (!supported.has(extension(file.name))) throw new Error('TXT, MD, CSV, DOCX, HWPX, PDF 또는 정기직제 XLSX를 선택하세요.');
}
function bodyText(text) {
  const value=text.trim();
  if (!value) throw new Error('추출할 텍스트가 없습니다. 이미지로 된 문서는 텍스트나 OCR 문서로 올려주세요.');
  if (value.length > maxText) throw new Error('추출 본문이 48,000자를 넘습니다. 요구 건과 관련된 부분을 별도 파일로 올려주세요.');
  return value;
}
function decodePlain(buffer) {
  const bytes=new Uint8Array(buffer);
  if (bytes[0]===255 && bytes[1]===254) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0]===254 && bytes[1]===255) return new TextDecoder('utf-16be').decode(bytes);
  try { return new TextDecoder('utf-8',{fatal:true}).decode(bytes); }
  catch { return new TextDecoder('euc-kr',{fatal:true}).decode(bytes); }
}

export function rowText(row) {
  const fields=[['요구 연도',row.year],['부처',row.ministry],['소관 부서',row.office],
    ['요구 내용',row.title],['요구 정원(명)',row.requestedStaff],['요구 기구(개)',row.requestedOrg],
    ['기능수행 근거법령',row.legalBasis],['요구 유형',row.type],['국정과제',row.policy],['비고',row.note],
    ['직종·직급·기구 세부 내역',row.breakdown ? JSON.stringify({...row.breakdown,grades:normalizeGrades(row.breakdown.grades)}) : '']];
  return fields.filter(([,v])=>v!=null && v!=='').map(([k,v])=>k+' · '+v).join('\n');
}
async function pdfText(file) {
  const pdfjs=await import('./vendor/pdfjs/pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdfjs/pdf.worker.min.mjs',import.meta.url).href;
  const task=pdfjs.getDocument({data:await file.arrayBuffer(), isEvalSupported:false, useSystemFonts:true,
    cMapUrl:new URL('./vendor/pdfjs/cmaps/',import.meta.url).href, cMapPacked:true});
  let text='';
  try {
    const pdf=await task.promise;
    for (let i=1;i<=pdf.numPages;i++) {
      const page=await pdf.getPage(i);
      const content=await page.getTextContent();
      text+=content.items.map(item=>item.str ? item.str+(item.hasEOL?'\n':' ') : '').join('')+'\n';
      page.cleanup();
      if (text.length>maxText) break;
    }
  } catch(e) {
    if (e.name==='PasswordException') throw new Error('암호를 해제한 PDF를 올려주세요.');
    throw e;
  } finally { await task.destroy(); }
  return bodyText(text);
}
async function documentText(file,ext) {
  const parts=zipEntries(await file.arrayBuffer());
  const names=ext==='docx'?['word/document.xml']:[...parts.files.keys()].filter(n=>/^Contents\/section\d+\.xml$/i.test(n)).sort((a,b)=>a.localeCompare(b,'en',{numeric:true}));
  let text='';
  for (const name of names) {
    const doc=await parts.xml(name);
    const paragraphs=[...doc.getElementsByTagNameNS('*','p')];
    for (const p of paragraphs) {
      const words=[...p.getElementsByTagNameNS('*','t')].filter(t=>t.closest('p')===p || !t.closest('p'));
      text+=words.map(n=>n.textContent).join('')+'\n';
    }
    if (text.length>maxText) break;
  }
  return bodyText(text);
}
async function matchingRow(file,record) {
  const batch=await parseWorkbook(file);
  if (batch.records.some(r=>r.ministry!==record.ministry)) throw new Error('여러 부처가 든 원본은 이 요구 건의 첨부로 저장할 수 없습니다. 해당 부처 자료만 분리해 올려주세요.');
  const rows=batch.records.filter(r=>Number(r.year)===Number(record.year));
  const match=rows.find(r=>r.id===record.id) ||
    rows.find(r=>record.serial!=null && r.serial===record.serial) ||
    (rows.filter(r=>r.title===record.title).length===1 && rows.find(r=>r.title===record.title)) ||
    (rows.length===1 ? rows[0] : null);
  if (!match) throw new Error('이 요구와 일치하는 엑셀 행을 찾지 못했습니다. 정기직제 엑셀 가져오기에서 행별로 등록하세요.');
  return match;
}
export async function extractEvidence(file,record) {
  assertFile(file);
  const ext=extension(file.name);
  if (ext==='pdf') return {text:await pdfText(file)};
  if (ext==='docx' || ext==='hwpx') return {text:await documentText(file,ext)};
  if (ext==='xlsx') {
    const row=await matchingRow(file,record);
    return {text:bodyText(rowText(row)),sourceRow:row.sourceRow};
  }
  return {text:bodyText(decodePlain(await file.arrayBuffer()))};
}

async function summarize(record,name,text) {
  const options={method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
    requestId:record.id, ministry:record.ministry, title:record.title,name,text:bodyText(text)
  })};
  const res=await fetch('/api/bizrouter-summary',options);
  const data=await res.json().catch(()=>null);
  if (!res.ok || typeof data?.summary!=='string' || !data.summary.trim()) {
    throw new Error(typeof data?.error==='string' ? data.error : '요약 서버를 확인하세요 (HTTP '+res.status+').');
  }
  return {summary:data.summary,model:String(data.model||''),summarizedAt:String(data.summarizedAt||new Date().toISOString())};
}
export function summarizeRow(record) {
  return summarize(record,'요구 행 '+(record.serial || ''),rowText(record));
}

function el(name, text, className) {
  const out=document.createElement(name);
  if (text!==undefined) out.textContent=text;
  if (className) out.className=className;
  return out;
}
function action(label,fn) {
  const b=el('button',label,'btn small'); b.type='button'; b.onclick=fn; return b;
}
export function mountAttachments(container,record,{editable=false,onSave,onSummary,initialFile}={}) {
  let current=record, busy=false;
  const status=el('p','','muted');
  status.setAttribute('role','status'); status.setAttribute('aria-live','polite');
  const filePicker=el('input');
  filePicker.type='file'; filePicker.accept=evidenceTypes; filePicker.hidden=true;
  const list=el('div',undefined,'stack');
  const actions=el('div',undefined,'actions');
  const section=el('section',undefined,'review-card stack');
  section.append(el('h3',browserDemo?'첨부 자료':'첨부 자료와 AI 요약'),list,status);
  if (editable) {
    const hint=browserDemo?'첨부 원본을 이 브라우저에 저장합니다.':'파일을 선택하면 원본을 저장하고 추출한 본문을 BizRouter로 보내 요약합니다.';
    section.append(el('p','TXT·CSV·DOCX·HWPX·PDF·정기직제 XLSX, 최대 8MB. '+hint,'muted'));
    actions.append(action(browserDemo?'파일 첨부':'파일 첨부·AI 요약',()=>filePicker.click()),filePicker);
    section.append(actions);
  }
  container.replaceChildren(section);
  async function run(fn) {
    if (busy) return;
    busy=true;
    section.querySelectorAll('button').forEach(b=>b.disabled=true);
    try { await fn(); } catch(e) {status.textContent=e.message || '파일을 처리할 수 없습니다.';}
    finally {busy=false;render();section.querySelectorAll('button').forEach(b=>b.disabled=false);}
  }
  async function persist(attachments,upload) {
    const next={...current,attachments};
    const saved=await onSave(next,upload);
    if (!saved?.version) throw new Error('요구 건의 변경 버전을 확인할 수 없습니다. 다시 열어 주세요.');
    current=saved;
  }
  function checkKey(meta) {
    if (meta.storageKey!==current.id+'/'+meta.id) throw new Error('요구 건과 첨부 자료의 연결을 확인하세요.');
  }
  async function fetchFile(meta) {
    checkKey(meta);
    const blob=await getAttachment(meta.storageKey);
    return new File([blob],meta.name,{type:'application/octet-stream'});
  }
  async function analyze(meta,file,extracted) {
    status.textContent='원본이 저장되었습니다. 본문을 읽어 BizRouter 요약을 요청합니다.';
    const source=extracted || await extractEvidence(file || await fetchFile(meta),current);
    const result=await summarize(current,meta.name,source.text);
    const withSummary={...meta,...result,...(source.sourceRow ? {sourceRow:source.sourceRow} : {})};
    await persist(current.attachments.map(a=>a.id===meta.id ? withSummary : a));
    if (onSummary) await onSummary(result.summary,withSummary,current);
    status.textContent='원본과 AI 요약을 저장했습니다.';
  }
  async function attach(file) {
    assertFile(file);
    status.textContent='첨부 파일을 확인하고 있습니다.';
    // Validate the scope before storing a workbook with several ministries.
    const extracted=extension(file.name)==='xlsx' ? await extractEvidence(file,current) : null;
    const id=crypto.randomUUID();
    const meta={id,name:file.name,size:file.size,storageKey:current.id+'/'+id,uploadedAt:new Date().toISOString()};
    await persist([...(current.attachments || []),meta],{storageKey:meta.storageKey,file});
    if(browserDemo)status.textContent='첨부 원본을 이 브라우저에 저장했습니다.';
    else await analyze(meta,file,extracted);
  }
  function render() {
    list.replaceChildren();
    for (const meta of current.attachments || []) {
      const card=el('div',undefined,'evidence-item');
      card.append(el('strong',meta.name),el('small',' · '+Math.max(1,Math.ceil(meta.size/1024)).toLocaleString('ko-KR')+' KB','muted'));
      if (meta.summary) {
        card.append(el('p','BizRouter · '+meta.model+(meta.sourceRow ? ' · 원본자료 '+meta.sourceRow+'행' : ''),'muted'));
        const content=el('p',meta.summary); content.style.whiteSpace='pre-wrap';card.append(content);
      } else if(!browserDemo)card.append(el('p','AI 요약 대기','muted'));
      const controls=el('div',undefined,'actions');
      controls.append(action('원본 내려받기',()=>run(async()=>{
        const url=URL.createObjectURL(await fetchFile(meta));
        const link=el('a');link.href=url;link.download=meta.name;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
        status.textContent='원본 다운로드를 시작했습니다.';
      })));
      if (editable && !browserDemo) controls.append(action('BizRouter로 다시 요약',()=>run(()=>analyze(meta))));
      card.append(controls);list.append(card);
    }
    if (!list.childElementCount) list.append(el('p','등록한 첨부 파일이 없습니다.','muted'));
  }
  filePicker.onchange=()=>{const f=filePicker.files[0];filePicker.value='';if(f) run(()=>attach(f));};
  render();
  if (editable && initialFile) run(()=>attach(initialFile));
}
