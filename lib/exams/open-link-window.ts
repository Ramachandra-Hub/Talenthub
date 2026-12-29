import { OPEN_LINK_DURATION_MINUTES } from '@/lib/placement/open-link-paper';

export const OPEN_LINK_MIN_WINDOW_MS = OPEN_LINK_DURATION_MINUTES * 60_000;
export const OPEN_LINK_DEFAULT_WINDOW_MS = 4 * 60 * 60_000;

export type OpenLinkWindow = {
  startsAt: Date;
  endsAt: Date;
  warning?: string;
};

/** Keep the join window long enough for the 90-minute open-link paper. */
export function normalizeOpenLinkWindow(startsAt: Date, endsAt: Date): OpenLinkWindow {
  if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime())) {
    throw new Error('Set the open-link start and end time.');
  }
  if (!(startsAt.getTime() < endsAt.getTime())) {
    throw new Error('End date-time must be after start date-time.');
  }
  if (endsAt.getTime() - startsAt.getTime() < OPEN_LINK_MIN_WINDOW_MS) {
    return {
      startsAt,
      endsAt: new Date(startsAt.getTime() + OPEN_LINK_MIN_WINDOW_MS),
      warning:
        'Open-link window was shorter than 90 minutes and was extended so every student can finish the paper.',
    };
  }
  return { startsAt, endsAt };
}

export function defaultOpenLinkWindow(now = new Date()): OpenLinkWindow {
  return {
    startsAt: now,
    endsAt: new Date(now.getTime() + OPEN_LINK_DEFAULT_WINDOW_MS),
  };
}
