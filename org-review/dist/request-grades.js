import {esc,number} from './ui.js';

const rankLabel = n => n===1 ? '고위가' : n===2 ? '고위나' : n+'급';
export const rankKey = n => '일반직 · '+rankLabel(n);
const ranks=Array.from({length:9},(_,i)=>i+1);
function rankNumber(key){
  const label=key.replace(/\s+/g,'').replace(/^일반직·/,'');
  if (label==='고위가' || label==='고위(가)') return 1;
  if (label==='고위나' || label==='고위(나)') return 2;
  const match=/^([1-9])급$/.exec(label);
  return match ? Number(match[1]) : null;
}
// Older web records use 1급/2급; the workbook uses 고위 (가)/(나).
export function normalizeGrades(grades){
  const totals=new Map();
  for(const [key,count] of Object.entries(grades || {})){
    const rank=rankNumber(key);
    const name=rank ? rankKey(rank) : key;
    totals.set(name,(totals.get(name)??0)+count);
  }
  return Object.fromEntries(totals);
}
const sum = values => values.reduce((a,b)=>a+b,0);
export function splitRequestGrades(record){
  const bd=record.breakdown || {}, basic={}, otherGrades={}, otherStaff={...(bd.staff||{})};
  for(const [key,value] of Object.entries(bd.grades||{})){
    const rank=rankNumber(key);
    if(rank)basic[rank]=(basic[rank]||0)+value;
    else otherGrades[key]=value;
  }
  const graded=sum(Object.values(basic));
  const otherGeneral=(otherStaff['일반직']??graded)-graded;
  delete otherStaff['일반직'];
  // Some historical records have a total and only partial classification.
  if(Object.keys(basic).length || Object.keys(bd.staff||{}).length){
    const unclassified=Number(record.requestedStaff || 0)-graded-otherGeneral-sum(Object.values(otherStaff));
    if(unclassified)otherStaff['직종 미분류']=(otherStaff['직종 미분류']||0)+unclassified;
  }
  return {basic,otherGrades,otherStaff,otherGeneral};
}
export const demandHeadcount={name:'requestedStaff',label:'요구 정원'};
export const reviewHeadcount={name:'staff',label:'검토 정원'};
export function gradeFields(parts,headcount=demandHeadcount){
  const box=(name,label,value)=>'<label>'+label+'<input type="number" step="1" inputmode="numeric" name="'+name+'" value="'+esc(value??'')+'" placeholder="0"></label>';
  return '<fieldset class="grade-entry full"><legend>'+headcount.label+' · 일반직 직급별 인원</legend><p>해당 직급에 인원을 입력하면 '+headcount.label+'이 자동 합산됩니다.</p><div class="grade-grid">'+
    ranks.map(n=>box('rank_'+n,rankLabel(n),parts.basic[n])).join('')+box('rank_other','기타 일반직',parts.otherGeneral||'')+
    '</div><output class="grade-result" aria-live="polite"></output></fieldset>';
}
function integer(value){
  const n=Number(value);
  if(!Number.isSafeInteger(n))throw new Error('직급별 인원은 정수로 입력하세요.');
  return n;
}
export function requestGradeValues(form){
  const numbers=ranks.map(n=>String(form.get('rank_'+n)??'').trim());
  const other=String(form.get('rank_other')??'').trim();
  const basic=Object.fromEntries(ranks.filter(n=>numbers[n-1]!=='').map(n=>[rankKey(n),integer(numbers[n-1])]));
  const basicTotal=sum(Object.values(basic));
  return {basic,basicTotal,general:basicTotal+integer(other),active:numbers.some(Boolean)||other!==''};
}
export function finishGradeBreakdown(form,bd,headcount=demandHeadcount){
  const {basic,general,active}=requestGradeValues(form);
  if(Object.keys(bd.grades).some(rankNumber))throw new Error('일반직 고위가·고위나·3~9급은 위의 직급별 입력란에 기입하세요.');
  if(Object.hasOwn(bd.staff,'일반직'))throw new Error('일반직은 직급별 입력란 또는 기타 일반직에 기입하세요.');
  const hasOther=Object.keys(bd.staff).length>0;
  if(active)bd.staff['일반직']=general;
  bd.grades={...bd.grades,...basic};
  return {breakdown:bd,total:active||hasOther?sum(Object.values(bd.staff)):integer(form.get(headcount.name))};
}
export function bindGradeInputs(form,headcount=demandHeadcount){
  const total=form.elements.namedItem(headcount.name), output=form.querySelector('.grade-result');
  let manual=total.value;
  function update(){
    const {general,basicTotal,active}=requestGradeValues(new FormData(form));
    const lines=form.elements.bd_staff.value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
    const matches=lines.map(s=>/^(.+?)\s*=\s*(-?\d+)$/.exec(s));
    if(matches.some(m=>!m)){output.textContent='다른 직종의 수량을 확인하세요.';return;}
    const other=sum(matches.map(m=>integer(m[2])));
    if(active || lines.length){
      if(!total.readOnly)manual=total.value;
      total.value=String(general+other);total.readOnly=true;
      output.textContent='직급별 소계 '+number(basicTotal)+'명 · 기타 일반직 '+number(general-basicTotal)+'명 · 다른 직종 '+number(other)+'명　|　'+headcount.label+' '+number(general+other)+'명';
    }else{
      if(total.readOnly)total.value=manual;
      total.readOnly=false;
      output.textContent='직급이 정해지지 않은 건은 '+headcount.label+' 합계만 입력할 수 있습니다.';
    }
  }
  form.addEventListener('input',e=>{
    if(e.target.name?.startsWith('rank_') || e.target.name==='bd_staff'){
      try{update();}catch(error){output.textContent=error.message;}
    }
  });
  update();
}
export function gradeSummary(bd){
  const parts=Object.entries(normalizeGrades(bd?.grades)).filter(([k,v])=>rankNumber(k) && v!==0).sort((a,b)=>rankNumber(a[0])-rankNumber(b[0]));
  return parts.length?'<p class="grade-summary">'+parts.map(([k,v])=>'<span>'+rankLabel(rankNumber(k))+' <b>'+number(v)+'명</b></span>').join('')+'</p>':'';
}
