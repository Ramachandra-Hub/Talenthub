import type { DbServiceClient } from '@/lib/db/get-db-service';
import { academicYearInList } from '@/lib/academic-year-match';
import { studentTakeUrlForTestId } from '@/lib/exam-builder/elevatex-exam';
import { isElevateXTestId } from '@/lib/elevatex';
import type { StudentEvaloraModule } from '@/lib/evalora/module-schedule';
import {
  isScheduleWindowOpen,
  scheduleEndMs,
  type ExamScheduleRow,
  type StudentExamSchedule,
} from '@/lib/exam-schedule';
import { findStudentSlotAssignment } from '@/lib/exam-schedule-slots';
import { loadRosterMemberships } from '@/lib/exams/roster-membership';
import { pickRosterSchedule } from '@/lib/exams/roster-window';
import { parseTargetStringArray } from '@/lib/targeting-parse';
import {
  resolveStudentExamDescription,
  sanitizeStudentExamTopic,
  sanitizeStudentFacingText,
} from '@/lib/placement/elevatex-exam-config';

export type ApprovedExamRequest = {
  id: string;
  title: string;
  topic: string | null;
  description: string | null;
  duration_minutes: number;
  target_years: unknown;
  target_branches: unknown;
  published_test_id: string;
  department: string;
  schedule_slots_json?: unknown;
  uses_slot_scheduling?: boolean;
};

export type StudentRosterAssignments = Map<
  string,
  { slot_number: number; student_name: string | null; branch?: string; year?: string }
>;

/** Every exam whose roster contains this roll. The slot value is informational only. */
export async function loadStudentSlotAssignmentsByRoll(
  _admin: DbServiceClient,
  rollNumber: string,
): Promise<StudentRosterAssignments> {
  const out: StudentRosterAssignments = new Map();
  for (const row of await loadRosterMemberships(rollNumber)) {
    if (!row.requestId || out.has(row.requestId)) continue;
    out.set(row.requestId, {
      slot_number: row.slotNumber ?? 1,
      student_name: row.studentName ?? null,
      branch: row.department ?? undefined,
      year: row.year ?? undefined,
    });
  }
  return out;
}

export type PortalScheduleVisibility = 'live' | 'upcoming' | 'hidden';

/** Admin marked live → show on portal; Start stays gated by isScheduleWindowOpen. */
export function portalVisibilityForSchedule(
  schedule: Pick<ExamScheduleRow, 'status' | 'starts_at' | 'ends_at'>,
  now = Date.now(),
): PortalScheduleVisibility {
  if (schedule.status === 'ended') return 'hidden';
  const end = scheduleEndMs(schedule.ends_at);
  if (end !== null && now > end) return 'hidden';

  if (schedule.status === 'live') return 'live';

  // Keep a rostered paper visible after its start time until the window ends.
  // Start stays gated separately until the examination cell marks the slot live.
  if (schedule.status === 'scheduled') {
    return 'upcoming';
  }

  return 'hidden';
}

export function yearAllowedForRosterStudent(
  request: ApprovedExamRequest,
  studentYear: string | null | undefined,
  rosterYear?: string,
): boolean {
  const years = parseTargetStringArray(request.target_years);
  const effectiveYear = (rosterYear ?? studentYear ?? '').trim();
  if (!years.length) return true;
  if (!effectiveYear) return true;
  return academicYearInList(effectiveYear, years);
}

/** One published faculty exam per student — prefer open over upcoming. */
export function dedupeFacultyExamSchedules(exams: StudentExamSchedule[]): StudentExamSchedule[] {
  const byKey = new Map<string, StudentExamSchedule>();

  const rank = (exam: StudentExamSchedule): number => {
    if (exam.kind === 'live' && isScheduleWindowOpen(exam)) return 4;
    if (exam.kind === 'live') return 3;
    if (exam.kind === 'upcoming') return 2;
    return 1;
  };

  for (const exam of exams) {
    const reqId = exam.faculty_exam_request_id;
    const key = reqId ? `req:${reqId}` : `test:${exam.test_id}`;

    const prev = byKey.get(key);
    if (!prev || rank(exam) > rank(prev)) {
      byKey.set(key, exam);
    }
  }

  return Array.from(byKey.values());
}

/** Hide legacy Evalora module rows when the same exam is already shown via faculty schedule. */
export function filterEvaloraCoveredByFaculty(
  evalora: StudentEvaloraModule[],
  faculty: StudentExamSchedule[],
): StudentEvaloraModule[] {
  const facultyTestIds = new Set(faculty.map((f) => String(f.test_id ?? '')));
  return evalora.filter((mod) => {
    if (mod.module_key === 'placement_full') {
      return ![...facultyTestIds].some((id) => isElevateXTestId(id));
    }
    return true;
  });
}

