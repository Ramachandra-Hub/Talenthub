import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const who = vi.hoisted(() => ({ id: '', email: '' }));
vi.mock('@/lib/server-auth', () => ({
  requireAuth: async () => ({
    ctx: {
      db: {},
      user: { id: who.id, email: who.email },
      resolved: { id: who.id, email: who.email, department: 'ECE', academicYear: 'IV Year' },
    },
  }),
}));

import { prisma } from '@/lib/prisma';
import { getDbService } from '@/lib/db/get-db-service';
import { createFacultyExamRequestRecord } from '@/lib/exam-builder/create-exam-request';
import { ensureRosterStudentAccount } from '@/lib/auth/student-roster-gate';
import { defaultElevateXExamConfig, serializeElevateXExamConfig } from '@/lib/placement/elevatex-exam-config';
import { GET as statusGET } from '@/app/api/student/elevatex/attempt-status/route';
import { POST as attemptPOST } from '@/app/api/student/elevatex/attempt/route';
import { GET as portalGET } from '@/app/api/student/portal/route';
import { reconcileElevateXStaleInProgressPrisma } from '@/lib/db/test-attempts-prisma';
import { finalizeOpenElevateXAttemptsAfterExamPrisma } from '@/lib/elevatex/exam-window';
import type { ElevateXAttemptStatus } from '@/lib/placement/elevatex-attempt';

const password = 'Roster0nly7Qp';
const roll = 'RONLY001';
let scheduleId = '';
let requestId = '';
let adminId = '';

const status = async () =>
  (await (await statusGET(new Request(`http://x/api/student/elevatex/attempt-status?scheduleId=${scheduleId}`))).json()) as ElevateXAttemptStatus;
const act = async (body: Record<string, unknown>) => {
  const res = await attemptPOST(new Request('http://x/api/student/elevatex/attempt', { method: 'POST', body: JSON.stringify({ scheduleId, ...body }) }));
  return { code: res.status, ...(await res.json()) };
};
const portal = async () =>
  (await (await portalGET()).json()) as { live: Array<{ id: string; href: string; window_open: boolean; slot_number: number | null }> };
const answers = {
  _type: 'elevatex_scorecard_v1',
  scorecard: { candidate: { fullName: 'spoofed', hallTicket: 'OTHER' }, sections: [], percentage: 62.5, earnedMarks: 50 },
};
const istDate = (offsetDays: number) => new Date(Date.now() + 330 * 60_000 + offsetDays * 86_400_000).toISOString().slice(0, 10);

async function publish(title: string) {
  const created = await createFacultyExamRequestRecord(getDbService(), {
    creatorUserId: adminId,
    primaryDepartment: 'Civil Engineering',
    title,
    topic: serializeElevateXExamConfig(defaultElevateXExamConfig()),
    targetYears: ['II Year'],
    durationMinutes: 60,
    questions: [],
    testType: 'elevatex',
    slotKey: 'slot-1',
    status: 'approved',
    autoPublish: true,
    usesSlotScheduling: true,
    scheduleSlots: [
      {
        slot_number: 1,
        exam_date: istDate(1),
        start_time: '09:00',
        end_time: '11:00',
        roster: [{ roll_number: roll, student_name: 'Roster Student', branch: 'ECE', academic_year: 'IV Year', password }],
      },
    ],
  });
  requestId = created.requestId;
  const schedule = await prisma.examSchedule.findFirstOrThrow({ where: { facultyExamRequestId: requestId } });
  expect(schedule.status).toBe('live');
  scheduleId = schedule.id;
  await prisma.examSchedule.update({
    where: { id: scheduleId },
    data: { slotNumber: null, startsAt: new Date(Date.now() - 60_000), endsAt: new Date(Date.now() + 3_600_000) },
  });
}

describe('roster-only ElevateX access', () => {
  beforeAll(async () => {
    adminId = (await prisma.user.create({ data: { email: 'ronly-admin@example.com', userRole: 'admin' } })).id;
    await publish('Campus load test');
    const user = await prisma.user.findFirstOrThrow({ where: { rollNumber: roll } });
    who.id = user.id;
    who.email = user.email ?? '';
  });
  afterAll(async () => {
    await prisma.examSchedule.updateMany({ where: { createdBy: adminId }, data: { status: 'ended' } });
    await prisma.$disconnect();
  });

  it('opens the exam for a rostered roll number regardless of slot', async () => {
    const row = await prisma.facultyExamRequest.findUniqueOrThrow({ where: { id: requestId } });
    expect(Array.isArray(row.scheduleSlotsJson)).toBe(true);
    await prisma.examSlotRosterEntry.updateMany({ where: { facultyExamRequestId: requestId }, data: { slotNumber: 7, scheduleId: null } });
    expect((await ensureRosterStudentAccount({ rollNumber: roll, password })).error).toBeUndefined();
    const { live } = await portal();
    expect(live).toHaveLength(1);
    expect(live[0]).toMatchObject({ id: scheduleId, window_open: true, slot_number: null });
    expect((await status()).examWindowOpen).toBe(true);
  });

  it('refuses a roll number that is not on the roster', async () => {
    const saved = { ...who };
    const outsider = await prisma.user.create({ data: { email: 'ronly-out@example.com', rollNumber: 'RONLY999', userRole: 'student' } });
    Object.assign(who, { id: outsider.id, email: outsider.email });
    expect((await status()).examWindowOpen).toBe(false);
    expect((await act({ action: 'start' })).code).toBe(403);
    Object.assign(who, saved);
  });

  it('keeps one attempt and lets it finish after the entry window closes', async () => {
    const [a, b] = await Promise.all([act({ action: 'start' }), act({ action: 'start' })]);
    expect(a.inProgress).toBe(true);
    expect(b.attemptId).toBe(a.attemptId);
    expect((await act({ action: 'progress', attemptId: a.attemptId, scorePercent: 20, currentSectionIndex: 1 })).saved).toBe(true);

    await prisma.examSchedule.update({ where: { id: scheduleId }, data: { status: 'ended', endsAt: new Date(Date.now() - 1000) } });
    await finalizeOpenElevateXAttemptsAfterExamPrisma();
    expect((await status()).inProgress).toBe(true);
    expect((await ensureRosterStudentAccount({ rollNumber: roll, password })).error).toBeUndefined();
    expect((await portal()).live[0]).toMatchObject({ id: scheduleId, window_open: true });

    expect((await act({ action: 'submit', attemptId: a.attemptId, answers, reason: 'manual' })).ok).toBe(true);
    expect(await act({ action: 'submit', attemptId: a.attemptId, answers, reason: 'manual' })).toMatchObject({ ok: true, alreadyCompleted: true });
    const done = await status();
    expect(done.completed).toBe(true);
    expect(done).not.toHaveProperty('score');
    const stored = await prisma.testAttempt.findUniqueOrThrow({ where: { id: a.attemptId } });
    expect(Number(stored.percentageScore)).toBe(62.5);
    expect((stored.answers as { scorecard: { candidate: { hallTicket: string } } }).scorecard.candidate.hallTicket).toBe(roll);
  });

  it('gives returning students a fresh attempt in a new exam', async () => {
    await publish('Second load test');
    const a = await act({ action: 'start' });
    expect(a.inProgress).toBe(true);
    await reconcileElevateXStaleInProgressPrisma();
    expect((await status()).inProgress).toBe(true);
    expect((await act({ action: 'submit', attemptId: a.attemptId, answers, reason: 'timeout' })).ok).toBe(true);
  });
});
