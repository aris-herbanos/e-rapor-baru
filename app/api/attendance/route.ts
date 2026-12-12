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

      const data = [];
      for (const { studentId, status, date } of inputs) {
        const existing = await tx.attendance.findFirst({
          where: { studentId, date: { gte: date, lt: nextAttendanceDay(date) } },
          orderBy: { id: 'desc' },
          select: { id: true },
        });

        if (existing) {
          data.push(await tx.attendance.update({
            where: { id: existing.id },
            data: { status },
            include: { student: true },
          }));
        } else {
          data.push(await tx.attendance.create({
            data: { studentId, status, date, className: classes.get(studentId) ?? '', day: '' },
            include: { student: true },
          }));
        }
      }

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
