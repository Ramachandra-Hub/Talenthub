import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaClient } from '@prisma/client';
import * as XLSX from 'xlsx';
import { hashPassword, verifyPassword } from '@/lib/password';
import {
  generateRosterPassword,
  isRejectedSharedPassword,
  rosterPasswordAuthIssue,
} from '@/lib/roster-credentials';
import {
  enrichSlotsWithPasswords,
  formatRosterCredentialsCsv,
} from '@/lib/roster-credentials-export';
import {
  buildSlotRosterImport,
  guessRosterColumnMapping,
  parseWorkbookArrayBuffer,
} from '@/lib/roster-sheet-import';
import { persistSlotRoster } from '@/lib/exam-schedule-slots';
import { ensureRosterStudentAccount } from '@/lib/auth/student-roster-gate';
import { reissueRejectedRosterCredentials } from '@/lib/roster-credential-reissue';
import { buildStudentPortalFromPrisma } from '@/lib/db/student-portal-prisma';

const databaseUrl = process.env.TEST_DATABASE_URL?.trim() ?? '';

function assertSafeTestDatabase(url: string) {
  if (!url) {
    throw new Error('TEST_DATABASE_URL is required for integration tests.');
  }
  if (/talenthub-db\.local|59\.145\.172\.213|rds\.amazonaws\.com/i.test(url)) {
    throw new Error('Refusing to run integration tests against a production database.');
  }
}