export function buildStudentExamScheduleCard(
  schedule: ExamScheduleRow,
  request: ApprovedExamRequest,
  visibility: PortalScheduleVisibility,
  extras?: { duration_minutes?: number; topic?: string | null },
  department?: string | null,
): StudentExamSchedule {
  const testId = String(request.published_test_id);
  const topic = sanitizeStudentExamTopic(extras?.topic ?? request.topic ?? null, department);
  const description = resolveStudentExamDescription(
    schedule.description ?? request.description,
    extras?.topic ?? request.topic ?? null,
    department,
  );
  const title =
    sanitizeStudentFacingText(request.title?.trim() || schedule.title, department) ||
    schedule.title;

  return {
    ...schedule,
    title,
    description,
    kind: visibility === 'live' ? 'live' : 'upcoming',
    take_url: studentTakeUrlForTestId(testId),
    duration_minutes: extras?.duration_minutes ?? request.duration_minutes ?? null,
    topic,
  };
}

export async function buildRosterFirstStudentExams(input: {
  admin: DbServiceClient;
  rollNumber: string;
  schedules: ExamScheduleRow[];
  approvedRequests: ApprovedExamRequest[];
  department: string | null;
  year: string | null;
  extras: Map<string, { duration_minutes?: number; topic?: string | null }>;
  now?: number;
  assignments?: StudentRosterAssignments;
}): Promise<{
  facultyLive: StudentExamSchedule[];
  facultyUpcoming: StudentExamSchedule[];
  evaloraLive: StudentEvaloraModule[];
  evaloraUpcoming: StudentEvaloraModule[];
}> {
  const now = input.now ?? Date.now();
  const assignments =
    input.assignments ?? (await loadStudentSlotAssignmentsByRoll(input.admin, input.rollNumber));

  const cards: Array<{ card: StudentExamSchedule; testKey: string; created: number }> = [];

  for (const requestId of assignments.keys()) {
    const request = input.approvedRequests.find((r) => String(r.id) === requestId);
    if (!request?.published_test_id) continue;

    const related = input.schedules.filter(
      (s) => String(s.faculty_exam_request_id ?? '') === requestId,
    );
    const mySchedule = pickRosterSchedule(related, now);
    if (!mySchedule) continue;

    const visibility = portalVisibilityForSchedule(mySchedule, now);
    if (visibility === 'hidden') continue;

    const card = buildStudentExamScheduleCard(
      mySchedule,
      request,
      visibility,
      input.extras.get(requestId),
      input.department,
    );
    card.slot_number = null;
    if (/^\d+ students · max \d+$/.test(card.notice ?? '')) card.notice = null;
    cards.push({
      card,
      testKey: String(request.published_test_id),
      created: new Date(mySchedule.created_at ?? 0).getTime() || 0,
    });
  }

  // One live card per test; prefer an open window, then the newest exam.
  const rank = (c: StudentExamSchedule) => (isScheduleWindowOpen(c, now) ? 1 : 0);
  cards.sort((a, b) => rank(b.card) - rank(a.card) || b.created - a.created);
  const liveByTest = new Map<string, StudentExamSchedule>();
  for (const c of cards) {
    if (c.card.kind === 'live' && !liveByTest.has(c.testKey)) liveByTest.set(c.testKey, c.card);
  }

  return {
    facultyLive: Array.from(liveByTest.values()),
    facultyUpcoming: dedupeFacultyExamSchedules(
      cards.filter((c) => c.card.kind !== 'live').map((c) => c.card),
    ),
    evaloraLive: [],
    evaloraUpcoming: [],
  };
}

/** Resolve profile year/branch from roster when login profile is incomplete. */
export function inferProfileFromRosterAssignments(
  assignments: Map<string, { branch?: string; year?: string }>,
  department: string | null,
  year: string | null,
): { department: string; year: string } {
  let dept = department?.trim() || '';
  let yr = year?.trim() || '';

  for (const a of assignments.values()) {
    if (!dept && a.branch?.trim()) dept = a.branch.trim();
    if (!yr && a.year?.trim()) yr = a.year.trim();
  }

  if (!dept) dept = 'All departments';
  if (!yr) yr = 'III Year';

  return { department: dept, year: yr };
}

export async function findStudentSlotAssignmentForRequest(
  admin: DbServiceClient,
  requestId: string,
  rollNumber: string,
): Promise<{ slot_number: number; student_name: string | null } | null> {
  const map = await loadStudentSlotAssignmentsByRoll(admin, rollNumber);
  const hit = map.get(requestId);
  if (!hit) return null;
  return { slot_number: hit.slot_number, student_name: hit.student_name };
}

export { isScheduleWindowOpen, findStudentSlotAssignment };

export function sanitizeStudentExamScheduleForResponse(
  exam: StudentExamSchedule,
  department?: string | null,
): StudentExamSchedule {
  const rawTopic = exam.topic ?? null;
  return {
    ...exam,
    title: sanitizeStudentFacingText(exam.title, department) ?? exam.title,
    description: resolveStudentExamDescription(exam.description, rawTopic, department),
    topic: sanitizeStudentExamTopic(rawTopic, department),
  };
}
