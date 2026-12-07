import test from 'node:test';
import assert from 'node:assert/strict';
import {demoRows} from '../dist/demo-rows.js';
import {validateWorkspace} from '../dist/workspace-format.js';
import {canSee, initialDirectory, nextStage, STAGE_LABELS} from '../dist/workflow.js';

test('the fictional catalogue covers all five stages in each of the three ministries', () => {
  const rows = demoRows();
  const directory = initialDirectory();
  const stages = Object.keys(STAGE_LABELS);
  assert.equal(rows.length, 15);
  assert.equal(new Set(rows.map(r => r.title)).size, 15);
  validateWorkspace({schemaVersion: 1, directory, records: rows, batches: [], sheets: [], attachments: []});
  for (const {ministry} of directory.routes) {
    const scope = rows.filter(r => r.ministry === ministry);
    assert.deepEqual(scope.map(r => r.workflow.stage).sort(), [...stages].sort());
  }
  for (const row of rows) {
    assert.equal(row.year, 2027);
    assert.ok(row.demo && row.note.includes('가상'));
    assert.equal(row.workflow.history.length, stages.indexOf(row.workflow.stage));
    let lastDate = row.createdAt;
    for (const [index, event] of row.workflow.history.entries()) {
      const actor = directory.accounts.find(a => a.name === event.actor);
      assert.equal(actor.role, event.role);
      assert.ok(canSee(actor, row, directory.routes));
      assert.equal(event.from, stages[index]);
      assert.equal(event.to, nextStage(actor, {...row, workflow: {stage: event.from}}, directory.routes));
      assert.ok(event.at > lastDate);
      lastDate = event.at;
    }
  }
});

test('each request and review balances, including second rounds and a zero decision', () => {
  const rows = demoRows();
  const sum = values => Object.values(values).reduce((a, b) => a + b, 0);
  const decisions = new Set();
  let twoRounds = 0;
  for (const row of rows) {
    if (row.reviews.length >= 2) twoRounds++;
    const demand = {staff: row.requestedStaff, org: row.requestedOrg, breakdown: row.breakdown};
    for (const {staff, org, breakdown} of [demand, ...row.reviews]) {
      assert.equal(staff, sum(breakdown.grades));
      assert.equal(staff, sum(breakdown.staff));
      assert.equal(org, sum(breakdown.org));
      assert.equal(Boolean(org), Boolean(breakdown.orgName));
    }
    for (const [i, review] of row.reviews.entries()) {
      decisions.add(review.decision);
      assert.equal(review.round, i + 1);
      assert.equal(review.unit, row.unit);
      if (review.decision === '불수용') assert.deepEqual([review.staff, review.org], [0, 0]);
      if (review.decision === '수용') assert.deepEqual(review.breakdown, row.breakdown);
      if (review.decision === '조정수용') assert.ok(review.staff < row.requestedStaff || review.org < row.requestedOrg);
      const submitted = row.workflow.history[0].at;
      const reviewed = row.workflow.history[1]?.at;
      assert.ok(review.createdAt > submitted && (!reviewed || review.createdAt < reviewed));
    }
  }
  assert.deepEqual([...decisions].sort(), ['불수용','보류','수용','조정수용'].sort());
  assert.ok(twoRounds >= 2);
});
