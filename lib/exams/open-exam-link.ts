import { randomBytes, randomUUID } from 'crypto';
import { prisma } from '@/lib/prisma';
import { studentAuthEmail } from '@/lib/college-auth';
import { DEPARTMENTS, ACADEMIC_YEARS } from '@/lib/college-brand';
import { normalizeRoll } from '@/lib/exam-schedule-slots';
import { hashPassword } from '@/lib/password';
import { studentTakeUrlForTestId } from '@/lib/exam-builder/elevatex-exam';
import { academicYearsMatch } from '@/lib/academic-year-match';
import * as XLSX from 'xlsx';

/** Keep in sync with `DSA_HARD_OPEN_PREFIX` in dsa-hard-open.ts (no circular import). */
const DSA_HARD_OPEN_PREFIX = 'dsa_hard_open:';

function isDsaHardOpenPublishedId(testId: string | null | undefined): boolean {
  return Boolean(testId && testId.startsWith(DSA_HARD_OPEN_PREFIX));
}

function examIdFromDsaHardPublishedId(testId: string): string | null {
  if (!isDsaHardOpenPublishedId(testId)) return null;
  return testId.slice(DSA_HARD_OPEN_PREFIX.length) || null;
}

export function newOpenLinkToken(): string {
  return randomBytes(16).toString('hex');
}

export function openJoinPath(token: string): string {
  return `/join/${token}`;
}

export function resolveOpenLinkPassword(stored: string | null | undefined): string {
  const value = stored?.trim() ?? '';
  if (!value) {
    throw new Error('This open exam has no issued password.');
  }
  return value;
}

export type OpenExamPublicInfo = {
  title: string;
  duration: number;
  defaultPassword: string;
  token: string;
  kind: 'exam' | 'dsa_hard_open';
  yearRestriction: 'IV Year' | null;
};

export async function getOpenExamByToken(token: string): Promise<OpenExamPublicInfo | null> {
  const exam = await prisma.exam.findUnique({
    where: { openLinkToken: token },
    select: {
      title: true,
      duration: true,
      openLinkEnabled: true,
      openLinkPassword: true,
      publishedTestId: true,
      status: true,
      endTime: true,
    },
  });
  if (!exam?.openLinkEnabled || !exam.publishedTestId) return null;
  if (exam.status === 'ended' || exam.endTime.getTime() <= Date.now()) return null;
  const isDsaHard = isDsaHardOpenPublishedId(exam.publishedTestId);
  return {
    title: exam.title,
    duration: exam.duration,
    kind: isDsaHard ? 'dsa_hard_open' : 'exam',
    yearRestriction: isDsaHard ? 'IV Year' : null,
    defaultPassword: resolveOpenLinkPassword(exam.openLinkPassword),
    token,
  };
}

export type JoinOpenExamResult = {
  takeUrl: string;
  rollNumber: string;
  userId: string;
  /** Set for DSA hard open-link exams so the join API can lock the session. */
  openCodingExamId?: string;
  durationMinutes?: number;
};

