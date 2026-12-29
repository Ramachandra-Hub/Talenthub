import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { hashPassword, verifyPassword } from '@/lib/password';
import { enrichSlotsWithPasswords, formatRosterCredentialsCsv } from '@/lib/roster-credentials-export';
import { ensureRosterStudentAccount, findExamRosterHit } from '@/lib/auth/student-roster-gate';
import { persistSlotRoster, syncExamStudentRosters } from '@/lib/exam-schedule-slots';
import { ACADEMIC_YEARS } from '@/lib/college-brand';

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
    }
  });

  it('creates schedules, student assignments, and keeps question bank rows untouched', async () => {
    const beforeQuestions = await prisma.question.count().catch(() => 0);

    for (const slot of issued) {
      const schedule = await prisma.examSchedule.create({
        data: {
          title: `Integration ${slot.roster[0]!.academic_year}`,
          status: 'live',
          slotNumber: slot.slot_number,
          facultyExamRequestId: requestId,
          startsAt: new Date(Date.now() - 60_000),
          endsAt: new Date(Date.now() + 60 * 60_000),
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

  it('allows first-time and existing roster login for all four years', async () => {
    for (const slot of issued) {
      const student = slot.roster[0]!;
      const first = await ensureRosterStudentAccount({
        rollNumber: student.roll_number,
        password: student.password!,
        department: student.branch!,
        year: student.academic_year!,
      });
      expect(first.error).toBeUndefined();

      const again = await ensureRosterStudentAccount({
        rollNumber: student.roll_number,
        password: student.password!,
        department: student.branch!,
        year: student.academic_year!,
      });
      expect(again.error).toBeUndefined();
    }
  });

  it('rejects an incorrect password and the old sample password', async () => {
    const student = issued[0]!.roster[0]!;
    const wrong = await ensureRosterStudentAccount({
      rollNumber: student.roll_number,
      password: 'WrongPass9',
      department: student.branch!,
      year: student.academic_year!,
    });
    expect(wrong.error).toMatch(/Incorrect roster password/);

    const sample = await ensureRosterStudentAccount({
      rollNumber: student.roll_number,
      password: 'Exam2026',
      department: student.branch!,
      year: student.academic_year!,
    });
    expect(sample.error).toBeTruthy();
  });

  it('rejects a missing roster and a removed student', async () => {
    const missing = await ensureRosterStudentAccount({
      rollNumber: 'NOROSTER1',
      password: issued[0]!.roster[0]!.password!,
      department: 'Computer Science Engineering',
      year: 'I Year',
    });
    expect(missing.error).toMatch(/no current exam roster credential/);

    const removed = issued[3]!.roster[0]!;
    await prisma.examSlotRosterEntry.deleteMany({ where: { rollNumber: removed.roll_number } });
    expect(await findExamRosterHit(removed.roll_number)).toBeNull();

    const afterRemoval = await ensureRosterStudentAccount({
      rollNumber: removed.roll_number,
      password: removed.password!,
      department: removed.branch!,
      year: removed.academic_year!,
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

void hashPassword;