function workbookBytes(rows: string[][]): ArrayBuffer {
  const workbook = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet(rows);
  XLSX.utils.book_append_sheet(workbook, sheet, 'Roster');
  return XLSX.write(workbook, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
}

describe('roster password validation and login', () => {
  const prisma = new PrismaClient({
    datasources: { db: { url: databaseUrl || 'postgresql://missing:missing@127.0.0.1:1/missing' } },
  });
  let excelIssuedPassword = '';

  beforeAll(async () => {
    assertSafeTestDatabase(databaseUrl);
    process.env.DATABASE_URL = databaseUrl;
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('imports an Excel roster, exports generated passwords, and logs in with the CSV password', async () => {
    const requestId = '33333333-3333-4333-8333-333333333333';
    const parsed = parseWorkbookArrayBuffer(
      workbookBytes([
        ['Roll No', 'Student Name', 'Department', 'Year', 'Password'],
        ['xlroll01', 'Excel Student', 'Computer Science Engineering', 'I Year', 'Exam2026'],
      ]),
      'roster.xlsx',
    );
    const mapping = guessRosterColumnMapping(parsed.headers);
    const imported = buildSlotRosterImport(parsed, mapping, {
      mode: 'single_slot',
      targetSlot: 1,
    });
    const issued = enrichSlotsWithPasswords([
      {
        slot_number: 1,
        exam_date: '2026-12-29',
        start_time: '09:00',
        end_time: '23:00',
        roster: imported.bySlot.get(1) ?? [],
      },
    ]);
    const student = issued[0]!.roster[0]!;
    excelIssuedPassword = student.password ?? '';
    expect(student.roll_number).toBe('XLROLL01');
    expect(student.password).toBeTruthy();
    expect(student.password).not.toBe('Exam2026');
    expect(isRejectedSharedPassword(student.password!)).toBe(false);
    expect(rosterPasswordAuthIssue(student.password!)).toBeNull();

    const csv = formatRosterCredentialsCsv(issued);
    expect(csv).toContain(student.password!);

    const saved = await persistSlotRoster({} as never, requestId, issued);
    expect(saved.saved).toBe(1);

    const row = await prisma.examSlotRosterEntry.findFirst({
      where: { facultyExamRequestId: requestId, rollNumber: 'XLROLL01' },
    });
    expect(row?.password?.startsWith('$2')).toBe(true);
    expect(await verifyPassword(student.password!, row!.password!)).toBe(true);
    expect(row?.studentName).toBe('Excel Student');
    expect(row?.department).toBe('Computer Science Engineering');
    expect(row?.year).toBe('I Year');

    const schedule = await prisma.examSchedule.create({
      data: {
        title: 'Excel roster exam',
        status: 'live',
        testId: 'excel-roster-test',
        slotNumber: 1,
        facultyExamRequestId: requestId,
        startsAt: new Date(Date.now() - 60_000),
        endsAt: new Date(Date.now() + 60 * 60_000),
        targetDepartments: ['Computer Science Engineering'],
        targetYears: ['I Year'],
      },
    });
    await prisma.examSlotRosterEntry.updateMany({
      where: { facultyExamRequestId: requestId },
      data: { scheduleId: schedule.id },
    });

    const login = await ensureRosterStudentAccount({
      rollNumber: 'xlroll01',
      password: student.password!,
    });
    expect(login.error).toBeUndefined();
    expect(login.hit?.studentName).toBe('Excel Student');
    expect(login.hit?.department).toBe('Computer Science Engineering');
    expect(login.hit?.year).toBe('I Year');
    expect(login.hit?.slotNumber).toBe(1);

    const user = await prisma.user.findFirst({ where: { rollNumber: 'XLROLL01' } });
    expect(user?.fullName).toBe('Excel Student');
    expect(user?.branch).toBe('Computer Science Engineering');
    expect(user?.academicYear).toBe('I Year');

    const portal = await buildStudentPortalFromPrisma(user!.id, user!.email);
    expect(portal.studentName).toBe('Excel Student');
    expect(portal.payload).toBeTruthy();
  });

  it('lets an existing account sign in with the current roster password', async () => {
    const user = await prisma.user.findFirst({ where: { rollNumber: 'XLROLL01' } });
    expect(user?.id).toBeTruthy();
    await prisma.user.update({
      where: { id: user!.id },
      data: { passwordHash: await hashPassword('OldAccount9') },
    });

    expect(excelIssuedPassword).toBeTruthy();

    const rejectedOld = await ensureRosterStudentAccount({
      rollNumber: 'XLROLL01',
      password: 'OldAccount9',
    });
    expect(rejectedOld.error).toBeTruthy();

    const rosterLogin = await ensureRosterStudentAccount({
      rollNumber: 'XLROLL01',
      password: excelIssuedPassword,
    });
    expect(rosterLogin.error).toBeUndefined();

    const updated = await prisma.user.findUnique({ where: { id: user!.id } });
    expect(await verifyPassword(excelIssuedPassword, updated!.passwordHash)).toBe(true);
    expect(await verifyPassword('OldAccount9', updated!.passwordHash)).toBe(false);
  });

  it('accepts either current examination password and rejects expired credentials', async () => {
    const firstPassword = generateRosterPassword();
    const secondPassword = generateRosterPassword();
    expect(firstPassword).not.toBe(secondPassword);

    const firstRequest = '44444444-4444-4444-8444-444444444444';
    const secondRequest = '55555555-5555-4555-8555-555555555555';
    await persistSlotRoster({} as never, firstRequest, [
      {
        slot_number: 1,
        exam_date: '2026-12-29',
        start_time: '09:00',
        end_time: '23:00',
        roster: [
          {
            roll_number: 'MULTIROLL1',
            student_name: 'Multi Exam Student',
            branch: 'CSE',
            academic_year: 'II Year',
            password: firstPassword,
          },
        ],
      },
    ]);
    await persistSlotRoster({} as never, secondRequest, [
      {
        slot_number: 2,
        exam_date: '2026-12-29',
        start_time: '09:00',
        end_time: '23:00',
        roster: [
          {
            roll_number: 'MULTIROLL1',
            student_name: 'Multi Exam Student',
            branch: 'CSE',
            academic_year: 'II Year',
            password: secondPassword,
          },
        ],
      },
    ]);

    const firstSchedule = await prisma.examSchedule.create({
      data: {
        title: 'First assignment',
        status: 'live',
        testId: 'multi-exam-1',
        slotNumber: 1,
        facultyExamRequestId: firstRequest,
        startsAt: new Date(Date.now() - 60_000),
        endsAt: new Date(Date.now() + 60 * 60_000),
      },
    });
    const secondSchedule = await prisma.examSchedule.create({
      data: {
        title: 'Second assignment',
        status: 'live',
        testId: 'multi-exam-2',
        slotNumber: 2,
        facultyExamRequestId: secondRequest,
        startsAt: new Date(Date.now() - 60_000),
        endsAt: new Date(Date.now() + 60 * 60_000),
      },
    });
    await prisma.examSlotRosterEntry.updateMany({
      where: { facultyExamRequestId: firstRequest },
      data: { scheduleId: firstSchedule.id },
    });
    await prisma.examSlotRosterEntry.updateMany({
      where: { facultyExamRequestId: secondRequest },
      data: { scheduleId: secondSchedule.id },
    });

    const firstLogin = await ensureRosterStudentAccount({
      rollNumber: 'MULTIROLL1',
      password: firstPassword,
    });
    const secondLogin = await ensureRosterStudentAccount({
      rollNumber: 'MULTIROLL1',
      password: secondPassword,
    });
    expect(firstLogin.error).toBeUndefined();
    expect(secondLogin.error).toBeUndefined();

    await prisma.examSchedule.update({
      where: { id: firstSchedule.id },
      data: { status: 'ended', endsAt: new Date(Date.now() - 1_000) },
    });

    const expired = await ensureRosterStudentAccount({
      rollNumber: 'MULTIROLL1',
      password: firstPassword,
    });
    expect(expired.error).toMatch(/Incorrect roster password|no current exam roster credential/);

    const stillCurrent = await ensureRosterStudentAccount({
      rollNumber: 'MULTIROLL1',
      password: secondPassword,
    });
    expect(stillCurrent.error).toBeUndefined();
    expect(stillCurrent.hit?.scheduleId).toBe(secondSchedule.id);
  });

  it('rejects invalid and shared passwords', async () => {
    const wrong = await ensureRosterStudentAccount({
      rollNumber: 'MULTIROLL1',
      password: 'WrongPass9',
    });
    expect(wrong.error).toMatch(/Incorrect roster password/);

    const shared = await ensureRosterStudentAccount({
      rollNumber: 'MULTIROLL1',
      password: 'Exam2026',
    });
    expect(shared.error).toMatch(/not valid/);
  });

  it('reissues rejected roster passwords without deleting students or examinations', async () => {
    const requestId = '66666666-6666-4666-8666-666666666666';
    const schedule = await prisma.examSchedule.create({
      data: {
        title: 'Reissue exam',
        status: 'live',
        testId: 'reissue-exam',
        slotNumber: 1,
        facultyExamRequestId: requestId,
        startsAt: new Date(Date.now() - 60_000),
        endsAt: new Date(Date.now() + 60 * 60_000),
      },
    });
    const rejectedHash = await hashPassword('Exam2026');
    await prisma.examSlotRosterEntry.create({
      data: {
        facultyExamRequestId: requestId,
        scheduleId: schedule.id,
        slotNumber: 1,
        rollNumber: 'REISSUE01',
        studentName: 'Reissue Student',
        department: 'CSE',
        year: 'III Year',
        password: rejectedHash,
      },
    });
    const user = await prisma.user.create({
      data: {
        email: 'reissue01@student.ramachandra.edu',
        rollNumber: 'REISSUE01',
        fullName: 'Reissue Student',
        passwordHash: rejectedHash,
        branch: 'CSE',
        academicYear: 'III Year',
        userRole: 'student',
      },
    });

    const beforeStudents = await prisma.user.count({ where: { rollNumber: 'REISSUE01' } });
    const beforeSchedules = await prisma.examSchedule.count({ where: { id: schedule.id } });
    const result = await reissueRejectedRosterCredentials({ facultyExamRequestId: requestId });
    expect(result.reissued).toBe(1);
    expect(result.csv).toContain('REISSUE01');
    const issuedPassword = result.credentials[0]!.password;
    expect(issuedPassword).not.toBe('Exam2026');
    expect(isRejectedSharedPassword(issuedPassword)).toBe(false);

    const roster = await prisma.examSlotRosterEntry.findFirst({
      where: { rollNumber: 'REISSUE01' },
    });
    expect(roster?.studentName).toBe('Reissue Student');
    expect(await verifyPassword(issuedPassword, roster!.password!)).toBe(true);
    expect(await prisma.user.count({ where: { rollNumber: 'REISSUE01' } })).toBe(beforeStudents);
    expect(await prisma.examSchedule.count({ where: { id: schedule.id } })).toBe(beforeSchedules);

    const blocked = await ensureRosterStudentAccount({
      rollNumber: 'REISSUE01',
      password: 'Exam2026',
    });
    expect(blocked.error).toBeTruthy();

    const login = await ensureRosterStudentAccount({
      rollNumber: 'REISSUE01',
      password: issuedPassword,
    });
    expect(login.error).toBeUndefined();
    expect(login.hit?.studentName).toBe('Reissue Student');

    const updated = await prisma.user.findUnique({ where: { id: user.id } });
    expect(await verifyPassword(issuedPassword, updated!.passwordHash)).toBe(true);
  });
});
