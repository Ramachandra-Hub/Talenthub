import { isScheduleWindowOpen, scheduleEndMs, scheduleStartMs, type ExamScheduleRow } from '@/lib/exam-schedule';

/**
 * Access to an exam depends only on the roll number being on its roster.
 * When an exam has several schedules, pick the most useful one for the student.
 */
export function pickRosterSchedule<T extends Pick<ExamScheduleRow, 'status' | 'starts_at' | 'ends_at'>>(
  schedules: T[],
  now = Date.now(),
): T | null {
  const rank = (s: T): number => {
    if (isScheduleWindowOpen(s, now)) return 0;
    const end = scheduleEndMs(s.ends_at);
    const over = end !== null && now > end;
    if (!over && s.status === 'live') return 1;
    if (!over && s.status === 'scheduled') return 2;
    return 3;
  };
  let best: T | null = null;
  for (const s of schedules) {
    if (!best) {
      best = s;
      continue;
    }
    const diff = rank(s) - rank(best);
    const byStart = scheduleStartMs(s.starts_at) - scheduleStartMs(best.starts_at);
    if (diff < 0 || (diff === 0 && (rank(s) === 3 ? byStart > 0 : byStart < 0))) best = s;
  }
  return best;
}
