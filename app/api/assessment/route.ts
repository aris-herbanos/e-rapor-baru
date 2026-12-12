import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAuth } from '@/lib/auth';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const assessmentInclude = {
  student: true,
  subject: true,
  tp: {
    include: {
      cp: {
        include: {
          subject: true,
        },
      },
    },
  },
};

const allowedTypes = [
  'ORAL',
  'WRITTEN',
  'STS_ORAL',
  'STS_WRITTEN',
  'SAS_ORAL',
  'SAS_WRITTEN',
] as const;

type AssessmentType = (typeof allowedTypes)[number];

function jsonError(message: string, status: number) {
  return NextResponse.json({ success: false, message }, { status });
}

function isPrismaErrorCode(error: unknown, code: string) {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: string }).code === code
  );
}

/* =========================================================
   GET: AMBIL SELURUH ASESMEN
========================================================= */
export async function GET() {
  const auth = await requireAuth();
  if (!auth.authorized) return jsonError(auth.message, auth.status);

  try {
    const assessments = await prisma.assessment.findMany({
      include: assessmentInclude,
      orderBy: { id: 'desc' },
    });

    return NextResponse.json(assessments, {
      status: 200,
      headers: { 'Cache-Control': 'no-store, max-age=0' },
    });
  } catch (error) {
    console.error('GET /api/assessment:', error);
    return jsonError('Gagal memuat data asesmen.', 500);
  }
}

