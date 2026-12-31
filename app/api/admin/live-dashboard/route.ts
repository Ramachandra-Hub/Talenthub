import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/server-auth';
import {
  buildAllLiveExamBoardsPrisma,
  buildAllLiveWritingActivityPrisma,
  buildLiveExamBoardPrisma,
  isElevateXSchedule,
  listLiveExamSchedulesPrisma,
  loadElevateXLiveSubmittedUserIdsPrisma,
  loadElevateXSessionSubmittedEntriesPrisma,
  mergeInProgressIntoLiveBoards,
  mergeInProgressIntoWritingNow,
  mergeSessionSubmittedIntoLiveBoards,
  sortLiveBoardEntries,
} from '@/lib/admin/live-dashboard-prisma';
import { openLinkLiveBoard } from '@/lib/admin/open-link-live-board';
import type { LiveExamBoard, LiveWritingEntry } from '@/lib/admin/live-dashboard-data';
import { loadAdminStudentsPrisma } from '@/lib/admin/attempts-rollup-prisma';
import { liveSessionSinceWithGrace } from '@/lib/admin/live-exam-session';
import {
  loadElevateXInProgressPrisma,
  type ElevateXInProgressRow,
} from '@/lib/admin/elevatex-results-prisma';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = await requireAuth(['admin']);
  if ('response' in auth) return auth.response;

  const { searchParams } = new URL(request.url);
  const scheduleId = searchParams.get('scheduleId')?.trim() ?? '';

  const allSchedules = await listLiveExamSchedulesPrisma();
  const openBoards = (
    await Promise.all(
      allSchedules.map((s) =>
        openLinkLiveBoard(s).catch((err) => {
          console.error('[live-dashboard] open-link board:', err instanceof Error ? err.message : err);
          return null;
        }),
      ),
    )
  ).filter((b): b is LiveExamBoard => Boolean(b));
  const openWriting: LiveWritingEntry[] = openBoards.flatMap((b) =>
    b.entries
      .filter((e) => !e.submitted_at)
      .map((e) => ({ ...e, schedule_id: b.schedule.id, schedule_title: b.schedule.title, test_title: b.test_title })),
  );
  const openUsers = new Set(openBoards.flatMap((b) => b.entries.map((e) => e.user_id)));
  if (openBoards.length && openBoards.length === allSchedules.length) {
    return NextResponse.json({
      live: true,
      schedules: allSchedules,
      boards: openBoards,
      ended_schedules: [],
      ended_boards: [],
      ended_reports: [],
      board: openBoards.find((b) => b.schedule.id === scheduleId) ?? openBoards[0],
      writing_now: openWriting,
      refreshed_at: new Date().toISOString(),
    });
  }
  const liveSchedules = allSchedules.filter((s) => !openBoards.some((b) => b.schedule.id === s.id));
  const elevatexSchedule = liveSchedules.find((s) => isElevateXSchedule(s)) ?? null;
  const sessionSince = elevatexSchedule
    ? liveSessionSinceWithGrace(elevatexSchedule)
    : undefined;

  const submittedFromDb =
    sessionSince != null
      ? await loadElevateXLiveSubmittedUserIdsPrisma(sessionSince)
      : new Set<string>();

  const [boardsRaw, writingRaw, elevatexInProgress, adminStudents] = await Promise.all([
    liveSchedules.length ? buildAllLiveExamBoardsPrisma(liveSchedules) : Promise.resolve([]),
    liveSchedules.length
      ? buildAllLiveWritingActivityPrisma(liveSchedules, {
          sessionSubmittedUserIds: submittedFromDb,
        })
      : Promise.resolve([]),
    liveSchedules.length
      ? loadElevateXInProgressPrisma({
          sessionSince,
          forceDuringLiveAdmin: true,
        })
      : Promise.resolve([] as ElevateXInProgressRow[]),
    sessionSince != null
      ? loadAdminStudentsPrisma()
      : Promise.resolve([] as Awaited<ReturnType<typeof loadAdminStudentsPrisma>>),
  ]);

  const sessionSubmittedEntries =
    sessionSince != null
      ? await loadElevateXSessionSubmittedEntriesPrisma(sessionSince, adminStudents)
      : [];

  const submittedUserIds = new Set(submittedFromDb);
  for (const b of boardsRaw) {
    for (const e of b.entries) {
      if (e.submitted_at) submittedUserIds.add(e.user_id);
    }
  }
  const boardsWithSubmitted = mergeSessionSubmittedIntoLiveBoards(
    boardsRaw,
    sessionSubmittedEntries,
    elevatexSchedule,
  );
  const boardsMerged = mergeInProgressIntoLiveBoards(
    boardsWithSubmitted,
    elevatexInProgress,
    submittedUserIds,
    elevatexSchedule,
  );
  const partialByUser = new Map(
    elevatexInProgress.map((r) => [r.user_id, r.partial_score] as const),
  );
  const boards = boardsMerged.map((board) => {
    const entries = sortLiveBoardEntries(
      board.entries.map((e) => ({
        ...e,
        score: Math.max(e.score, partialByUser.get(e.user_id) ?? 0),
      })),
    );
    const submitted = entries.filter((e) => e.submitted_at);
    const top = entries[0] ?? null;
    return {
      ...board,
      entries,
      submitted_count: submitted.length,
      in_progress_count: entries.length - submitted.length,
      highest_score: entries.length ? Math.max(...entries.map((e) => e.score)) : 0,
      top_scorer: top
        ? {
            student_name: top.student_name,
            roll_number: top.roll_number,
            score: top.score,
          }
        : null,
    };
  });
  const writing_now = mergeInProgressIntoWritingNow(
    writingRaw,
    elevatexInProgress,
    liveSchedules,
    submittedUserIds,
  );
  const writingFiltered = writing_now
    .filter((r) => !submittedUserIds.has(r.user_id))
    .map((r) => ({
      ...r,
      score: Math.max(r.score, partialByUser.get(r.user_id) ?? 0),
    }));

  const schedule =
    (scheduleId ? liveSchedules.find((s) => s.id === scheduleId) : null) ??
    liveSchedules[0] ??
    null;

  const board =
    (schedule ? boards.find((b) => b.schedule.id === schedule.id) : null) ??
    boards[0] ??
    (schedule ? await buildLiveExamBoardPrisma(schedule) : null);

  return NextResponse.json({
    live: allSchedules.length > 0,
    schedules: allSchedules,
    boards: [...openBoards, ...boards],
    ended_schedules: [],
    ended_boards: [],
    ended_reports: [],
    board,
    writing_now: [...openWriting, ...writingFiltered.filter((r) => !openUsers.has(r.user_id))],
    refreshed_at: new Date().toISOString(),
  });
}
