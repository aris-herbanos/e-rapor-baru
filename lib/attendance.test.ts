import assert from 'node:assert/strict';
import { test } from 'node:test';
import { latestAttendanceByDay, parseAttendanceDay, reportAttendanceRange, schoolAttendanceDay } from './attendance';

test('validates calendar dates and gets today in the school time zone', () => {
  assert.equal(parseAttendanceDay('2026-02-29'), null);
  assert.equal(parseAttendanceDay('2028-02-29')?.toISOString(), '2028-02-29T00:00:00.000Z');
  assert.equal(schoolAttendanceDay(new Date('2026-12-12T15:00:00Z')), '2026-12-13');
});

test('counts one record per student per calendar date and retains the newest record', () => {
  const rows = [
    { id: 1, studentId: 1, date: new Date('2026-09-01T14:00Z'), className: '7A' },
    { id: 2, studentId: 1, date: new Date('2026-09-01T00:00Z'), className: '7A' },
    { id: 3, studentId: 1, date: new Date('2026-09-02T00:00Z'), className: '7B' },
    { id: 4, studentId: 2, date: new Date('2026-09-01T00:00Z'), className: '7A' },
  ];

  assert.deepEqual(latestAttendanceByDay(rows).map(row => row.id), [2, 3, 4]);
});

test('uses nonoverlapping attendance ranges for the two report semesters', () => {
  assert.deepEqual(reportAttendanceRange('2026/2027', 'Ganjil'), {
    gte: new Date('2026-07-01T00:00Z'), lt: new Date('2027-01-01T00:00Z'),
  });
  assert.deepEqual(reportAttendanceRange('2026/2027', 'Genap'), {
    gte: new Date('2027-01-01T00:00Z'), lt: new Date('2027-07-01T00:00Z'),
  });
  assert.equal(reportAttendanceRange('2026/2028', 'Genap'), null);
});
