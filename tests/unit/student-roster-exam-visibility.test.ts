import { describe, expect, it } from 'vitest';
import { portalVisibilityForSchedule } from '@/lib/student-portal-exams';

const now = Date.parse('2026-12-29T10:00:00.000Z');

describe('student roster exam visibility', () => {
  it('shows a scheduled roster exam before its start time', () => {
    expect(
      portalVisibilityForSchedule(
        {
          status: 'scheduled',
          starts_at: '2026-12-29T12:00:00.000Z',
          ends_at: '2026-12-29T14:00:00.000Z',
        },
        now,
      ),
    ).toBe('upcoming');
  });

  it('keeps a scheduled roster exam visible after its start time until the window ends', () => {
    expect(
      portalVisibilityForSchedule(
        {
          status: 'scheduled',
          starts_at: '2026-12-29T09:00:00.000Z',
          ends_at: '2026-12-29T14:00:00.000Z',
        },
        now,
      ),
    ).toBe('upcoming');
  });

  it('shows a live roster exam', () => {
    expect(
      portalVisibilityForSchedule(
        {
          status: 'live',
          starts_at: '2026-12-29T09:00:00.000Z',
          ends_at: '2026-12-29T14:00:00.000Z',
        },
        now,
      ),
    ).toBe('live');
  });

  it('hides a roster exam after its end time', () => {
    expect(
      portalVisibilityForSchedule(
        {
          status: 'scheduled',
          starts_at: '2026-12-29T08:00:00.000Z',
          ends_at: '2026-12-29T09:30:00.000Z',
        },
        now,
      ),
    ).toBe('hidden');
  });
});