export async function joinOpenExam(input: {
  token: string;
  rollNumber: string;
  password: string;
  branch: string;
  year: string;
}): Promise<JoinOpenExamResult> {
  const rollNumber = normalizeRoll(input.rollNumber);
  const branch = input.branch.trim();
  const year = input.year.trim();
  const password = input.password;

  if (!rollNumber) throw new Error('Roll number is required.');
  if (!DEPARTMENTS.includes(branch as (typeof DEPARTMENTS)[number])) {
    throw new Error('Select a valid department / branch.');
  }
  if (!ACADEMIC_YEARS.includes(year as (typeof ACADEMIC_YEARS)[number])) {
    throw new Error('Select a valid academic year.');
  }

  const exam = await prisma.exam.findUnique({
    where: { openLinkToken: input.token },
    select: {
      id: true,
      title: true,
      duration: true,
      openLinkEnabled: true,
      openLinkPassword: true,
      publishedTestId: true,
      facultyExamRequestId: true,
      status: true,
      endTime: true,
    },
  });
  if (!exam?.openLinkEnabled || !exam.publishedTestId) {
    throw new Error('This open exam link is not active.');
  }
  if (exam.status === 'ended' || exam.endTime.getTime() <= Date.now()) {
    throw new Error('This open exam has ended.');
  }

  const dsaHard = isDsaHardOpenPublishedId(exam.publishedTestId);
  if (dsaHard && !academicYearsMatch(year, 'IV Year')) {
    throw new Error('This coding open link is for IV Year (4th year) students only.');
  }

  const { verifyRosterPassword } = await import('@/lib/auth/student-roster-gate');
  const roster = await verifyRosterPassword(rollNumber, password);
  if (!roster) {
    throw new Error('Use the roll number and password issued with your exam roster.');
  }

  const email = studentAuthEmail(rollNumber);
  const existing = await prisma.user.findFirst({
    where: {
      OR: [{ rollNumber }, { rollNumber: rollNumber.replace(/\s+/g, '') }, { email }],
    },
  });

  const passwordHash = roster.passwordHash || (await hashPassword(password));
  const user = existing
    ? await prisma.user.update({
        where: { id: existing.id },
        data: {
          rollNumber,
          branch,
          academicYear: year,
          userRole: 'student',
          passwordHash,
        },
      })
    : await prisma.user.create({
        data: {
          email,
          passwordHash,
          rollNumber,
          fullName: rollNumber,
          branch,
          academicYear: year,
          userRole: 'student',
        },
      });

  await prisma.examOpenLinkEntry.upsert({
    where: {
      examId_rollNumber: { examId: exam.id, rollNumber },
    },
    create: {
      examId: exam.id,
      rollNumber,
      branch,
      year,
      userId: user.id,
    },
    update: {
      branch,
      year,
      userId: user.id,
    },
  });

  // Open-link join never adds a student who is not already on the exam roster.

  // Use inlined helpers only — never re-import dsa-hard-open here (circular import + duplicate bindings).
  const hardExamId = examIdFromDsaHardPublishedId(exam.publishedTestId);

  return {
    takeUrl:
      hardExamId != null
        ? `/open-coding/${hardExamId}`
        : studentTakeUrlForTestId(exam.publishedTestId),
    rollNumber,
    userId: user.id,
    openCodingExamId: hardExamId ?? undefined,
    durationMinutes: exam.duration,
  };
}

export async function listOpenLinkEntries(examId: string) {
  return prisma.examOpenLinkEntry.findMany({
    where: { examId },
    orderBy: { createdAt: 'asc' },
  });
}

/** Open-link exams stay hidden on the student portal until the student joins via the public URL. */
export async function getOpenLinkRequestVisibility(rollNumber: string | null | undefined): Promise<{
  openLinkRequestIds: Set<string>;
  joinedOpenLinkRequestIds: Set<string>;
}> {
  const exams = await prisma.exam.findMany({
    where: { openLinkEnabled: true, facultyExamRequestId: { not: null } },
    select: { id: true, facultyExamRequestId: true },
    take: 500,
  });
  const openLinkRequestIds = new Set(
    exams
      .map((exam) => exam.facultyExamRequestId)
      .filter((id): id is string => Boolean(id)),
  );
  const joinedOpenLinkRequestIds = new Set<string>();
  const roll = rollNumber ? normalizeRoll(rollNumber) : '';
  if (roll && exams.length) {
    const entries = await prisma.examOpenLinkEntry.findMany({
      where: {
        rollNumber: roll,
        examId: { in: exams.map((exam) => exam.id) },
      },
      select: { examId: true },
    });
    const requestByExamId = new Map(
      exams.map((exam) => [exam.id, exam.facultyExamRequestId] as const),
    );
    for (const entry of entries) {
      const requestId = requestByExamId.get(entry.examId);
      if (requestId) joinedOpenLinkRequestIds.add(requestId);
    }
  }
  return { openLinkRequestIds, joinedOpenLinkRequestIds };
}

export function studentMaySeeOpenLinkExam(
  requestId: string | null | undefined,
  openLinkRequestIds: Set<string>,
  joinedOpenLinkRequestIds: Set<string>,
): boolean {
  if (!requestId || !openLinkRequestIds.has(requestId)) return true;
  return joinedOpenLinkRequestIds.has(requestId);
}

export function openLinkEntriesToXlsxBuffer(
  examTitle: string,
  defaultPassword: string,
  rows: { rollNumber: string; branch: string; year: string; createdAt: Date }[],
): Buffer {
  const sheet = rows.map((row, index) => ({
    '#': index + 1,
    'Roll number': row.rollNumber,
    Branch: row.branch,
    Year: row.year,
    'Joined at': row.createdAt.toISOString(),
    'Default password': defaultPassword,
    Exam: examTitle,
  }));
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(
    sheet.length
      ? sheet
      : [
          {
            '#': '',
            'Roll number': '',
            Branch: '',
            Year: '',
            'Joined at': '',
            'Default password': defaultPassword,
            Exam: examTitle,
          },
        ],
  );
  XLSX.utils.book_append_sheet(wb, ws, 'Open link joins');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}
