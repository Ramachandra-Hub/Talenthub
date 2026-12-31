import { randomBytes, randomUUID } from 'crypto';
import { prisma } from '@/lib/prisma';
import { studentAuthEmail } from '@/lib/college-auth';
import { normalizeRoll } from '@/lib/exam-schedule-slots';
import { hashPassword } from '@/lib/password';
import { studentTakeUrlForTestId } from '@/lib/exam-builder/elevatex-exam';
import { isElevateXTestId } from '@/lib/elevatex';
import { academicYearsMatch } from '@/lib/academic-year-match';
import * as XLSX from 'xlsx';
import { retakeBranchesForExam } from '@/lib/elevatex/open-link-retake';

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

function openTokenWhere(token: string) {
  return {
    OR: [{ openLinkToken: token }, { openLinkNoCameraToken: token }],
  };
}

/** Camera is waived only when the student opened the separate no-camera token. */
export function cameraRequiredForOpenToken(
  noCameraToken: string | null | undefined,
  token: string,
): boolean {
  return !noCameraToken || noCameraToken !== token;
}

export function resolveOpenLinkPassword(stored: string | null | undefined): string {
  return stored?.trim() ?? '';
}

export type OpenExamPublicInfo = {
  title: string;
  duration: number;
  defaultPassword: string;
  token: string;
  kind: 'exam' | 'dsa_hard_open' | 'elevatex';
  yearRestriction: 'IV Year' | null;
  guestJoin: boolean;
  cameraRequired: boolean;
  /** Description of an uploaded paper. Absent for the built-in paper. */
  paperSummary?: string;
  startsAt?: string;
  /** Branches whose students may write this exam a second time. */
  retakeBranches?: readonly string[];
};

export async function getOpenExamByToken(token: string): Promise<OpenExamPublicInfo | null> {
  const exam = await prisma.exam.findFirst({
    where: openTokenWhere(token),
    select: {
      id: true,
      title: true,
      duration: true,
      openLinkEnabled: true,
      openLinkPassword: true,
      openLinkNoCameraToken: true,
      publishedTestId: true,
      status: true,
      endTime: true,
      startTime: true,
      facultyExamRequestId: true,
    },
  });
  if (!exam?.openLinkEnabled || !exam.publishedTestId) return null;
  if (exam.status === 'ended' || exam.endTime.getTime() <= Date.now()) return null;
  const isDsaHard = isDsaHardOpenPublishedId(exam.publishedTestId);
  const elevatex = !isDsaHard && isElevateXTestId(exam.publishedTestId);
  let paperSummary: string | undefined;
  if (elevatex && exam.facultyExamRequestId) {
    const request = await prisma.facultyExamRequest.findUnique({
      where: { id: exam.facultyExamRequestId },
      select: { topic: true },
    });
    const { parseElevateXExamConfig } = await import('@/lib/placement/elevatex-exam-config');
    const custom = parseElevateXExamConfig(request?.topic)?.customPaper;
    if (custom) paperSummary = (await import('@/lib/exams/custom-open-paper')).customPaperSummary(custom);
  }
  const retakeBranches = elevatex ? retakeBranchesForExam(exam.id) : null;
  return {
    ...(paperSummary ? { paperSummary } : {}),
    ...(retakeBranches ? { retakeBranches } : {}),
    startsAt: exam.startTime?.toISOString(),
    title: exam.title,
    duration: exam.duration,
    kind: isDsaHard ? 'dsa_hard_open' : elevatex ? 'elevatex' : 'exam',
    yearRestriction: isDsaHard ? 'IV Year' : null,
    guestJoin: !isDsaHard,
    cameraRequired: isDsaHard || cameraRequiredForOpenToken(exam.openLinkNoCameraToken, token),
    defaultPassword: resolveOpenLinkPassword(exam.openLinkPassword),
    token,
  };
}

export async function findOpenLinkMembership(userId: string, requestId: string) {
  const exam = await prisma.exam.findFirst({
    // Students who were mid-exam when an admin ended it can still hand in their answers.
    where: {
      facultyExamRequestId: requestId,
      OR: [{ openLinkEnabled: true }, { status: 'ended', openLinkToken: { not: null } }],
    },
    select: { id: true, openLinkEnabled: true },
  });
  if (!exam) return null;
  const entry = await prisma.examOpenLinkEntry.findFirst({
    where: { examId: exam.id, userId },
    select: { rollNumber: true, fullName: true, email: true, branch: true, year: true, cameraRequired: true },
  });
  if (!entry) return null;
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { fullName: true } });
  return {
    examId: exam.id,
    requestId,
    scheduleId: null,
    slotNumber: null,
    studentName: entry.fullName?.trim() || user?.fullName || null,
    department: entry.branch,
    year: entry.year,
    hallTicket: entry.rollNumber,
    email: entry.email,
    branch: entry.branch,
    cameraRequired: entry.cameraRequired !== false,
    closed: !exam.openLinkEnabled,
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
  rollNumber?: string;
  password?: string;
  fullName?: string;
  email?: string;
  branch?: string;
  year?: string;
}): Promise<JoinOpenExamResult> {
  const examPeek = await prisma.exam.findFirst({
    where: openTokenWhere(input.token),
    select: { publishedTestId: true, openLinkEnabled: true },
  });
  if (examPeek?.openLinkEnabled && !isDsaHardOpenPublishedId(examPeek.publishedTestId)) {
    return joinOpenLinkGuest(input);
  }
  return joinRosterOpenExam(input);
}