/* =========================================================
   POST: SIMPAN / PERBARUI NILAI
   Semua nilai baru menyimpan subjectId.
   TP: tpId wajib.
   STS/SAS: tpId null, subjectId wajib.
========================================================= */
export async function POST(request: Request) {
  const auth = await requireAuth();
  if (!auth.authorized) return jsonError(auth.message, auth.status);

  let body: Record<string, unknown>;

  try {
    const parsed: unknown = await request.json();

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return jsonError('Format data tidak valid.', 400);
    }

    body = parsed as Record<string, unknown>;
  } catch {
    return jsonError('Format JSON tidak valid.', 400);
  }

  const studentId = Number(body.studentId);
  const subjectId = Number(body.subjectId);
  const score = Number(body.score);
  const type = String(body.type ?? '').trim().toUpperCase();

  const tpId =
    body.tpId === null || body.tpId === undefined || body.tpId === ''
      ? null
      : Number(body.tpId);

  if (!Number.isSafeInteger(studentId) || studentId <= 0) {
    return jsonError('ID santri tidak valid.', 400);
  }

  if (!Number.isSafeInteger(subjectId) || subjectId <= 0) {
    return jsonError('Mata pelajaran wajib dipilih.', 400);
  }

  if (
    body.score === null ||
    body.score === undefined ||
    body.score === '' ||
    !Number.isInteger(score) ||
    score < 0 ||
    score > 100
  ) {
    return jsonError('Nilai harus berupa bilangan bulat antara 0 sampai 100.', 400);
  }

  if (!allowedTypes.includes(type as AssessmentType)) {
    return jsonError('Jenis asesmen tidak valid.', 400);
  }

  if (tpId !== null && (!Number.isSafeInteger(tpId) || tpId <= 0)) {
    return jsonError('ID tujuan pembelajaran tidak valid.', 400);
  }

  const isTP = type === 'ORAL' || type === 'WRITTEN';

  if (isTP && tpId === null) {
    return jsonError('Tujuan Pembelajaran wajib dipilih untuk nilai TP.', 400);
  }

  if (!isTP && tpId !== null) {
    return jsonError('STS dan SAS tidak menggunakan TP.', 400);
  }

  try {
    const [subject, student] = await Promise.all([
      prisma.subject.findUnique({
        where: { id: subjectId },
        select: { level: true },
      }),
      prisma.student.findUnique({
        where: { id: studentId },
        select: { class_name: true },
      }),
    ]);

    if (!subject) {
      return jsonError('Mata pelajaran tidak ditemukan.', 404);
    }

    if (!student) {
      return jsonError('Santri tidak ditemukan.', 404);
    }

    const classroom = await prisma.classRoom.findUnique({
      where: { name: student.class_name },
      select: { level: true, grade: true },
    });

    if (classroom && classroom.level.trim().toUpperCase() !== subject.level.trim().toUpperCase()) {
      return jsonError('Jenjang mata pelajaran tidak sesuai dengan kelas santri.', 400);
    }

    if (tpId !== null) {
      const tp = await prisma.tP.findUnique({
        where: { id: tpId },
        select: { cp: { select: { subjectId: true, grade: true } } },
      });

      if (!tp || tp.cp.subjectId !== subjectId) {
        return jsonError('Tujuan Pembelajaran tidak sesuai dengan mata pelajaran yang dipilih.', 400);
      }

      if (classroom && tp.cp.grade !== classroom.grade) {
        return jsonError('Tujuan Pembelajaran tidak sesuai dengan tingkat kelas santri.', 400);
      }
    }

    const where = isTP
      ? { studentId, tpId, type: { in: [type, `TP_${type}`] } }
      : { studentId, subjectId, tpId: null, type };

    for (let attempt = 0; ; attempt++) {
      try {
        const { assessment, updated } = await prisma.$transaction(async (tx) => {
          const existing = await tx.assessment.findFirst({
            where,
            select: { id: true },
            orderBy: { id: 'desc' },
          });

          // Catatan TP lama dapat memakai tipe TP_ORAL / TP_WRITTEN.
          const assessment = existing
            ? await tx.assessment.update({
                where: { id: existing.id },
                data: { subjectId, score },
                include: assessmentInclude,
              })
            : await tx.assessment.create({
                data: { studentId, subjectId, tpId, type, score },
                include: assessmentInclude,
              });

          return { assessment, updated: !!existing };
        }, { isolationLevel: 'Serializable' });

        return NextResponse.json(
          {
            success: true,
            message: updated
              ? 'Nilai asesmen berhasil diperbarui.'
              : 'Nilai asesmen berhasil disimpan.',
            assessment,
          },
          { status: updated ? 200 : 201 }
        );
      } catch (error) {
        if (
          attempt >= 2 ||
          (!isPrismaErrorCode(error, 'P2034') && !isPrismaErrorCode(error, 'P2002'))
        ) {
          throw error;
        }
      }
    }
  } catch (error) {
    console.error('POST /api/assessment:', error);

    if (isPrismaErrorCode(error, 'P2003')) {
      return jsonError('Santri, mata pelajaran, atau TP tidak ditemukan.', 400);
    }

    return jsonError('Gagal menyimpan nilai asesmen.', 500);
  }
}

/* =========================================================
   DELETE: HAPUS NILAI ASESMEN
========================================================= */
export async function DELETE(request: Request) {
  const auth = await requireAuth();
  if (!auth.authorized) return jsonError(auth.message, auth.status);

  let body: Record<string, unknown>;

  try {
    const parsed: unknown = await request.json();

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return jsonError('Format data tidak valid.', 400);
    }

    body = parsed as Record<string, unknown>;
  } catch {
    return jsonError('Format JSON tidak valid.', 400);
  }

  const id = Number(body.id);

  if (!Number.isSafeInteger(id) || id <= 0) {
    return jsonError('ID asesmen tidak valid.', 400);
  }

  try {
    await prisma.assessment.delete({ where: { id } });
    return NextResponse.json({
      success: true,
      message: 'Nilai asesmen berhasil dihapus.',
    });
  } catch (error) {
    console.error('DELETE /api/assessment:', error);

    if (isPrismaErrorCode(error, 'P2025')) {
      return jsonError('Data asesmen tidak ditemukan.', 404);
    }

    return jsonError('Gagal menghapus nilai asesmen.', 500);
  }
}
