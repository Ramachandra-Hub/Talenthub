import { describe, expect, it } from 'vitest';
import { safeStudentError } from '@/lib/safe-student-error';

describe('safeStudentError', () => {
  it('hides Prisma, SQL, and table details from students', () => {
    const raw =
      'Invalid `prisma.$queryRaw()` invocation: Raw query failed. Code: `42501`. Message: `ERROR: permission denied for table dsa_roster`';
    expect(safeStudentError('Could not load student hub', raw)).toBe('Could not load student hub');
    expect(safeStudentError('Could not load examinations', new Error(raw))).toBe(
      'Could not load examinations',
    );
  });

  it('keeps a short application message that has no database internals', () => {
    expect(safeStudentError('Could not load DSA portal', 'DSA Arena is available to IV Year students.')).toBe(
      'DSA Arena is available to IV Year students.',
    );
  });
});
