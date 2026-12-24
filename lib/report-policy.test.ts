import assert from 'node:assert/strict';
import { test } from 'node:test';
import { writtenCurriculum, writtenCoverage, average, classRank, reportRows, subjectRule, reportReview } from './report-policy';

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

test('uses the matching SMP Hadist CP for a legacy Hadis exam without changing the stored subject', () => {
  const old = { id: 81, name: 'Hadis (الحديث)', level: 'SMA' };
  const target = { id: 82, name: 'Hadist (الحديث)', level: 'SMP', cps: [{ description: 'Materi kelas 9' }] };
  const rows = reportRows([{ ...item, subject: old }], [target], 9, 'SMP', 1);
  assert.equal(rows[0].competency, 'Materi kelas 9');
  assert.equal(rows[0].subjectId, 82);
  assert.equal(old.id, 81);
});

test('review excludes missing scores from ranking and detects class-only written subjects', () => {
  const rows = reportRows([item], curriculum, 12, 'SMA', 1);
  const extra = { ...rows[0], subjectId: 8, subjectName: 'Bahasa Arab', score: 0 };
  const summary = reportReview(rows, [[extra], [extra], [], [rows[1]]], 'SMA');
  assert.deepEqual(summary.missingWritten, ['Tauhid', 'Bahasa Arab']);
  assert.deepEqual(summary.missingCP, ['Tauhid']);
  assert.equal(summary.rankedCount, 3);
  assert.equal(average(rows), 90);
  assert.deepEqual(reportReview([], [[extra]], 'SMP').missingWritten, []);
});

test('SMA includes matching assignments and written subjects from classmates without transferring scores', () => {
  const local = { ...curriculum[0], cps: [], assignments: [] };
  const peer = { ...curriculum[1], cps: [], assignments: [] };
  const catalog = [local, peer, { ...fiqh, cps: [], assignments: [{ id: 1 }] }];
  const written = { ...item, subject: peer, score: 0 };
  const active = writtenCurriculum(catalog, [written], 'SMA', 12, 1);
  assert.deepEqual(active.map(s => s.id), [2,3]);
  const first = reportRows([{ ...item, subject: local, type: 'SAS_ORAL' }], active, 12, 'SMA', 1);
  const second = reportRows([written], active, 12, 'SMA', 1);
  assert.equal(average(first), 90);
  assert.equal(average(second), 0);
  assert.deepEqual(writtenCoverage([first,second]), [{name:'Fiqh',filled:0},{name:'Tauhid',filled:1}]);
  assert.ok(first.filter(r => r.type === 'WRITTEN').every(r => r.score === null));
});

test('unrelated grades, semesters and ambiguous subject aliases do not add a written requirement', () => {
  const local = { ...curriculum[0], cps: [], assignments: [] };
  const cp = {subject: local, grade:11, semester:1};
  const tp = { ...item, type:'WRITTEN', tpId:55, tp:{cp} };
  assert.deepEqual(writtenCurriculum([local], [tp], 'SMA', 12, 1), []);
  assert.deepEqual(writtenCurriculum([local], [tp], 'SMA', 11, 2), []);
  assert.deepEqual(writtenCurriculum([local,{...local,id:99,name:'Fiqih'}, {...fiqh,cps:[],assignments:[{id:1}]}], [], 'SMA', 12, 1), []);
});
