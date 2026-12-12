import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAdmin } from '@/lib/auth';
import { Prisma } from '@/generated/prisma/client';

// PUT: Update Mata Pelajaran
export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdmin();
  if (!auth.authorized) {
    return NextResponse.json({ message: auth.message }, { status: auth.status });
  }

  try {
    const resolvedParams = await params;
    const id = parseInt(resolvedParams.id);
    const body = await request.json();
    const name = String(body?.name || '').trim();

    if (!name) {
      return NextResponse.json({ message: 'Nama mata pelajaran wajib diisi!' }, { status: 400 });
    }

    const updatedSubject = await prisma.subject.update({
      where: { id },
      data: {
        name,
      },
    });

    return NextResponse.json({ message: 'Mata pelajaran berhasil diperbarui', data: updatedSubject }, { status: 200 });
  } catch (error) {
    console.error('Error updating subject:', error);
    return NextResponse.json({ message: 'Gagal memperbarui mata pelajaran' }, { status: 500 });
  }
}

// DELETE: Hapus Mata Pelajaran
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdmin();
  if (!auth.authorized) {
    return NextResponse.json({ message: auth.message }, { status: auth.status });
  }

  try {
    const resolvedParams = await params;
    const id = parseInt(resolvedParams.id);

    await prisma.subject.delete({
      where: { id },
    });

    return NextResponse.json({ message: 'Mata pelajaran berhasil dihapus' }, { status: 200 });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') {
      return NextResponse.json({ message: 'Mapel yang masih dipakai oleh asesmen tidak dapat dihapus.' }, { status: 409 });
    }

    console.error('Error deleting subject:', error);
    return NextResponse.json({ message: 'Gagal menghapus mata pelajaran' }, { status: 500 });
  }
}