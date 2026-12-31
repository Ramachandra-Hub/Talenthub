import { prisma } from '@/lib/prisma';
import { ELEVATEX_TEST_ID } from '@/lib/elevatex';
import { createSharedTtlCache } from '@/lib/cache/shared-ttl-cache';
import { listOpenLinkReportRows } from '@/lib/admin/open-link-reports';
import { storedOpenLinkPaper } from '@/lib/elevatex/open-link-stored-paper';
import type { LiveBoardEntry, LiveExamBoard } from '@/lib/admin/live-dashboard-data';
import type { ExamScheduleRow } from '@/lib/exam-schedule';

const cache = createSharedTtlCache<LiveExamBoard | null>({
  ttlMs: process.env.NODE_ENV === 'test' ? 0 : 4_000,
  maxEntries: 10,
  staleOnErrorMs: 30_000,
});

/** Finished attempts first, then students still writing; higher scores lead each group. */
export function rankOpenLinkEntries(entries: LiveBoardEntry[]): LiveBoardEntry[] {
  return [...entries]
    .sort(
      (a, b) =>
        Number(Boolean(b.submitted_at)) - Number(Boolean(a.submitted_at)) ||
        b.score - a.score ||
        a.updated_at.localeCompare(b.updated_at) ||
        a.roll_number.localeCompare(b.roll_number),
    )
    .map((e, i) => ({ ...e, rank: i + 1 }));
}

async function build(schedule: ExamScheduleRow): Promise<LiveExamBoard | null> {
  const requestId = schedule.faculty_exam_request_id;
  if (!requestId || schedule.test_id !== ELEVATEX_TEST_ID) return null;
  const exam = await prisma.exam.findFirst({
    where: { facultyExamRequestId: requestId, openLinkToken: { not: null } },
    select: { id: true, title: true, openLinkNoCameraToken: true },
  });
  if (!exam) return null;
  const request = await prisma.facultyExamRequest.findUnique({ where: { id: requestId }, select: { topic: true } });
  const paper = storedOpenLinkPaper(request?.topic);
  if (!paper) return null;
  const rows = await listOpenLinkReportRows(exam.id, { live: true });
  if (!rows) return null;

  const entries = rankOpenLinkEntries(
    rows
      .filter((r) => r.attemptId && r.userId)
      .map((r) => ({
        attempt_id: r.attemptId!,
        user_id: r.userId!,
        roll_number: r.rollNumber,
        student_name: r.fullName,
        branch: r.branch,
        camera_required: r.cameraRequired,
        attempt_number: r.attemptNumber ?? 1,
        grading_pending: r.gradingPending,
        score: r.submittedAt ? r.percentage ?? 0 : r.live?.percentage ?? 0,
        earned_marks: r.submittedAt ? r.earnedMarks : r.live?.earnedMarks ?? 0,
        total_marks: r.submittedAt ? r.totalMarks : r.live?.totalMarks ?? null,
        answered: r.live?.answered,
        programs: r.live?.programs,
        status: r.submittedAt ? 'completed' : 'in_progress',
        started_at: r.startedAt,
        submitted_at: r.submittedAt,
        updated_at: r.submittedAt ?? r.startedAt ?? '',
        rank: 0,
      })),
  );
  const done = entries.filter((e) => e.submitted_at).length;
  const top = entries[0];
  return {
    schedule,
    test_title: exam.title.replace(/\s*·\s*[a-z0-9]{8}$/, ''),
    entries,
    submitted_count: done,
    in_progress_count: entries.length - done,
    highest_score: entries.length ? Math.max(...entries.map((e) => e.score)) : 0,
    top_scorer: top ? { student_name: top.student_name, roll_number: top.roll_number, score: top.score } : null,
    open_link: {
      exam_id: exam.id,
      has_no_camera_link: Boolean(exam.openLinkNoCameraToken),
      joined: rows.length,
      mcq_count: paper.mcqs.length,
      program_count: paper.programs.length,
    },
  };
}

/** The board of one open-link exam, built from that exam's own attempts. Null for other exams. */
export function openLinkLiveBoard(schedule: ExamScheduleRow): Promise<LiveExamBoard | null> {
  return cache.get(schedule.id, () => build(schedule));
}
