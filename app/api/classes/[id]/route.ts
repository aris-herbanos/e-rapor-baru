import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAdmin, requireAuth } from '@/lib/auth';
import { classHasAcademicRecords, renameClassInAcademicRecords } from '@/lib/class-records';
import { Prisma } from '@/generated/prisma/client';

/* ============================================================
   TYPE PARAMS
============================================================ */

type RouteContext = {
  params: Promise<{
    id: string;
  }>;
};

/* ============================================================
   HELPER
============================================================ */

async function getClassId(context: RouteContext) {
  const { id } = await context.params;

  const classId = Number(id);

  if (!Number.isInteger(classId) || classId <= 0 || classId > 2_147_483_647) {
    return null;
  }

  return classId;
}

/* ============================================================
   GET /api/classes/[id]
   Ambil satu kelas
============================================================ */

export async function GET(
  request: Request,
  context: RouteContext
) {
  const auth = await requireAuth();
  if (!auth.authorized) {
    return NextResponse.json({ message: auth.message }, { status: auth.status });
  }

  try {
    const classId = await getClassId(context);

    if (!classId) {
      return NextResponse.json(
        {
          message: 'ID kelas tidak valid.',
        },
        {
          status: 400,
        }
      );
    }

    const classRoom = await prisma.classRoom.findUnique({
      where: {
        id: classId,
      },
    });

    if (!classRoom) {
      return NextResponse.json(
        {
          message: 'Kelas tidak ditemukan.',
        },
        {
          status: 404,
        }
      );
    }

    return NextResponse.json(classRoom, {
      status: 200,
    });
  } catch (error) {
    console.error('GET /api/classes/[id] ERROR:', error);

    return NextResponse.json(
      {
        message: 'Gagal memuat data kelas.',
      },
      {
        status: 500,
      }
    );
  }
}

/* ============================================================
   PUT /api/classes/[id]
   Edit kelas
============================================================ */

