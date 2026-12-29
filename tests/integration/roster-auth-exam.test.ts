import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { hashPassword, verifyPassword } from '@/lib/password';
import { enrichSlotsWithPasswords, formatRosterCredentialsCsv } from '@/lib/roster-credentials-export';
import { ensureRosterStudentAccount, findExamRosterHit } from '@/lib/auth/student-roster-gate';
import { persistSlotRoster, syncExamStudentRosters } from '@/lib/exam-schedule-slots';
import { ACADEMIC_YEARS } from '@/lib/college-brand';
import { checkStudentExamAccessPrisma } from '@/lib/db/exam-access-prisma';
import { createStudentSessionId } from '@/lib/student-session-cookie';
import { forceClaimStudentSessionPrisma } from '@/lib/student-session-lock-prisma';

const databaseUrl = process.env.TEST_DATABASE_URL?.trim() ?? '';

function assertSafeTestDatabase(url: string) {
  if (!url) {
    throw new Error('TEST_DATABASE_URL is required for integration tests.');
  }
  if (/talenthub-db\.local|59\.145\.172\.213|rds\.amazonaws\.com/i.test(url)) {
    throw new Error('Refusing to run integration tests against a production database.');
  }
}

describe('roster authentication and examination persistence', () => {
  const prisma = new PrismaClient({
    datasources: { db: { url: databaseUrl || 'postgresql://missing:missing@127.0.0.1:1/missing' } },
  });
  const requestId = '11111111-1111-4111-8111-111111111111';
  const scheduleIds: string[] = [];
  const testIds: string[] = [];
  const issued = enrichSlotsWithPasswords(
    ACADEMIC_YEARS.map((year, index) => ({
      slot_number: index + 1,
      exam_date: '2026-12-29',
      start_time: '09:00',
      end_time: '23:00',
      roster: [
        {
          roll_number: `Y${index + 1}ROLL01`,
          student_name: `Student ${year}`,
          branch: 'Computer Science Engineering',
          academic_year: year,
        },
      ],
    })),
  );

  beforeAll(async () => {
    assertSafeTestDatabase(databaseUrl);
    process.env.DATABASE_URL = databaseUrl;
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('imports unique credentials and saves every roster row', async () => {
    const csv = formatRosterCredentialsCsv(issued);
    for (const slot of issued) {
      expect(csv).toContain(slot.roster[0]!.password!);
      expect(slot.roster[0]!.password).not.toBe('Exam2026');
    }

    const saved = await persistSlotRoster({} as never, requestId, issued);
    expect(saved.imported).toBe(4);
    expect(saved.saved).toBe(4);

    const rows = await prisma.examSlotRosterEntry.findMany({
      where: { facultyExamRequestId: requestId },
    });
    expect(rows).toHaveLength(4);
    for (const row of rows) {
      expect(row.password?.startsWith('$2')).toBe(true);
      expect(row.password).not.toBe('Exam2026');
      const issuedPassword = issued
        .flatMap((slot) => slot.roster)
        .find((student) => student.roll_number === row.rollNumber)?.password;
      expect(issuedPassword).toBeTruthy();
      expect(await verifyPassword(issuedPassword!, row.password!)).toBe(true);
      expect(csv).toContain(issuedPassword!);
    }
  });

  it('refuses to report a successful roster save with zero valid records', async () => {
    await expect(
      persistSlotRoster({} as never, '22222222-2222-4222-8222-222222222222', [
        {
          slot_number: 1,
          exam_date: '2026-12-29',
          start_time: '09:00',
          end_time: '11:00',
          roster: [],
        },
      ]),
    ).rejects.toThrow(/zero valid student records/);
  });

  it('creates schedules, student assignments, and keeps question bank rows untouched', async () => {
    const beforeQuestions = await prisma.question.count().catch(() => 0);

    for (const slot of issued) {
      const testId = `integration-test-${slot.slot_number}`;
      testIds.push(testId);
      const schedule = await prisma.examSchedule.create({
        data: {
          title: `Integration ${slot.roster[0]!.academic_year}`,
          status: 'live',
          testId,
          slotNumber: slot.slot_number,
          facultyExamRequestId: requestId,
          startsAt: new Date(Date.now() - 60_000),
          endsAt: new Date(Date.now() + 60 * 60_000),
          targetDepartments: ['Computer Science Engineering'],
          targetYears: [String(slot.roster[0]!.academic_year ?? '')],
        },
      });
      scheduleIds.push(schedule.id);
      await prisma.examSlotRosterEntry.updateMany({
        where: {
          facultyExamRequestId: requestId,
          slotNumber: slot.slot_number,
        },
        data: { scheduleId: schedule.id },
      });
    }

    await syncExamStudentRosters(
      {} as never,
      issued.map((slot, index) => ({ scheduleId: scheduleIds[index]!, slot_number: slot.slot_number })),
      issued,
    );

    const assignments = await prisma.examStudentRoster.count({
      where: { scheduleId: { in: scheduleIds } },
    });
    expect(assignments).toBe(4);
    expect(await prisma.examSchedule.count({ where: { id: { in: scheduleIds } } })).toBe(4);

    const afterQuestions = await prisma.question.count().catch(() => 0);
    expect(afterQuestions).toBe(beforeQuestions);
  });

  it('allows roll-number and password login for all four years without department or year', async () => {
    for (const slot of issued) {
      const student = slot.roster[0]!;
      const mixedCaseRoll = `  ${student.roll_number.toLowerCase()}  `;
      const first = await ensureRosterStudentAccount({
        rollNumber: mixedCaseRoll,
        password: student.password!,
      });
      expect(first.error).toBeUndefined();
      expect(first.hit?.department).toBe(student.branch);
      expect(first.hit?.year).toBe(student.academic_year);
      expect(first.hit?.studentName).toBe(student.student_name);

      const user = await prisma.user.findFirst({
        where: { rollNumber: student.roll_number },
      });
      expect(user?.branch).toBe(student.branch);
      expect(user?.academicYear).toBe(student.academic_year);
      expect(user?.fullName).toBe(student.student_name);

      const again = await ensureRosterStudentAccount({
        rollNumber: student.roll_number,
        password: student.password!,
      });
      expect(again.error).toBeUndefined();
    }
  });

  it('lets a current roster password override an outdated account hash', async () => {
    const student = issued[0]!.roster[0]!;
    const user = await prisma.user.findFirst({ where: { rollNumber: student.roll_number } });
    expect(user?.id).toBeTruthy();
    await prisma.user.update({
      where: { id: user!.id },
      data: { passwordHash: await hashPassword('OldAccount9') },
    });

    const outdated = await ensureRosterStudentAccount({
      rollNumber: student.roll_number,
      password: 'OldAccount9',
    });
    expect(outdated.error).toBeTruthy();

    const rosterLogin = await ensureRosterStudentAccount({
      rollNumber: student.roll_number,
      password: student.password!,
    });
    expect(rosterLogin.error).toBeUndefined();

    const updated = await prisma.user.findUnique({ where: { id: user!.id } });
    expect(await verifyPassword(student.password!, updated!.passwordHash)).toBe(true);
    expect(await verifyPassword('OldAccount9', updated!.passwordHash)).toBe(false);
  });

  it('creates a student session after a valid roster login', async () => {
    const student = issued[1]!.roster[0]!;
    const login = await ensureRosterStudentAccount({
      rollNumber: student.roll_number,
      password: student.password!,
    });
    expect(login.error).toBeUndefined();

    const user = await prisma.user.findFirst({ where: { rollNumber: student.roll_number } });
    expect(user?.id).toBeTruthy();
    const sessionId = createStudentSessionId();
    const lock = await forceClaimStudentSessionPrisma(student.roll_number, user!.id, sessionId);
    expect(lock.lockActive).toBe(true);

    const stored = await prisma.studentActiveSession.findUnique({ where: { userId: user!.id } });
    expect(stored?.sessionId).toBe(sessionId);
  });

  it('allows assigned examination access and rejects an unassigned roll', async () => {
    const student = issued[0]!.roster[0]!;
    const user = await prisma.user.findFirst({ where: { rollNumber: student.roll_number } });
    const allowed = await checkStudentExamAccessPrisma({
      testId: testIds[0]!,
      department: user?.branch ?? '',
      year: user?.academicYear ?? '',
      rollNumber: student.roll_number,
    });
    expect(allowed.allowed).toBe(true);

    const denied = await checkStudentExamAccessPrisma({
      testId: testIds[0]!,
      department: user?.branch ?? '',
      year: user?.academicYear ?? '',
      rollNumber: 'UNASSIGNED1',
    });
    expect(denied.allowed).toBe(false);
  });

  it('rejects an incorrect password and the old sample password', async () => {
    const student = issued[0]!.roster[0]!;
    const wrong = await ensureRosterStudentAccount({
      rollNumber: student.roll_number,
      password: 'WrongPass9',
    });
    expect(wrong.error).toMatch(/Incorrect roster password/);

    const sample = await ensureRosterStudentAccount({
      rollNumber: student.roll_number,
      password: 'Exam2026',
    });
    expect(sample.error).toBeTruthy();
  });

  it('rejects a missing roster and a removed student', async () => {
    const missing = await ensureRosterStudentAccount({
      rollNumber: 'NOROSTER1',
      password: issued[0]!.roster[0]!.password!,
    });
    expect(missing.error).toMatch(/no current exam roster credential/);
    expect(await prisma.user.findFirst({ where: { rollNumber: 'NOROSTER1' } })).toBeNull();

    const removed = issued[3]!.roster[0]!;
    await prisma.examSlotRosterEntry.deleteMany({ where: { rollNumber: removed.roll_number } });
    expect(await findExamRosterHit(removed.roll_number)).toBeNull();

    const afterRemoval = await ensureRosterStudentAccount({
      rollNumber: removed.roll_number,
      password: removed.password!,
    });
    expect(afterRemoval.error).toMatch(/no current exam roster credential/);
  });

  it('persists a student submission and result', async () => {
    const student = issued[0]!.roster[0]!;
    const user = await prisma.user.findFirst({ where: { rollNumber: student.roll_number } });
    expect(user?.id).toBeTruthy();
    expect(await verifyPassword(student.password!, user!.passwordHash)).toBe(true);

    const attempt = await prisma.testAttempt.create({
      data: {
        userId: user!.id,
        testTitle: 'Integration exam',
        status: 'completed',
        score: 8,
        percentageScore: 80,
        answers: { q1: 'A' },
        completedAt: new Date(),
      },
    });

    const stored = await prisma.testAttempt.findUnique({ where: { id: attempt.id } });
    expect(stored?.status).toBe('completed');
    expect(Number(stored?.percentageScore)).toBe(80);
    expect(stored?.answers).toEqual({ q1: 'A' });

    await prisma.testAttempt.delete({ where: { id: attempt.id } });
  });
});
