import { createHmac, randomBytes } from 'node:crypto';
import { prisma } from '@/lib/prisma';
import { isScopedElevateXAttemptId } from '@/lib/elevatex';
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

const VERIFIED_TTL_MS = 60_000;
const MAX_HASHES_PER_ATTEMPT = 12;
const memoStore = globalThis as typeof globalThis & {
  __rosterVerified?: { key: Buffer; hits: Map<string, number> };
};
const memo = (memoStore.__rosterVerified ??= { key: randomBytes(32), hits: new Map<string, number>() });

/** One sign-in checks the password twice; remember a successful match briefly. */
async function matchesRosterHash(password: string, passwordHash: string): Promise<boolean> {
  const id = createHmac('sha256', memo.key).update(passwordHash).update('\0').update(password).digest('hex');
  const now = Date.now();
  if ((memo.hits.get(id) ?? 0) > now) return true;
  if (!(await verifyPassword(password, passwordHash))) return false;
  if (memo.hits.size > 5000) {
    for (const [k, exp] of memo.hits) if (exp <= now) memo.hits.delete(k);
    if (memo.hits.size > 5000) memo.hits.clear();
  }
  memo.hits.set(id, Date.now() + VERIFIED_TTL_MS);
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

  const usable = entries.filter((entry) => isPasswordHash(entry.password?.trim() ?? ''));
  if (!usable.length) return [];

  // Validity follows the whole exam, so a credential works whichever slot is open.
  const scheduleIds = usable.map((e) => e.scheduleId).filter((v): v is string => Boolean(v));
  const requestIds = usable.map((e) => e.facultyExamRequestId).filter((v): v is string => Boolean(v));
  const schedules =
    scheduleIds.length || requestIds.length
      ? await prisma.examSchedule.findMany({
          where: { OR: [{ id: { in: scheduleIds } }, { facultyExamRequestId: { in: requestIds } }] },
          select: { id: true, facultyExamRequestId: true, status: true, endsAt: true },
        })
      : [];

  const scheduled: RosterHit[] = [];
  const unscheduled: RosterHit[] = [];
  // A student dropped mid-exam may sign back in to finish after the entry window closed.
  let unfinished: Set<string> | null = null;
  const finishable = async () => {
    if (unfinished) return unfinished;
    const rows = await prisma.testAttempt.findMany({
      where: {
        user: { rollNumber: { in: variants } },
        status: 'in_progress',
        completedAt: null,
        scheduleId: { not: null },
        testTitle: { startsWith: 'ElevateX' },
        startedAt: { gte: new Date(Date.now() - 195 * 60_000) },
      },
      select: { id: true, scheduleId: true },
    });
    return (unfinished = new Set(rows.filter((r) => isScopedElevateXAttemptId(r.id)).map((r) => r.scheduleId!)));
  };
  for (const entry of usable) {
    const related = schedules.filter(
      (s) =>
        s.id === entry.scheduleId ||
        Boolean(entry.facultyExamRequestId && s.facultyExamRequestId === entry.facultyExamRequestId),
    );
    let current =
      related.find((s) => s.id === entry.scheduleId && scheduleStillValid(s)) ??
      related.find((s) => scheduleStillValid(s));
    if (related.length && !current) {
      const open = await finishable();
      current = related.find((s) => open.has(s.id));
      if (!current) continue;
    }

    (current ? scheduled : unscheduled).push({
      rollNumber: entry.rollNumber,
      studentName: entry.studentName,
      department: entry.department,
      year: entry.year,
      passwordHash: entry.password!.trim(),
      scheduleId: current?.id ?? entry.scheduleId,
      slotNumber: entry.slotNumber,
      facultyExamRequestId: entry.facultyExamRequestId,
    });
  }
  // Credentials for an exam with an open schedule are checked first.
  return [...scheduled, ...unscheduled];
}

async function matchHits(hits: RosterHit[], password: string): Promise<RosterHit | null> {
  const tried = new Set<string>();
  for (const hit of hits) {
    if (tried.has(hit.passwordHash)) continue;
    if (tried.size >= MAX_HASHES_PER_ATTEMPT) break;
    tried.add(hit.passwordHash);
    if (await matchesRosterHash(password, hit.passwordHash)) return hit;
  }
  return null;
}

/** Newest current roster credential for this roll, or null when missing, revoked, or expired. */
export async function findExamRosterHit(rollNumber: string): Promise<RosterHit | null> {
  const hits = await listCurrentRosterHits(rollNumber);
  return hits[0] ?? null;
}

export async function isRollOnExamRoster(rollNumber: string): Promise<boolean> {
  return Boolean(await findExamRosterHit(rollNumber));
}

export async function verifyRosterPassword(
  rollNumber: string,
  password: string,
): Promise<RosterHit | null> {
  if (isRejectedSharedPassword(password)) return null;
  return matchHits(await listCurrentRosterHits(rollNumber), password);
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

  const hit = await matchHits(currentHits, input.password);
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
