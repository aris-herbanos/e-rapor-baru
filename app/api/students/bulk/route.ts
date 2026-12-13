import { NextResponse } from 'next/server';
import { Prisma } from '@/generated/prisma/client';
import prisma from '@/lib/prisma';

function importValue(value: unknown) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed && trimmed !== '-' ? trimmed : null;
}

// POST: Impor massal santri
export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const students: unknown[] = body?.students;
  if (!Array.isArray(students) || students.length === 0) {
    return NextResponse.json({ message: 'Data santri kosong atau tidak valid.' }, { status: 400 });
  }

  const nisns = new Set<string>();
  const rows: {
    nisn: string;
    fullname: string;
    gender: string | null;
    class_name: string | null;
    birth_info: string | null;
    address: string | null;
  }[] = [];
  for (const [index, item] of students.entries()) {
    const fields = (item ?? {}) as Record<string, unknown>;
    const nisn = importValue(typeof fields.nisn === 'number' ? String(fields.nisn) : fields.nisn);
    const fullname = importValue(fields.fullname);
    const gender = importValue(fields.gender)?.toUpperCase() ?? null;
    if (!nisn || !fullname || nisns.has(nisn) || (gender && !['L', 'P'].includes(gender))) {
      return NextResponse.json({
        message: `Periksa NISN, nama, dan jenis kelamin pada data santri ke-${index + 1}. NISN harus unik dalam satu impor.`,
      }, { status: 400 });
    }

    nisns.add(nisn);
    rows.push({
      nisn,
      fullname,
      gender,
      class_name: importValue(fields.class_name),
      birth_info: importValue(fields.birth_info),
      address: importValue(fields.address),
    });
  }

  try {
    return await prisma.$transaction(async (tx) => {
      const classNames = [...new Set(rows.flatMap(row => row.class_name ? [row.class_name] : []))];
      const classrooms = classNames.length ? await tx.$queryRaw<{ name: string }[]>`
        SELECT name FROM "ClassRoom"
        WHERE name IN (${Prisma.join(classNames)})
        ORDER BY id
        FOR SHARE
      ` : [];
      const knownClasses = new Set(classrooms.map(row => row.name));
      const unknownClassIndex = rows.findIndex(row => row.class_name && !knownClasses.has(row.class_name));
      if (unknownClassIndex !== -1) {
        return NextResponse.json({
          message: `Kelas pada data santri ke-${unknownClassIndex + 1} belum terdaftar di Data Kelas.`,
        }, { status: 400 });
      }

      const existing = await tx.$queryRaw<{ nisn: string }[]>`
        SELECT nisn FROM "Student"
        WHERE nisn IN (${Prisma.join([...nisns])})
        ORDER BY id
        FOR UPDATE
      `;
      const existingNisns = new Set(existing.map(row => row.nisn));
      const incompleteIndex = rows.findIndex(row => !existingNisns.has(row.nisn) &&
        (!row.class_name || !row.gender));
      if (incompleteIndex !== -1) {
        return NextResponse.json({
          message: `Kelas dan jenis kelamin wajib diisi untuk santri baru pada data ke-${incompleteIndex + 1}.`,
        }, { status: 400 });
      }

      const count = await tx.$executeRaw`
        INSERT INTO "Student" (nisn, fullname, class_name, gender, birth_info, address)
        SELECT nisn, fullname, COALESCE(class_name, ''), COALESCE(gender, ''), birth_info, address
        FROM jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) AS incoming(
          nisn text, fullname text, class_name text, gender text, birth_info text, address text
        )
        ORDER BY nisn
        ON CONFLICT (nisn) DO UPDATE SET
          fullname = EXCLUDED.fullname,
          class_name = COALESCE(NULLIF(EXCLUDED.class_name, ''), "Student".class_name),
          gender = COALESCE(NULLIF(EXCLUDED.gender, ''), "Student".gender),
          birth_info = COALESCE(EXCLUDED.birth_info, "Student".birth_info),
          address = COALESCE(EXCLUDED.address, "Student".address)
      `;

      return NextResponse.json({ message: `Sukses! Berhasil mengimpor ${count} data santri.` });
    });
  } catch (error) {
    console.error('Error importing students:', error);
    return NextResponse.json({ message: 'Gagal memproses impor data santri.' }, { status: 500 });
  }
}

// DELETE: Hapus massal santri
export async function DELETE(request: Request) {
  try {
    const { ids } = await request.json();

    if (!Array.isArray(ids) || ids.length === 0) {
      return NextResponse.json({ message: 'Tidak ada santri yang dipilih.' }, { status: 400 });
    }

    await prisma.student.deleteMany({
      where: {
        id: { in: ids },
      },
    });

    return NextResponse.json({ message: `Berhasil menghapus ${ids.length} data santri.` }, { status: 200 });
  } catch (error) {
    console.error('Error bulk deleting students:', error);
    return NextResponse.json({ message: 'Gagal melakukan hapus massal santri.' }, { status: 500 });
  }
}