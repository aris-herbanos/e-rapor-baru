import { Prisma } from '@/generated/prisma/client';

export function parseClassRecords(body: unknown) {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return null;

  const { className, records } = body as Record<string, unknown>;
  if (typeof className !== 'string' || !className.trim() || !Array.isArray(records)) return null;

  const parsed = new Map<number, Record<string, unknown>>();
  for (const item of records) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
    const fields = item as Record<string, unknown>;
    const value = fields.studentId;
    if (typeof value !== 'number' && typeof value !== 'string') return null;
    const id = Number(value);

    if (!Number.isInteger(id) || id < 1 || id > 2_147_483_647 || parsed.has(id)) return null;
    parsed.set(id, fields);
  }

  return { className: className.trim(), records: parsed };
}

export async function studentsStillInClass(
  tx: Prisma.TransactionClient,
  studentIds: number[],
  className: string,
) {
  if (studentIds.length === 0) return true;

  // Hold the student rows until the notes/traits have been saved.
  const students = await tx.$queryRaw<{ class_name: string }[]>`
    SELECT class_name
    FROM "Student"
    WHERE id IN (${Prisma.join(studentIds)})
    ORDER BY id
    FOR SHARE
  `;

  return students.length === studentIds.length &&
    students.every(student => student.class_name === className);
}

export function classRecordText(value: unknown, fallback: string) {
  return typeof value === 'string' && value !== '' ? value : fallback;
}
