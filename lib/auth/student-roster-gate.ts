import { prisma } from '@/lib/prisma';
import { normalizeRoll } from '@/lib/exam-schedule-slots';
import { studentAuthEmail, validatePassword } from '@/lib/college-auth';
import { hashPassword, verifyPassword } from '@/lib/password';
import { COLLEGE } from '@/lib/college-brand';
import { isPasswordHash, isRejectedSharedPassword } from '@/lib/roster-credentials';
import { academicYearsMatch } from '@/lib/academic-year-match';
import { departmentsMatch } from '@/lib/department-match';

function rollVariants(roll: string): string[] {
  const n = normalizeRoll(roll);
  return Array.from(new Set([n, roll.trim(), roll.trim().toUpperCase()].filter(Boolean)));
}

export type RosterHit = {
  rollNumber: string;
  studentName: string | null;
  department: string | null;
  year: string | null;
  passwordHash: string;
  scheduleId: string | null;
};

function scheduleStillValid(schedule: {
  status: string;
  endsAt: Date | null;
} | null): boolean {
  if (!schedule) return true;
  const status = schedule.status.trim().toLowerCase();
  if (status === 'ended' || status === 'cancelled' || status === 'canceled' || status === 'closed') {
    return false;
  }
  if (schedule.endsAt && schedule.endsAt.getTime() <= Date.now()) return false;
  return true;
}

/** Current roster credential for this roll, or null when missing, revoked, or expired. */
export async function findExamRosterHit(rollNumber: string): Promise<RosterHit | null> {
  const variants = rollVariants(rollNumber);
  if (!variants.length) return null;

  const entries = await prisma.examSlotRosterEntry.findMany({
    where: { rollNumber: { in: variants } },
    orderBy: { createdAt: 'desc' },
    select: {
      rollNumber: true,
      studentName: true,
      department: true,
      year: true,
      password: true,
      scheduleId: true,
    },
  });

  for (const entry of entries) {
    const passwordHash = entry.password?.trim() ?? '';
    if (!isPasswordHash(passwordHash)) continue;

    if (entry.scheduleId) {
      const schedule = await prisma.examSchedule.findUnique({
        where: { id: entry.scheduleId },
        select: { status: true, endsAt: true },
      });
      if (!scheduleStillValid(schedule)) continue;
    }

    return {
      rollNumber: entry.rollNumber,
      studentName: entry.studentName,
      department: entry.department,
      year: entry.year,
      passwordHash,
      scheduleId: entry.scheduleId,
    };
  }

  return null;
}

export async function isRollOnExamRoster(rollNumber: string): Promise<boolean> {
  return Boolean(await findExamRosterHit(rollNumber));
}

export async function verifyRosterPassword(
  rollNumber: string,
  password: string,
): Promise<RosterHit | null> {
  if (isRejectedSharedPassword(password)) return null;
  const hit = await findExamRosterHit(rollNumber);
  if (!hit) return null;
  const ok = await verifyPassword(password, hit.passwordHash);
  return ok ? hit : null;
}

/**
 * Students sign in only with a current roster credential.
 * The roster password replaces any older account password.
 */
export async function ensureRosterStudentAccount(input: {
  rollNumber: string;
  password: string;
  department: string;
  year: string;
}): Promise<{ error?: string }> {
  const hit = await findExamRosterHit(input.rollNumber);
  if (!hit) {
    return {
      error:
        'Your roll number has no current exam roster credential. Ask faculty to add you and issue a password.',
    };
  }

  if (input.department && hit.department && !departmentsMatch(input.department, hit.department)) {
    return { error: 'Department does not match your exam roster.' };
  }
  if (input.year && hit.year && !academicYearsMatch(input.year, hit.year)) {
    return { error: 'Academic year does not match your exam roster.' };
  }

  const passErr = validatePassword(input.password);
  if (passErr) return { error: passErr };

  if (isRejectedSharedPassword(input.password)) {
    return { error: 'That password is not valid. Use the password issued with your exam roster.' };
  }

  const passwordOk = await verifyPassword(input.password, hit.passwordHash);
  if (!passwordOk) {
    return { error: 'Incorrect roster password. Use the password issued with your exam roster.' };
  }

  const email = studentAuthEmail(input.rollNumber);
  const existing = await prisma.user.findFirst({
    where: {
      OR: [
        { rollNumber: input.rollNumber },
        { rollNumber: input.rollNumber.replace(/\s+/g, '') },
        { email },
      ],
    },
    include: { adminUser: true },
  });

  if (existing?.adminUser) {
    return { error: 'This account cannot sign in as a student.' };
  }

  const passwordHash = hit.passwordHash || (await hashPassword(input.password));

  if (existing) {
    await prisma.user.update({
      where: { id: existing.id },
      data: {
        passwordHash,
        branch: hit.department || input.department || existing.branch || undefined,
        academicYear: hit.year || input.year || existing.academicYear || undefined,
        college: COLLEGE.shortName,
        userRole: 'student',
        fullName: existing.fullName || hit.studentName || existing.fullName,
      },
    });
    return {};
  }

  await prisma.user.create({
    data: {
      email,
      passwordHash,
      rollNumber: normalizeRoll(input.rollNumber),
      fullName: hit.studentName?.trim() || input.rollNumber,
      branch: hit.department || input.department || null,
      academicYear: hit.year || input.year || null,
      college: COLLEGE.shortName,
      userRole: 'student',
      subscriptionStatus: 'free',
    },
  });

  return {};
}
