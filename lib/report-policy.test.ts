import assert from 'node:assert/strict';
import { test } from 'node:test';
import { average, classRank, reportRows, subjectRule } from './report-policy';

const fiqh = { id: 1, level: 'SMP', name: 'Fiqih' };
const item = { id: 1, subject: fiqh, tpId: null, score: 90, type: 'SAS_WRITTEN' };
const curriculum = [
  { id: 2, level: 'SMA', name: 'Fiqh', cps: [{ description: 'Hukum warisan dan wasiat' }] },
  { id: 3, level: 'SMA', name: 'Tauhid', cps: [] },
];

test('kelas 12 uses matching curriculum, does not invent missing scores', () => {
  const rows = reportRows([item], curriculum, 12, 'SMA', 1);
  assert.deepEqual(rows.map(r => [r.subjectName, r.score, r.competency]),
    [['Fiqh', 90, 'Hukum warisan dan wasiat'], ['Tauhid', null, '']]);
  assert.equal(average(rows), 90);
  assert.equal(average([]), null);
  assert.equal(classRank(90, [90, 92, null, 0]), 2);
  assert.equal(classRank(null, [90]), null);
});

test('Mahfudzot and Nahwu follow grade rules without double counting', () => {
  const oral = { ...item, subject: { ...fiqh, name: 'Mahfudzot' }, type: 'SAS_ORAL' };
  const written = { ...oral, id: 2, type: 'SAS_WRITTEN', score: 0 };
  assert.equal(reportRows([oral], [], 7, 'SMP', 1)[0].type, 'WRITTEN');
  assert.deepEqual(reportRows([oral, written], [], 7, 'SMP', 1).map(r => r.score), [0]);
  assert.equal(reportRows([oral], [], 9, 'SMP', 1).length, 0);
  assert.equal(subjectRule('Nahwu / Sorof', 7), 'exclude');
  assert.equal(subjectRule('Nahwu Shorof', 8), 'both');
});

test('TP from another grade or semester is omitted', () => {
  const tp = { ...item, type: 'WRITTEN', tpId: 5, tp: { cp: { subject: fiqh, grade: 8, semester: 2 } } };
  assert.equal(reportRows([tp], [], 8, 'SMP', 1).length, 0);
  assert.equal(reportRows([tp], [], 7, 'SMP', 2).length, 0);
  assert.equal(reportRows([tp], [], 8, 'SMP', 2)[0].score, 90);
});