async function joinOpenLinkGuest(input: {
  token: string;
  rollNumber?: string;
  fullName?: string;
  email?: string;
  branch?: string;
  year?: string;
}): Promise<JoinOpenExamResult> {
  const {
    validateOpenLinkGuest,
    guestRollForEmail,
    guestAuthEmail,
    guestPasswordHashSeed,
    normalizeGuestEmail,
    normalizeGuestRoll,
  } = await import('@/lib/exams/open-link-guest');
  const details = {
    fullName: input.fullName ?? '',
    rollNumber: input.rollNumber ?? '',
    branch: input.branch ?? '',
    year: input.year ?? '',
    email: input.email ?? '',
  };
  const invalid = validateOpenLinkGuest(details);
  if (invalid) throw new Error(invalid);

  const exam = await prisma.exam.findFirst({
    where: openTokenWhere(input.token),
    select: {
      id: true,
      duration: true,
      openLinkEnabled: true,
      openLinkNoCameraToken: true,
      publishedTestId: true,
      facultyExamRequestId: true,
      status: true,
      endTime: true,
      startTime: true,
    },
  });
  if (!exam?.openLinkEnabled || !exam.publishedTestId || !exam.facultyExamRequestId) {
    throw new Error('This open exam link is not active.');
  }
  const cameraRequired = cameraRequiredForOpenToken(exam.openLinkNoCameraToken, input.token);
  const now = Date.now();
  if (exam.status === 'ended' || exam.endTime.getTime() <= now) throw new Error('This open exam has ended.');
  if (exam.startTime.getTime() > now) throw new Error('This open exam has not started yet.');

  const schedule = await prisma.examSchedule.findFirst({
    where: { facultyExamRequestId: exam.facultyExamRequestId },
    orderBy: { createdAt: 'desc' },
    select: { id: true, status: true, startsAt: true, endsAt: true },
  });
  if (!schedule) throw new Error('This examination is not open now.');
  const startsAt = schedule.startsAt?.getTime() ?? 0;
  const windowOpen = startsAt <= now && (!schedule.endsAt || schedule.endsAt.getTime() > now);
  if (!windowOpen || schedule.status === 'ended' || schedule.status === 'cancelled') {
    throw new Error('This examination is not open now.');
  }
  if (schedule.status !== 'live') {
    await prisma.examSchedule.update({
      where: { id: schedule.id },
      data: { status: 'live' },
    });
  }

  const email = normalizeGuestEmail(details.email);
  const collegeRoll = normalizeGuestRoll(details.rollNumber);
  const loginRoll = guestRollForEmail(email);
  const authEmail = guestAuthEmail(loginRoll);
  const existing = await prisma.user.findFirst({ where: { OR: [{ rollNumber: loginRoll }, { email: authEmail }] } });
  if (existing && retakeBranchesForExam(exam.id)) {
    // The branch decides who gets a second attempt, so it is fixed once the exam has started.
    const started = await prisma.testAttempt.findFirst({
      where: { userId: existing.id, scheduleId: schedule.id },
      select: { answers: true },
    });
    if (started) {
      const snap = (started.answers as { __openLinkStudent?: { branch?: string | null } } | null)?.__openLinkStudent;
      const joined = await prisma.examOpenLinkEntry.findFirst({ where: { examId: exam.id, userId: existing.id }, select: { branch: true } });
      details.branch = snap?.branch || joined?.branch || details.branch;
    }
  }
  const passwordHash = existing?.passwordHash || (await hashPassword(guestPasswordHashSeed()));
  const fullName = details.fullName.trim();
  const user = existing
    ? await prisma.user.update({
        where: { id: existing.id },
        data: {
          fullName,
          branch: details.branch,
          academicYear: details.year,
          userRole: 'student',
        },
      })
    : await prisma.user.create({
        data: {
          email: authEmail,
          passwordHash,
          rollNumber: loginRoll,
          fullName,
          branch: details.branch,
          academicYear: details.year,
          userRole: 'student',
        },
      });

  const entryData = {
    rollNumber: collegeRoll,
    fullName,
    email,
    branch: details.branch,
    year: details.year,
    userId: user.id,
    cameraRequired,
  };
  const prior =
    (await prisma.examOpenLinkEntry.findFirst({ where: { examId: exam.id, userId: user.id } })) ??
    (await prisma.examOpenLinkEntry.findFirst({ where: { examId: exam.id, rollNumber: loginRoll } })) ??
    (await prisma.examOpenLinkEntry.findFirst({ where: { examId: exam.id, rollNumber: collegeRoll } })) ??
    (await prisma.examOpenLinkEntry.findFirst({ where: { examId: exam.id, email } }));
  const rollOwner = await prisma.examOpenLinkEntry.findUnique({
    where: { examId_rollNumber: { examId: exam.id, rollNumber: collegeRoll } },
  });
  if (rollOwner && rollOwner.userId && rollOwner.userId !== user.id) {
    throw new Error('This roll number has already joined this exam.');
  }
  if (prior && prior.userId && prior.userId !== user.id && prior.rollNumber === collegeRoll) {
    throw new Error('This roll number has already joined this exam.');
  }
  const emailOwner =
    prior?.email === email
      ? prior
      : await prisma.examOpenLinkEntry.findFirst({
          where: { examId: exam.id, email },
        });
  if (emailOwner && emailOwner.userId && emailOwner.userId !== user.id) {
    throw new Error('This email has already joined this exam.');
  }

  try {
    if (prior && (!prior.userId || prior.userId === user.id || prior.rollNumber === loginRoll)) {
      await prisma.examOpenLinkEntry.update({
        where: { id: prior.id },
        data: entryData,
      });
    } else if (rollOwner && (!rollOwner.userId || rollOwner.userId === user.id)) {
      await prisma.examOpenLinkEntry.update({
        where: { id: rollOwner.id },
        data: entryData,
      });
    } else {
      await prisma.examOpenLinkEntry.create({
        data: { examId: exam.id, ...entryData },
      });
    }
  } catch (err) {
    const code = err && typeof err === 'object' && 'code' in err ? String((err as { code?: string }).code) : '';
    if (code === 'P2002') throw new Error('This roll number has already joined this exam.');
    throw err;
  }

  return {
    takeUrl: `/placement/assessment?scheduleId=${schedule.id}`,
    rollNumber: loginRoll,
    userId: user.id,
    durationMinutes: exam.duration,
  };
}

