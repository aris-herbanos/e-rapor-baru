import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildClassAttendanceRecap, latestAttendanceByDay, parseAttendanceDay, reportAttendanceRange, schoolAttendanceDay } from './attendance';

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
  assert.equal(reportAttendanceRange('2026-2027', 'Genap'), null);
  assert.equal(reportAttendanceRange('0001/0002', 'Genap'), null);
  assert.equal(reportAttendanceRange('2026/2027', 'Semester 3'), null);
  assert.deepEqual(reportAttendanceRange(' 2026 / 2027 ', 'Semester 2'),
    reportAttendanceRange('2026/2027', 'Genap'));
});

test('recaps a transfer under the class recorded on each attendance day', () => {
  const students = [
    { id: 1, fullname: 'Santri Pindahan', class_name: '7B' },
    { id: 2, fullname: 'Santri Baru', class_name: '7B' },
  ];
  const history = [
    { id: 1, studentId: 1, date: '2026-08-05T10:00:00.000Z', className: '7A', status: 'ALPA' },
    { id: 2, studentId: 1, date: '2026-08-05T00:00:00.000Z', className: '7A', status: ' Sakit ' },
    { id: 3, studentId: 1, date: '2026-08-06T00:00:00.000Z', className: '7B', status: 'IZIN' },
  ].map(record => ({ ...record, student: { fullname: students[0].fullname } }));

  assert.deepEqual(buildClassAttendanceRecap('7A', students, history), [
    { id: 1, fullname: 'Santri Pindahan', hadir: 0, sakit: 1, izin: 0, alpa: 0, total: 1 },
  ]);
  assert.deepEqual(buildClassAttendanceRecap('7B', students, history), [
    { id: 2, fullname: 'Santri Baru', hadir: 0, sakit: 0, izin: 0, alpa: 0, total: 0 },
    { id: 1, fullname: 'Santri Pindahan', hadir: 0, sakit: 0, izin: 1, alpa: 0, total: 1 },
  ]);
});
