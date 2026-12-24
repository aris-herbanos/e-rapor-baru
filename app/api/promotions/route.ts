import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { Prisma } from '@/generated/prisma/client';
import jwt from 'jsonwebtoken';

/* ============================================================
   KONFIGURASI JWT
============================================================ */

const JWT_SECRET = process.env.JWT_SECRET;

/* ============================================================
   TYPE JWT PAYLOAD
============================================================ */

type JwtPayload = {
  id: number;
  identity_number: string;
  fullname: string;
  role: string;
};

/* ============================================================
   HELPER: VERIFIKASI ADMIN
============================================================ */

function verifyAdmin(request: Request) {
  if (!JWT_SECRET) {
    console.error(
      'JWT_SECRET belum tersedia di environment.'
    );

    return {
      success: false as const,
      response: NextResponse.json(
        {
          success: false,
          message:
            'Konfigurasi server belum lengkap.',
        },
        {
          status: 500,
        }
      ),
    };
  }

  const cookieHeader =
    request.headers.get('cookie') || '';

  const tokenMatch = cookieHeader.match(
    /(?:^|;\s*)token=([^;]+)/
  );

  const token = tokenMatch
    ? decodeURIComponent(tokenMatch[1])
    : null;

  if (!token) {
    return {
      success: false as const,
      response: NextResponse.json(
        {
          success: false,
          message:
            'Anda belum login. Silakan login terlebih dahulu.',
        },
        {
          status: 401,
        }
      ),
    };
  }

  try {
    const decoded =
      jwt.verify(
        token,
        JWT_SECRET
      ) as JwtPayload;

    if (
      !decoded ||
      String(decoded.role).toUpperCase() !==
        'ADMIN'
    ) {
      return {
        success: false as const,
        response: NextResponse.json(
          {
            success: false,
            message:
              'Akses ditolak. Fitur kenaikan kelas hanya dapat digunakan oleh Administrator.',
          },
          {
            status: 403,
          }
        ),
      };
    }

    return {
      success: true as const,
      user: decoded,
    };
  } catch (error) {
    console.error(
      'JWT verification error:',
      error
    );

    return {
      success: false as const,
      response: NextResponse.json(
        {
          success: false,
          message:
            'Sesi login tidak valid atau sudah kedaluwarsa. Silakan login kembali.',
        },
        {
          status: 401,
        }
      ),
    };
  }
}

/* ============================================================
   GET /api/promotions
   Menampilkan daftar siswa berdasarkan kelas.
============================================================ */

export async function GET(
  request: Request
) {
  const auth = verifyAdmin(request);

  if (!auth.success) {
    return auth.response;
  }

  try {
    const { searchParams } =
      new URL(request.url);

    const className =
      searchParams
        .get('className')
        ?.trim() || '';

    if (!className) {
      return NextResponse.json(
        {
          success: false,
          message:
            'Parameter className wajib diisi.',
        },
        {
          status: 400,
        }
      );
    }

    const students =
      await prisma.student.findMany({
        where: {
          class_name: className,
        },

        orderBy: {
          fullname: 'asc',
        },

        select: {
          id: true,
          nisn: true,
          fullname: true,
          gender: true,
          class_name: true,
        },
      });

    return NextResponse.json(
      {
        success: true,
        data: students,
      },
      {
        status: 200,
      }
    );
  } catch (error) {
    console.error(
      'GET /api/promotions ERROR:',
      error
    );

    return NextResponse.json(
      {
        success: false,
        message:
          'Gagal mengambil data siswa.',
      },
      {
        status: 500,
      }
    );
  }
}

/* ============================================================
   POST /api/promotions
   Memproses kenaikan, tinggal kelas, atau kelulusan secara massal.
============================================================ */