async function joinRosterOpenExam(input: {
  token: string;
  rollNumber?: string;
  password?: string;
  branch?: string;
  year?: string;
}): Promise<JoinOpenExamResult> {
  const rollNumber = normalizeRoll(input.rollNumber ?? '');
  const password = input.password ?? '';

  if (!rollNumber) throw new Error('Roll number is required.');

  const exam = await prisma.exam.findFirst({
    where: openTokenWhere(input.token),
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

  const { verifyRosterPassword } = await import('@/lib/auth/student-roster-gate');
  const roster = await verifyRosterPassword(rollNumber, password);
  if (!roster) {
    throw new Error('Use the roll number and password issued with your exam roster.');
  }

  const branch = roster.department?.trim() || '';
  const year = roster.year?.trim() || '';
  if (dsaHard && !academicYearsMatch(year, 'IV Year')) {
    throw new Error('This coding open link is for IV Year (4th year) students only.');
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
          branch: branch || existing.branch,
          academicYear: year || existing.academicYear,
          fullName: existing.fullName || roster.studentName || rollNumber,
          userRole: 'student',
          passwordHash,
        },
      })
    : await prisma.user.create({
        data: {
          email,
          passwordHash,
          rollNumber,
          fullName: roster.studentName?.trim() || rollNumber,
          branch: branch || null,
          academicYear: year || null,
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
      fullName: user.fullName,
      branch,
      year,
      userId: user.id,
    },
    update: {
      fullName: user.fullName,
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
export async function getOpenLinkRequestVisibility(
  rollNumber: string | null | undefined,
  userId?: string | null,
): Promise<{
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
  if ((roll || userId) && exams.length) {
    const entries = await prisma.examOpenLinkEntry.findMany({
      where: {
        examId: { in: exams.map((exam) => exam.id) },
        OR: [
          ...(roll ? [{ rollNumber: roll }] : []),
          ...(userId ? [{ userId }] : []),
        ],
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
  rows: {
    rollNumber: string;
    branch: string;
    year: string;
    createdAt: Date;
    fullName?: string | null;
    email?: string | null;
    earnedMarks?: number | null;
    totalMarks?: number | null;
    percentage?: number | null;
    submittedAt?: Date | null;
    gradingPending?: boolean;
  }[],
): Buffer {
  const sheet = rows.map((row, index) => ({
    '#': index + 1,
    Name: row.fullName ?? '',
    Email: row.email ?? '',
    'Roll number': row.rollNumber,
    Branch: row.branch,
    Year: row.year,
    'Joined at': row.createdAt.toISOString(),
    'Marks earned': row.earnedMarks ?? '',
    'Total marks': row.totalMarks ?? '',
    Percentage: row.percentage ?? '',
    'Submitted at': row.submittedAt ? row.submittedAt.toISOString() : '',
    Exam: examTitle,
    Status: row.gradingPending ? 'Programs still being graded' : row.submittedAt ? 'Final' : '',
  }));
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(
    sheet.length
      ? sheet
      : [
          {
            '#': '',
            Name: '',
            Email: '',
            'Roll number': '',
            Branch: '',
            Year: '',
            'Joined at': '',
            'Marks earned': '',
            'Total marks': '',
            Percentage: '',
            'Submitted at': '',
            Exam: examTitle,
          },
        ],
  );
  XLSX.utils.book_append_sheet(wb, ws, 'Open link joins');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}
