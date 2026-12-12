import type { Prisma } from '@/generated/prisma/client';

export async function classHasAcademicRecords(
  tx: Prisma.TransactionClient,
  names: string[],
): Promise<boolean> {
  const byClass = { in: names };
  const records = await Promise.all([
    tx.student.findFirst({ where: { class_name: byClass }, select: { id: true } }),
    tx.assignment.findFirst({ where: { className: byClass }, select: { id: true } }),
    tx.attendance.findFirst({ where: { className: byClass }, select: { id: true } }),
    tx.personality.findFirst({ where: { className: byClass }, select: { id: true } }),
    tx.homeroomNote.findFirst({ where: { className: byClass }, select: { id: true } }),
  ]);

  return records.some(record => record !== null);
}

export async function renameClassInAcademicRecords(
  tx: Prisma.TransactionClient,
  from: string,
  to: string,
): Promise<void> {
  const where = { className: from };
  const data = { className: to };

  await tx.student.updateMany({ where: { class_name: from }, data: { class_name: to } });
  await tx.assignment.updateMany({ where, data });
  await tx.attendance.updateMany({ where, data });
  await tx.personality.updateMany({ where, data });
  await tx.homeroomNote.updateMany({ where, data });
}