export async function POST(
  request: Request
) {
  const auth = verifyAdmin(request);

  if (!auth.success) {
    return auth.response;
  }

  try {
    const body = await request.json();

    const studentIds =
      Array.isArray(body.studentIds)
        ? body.studentIds
            .map((id: unknown) =>
              Number(id)
            )
            .filter((id: number) =>
              Number.isInteger(id) &&
              id > 0
            )
        : [];

    const toClass =
      typeof body.toClass === 'string'
        ? body.toClass
            .trim()
            .toUpperCase()
        : '';

    const expectedFromClass = typeof body.fromClass === 'string' ? body.fromClass.trim() : '';

    const status =
      typeof body.status === 'string'
        ? body.status
            .trim()
            .toUpperCase()
        : 'NAIK';

    const academicYear =
      typeof body.academicYear === 'string'
        ? body.academicYear.trim()
        : '2026/2027';

    const note =
      typeof body.note === 'string'
        ? body.note.trim()
        : '';

    if (studentIds.length === 0) {
      return NextResponse.json(
        {
          success: false,
          message:
            'Pilih minimal satu siswa.',
        },
        {
          status: 400,
        }
      );
    }

    if (status === 'NAIK' && !toClass) {
      return NextResponse.json(
        {
          success: false,
          message:
            'Kelas tujuan wajib dipilih.',
        },
        {
          status: 400,
        }
      );
    }

    if (
      !['NAIK', 'TINGGAL', 'LULUS'].includes(
        status
      )
    ) {
      return NextResponse.json(
        {
          success: false,
          message:
            'Status keputusan tidak valid.',
        },
        {
          status: 400,
        }
      );
    }

    if (!academicYear) {
      return NextResponse.json(
        {
          success: false,
          message:
            'Tahun ajaran wajib diisi.',
        },
        {
          status: 400,
        }
      );
    }

    const movesClass = status === 'NAIK' || (status === 'LULUS' && Boolean(toClass));

    return await prisma.$transaction(async (tx) => {
      if (movesClass) {
        const target = await tx.$queryRaw<{ id: number }[]>`
          SELECT id FROM "ClassRoom" WHERE name = ${toClass} FOR SHARE
        `;
        if (!target.length) {
          return NextResponse.json({
            success: false,
            message: `Kelas tujuan ${toClass} tidak ditemukan dalam data kelas.`,
          }, { status: 404 });
        }
      }

      const students = await tx.$queryRaw<{ id: number; class_name: string }[]>`
        SELECT id, class_name FROM "Student"
        WHERE id IN (${Prisma.join(studentIds)})
        ORDER BY id
        FOR UPDATE
      `;
      if (students.length !== studentIds.length) {
        return NextResponse.json({
          success: false,
          message: 'Sebagian data siswa tidak ditemukan. Silakan muat ulang halaman dan coba lagi.',
        }, { status: 404 });
      }
      if (expectedFromClass && students.some(student => student.class_name !== expectedFromClass)) {
        return NextResponse.json({
          success: false,
          message: 'Kelas siswa sudah berubah. Muat ulang daftar sebelum memproses keputusan.',
        }, { status: 409 });
      }
      if (movesClass && students.some(student => student.class_name === toClass)) {
        return NextResponse.json({
          success: false,
          message: 'Kelas tujuan tidak boleh sama dengan kelas asal.',
        }, { status: 400 });
      }

      if (movesClass) {
        await tx.student.updateMany({
          where: { id: { in: studentIds } },
          data: { class_name: toClass },
        });
      }

      const result = [];
      for (const student of students) {
        const fromClass = student.class_name;
        const decision = {
          fromClass,
          toClass: movesClass ? toClass : status === 'LULUS' ? 'LULUS' : fromClass,
          status,
          note: note || null,
        };
        result.push(await tx.studentPromotion.upsert({
          where: {
            studentId_academicYear: { studentId: student.id, academicYear },
          },
          update: { ...decision, promotedAt: new Date() },
          create: { ...decision, studentId: student.id, academicYear },
        }));
      }

      const message = status === 'NAIK'
        ? `${result.length} siswa berhasil dinaikkan ke kelas ${toClass}.`
        : status === 'LULUS'
          ? `${result.length} siswa berhasil diluluskan${toClass ? ` dan dipindahkan ke kelas ${toClass}` : ''}.`
          : `${result.length} siswa ditetapkan tetap di kelas masing-masing.`;

      return NextResponse.json({ success: true, message, data: result });
    });
  } catch (error) {
    console.error(
      'POST /api/promotions ERROR:',
      error
    );

    if (
      error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025'
    ) {
      return NextResponse.json(
        {
          success: false,
          message:
            'Data siswa atau data kelulusan tidak ditemukan.',
        },
        {
          status: 404,
        }
      );
    }

    return NextResponse.json(
      {
        success: false,
        message:
          'Gagal memproses data.',
      },
      {
        status: 500,
      }
    );
  }
}
export async function PATCH(request: Request) {
  const auth = verifyAdmin(request);
  if (!auth.success) return auth.response;
  const body = await request.json().catch(() => null);
  if (!Number.isSafeInteger(body?.id) || typeof body.promotedAt !== 'string') {
    return NextResponse.json({ message: 'Riwayat tidak valid.' }, { status: 400 });
  }
  const conflict = () => NextResponse.json({
    message: 'Riwayat atau kelas sudah berubah. Muat ulang dan periksa kelas asal serta keputusan terakhir.',
  }, { status: 409 });

  try {
    return await prisma.$transaction(async tx => {
      const entry = await tx.studentPromotion.findUnique({ where: { id: body.id } });
      if (!entry) return conflict();
      // Lock in the same order as the bulk promotion handler.
      const [student] = await tx.$queryRaw<{ class_name: string }[]>`
        SELECT class_name FROM "Student" WHERE id = ${entry.studentId} FOR UPDATE
      `;
      const latest = await tx.studentPromotion.findFirst({
        where: { studentId: entry.studentId, status: { not: 'DIBATALKAN' } },
        orderBy: [{ promotedAt: 'desc' }, { id: 'desc' }],
      });
      if (!latest || latest.id !== entry.id || latest.status !== 'NAIK' ||
          latest.promotedAt.toISOString() !== body.promotedAt ||
          student?.class_name !== latest.toClass || latest.fromClass === latest.toClass) return conflict();
      const origin = await tx.classRoom.findUnique({ where: { name: latest.fromClass } });
      if (!origin) return conflict();
      await tx.student.update({ where: { id: latest.studentId }, data: { class_name: latest.fromClass } });
      await tx.studentPromotion.update({ where: { id: latest.id }, data: { status: 'DIBATALKAN' } });
      return NextResponse.json({ success: true });
    });
  } catch (error) {
    console.error('[UNDO_PROMOTION]', error);
    return NextResponse.json({ message: 'Pembatalan gagal.' }, { status: 500 });
  }
}
