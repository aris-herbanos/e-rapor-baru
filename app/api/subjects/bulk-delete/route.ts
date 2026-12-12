import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAdmin } from '@/lib/auth';
import { Prisma } from '@/generated/prisma/client';

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if (!auth.authorized) {
    return NextResponse.json({ message: auth.message }, { status: auth.status });
  }

  try {
    const { ids } = await request.json();

    if (!Array.isArray(ids) || ids.length === 0) {
      return NextResponse.json({ message: 'Tidak ada mata pelajaran yang dipilih.' }, { status: 400 });
    }

    // Hapus data berdasarkan array ID
    const deleted = await prisma.subject.deleteMany({
      where: {
        id: {
          in: ids,
        },
      },
    });

    return NextResponse.json({ message: `Berhasil menghapus ${deleted.count} mata pelajaran.` }, { status: 200 });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') {
      return NextResponse.json({ message: 'Mapel yang masih dipakai oleh asesmen tidak dapat dihapus.' }, { status: 409 });
    }

    console.error('Error bulk deleting subjects:', error);
    return NextResponse.json({ message: 'Gagal melakukan hapus massal mata pelajaran.' }, { status: 500 });
  }
}