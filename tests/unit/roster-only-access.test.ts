import { describe, expect, it } from 'vitest';
import { pickRosterSchedule } from '@/lib/exams/roster-window';
import { isLegacyElevateXWrite, isScopedElevateXAttemptId } from '@/lib/elevatex';
import { createExecutionQueue } from '@/lib/coding/execution-queue';
import { hashRosterSecret, verifyPassword } from '@/lib/password';
import { guardLoginAttempt } from '@/lib/auth/login-rate-limit';
import { parseScheduleSlotsJson } from '@/lib/exam-schedule-slots';
import { fetchSubmitWithRetry } from '@/lib/submit-with-retry';
import { buildPlacementSession } from '@/lib/placement/session';
import { buildCandidate, computePlacementScorecard } from '@/lib/placement/scoring';

const now = Date.parse('2026-12-29T10:00:00Z');
const at = (min: number) => new Date(now + min * 60_000).toISOString();

describe('roster-only access', () => {
  it('prefers the open window of an exam', () => {
    const ended = { id: 'a', status: 'ended' as const, starts_at: at(-120), ends_at: at(-60) };
    const later = { id: 'b', status: 'live' as const, starts_at: at(60), ends_at: at(120) };
    const open = { id: 'c', status: 'live' as const, starts_at: at(-10), ends_at: at(50) };
    expect(pickRosterSchedule([ended, later, open], now)?.id).toBe('c');
    expect(pickRosterSchedule([ended, later], now)?.id).toBe('b');
    expect(pickRosterSchedule([], now)).toBeNull();
  });

  it('reads schedules stored as encoded JSON', () => {
    const slots = [{ slot_number: 1, exam_date: '2026-12-29', start_time: '09:00', end_time: '10:00', roster: [] }];
    expect(parseScheduleSlotsJson(JSON.stringify(slots))).toHaveLength(1);
  });

  it('reserves ElevateX writes for the dedicated endpoint only', () => {
    const scoped = '11111111-1111-5111-8111-111111111111';
    const normal = '11111111-1111-4111-8111-111111111111';
    expect(isScopedElevateXAttemptId(scoped)).toBe(true);
    expect(isLegacyElevateXWrite({ testId: 'placement_full' })).toBe(true);
    expect(isLegacyElevateXWrite({ testId: normal, attemptId: scoped })).toBe(true);
    expect(isLegacyElevateXWrite({ testId: normal, testName: 'ElevateX prep', attemptId: normal })).toBe(false);
  });

  it('does not cap anonymous pre-checks globally', () => {
    for (let i = 0; i < 50; i += 1) expect(guardLoginAttempt(new Request('http://x'), 'student')).toBeNull();
  });

  it('verifies roster hashes', async () => {
    const h = await hashRosterSecret('Abcd1234xyZ');
    await expect(Promise.all([verifyPassword('Abcd1234xyZ', h), verifyPassword('nope', h)])).resolves.toEqual([true, false]);
  });

  it('bounds concurrent code runs', async () => {
    const q = createExecutionQueue(3, 50);
    let peak = 0;
    await Promise.all(Array.from({ length: 20 }, () => q.run(async () => {
      peak = Math.max(peak, q.stats().active);
      await new Promise((r) => setTimeout(r, 2));
    }, 5000)));
    expect(peak).toBe(3);
  });

  it('retries idempotent submits after network errors', async () => {
    let n = 0;
    const res = await fetchSubmitWithRetry(async () => {
      if (n++ === 0) throw new Error('offline');
      return new Response('{}', { status: n === 2 ? 503 : 200 });
    }, { resilient: true, baseDelayMs: 1 });
    expect(res.status).toBe(200);
  });

  it('rebuilds the same paper for the same attempt', () => {
    const make = () => buildPlacementSession({ ...buildCandidate({ fullName: 'A', hallTicket: 'R1', departmentId: 'cse', technicalFormat: 'mcq' }), seed: 'attempt-1' });
    const paper = () => JSON.stringify(make().sectionStates, (k, v) => (k.endsWith('_at') ? undefined : v));
    expect(paper()).toBe(paper());
    expect(computePlacementScorecard(make()).percentage).toBeGreaterThanOrEqual(0);
  });
});
