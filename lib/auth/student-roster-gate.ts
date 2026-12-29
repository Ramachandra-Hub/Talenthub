import { prisma } from '@/lib/prisma';
import { normalizeRoll } from '@/lib/exam-schedule-slots';
import { studentAuthEmail, validatePassword } from '@/lib/college-auth';
import { hashPassword, verifyPassword } from '@/lib/password';
import { COLLEGE } from '@/lib/college-brand';
import { isPasswordHash, isRejectedSharedPassword } from '@/lib/roster-credentials';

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
  slotNumber: number | null;
  facultyExamRequestId: string | null;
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

async function listCurrentRosterHits(rollNumber: string): Promise<RosterHit[]> {
  const variants = rollVariants(rollNumber);
  if (!variants.length) return [];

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
      slotNumber: true,
      facultyExamRequestId: true,
    },
  });

  const hits: RosterHit[] = [];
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

    hits.push({
      rollNumber: entry.rollNumber,
      studentName: entry.studentName,
      department: entry.department,
      year: entry.year,
      passwordHash,
      scheduleId: entry.scheduleId,
      slotNumber: entry.slotNumber,
      facultyExamRequestId: entry.facultyExamRequestId,
    });
  }
  return hits;
}

/** Newest current roster credential for this roll, or null when missing, revoked, or expired. */
export async function findExamRosterHit(rollNumber: string): Promise<RosterHit | null> {
  const hits = await listCurrentRosterHits(rollNumber);
  return hits[0] ?? null;
}

export async function isRollOnExamRoster(rollNumber: string): Promise<boolean> {
  return Boolean(await findExamRosterHit(rollNumber));
}

async function matchCurrentRosterPassword(
  rollNumber: string,
  password: string,
): Promise<RosterHit | null> {
  const hits = await listCurrentRosterHits(rollNumber);
  for (const hit of hits) {
    if (await verifyPassword(password, hit.passwordHash)) return hit;
  }
  return null;
}

export async function verifyRosterPassword(
  rollNumber: string,
  password: string,
): Promise<RosterHit | null> {
  if (isRejectedSharedPassword(password)) return null;
  return matchCurrentRosterPassword(rollNumber, password);
}

/**
 * Students sign in only with a current roster credential.
 * Department, year, name, examination, and slot come from the roster record.
 * The roster password replaces any older account password.
 */
export async function ensureRosterStudentAccount(input: {
  rollNumber: string;
  password: string;
}): Promise<{ error?: string; hit?: RosterHit }> {
  const rollNumber = normalizeRoll(input.rollNumber);
  if (!rollNumber) {
    return { error: 'Roll number is required.' };
  }

  const currentHits = await listCurrentRosterHits(rollNumber);
  if (!currentHits.length) {
    return {
      error:
        'Your roll number has no current exam roster credential. Ask faculty to add you and issue a password.',
    };
  }

  const passErr = validatePassword(input.password);
  if (passErr) return { error: passErr };

  if (isRejectedSharedPassword(input.password)) {
    return { error: 'That password is not valid. Use the password issued with your exam roster.' };
  }

  const hit = await matchCurrentRosterPassword(rollNumber, input.password);
  if (!hit) {
    return { error: 'Incorrect roster password. Use the password issued with your exam roster.' };
  }

  const email = studentAuthEmail(rollNumber);
  const existing = await prisma.user.findFirst({
    where: {
      OR: [
        { rollNumber },
        { rollNumber: rollNumber.replace(/\s+/g, '') },
        { email },
      ],
    },
    include: { adminUser: true },
  });

  if (existing?.adminUser) {
    return { error: 'This account cannot sign in as a student.' };
  }

  const passwordHash = hit.passwordHash || (await hashPassword(input.password));
  const profile = {
    passwordHash,
    rollNumber,
    branch: hit.department || existing?.branch || undefined,
    academicYear: hit.year || existing?.academicYear || undefined,
    college: COLLEGE.shortName,
    userRole: 'student' as const,
    fullName: hit.studentName?.trim() || existing?.fullName || rollNumber,
  };

  if (existing) {
    await prisma.user.update({
      where: { id: existing.id },
      data: profile,
    });
    return { hit };
  }

  await prisma.user.create({
    data: {
      email,
      ...profile,
      fullName: hit.studentName?.trim() || rollNumber,
      branch: hit.department || null,
      academicYear: hit.year || null,
      subscriptionStatus: 'free',
    },
  });

  return { hit };
}
