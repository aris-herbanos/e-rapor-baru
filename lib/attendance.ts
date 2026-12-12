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
export function latestAttendanceByDay<T extends { id: number; studentId: number; date: Date }>(records: T[]) {
  const days = new Map<string, T>();
  for (const record of records) {
    const key = `${record.studentId}/${record.date.toISOString().slice(0, 10)}`;
    const existing = days.get(key);
    if (!existing || record.id > existing.id) days.set(key, record);
  }
  return [...days.values()];
}

export function reportAttendanceRange(academicYear: string, semester: string) {
  const years = /^(\d{4})\s*\/\s*(\d{4})$/.exec(academicYear.trim());
  if (!years || Number(years[2]) !== Number(years[1]) + 1) return null;

  const firstYear = Number(years[1]);
  const secondYear = Number(years[2]);
  const currentSemester = semester.trim().toLowerCase();
  if (['ganjil', '1', 'semester 1'].includes(currentSemester)) {
    return { gte: new Date(Date.UTC(firstYear, 6, 1)), lt: new Date(Date.UTC(secondYear, 0, 1)) };
  }
  if (['genap', '2', 'semester 2'].includes(currentSemester)) {
    return { gte: new Date(Date.UTC(secondYear, 0, 1)), lt: new Date(Date.UTC(secondYear, 6, 1)) };
  }
  return null;
}