export async function PUT(
  request: Request,
  context: RouteContext
) {
  const auth = await requireAdmin();
  if (!auth.authorized) {
    return NextResponse.json({ message: auth.message }, { status: auth.status });
  }

  try {
    const classId = await getClassId(context);

    if (!classId) {
      return NextResponse.json(
        {
          message: 'ID kelas tidak valid.',
        },
        {
          status: 400,
        }
      );
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json({ message: 'Data kelas tidak valid.' }, { status: 400 });
    }

    const name = String(body.name ?? '')
      .trim()
      .toUpperCase();

    const level = String(body.level ?? '')
      .trim()
      .toUpperCase();

    const grade = Number(body.grade);
    const homeroomTeacherId: unknown = body.homeroomTeacherId;

    if (homeroomTeacherId != null && (
      typeof homeroomTeacherId !== 'number' ||
      !Number.isInteger(homeroomTeacherId) ||
      homeroomTeacherId < 1 ||
      homeroomTeacherId > 2_147_483_647
    )) {
      return NextResponse.json({ message: 'Pilihan wali kelas tidak valid.' }, { status: 400 });
    }

    /* --------------------------------------------------------
       VALIDASI
    -------------------------------------------------------- */

    if (!name) {
      return NextResponse.json(
        {
          message: 'Nama kelas wajib diisi.',
        },
        {
          status: 400,
        }
      );
    }

    if (!['SMP', 'SMA'].includes(level)) {
      return NextResponse.json(
        {
          message: 'Jenjang hanya boleh SMP atau SMA.',
        },
        {
          status: 400,
        }
      );
    }

    if (!Number.isInteger(grade)) {
      return NextResponse.json(
        {
          message: 'Tingkat kelas tidak valid.',
        },
        {
          status: 400,
        }
      );
    }

    /* --------------------------------------------------------
       VALIDASI JENJANG
       
       SMP = 7, 8, 9
       SMA = 10, 11, 12
    -------------------------------------------------------- */

    if (
      (level === 'SMP' && ![7, 8, 9].includes(grade)) ||
      (level === 'SMA' && ![10, 11, 12].includes(grade))
    ) {
      return NextResponse.json(
        {
          message:
            level === 'SMP'
              ? 'Jenjang SMP hanya dapat menggunakan tingkat 7, 8, atau 9.'
              : 'Jenjang SMA hanya dapat menggunakan tingkat 10, 11, atau 12.',
        },
        {
          status: 400,
        }
      );
    }

    return await prisma.$transaction(async (tx) => {
      const classroom = await tx.classRoom.findUnique({ where: { id: classId } });
      if (!classroom) {
        return NextResponse.json({ message: 'Kelas tidak ditemukan.' }, { status: 404 });
      }

      const renaming = classroom.name !== name;
      if (renaming && await classHasAcademicRecords(tx, [name])) {
        return NextResponse.json(
          { message: `Nama kelas ${name} sudah dipakai oleh data akademik.` },
          { status: 409 },
        );
      }

      const updatedClass = await tx.classRoom.update({
        where: { id: classId },
        data: {
          name,
          level,
          grade,
          ...(homeroomTeacherId !== undefined && { homeroomTeacherId }),
        },
      });

      if (renaming) await renameClassInAcademicRecords(tx, classroom.name, name);

      return NextResponse.json({ message: 'Kelas berhasil diperbarui.', data: updatedClass });
    }, { isolationLevel: 'Serializable' });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === 'P2002' || error.code === 'P2034') {
        return NextResponse.json(
          { message: 'Nama kelas sudah digunakan atau datanya baru berubah. Muat ulang daftar kelas.' },
          { status: 409 },
        );
      }
      if (error.code === 'P2025') {
        return NextResponse.json({ message: 'Kelas tidak ditemukan.' }, { status: 404 });
      }
      if (error.code === 'P2003') {
        return NextResponse.json({ message: 'Guru wali kelas tidak ditemukan.' }, { status: 404 });
      }
    }

    console.error('PUT /api/classes/[id] ERROR:', error);

    return NextResponse.json(
      {
        message: 'Gagal memperbarui kelas.',
      },
      {
        status: 500,
      }
    );
  }
}

/* ============================================================
   DELETE /api/classes/[id]
   Hapus satu kelas
============================================================ */

export async function DELETE(
  request: Request,
  context: RouteContext,
) {
  const auth = await requireAdmin();
  if (!auth.authorized) {
    return NextResponse.json({ message: auth.message }, { status: auth.status });
  }

  const classId = await getClassId(context);
  if (!classId) {
    return NextResponse.json({ message: 'ID kelas tidak valid.' }, { status: 400 });
  }

  try {
    return await prisma.$transaction(async (tx) => {
      const classroom = await tx.classRoom.findUnique({ where: { id: classId } });
      if (!classroom) {
        return NextResponse.json({ message: 'Kelas tidak ditemukan.' }, { status: 404 });
      }

      if (await classHasAcademicRecords(tx, [classroom.name])) {
        return NextResponse.json(
          { message: `Kelas ${classroom.name} masih digunakan oleh data akademik.` },
          { status: 409 },
        );
      }

      const deleted = await tx.classRoom.delete({ where: { id: classId } });
      return NextResponse.json({ message: `Kelas ${deleted.name} berhasil dihapus.`, deleted });
    }, { isolationLevel: 'Serializable' });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === 'P2025') {
        return NextResponse.json({ message: 'Kelas tidak ditemukan.' }, { status: 404 });
      }
      if (error.code === 'P2034' || error.code === 'P2003') {
        return NextResponse.json({ message: 'Kelas masih dipakai atau datanya baru berubah.' }, { status: 409 });
      }
    }

    console.error('DELETE /api/classes/[id] ERROR:', error);
    return NextResponse.json({ message: 'Gagal menghapus kelas.' }, { status: 500 });
  }
}
