import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeGrades,splitRequestGrades,requestGradeValues,finishGradeBreakdown} from '../dist/request-grades.js';

const historical=Object.freeze({
  '1급':1, '일반직 · 1급':2, '일반직 · 고위 (가)':3, '일반직 · 고위가':4,
  '2급':1, '일반직 · 2급':2, '일반직 · 고위 (나)':3,
  '일반직 · 7급':2, '경찰 및 소방 · 1급':5
});
const expected={
  '일반직 · 고위가':10, '일반직 · 고위나':6, '일반직 · 7급':2, '경찰 및 소방 · 1급':5
};

test('normalizes old labels and Excel categories only for general-service grades',()=>{
  const grades=normalizeGrades(historical);
  assert.deepEqual(grades,expected);
  assert.deepEqual(normalizeGrades(grades),expected);
  assert.equal(Object.values(grades).reduce((a,b)=>a+b,0),23);
});

test('opening and saving a legacy request preserves its totals and other job categories',()=>{
  const staff={'일반직':18,'경찰 및 소방':5};
  const existing={requestedStaff:23,breakdown:{staff,grades:historical}};
  const parts=splitRequestGrades(existing);
  assert.deepEqual(parts.basic,{1:10,2:6,7:2});
  assert.equal(parts.otherGeneral,0);
  assert.deepEqual(parts.otherGrades,{'경찰 및 소방 · 1급':5});
  const form=new FormData();
  for(const [rank,n] of Object.entries(parts.basic))form.set('rank_'+rank,String(n));
  form.set('requestedStaff','23');
  assert.deepEqual(requestGradeValues(form).basic,{'일반직 · 고위가':10,'일반직 · 고위나':6,'일반직 · 7급':2});
  const result=finishGradeBreakdown(form,{staff:{...parts.otherStaff},grades:{...parts.otherGrades}});
  assert.equal(result.total,23);
  assert.deepEqual(result.breakdown.staff,staff);
  assert.deepEqual(result.breakdown.grades,expected);
});
