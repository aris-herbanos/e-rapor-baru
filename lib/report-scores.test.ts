import assert from 'node:assert/strict';
import { getExamComponentScore } from './assessment-subject';
import { test } from 'node:test';
import { buildReportScores } from './report-scores';

const smp = { id: 1, name: 'Tajwid', level: 'SMP' };
const sma = { id: 2, name: 'Tajwid', level: 'SMA' };
const other = { id: 3, name: 'Ushul Fiqih', level: 'SMA' };
const similar = { id: 4, name: 'Fiqih', level: 'SMP' };
const tpFor = (subject: typeof smp) => ({ cp: { subject } });

test('uses the TP subject for legacy scores and keeps each subject ID distinct', () => {
  const records = buildReportScores([
    { id: 1, tpId: 12, type: 'TP_ORAL', score: 92, subject: sma, tp: tpFor(smp) },
    { id: 2, tpId: 14, type: 'ORAL', score: 65, subject: sma, tp: tpFor(sma) },
    { id: 3, tpId: 18, type: 'WRITTEN', score: 84, tp: tpFor(other) },
    { id: 4, tpId: 19, type: 'WRITTEN', score: 0, tp: tpFor(similar) },
  ]);

  assert.deepEqual(records.map(({ subjectId, subjectName, type, score }) => (
    [subjectId, subjectName, type, score]
  )), [
    [4, 'Fiqih', 'WRITTEN', 0],
    [1, 'Tajwid', 'ORAL', 92],
    [2, 'Tajwid', 'ORAL', 65],
    [3, 'Ushul Fiqih', 'WRITTEN', 84],
  ]);
});

test('uses one score per TP and gives specific exam scores priority over legacy scores', () => {
  const records = buildReportScores([
    { id: 1, tpId: 21, type: 'TP_ORAL', score: 20, tp: tpFor(smp) },
    { id: 2, tpId: 21, type: 'ORAL', score: 80, tp: tpFor(smp) },
    { id: 3, tpId: 22, type: 'ORAL', score: 100, tp: tpFor(smp) },
    { id: 4, tpId: null, type: 'STS_ORAL', score: 0, subject: smp },
    { id: 5, tpId: null, type: 'STS', score: 80, subject: smp },
    { id: 6, tpId: null, type: 'SAS_ORAL', score: 50, subject: smp },
    { id: 7, tpId: null, type: 'SAS_ORAL', score: 100, subject: smp },
  ]);

  assert.deepEqual(records.map(({ type, score }) => [type, score]), [
    ['ORAL', 70],
    ['WRITTEN', 80],
  ]);
});

test('averages available exams when TP is missing and counts an entered zero', () => {
  const records = buildReportScores([
    { id: 1, tpId: null, type: 'STS_ORAL', score: 80, subject: smp },
    { id: 2, tpId: null, type: 'SAS_ORAL', score: 0, subject: smp },
    { id: 3, tpId: null, type: 'SAS_WRITTEN', score: 78, subject: smp },
    { id: 4, tpId: null, type: 'STS_ORAL', score: 0, subject: sma },
  ]);

  assert.deepEqual(records.map(({ subjectId, type, score }) => [subjectId, type, score]), [
    [1, 'ORAL', 40],
    [1, 'WRITTEN', 78],
    [2, 'ORAL', 0],
  ]);
});

test('uses the TP average for a missing exam when TP is present', () => {
  const records = buildReportScores([
    { id: 1, tpId: 21, type: 'ORAL', score: 80, tp: tpFor(smp) },
    { id: 2, tpId: null, type: 'STS_ORAL', score: 60, subject: smp },
  ]);

  assert.equal(records[0]?.score, 75);
});

test('uses the saved legacy exam in both views and preserves an explicit zero override', () => {
  const exams = new Map([['STS', 77], ['STS_ORAL', 0]]);
  assert.equal(getExamComponentScore(exams, 'STS', 'ORAL'), 0);
  assert.equal(getExamComponentScore(exams, 'STS', 'WRITTEN'), 77);
  assert.equal(getExamComponentScore(exams, 'SAS', 'WRITTEN'), undefined);
});
