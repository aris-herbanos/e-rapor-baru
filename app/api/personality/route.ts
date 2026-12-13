import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAuth } from '@/lib/auth';
import { classRecordText, parseClassRecords, studentsStillInClass } from '@/lib/student-class-records';

export async function GET(request: Request) {
  const auth = await requireAuth();
  if (!auth.authorized) return NextResponse.json({ message: auth.message }, { status: auth.status });

  const className = new URL(request.url).searchParams.get('className')?.trim();
  if (!className) return NextResponse.json({ message: 'Kelas wajib diisi' }, { status: 400 });

  try {
    const personalities = await prisma.personality.findMany({
      where: { student: { class_name: className } },
    });
    return NextResponse.json(personalities, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('Error fetching personalities:', error);
    return NextResponse.json({ message: 'Gagal memuat data kepribadian' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const auth = await requireAuth();
  if (!auth.authorized) return NextResponse.json({ message: auth.message }, { status: auth.status });

  const payload = parseClassRecords(await request.json().catch(() => null));
  if (!payload) {
    return NextResponse.json({ message: 'Kelas atau daftar santri tidak valid.' }, { status: 400 });
  }

  const { className, records } = payload;
  try {
    return await prisma.$transaction(async (tx) => {
      if (!await studentsStillInClass(tx, [...records.keys()], className)) {
        return NextResponse.json(
          { message: 'Daftar santri di kelas sudah berubah. Muat ulang halaman sebelum menyimpan.' },
          { status: 409 },
        );
      }

      for (const [studentId, fields] of records) {
        const keys = ['suluk', 'muwadhotah', 'nadzofah', 'indhiplat'] as const;
        const data = Object.fromEntries(keys.flatMap(key =>
          Object.prototype.hasOwnProperty.call(fields, key) ? [[key, classRecordText(fields[key], '-')]] : [],
        ));
        if (!Object.keys(data).length) continue;

        await tx.personality.upsert({
          where: { studentId },
          update: { className, ...data },
          create: { studentId, className, ...data },
        });
      }

      return NextResponse.json({ message: 'Kepribadian santri berhasil disimpan!' });
    });
  } catch (error) {
    console.error('Error saving personality:', error);
    return NextResponse.json({ message: 'Gagal menyimpan kepribadian' }, { status: 500 });
  }
}
