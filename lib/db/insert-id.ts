import { randomUUID } from 'node:crypto';

/** RDS tables keep UUID primary keys without a database default. Prisma fills them; raw inserts must too. */
export function withGeneratedInsertId<T extends Record<string, unknown>>(
  row: T,
): T & { id: unknown } {
  if (row.id == null || row.id === '') {
    return { ...row, id: randomUUID() };
  }
  return row as T & { id: unknown };
}
