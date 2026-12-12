import { NextResponse } from 'next/server';
import { Prisma } from '@/generated/prisma/client';
import prisma from '@/lib/prisma';
import { requireAdmin } from '@/lib/auth';

const DEFAULT_ACADEMIC_YEAR = '2026/2027';

const assignmentInclude = {
  teacher: {
    select: {
      id: true, identity_number: true, fullname: true, birth_date: true,
      education: true, address: true, role: true, status: true,
    },
  },
  subject: true,
} satisfies Prisma.AssignmentInclude;

async function activeAcademicYear(db: Pick<Prisma.TransactionClient, 'systemSetting'>) {
  const setting = await db.systemSetting.findFirst({
    orderBy: { id: 'asc' },
    select: { academicYear: true },
  });
  return setting?.academicYear.trim() || DEFAULT_ACADEMIC_YEAR;
}

function jsonError(message: string, status: number) {
  return NextResponse.json({ message }, { status });
}

export async function GET() {
  let stage = 'daftar';
  const auth = await requireAdmin();
  if (!auth.authorized) return jsonError(auth.message, auth.status);

  try {
    const assignments = await prisma.assignment.findMany({ orderBy: { id: 'desc' } });
    stage = 'tahun ajaran';
    const academicYear = await activeAcademicYear(prisma);
    stage = 'data pengajar';

    const teachers = assignments.length > 0 ? await prisma.teacher.findMany({
      where: { id: { in: [...new Set(assignments.map(item => item.teacherId))] } },
      select: assignmentInclude.teacher.select,
    }) : [];
    stage = 'data mapel';
    const subjects = assignments.length > 0 ? await prisma.subject.findMany({
      where: { id: { in: [...new Set(assignments.map(item => item.subjectId))] } },
      select: { id: true, name: true, level: true },
    }) : [];
    const teacherById = new Map(teachers.map(item => [item.id, item]));
    const subjectById = new Map(subjects.map(item => [item.id, item]));
    const data = assignments.map(item => ({
      ...item,
      teacher: teacherById.get(item.teacherId) ?? null,
      subject: subjectById.get(item.subjectId) ?? null,
    }));

    return NextResponse.json({ data, academicYear }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('GET ASSIGNMENTS ERROR:', error);
    const code = error instanceof Prisma.PrismaClientKnownRequestError ? error.code : 'UNEXPECTED';
    return jsonError(`Gagal memuat penugasan pada bagian ${stage} (${code}).`, 500);
  }
}

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if (!auth.authorized) return jsonError(auth.message, auth.status);

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return jsonError('Data penugasan tidak valid.', 400);
  }

  const teacherId = Number(body.teacherId);
  const subjectId = Number(body.subjectId);
  const className = typeof body.className === 'string' ? body.className.trim() : '';
  const expectedYear = body.academicYear;

  if (
    (typeof body.teacherId !== 'number' && typeof body.teacherId !== 'string') ||
    (typeof body.subjectId !== 'number' && typeof body.subjectId !== 'string') ||
    !Number.isInteger(teacherId) || teacherId < 1 || teacherId > 2_147_483_647 ||
    !Number.isInteger(subjectId) || subjectId < 1 || subjectId > 2_147_483_647 || !className ||
    (expectedYear !== undefined && (typeof expectedYear !== 'string' || !expectedYear.trim()))
  ) {
    return jsonError('Guru, mata pelajaran, kelas, atau tahun ajaran tidak valid.', 400);
  }

  try {
    return await prisma.$transaction(async (tx) => {
      const academicYear = await activeAcademicYear(tx);
      if (expectedYear !== undefined && expectedYear.trim() !== academicYear) {
        return jsonError('Tahun ajaran aktif berubah. Muat ulang sebelum menyimpan.', 409);
      }

      const teacher = await tx.teacher.findUnique({
        where: { id: teacherId },
        select: { role: true, status: true },
      });
      const subject = await tx.subject.findUnique({ where: { id: subjectId }, select: { level: true } });
      const classroom = await tx.classRoom.findUnique({
        where: { name: className },
        select: { level: true, status: true },
      });

      if (!teacher) return jsonError('Data guru tidak ditemukan.', 404);
      if (!subject) return jsonError('Mata pelajaran tidak ditemukan.', 404);
      if (!classroom) return jsonError('Kelas tidak ditemukan di Data Kelas.', 404);

      if (teacher.role.trim().toUpperCase() !== 'TEACHER') {
        return jsonError('Akun yang dipilih bukan akun guru.', 400);
      }
      if (teacher.status.trim().toUpperCase() !== 'AKTIF') {
        return jsonError('Guru yang dipilih sedang tidak aktif.', 400);
      }
      if (classroom.status.trim().toUpperCase() !== 'AKTIF') {
        return jsonError('Kelas yang dipilih sedang tidak aktif.', 400);
      }
      if (classroom.level.trim().toUpperCase() !== subject.level.trim().toUpperCase()) {
        return jsonError('Jenjang mata pelajaran tidak sesuai dengan jenjang kelas.', 400);
      }

      const data = await tx.assignment.create({
        data: { teacherId, subjectId, className, academicYear },
        include: assignmentInclude,
      });

      return NextResponse.json({ message: 'Penugasan berhasil disimpan.', data }, { status: 201 });
    }, { isolationLevel: 'Serializable' });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === 'P2002') {
        return jsonError('Penugasan ini sudah terdaftar pada tahun ajaran aktif.', 409);
      }
      if (error.code === 'P2034' || error.code === 'P2003') {
        return jsonError('Data penugasan baru berubah. Muat ulang sebelum menyimpan.', 409);
      }
    }

    console.error('CREATE ASSIGNMENT ERROR:', error);
    return jsonError('Gagal menyimpan penugasan guru.', 500);
  }
}
