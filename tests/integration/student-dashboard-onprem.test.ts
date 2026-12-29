import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { persistSlotRoster } from '@/lib/exam-schedule-slots';
import { ensureRosterStudentAccount } from '@/lib/auth/student-roster-gate';
import { checkStudentExamAccessPrisma } from '@/lib/db/exam-access-prisma';
import {
  appendStudentDashboardStatPrisma,
  fetchStudentDashboardStatsPrisma,
} from '@/lib/db/student-dashboard-stats-prisma';
import { buildStatEntry } from '@/lib/student-dashboard-stats';
import { isRollAssignedToDsa } from '@/lib/dsa/roster';

const databaseUrl = process.env.TEST_DATABASE_URL?.trim() ?? '';

function assertSafeTestDatabase(url: string) {
  if (!url) throw new Error('TEST_DATABASE_URL is required for integration tests.');
  if (/talenthub-db\.local|59\.145\.172\.213|rds\.amazonaws\.com/i.test(url)) {
    throw new Error('Refusing to run integration tests against a production database.');
  }
}

describe('student dashboard after roster login', () => {
  const prisma = new PrismaClient({
    datasources: { db: { url: databaseUrl || 'postgresql://missing:missing@127.0.0.1:1/missing' } },
  });
  const requestId = '77777777-7777-4777-8777-777777777777';
  const password = 'DashBoard9xK2';
  const roll = 'DASHROLL1';
  let testId = '';
  let userId = '';

  beforeAll(async () => {
    assertSafeTestDatabase(databaseUrl);
    process.env.DATABASE_URL = databaseUrl;
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('signs in from the roster and sees the assigned live examination', async () => {
    await persistSlotRoster({} as never, requestId, [
      {
        slot_number: 1,
        exam_date: '2026-12-29',
        start_time: '09:00',
        end_time: '23:00',
        roster: [
          {
            roll_number: roll,
            student_name: 'Dashboard Student',
            branch: 'CSE',
            academic_year: 'II Year',
            password,
          },
        ],
      },
    ]);

    const login = await ensureRosterStudentAccount({ rollNumber: roll, password });
    expect(login.error).toBeUndefined();
    expect(login.hit?.studentName).toBe('Dashboard Student');
    expect(login.hit?.department).toBe('CSE');
    expect(login.hit?.year).toBe('II Year');

    const user = await prisma.user.findFirst({ where: { rollNumber: roll } });
    expect(user?.id).toBeTruthy();
    userId = user!.id;

    testId = 'dashboard-assigned-exam';
    const schedule = await prisma.examSchedule.create({
      data: {
        title: 'Assigned dashboard exam',
        status: 'live',
        testId,
        slotNumber: 1,
        facultyExamRequestId: requestId,
        startsAt: new Date(Date.now() - 60_000),
        endsAt: new Date(Date.now() + 60 * 60_000),
        targetDepartments: ['CSE'],
        targetYears: ['II Year'],
      },
    });
    await prisma.examSlotRosterEntry.updateMany({
      where: { facultyExamRequestId: requestId },
      data: { scheduleId: schedule.id },
    });
    await prisma.examStudentRoster.create({
      data: {
        scheduleId: schedule.id,
        rollNumber: roll,
        fullName: 'Dashboard Student',
      },
    });

    const allowed = await checkStudentExamAccessPrisma({
      testId,
      department: user?.branch ?? '',
      year: user?.academicYear ?? '',
      rollNumber: roll,
    });
    expect(allowed.allowed).toBe(true);
  });

  it('keeps optional DSA roster lookup from blocking the student record', async () => {
    await expect(isRollAssignedToDsa(roll)).resolves.toBe(false);
    const user = await prisma.user.findUnique({ where: { id: userId } });
    expect(user?.fullName).toBe('Dashboard Student');
  });

  it('saves an examination result and returns it for the dashboard', async () => {
    const attempt = await prisma.testAttempt.create({
      data: {
        userId,
        testTitle: 'Assigned dashboard exam',
        status: 'completed',
        score: 9,
        percentageScore: 90,
        answers: { q1: 'B' },
        completedAt: new Date(),
      },
    });

    await appendStudentDashboardStatPrisma(
      userId,
      buildStatEntry({
        id: attempt.id,
        userId,
        testId: attempt.id,
        testName: 'Assigned dashboard exam',
        scorePercent: 90,
      }),
    );

    const stats = await fetchStudentDashboardStatsPrisma(userId);
    expect(stats.some((row) => String(row.id) === attempt.id)).toBe(true);
    const stored = await prisma.testAttempt.findUnique({ where: { id: attempt.id } });
    expect(stored?.status).toBe('completed');
    expect(Number(stored?.percentageScore)).toBe(90);
  });

  it('does not treat an unrostered roll as assigned', async () => {
    const denied = await checkStudentExamAccessPrisma({
      testId,
      department: 'CSE',
      year: 'II Year',
      rollNumber: 'NOTONROSTER',
    });
    expect(denied.allowed).toBe(false);
  });
});
