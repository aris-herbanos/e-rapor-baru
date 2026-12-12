export const ATTENDANCE_STATUSES = ['HADIR', 'SAKIT', 'IZIN', 'ALPA'] as const;

const DAY_MS = 86_400_000;
const schoolDateFormatter = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jayapura' });

export function schoolAttendanceDay(date = new Date()) {
  const parts = schoolDateFormatter.formatToParts(date);
  const part = (type: string) => parts.find(item => item.type === type)?.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

export function parseAttendanceDay(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? date : null;
}

export function nextAttendanceDay(date: Date) {
  return new Date(date.getTime() + DAY_MS);
}

// Older records may use different times for one calendar day.
export function latestAttendanceByDay<T extends { id: number; studentId: number; date: Date | string }>(records: T[]) {
  const days = new Map<string, T>();
  for (const record of records) {
    const date = typeof record.date === 'string' ? record.date : record.date.toISOString();
    const key = `${record.studentId}/${date.slice(0, 10)}`;
    const existing = days.get(key);
    if (!existing || record.id > existing.id) days.set(key, record);
  }
  return [...days.values()];
}

export function attendanceStatusKey(status: string) {
  const key = status.trim().toUpperCase();
  switch (key) {
    case 'HADIR': return 'hadir';
    case 'SAKIT': return 'sakit';
    case 'IZIN': return 'izin';
    case 'ALPA': return 'alpa';
    default: return null;
  }
}

export function buildClassAttendanceRecap(
  className: string,
  students: { id: number; fullname: string; class_name?: string | null }[],
  records: { id: number; studentId: number; date: Date | string; className: string; status: string;
    student?: { fullname?: string | null } | null }[],
) {
  if (!className) return [];

  const rows = new Map<number, {
    id: number; fullname: string; hadir: number; sakit: number; izin: number; alpa: number; total: number;
  }>();
  const addStudent = (id: number, fullname: string) => {
    const row = { id, fullname, hadir: 0, sakit: 0, izin: 0, alpa: 0, total: 0 };
    rows.set(id, row);
    return row;
  };

  for (const student of students) {
    if (student.class_name === className) addStudent(student.id, student.fullname);
  }
  for (const record of latestAttendanceByDay(records)) {
    if (record.className !== className) continue;
    const row = rows.get(record.studentId) ??
      addStudent(record.studentId, record.student?.fullname || `Santri ID: ${record.studentId}`);
    const status = attendanceStatusKey(record.status);
    if (status) {
      row[status]++;
      row.total++;
    }
  }
  return [...rows.values()].sort((a, b) => a.fullname.localeCompare(b.fullname, 'id'));
}

export const INVALID_ACADEMIC_YEAR_MESSAGE =
  'Tahun ajaran harus terdiri dari dua tahun berurutan, misalnya 2026/2027.';

export function reportAttendanceRange(academicYear: string, semester: string) {
  const years = /^(\d{4})\s*\/\s*(\d{4})$/.exec(academicYear.trim());
  if (!years) return null;

  const firstYear = Number(years[1]);
  const secondYear = Number(years[2]);
  if (firstYear < 1000 || secondYear !== firstYear + 1) return null;
  const currentSemester = semester.trim().toLowerCase();
  if (['ganjil', '1', 'semester 1'].includes(currentSemester)) {
    return { gte: new Date(Date.UTC(firstYear, 6, 1)), lt: new Date(Date.UTC(secondYear, 0, 1)) };
  }
  if (['genap', '2', 'semester 2'].includes(currentSemester)) {
    return { gte: new Date(Date.UTC(secondYear, 0, 1)), lt: new Date(Date.UTC(secondYear, 6, 1)) };
  }
  return null;
}
