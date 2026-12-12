import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAuth } from '@/lib/auth';
import { buildReportScores } from '@/lib/report-scores';
import { getAssessmentSubject } from '@/lib/assessment-subject';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

/* =========================================================
   DEFAULT SETTINGS
========================================================= */

const DEFAULT_SETTINGS = {
  schoolName: 'Pondok Pesantren Terpadu Ulul Albab',
  academicYear: '2026/2027',
  semester: 'Ganjil',
  principalName: 'Pimpinan Pesantren',
};

/* =========================================================
   GET REPORT
========================================================= */

export async function GET(
  request: Request
) {
  const auth = await requireAuth();
  if (!auth.authorized) {
    return NextResponse.json({ message: auth.message }, { status: auth.status });
  }

  try {
    /* =====================================================
       AMBIL PARAMETER STUDENT ID
    ===================================================== */

    const { searchParams } =
      new URL(request.url);

    const studentIdParam =
      searchParams.get('studentId');

    if (!studentIdParam) {
      return NextResponse.json(
        {
          success: false,
          message:
            'ID Santri wajib disertakan.',
        },
        {
          status: 400,
        }
      );
    }

    const studentId =
      Number(studentIdParam);

    if (
      !Number.isInteger(studentId) ||
      studentId <= 0
    ) {
      return NextResponse.json(
        {
          success: false,
          message:
            'ID Santri tidak valid.',
        },
        {
          status: 400,
        }
      );
    }

    /* =====================================================
       AMBIL DATA SANTRI + PENGATURAN SISTEM
    ===================================================== */

    const [student, systemSetting] =
      await Promise.all([
        prisma.student.findUnique({
          where: {
            id: studentId,
          },

          include: {
            assessments: {
              include: {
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
              },
            },

            personality: true,

            homeroomNote: true,

            attendances: true,
          },
        }),

        prisma.systemSetting.findFirst({
          orderBy: {
            id: 'asc',
          },
        }),
      ]);

    if (!student) {
      return NextResponse.json(
        {
          success: false,
          message:
            'Santri tidak ditemukan.',
        },
        {
          status: 404,
        }
      );
    }

    /* =====================================================
       SETTINGS AKTIF
    ===================================================== */

    const settings = {
      schoolName:
        systemSetting?.schoolName ||
        DEFAULT_SETTINGS.schoolName,

      academicYear:
        systemSetting?.academicYear ||
        DEFAULT_SETTINGS.academicYear,

      semester:
        systemSetting?.semester ||
        DEFAULT_SETTINGS.semester,

      principalName:
        systemSetting?.principalName ||
        DEFAULT_SETTINGS.principalName,
    };

    /* =====================================================
1. REKAP KEHADIRAN
    ===================================================== */

    let sakit = 0;
    let izin = 0;
    let alpa = 0;

    if (
      Array.isArray(student.attendances)
    ) {
      student.attendances.forEach(
        (attendance) => {
          const status = String(
            attendance.status || ''
          )
            .trim()
            .toUpperCase();

          switch (status) {
            case 'SAKIT':
              sakit++;
              break;

            case 'IZIN':
              izin++;
              break;

            case 'ALPA':
              alpa++;
              break;

            default:
              break;
          }
        }
      );
    }

    const [classroom, totalStudents] = await Promise.all([
      prisma.classRoom.findUnique({
        where: { name: student.class_name },
        select: { level: true, homeroomTeacher: { select: { fullname: true } } },
      }),
      prisma.student.count({ where: { class_name: student.class_name } }).catch((error) => {
        console.warn('[REPORT_TOTAL_STUDENTS]', error);
        return 1;
      }),
    ]);

    const scoreRecords = buildReportScores(student.assessments);

    /* =====================================================
4. RATA-RATA KESELURUHAN
    ===================================================== */

    const totalScore =
      scoreRecords.reduce(
        (total, record) =>
          total + record.score,
        0
      );

    const averageScore =
      scoreRecords.length > 0
        ? Number(
            (
              totalScore /
              scoreRecords.length
            ).toFixed(1)
          )
        : 0;

    /* =====================================================
6. KEPRIBADIAN
    ===================================================== */

    const personality =
      student.personality
        ? [
            {
              arabic: 'السلوك',
              name:
                'Kelakuan / Perilaku',
              value:
                student.personality?.suluk ?? '-',
            },
            {
              arabic: 'المواظبة',
              name:
                'Kerajinan / Kehadiran',
              value:
                student.personality?.muwadhotah ?? '-',
            },
            {
              arabic: 'النظافة',
              name: 'Kebersihan',
              value:
                student.personality?.nadzofah ?? '-',
            },
            {
              arabic: 'الانضباط',
              name: 'Disiplin',
              value:
                student.personality?.indhiplat ?? '-',
            },
          ]
        : [];

    /* =====================================================
7. DATA RAPOR FINAL
    ===================================================== */

    const reportData = {
      ...student,

      classLevel: classroom?.level ?? null,
      homeroomTeacherName: classroom?.homeroomTeacher?.fullname ?? null,

      schoolName:
        settings.schoolName,

      academicYear:
        settings.academicYear,

      semester:
        settings.semester,

      principalName:
        settings.principalName,

      settings,

      scoreRecords,

      unlinkedAssessmentCount: student.assessments.filter(
        (assessment) => !getAssessmentSubject(assessment)
      ).length,

      personality,

      homeroomNote:
        student.homeroomNote?.note || '',

      attendance: {
        sakit,
        izin,
        alpa,
      },

      averageScore,

      totalStudents,

      rank: null,
    };

    /* =====================================================
       RESPONSE
    ===================================================== */

    return NextResponse.json(
      {
        success: true,
        report: reportData,
      },
      {
        status: 200,

        headers: {
          'Cache-Control':
            'no-store, no-cache, must-revalidate, proxy-revalidate',

          Pragma: 'no-cache',

          Expires: '0',
        },
      }
    );
  } catch (error) {
    console.error(
      '🔥 Error fetching report:',
      error
    );

    return NextResponse.json(
      {
        success: false,
        message:
          'Gagal memuat data rapor dari server.',
      },
      {
        status: 500,
      }
    );
  }
}