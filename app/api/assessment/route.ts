import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAdmin, requireAuth } from '@/lib/auth';
import { normalizeAssessmentType } from '@/lib/assessment-subject';
import { studentsStillInClass } from '@/lib/student-class-records';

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
      // Rekap and input only need the student label and the authoritative subject.
      include: {
        student: { select: { fullname: true, class_name: true } },
        subject: true,
        tp: { select: { cp: { select: { subject: true, grade: true, semester: true } } } },
      },
      orderBy: { id: 'desc' },
    });

    return NextResponse.json(assessments, {
      status: 200,
      headers: {
        'Cache-Control': 'no-store, max-age=0',
        'X-Can-Link-Assessment': String(auth.user.role === 'ADMIN'),
      },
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
  const rawScore = body.score;
  const score = typeof rawScore === 'number' || (typeof rawScore === 'string' && rawScore.trim())
    ? Number(rawScore) : NaN;
  const className = typeof body.className === 'string' ? body.className.trim() : '';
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
        const saved = await prisma.$transaction(async (tx) => {
          if (className && !await studentsStillInClass(tx, [studentId], className)) return null;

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

        if (!saved) return jsonError('Kelas santri sudah berubah. Muat ulang sebelum menyimpan nilai.', 409);

        const { assessment, updated } = saved;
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

export async function PATCH(request: Request) {
  const auth = await requireAdmin();
  if (!auth.authorized) return jsonError(auth.message, auth.status);

  const body = await request.json().catch(() => null);
  const id: unknown = body?.id;
  const subjectId: unknown = body?.subjectId;

  if (
    typeof id !== 'number' || !Number.isInteger(id) || id < 1 || id > 2_147_483_647 ||
    typeof subjectId !== 'number' || !Number.isInteger(subjectId) ||
    subjectId < 1 || subjectId > 2_147_483_647
  ) {
    return jsonError('ID asesmen atau mata pelajaran tidak valid.', 400);
  }

  try {
    return await prisma.$transaction(async (tx) => {
      const assessment = await tx.assessment.findUnique({
        where: { id },
        include: { student: { select: { class_name: true } } },
      });

      if (!assessment) return jsonError('Data asesmen tidak ditemukan.', 404);
      if (assessment.subjectId !== null || assessment.tpId !== null) {
        return jsonError('Asesmen ini sudah memiliki tautan mapel atau TP.', 409);
      }

      const type = normalizeAssessmentType(assessment.type);
      if (!/^(STS|SAS)(_(ORAL|WRITTEN))?$/.test(type)) {
        return jsonError('Hanya nilai STS dan SAS tanpa TP yang bisa ditautkan lewat rekap.', 400);
      }

      const [subject, classroom] = await Promise.all([
        tx.subject.findUnique({ where: { id: subjectId } }),
        tx.classRoom.findUnique({ where: { name: assessment.student.class_name } }),
      ]);

      if (!subject) return jsonError('Mata pelajaran tidak ditemukan.', 404);
      if (!classroom || classroom.level.trim().toUpperCase() !== subject.level.trim().toUpperCase()) {
        return jsonError('Jenjang mata pelajaran harus sesuai dengan kelas santri.', 400);
      }

      const exam = type.split('_')[0];
      const existing = await tx.assessment.findMany({
        where: { studentId: assessment.studentId, subjectId },
        select: { type: true },
      });
      const hasConflict = existing.some((record) => {
        const existingType = normalizeAssessmentType(record.type);
        return existingType === type ||
          existingType === exam ||
          (type === exam && (existingType === `${exam}_ORAL` || existingType === `${exam}_WRITTEN`));
      });

      if (hasConflict) {
        return jsonError('Mapel ini sudah memiliki nilai STS atau SAS untuk komponen yang sama.', 409);
      }

      const linked = await tx.assessment.update({
        where: { id, subjectId: null, tpId: null },
        data: { subjectId },
        include: assessmentInclude,
      });

      return NextResponse.json({ success: true, assessment: linked });
    }, { isolationLevel: 'Serializable' });
  } catch (error) {
    if (isPrismaErrorCode(error, 'P2034') || isPrismaErrorCode(error, 'P2025') || isPrismaErrorCode(error, 'P2002')) {
      return jsonError('Data asesmen berubah. Perbarui rekap sebelum mencoba lagi.', 409);
    }
    if (isPrismaErrorCode(error, 'P2003')) {
      return jsonError('Mata pelajaran tidak ditemukan.', 404);
    }

    console.error('PATCH /api/assessment:', error);
    return jsonError('Gagal menautkan mata pelajaran.', 500);
  }
}
