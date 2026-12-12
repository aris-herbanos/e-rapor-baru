import { NextResponse } from 'next/server';
import { Prisma } from '@/generated/prisma/client';
import prisma from '@/lib/prisma';
import { requireAuth } from '@/lib/auth';
import {
  ATTENDANCE_STATUSES,
  latestAttendanceByDay,
  nextAttendanceDay,
  parseAttendanceDay,
  schoolAttendanceDay,
} from '@/lib/attendance';

type Status = (typeof ATTENDANCE_STATUSES)[number];

function jsonError(message: string, status: number) {
  return NextResponse.json({ success: false, message }, { status });
}

export async function GET(request: Request) {
  const auth = await requireAuth();
  if (!auth.authorized) return jsonError(auth.message, auth.status);

  const { searchParams } = new URL(request.url);
  const className = searchParams.get('className');
  const start = searchParams.get('startDate');
  const end = searchParams.get('endDate');
  const startDay = start ? parseAttendanceDay(start) : null;
  const endDay = end ? parseAttendanceDay(end) : null;

  if ((start && !startDay) || (end && !endDay) || (startDay && endDay && startDay > endDay)) {
    return jsonError('Rentang tanggal presensi tidak valid.', 400);
  }

  try {
    const records = await prisma.attendance.findMany({
      where: {
        date: {
          ...(startDay && { gte: startDay }),
          ...(endDay && { lt: nextAttendanceDay(endDay) }),
        },
      },
      include: { student: true },
      orderBy: [{ date: 'desc' }, { id: 'desc' }],
    });

    // Select the latest status for a day before applying the historical class filter.
    const data = latestAttendanceByDay(records).filter(
      record => !className || className === 'SEMUA' || record.className === className,
    );

    return NextResponse.json({ success: true, data }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('Error fetching attendance:', error);
    return jsonError('Gagal memuat data kehadiran.', 500);
  }
}

export async function POST(request: Request) {
  const auth = await requireAuth();
  if (!auth.authorized) return jsonError(auth.message, auth.status);

  const body = await request.json().catch(() => null);
  const items = Array.isArray(body) ? body : [body];
  if (items.length === 0) return jsonError('Tidak ada data kehadiran yang dikirim.', 400);

  const inputs: { studentId: number; date: Date; status: Status; className: string | null }[] = [];
  const keys = new Set<string>();
  const today = schoolAttendanceDay();

  for (const item of items) {
    const rawId = item?.studentId;
    const studentId = (typeof rawId === 'number' || typeof rawId === 'string') ? Number(rawId) : NaN;
    const status = String(item?.status ?? '').trim().toUpperCase() as Status;
    const day = item?.date ?? today;
    const date = typeof day === 'string'
      ? parseAttendanceDay(day) ?? (
          /^\d{4}-\d{2}-\d{2}T/.test(day) &&
          parseAttendanceDay(day.slice(0, 10)) &&
          Number.isFinite(Date.parse(day))
            ? parseAttendanceDay(new Date(day).toISOString().slice(0, 10))
            : null
        )
      : null;
    const className = item?.className ?? null;

    if (!Number.isInteger(studentId) || studentId < 1 || studentId > 2_147_483_647 ||
      !ATTENDANCE_STATUSES.includes(status) || !date ||
      (className !== null && (typeof className !== 'string' || !className.trim()))) {
      return jsonError('Santri, kelas, status, atau tanggal presensi tidak valid.', 400);
    }

    const key = `${studentId}/${date.getTime()}`;
    if (keys.has(key)) return jsonError('Ada lebih dari satu nilai presensi untuk santri dan tanggal yang sama.', 400);
    keys.add(key);
    inputs.push({ studentId, status, date, className: className?.trim() ?? null });
  }

  try {
    return await prisma.$transaction(async (tx) => {
      const ids = [...new Set(inputs.map(item => item.studentId))];
      const students = await tx.$queryRaw<{ id: number; class_name: string }[]>`
        SELECT id, class_name FROM "Student"
        WHERE id IN (${Prisma.join(ids)})
        ORDER BY id
        FOR SHARE
      `;
      const classes = new Map(students.map(student => [student.id, student.class_name]));
      if (students.length !== ids.length || inputs.some(
        item => item.className !== null && item.className !== classes.get(item.studentId),
      )) {
        return jsonError('Daftar santri di kelas sudah berubah. Muat ulang sebelum menyimpan presensi.', 409);
      }

      const studentsByDay = new Map<number, { date: Date; studentIds: number[] }>();
      for (const { date, studentId } of inputs) {
        const day = studentsByDay.get(date.getTime()) ?? { date, studentIds: [] };
        day.studentIds.push(studentId);
        studentsByDay.set(date.getTime(), day);
      }

      const existing = await tx.attendance.findMany({
        where: {
          OR: [...studentsByDay.values()].map(({ date, studentIds }) => ({
            studentId: { in: studentIds },
            date: { gte: date, lt: nextAttendanceDay(date) },
          })),
        },
        select: { id: true, studentId: true, date: true, status: true },
      });

      const attendanceKey = (studentId: number, date: Date) =>
        `${studentId}/${date.toISOString().slice(0, 10)}`;
      const recordsByDay = new Map(latestAttendanceByDay(existing).map(record => [
        attendanceKey(record.studentId, record.date), record,
      ]));
      const updates = new Map<Status, number[]>();
      const creates: Prisma.AttendanceCreateManyInput[] = [];

      for (const { studentId, status, date } of inputs) {
        const record = recordsByDay.get(attendanceKey(studentId, date));
        if (!record) {
          creates.push({ studentId, status, date, className: classes.get(studentId) ?? '', day: '' });
        } else if (record.status !== status) {
          const recordIds = updates.get(status) ?? [];
          recordIds.push(record.id);
          updates.set(status, recordIds);
        }
      }

      for (const [status, recordIds] of updates) {
        await tx.attendance.updateMany({ where: { id: { in: recordIds } }, data: { status } });
      }

      const created = creates.length
        ? await tx.attendance.createManyAndReturn({
            data: creates,
            select: { id: true },
          })
        : [];
      const recordIds = [...recordsByDay.values(), ...created].map(record => record.id);
      const saved = await tx.attendance.findMany({
        where: { id: { in: recordIds } },
        include: { student: true },
      });
      const savedByDay = new Map(saved.map(record => [
        attendanceKey(record.studentId, record.date), record,
      ]));
      const data = inputs.map(({ studentId, date }) => {
        const record = savedByDay.get(attendanceKey(studentId, date));
        if (!record) throw new Error('Expected attendance record missing after save');
        return record;
      });

      return NextResponse.json({ success: true, message: 'Kehadiran berhasil disimpan.', data }, { status: 201 });
    }, { isolationLevel: 'Serializable' });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError &&
      ['P2002', 'P2034'].includes(error.code)) {
      return jsonError('Presensi baru saja berubah. Muat ulang data sebelum menyimpan lagi.', 409);
    }

    console.error('Error saving attendance:', error);
    return jsonError('Gagal menyimpan kehadiran.', 500);
  }
}
