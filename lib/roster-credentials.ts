/** Previous shared default. Never issue or accept this as a student password. */
export const REJECTED_SHARED_STUDENT_PASSWORD = 'Exam2026';

const PASSWORD_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
const MIN_ROSTER_PASSWORD_LENGTH = 8;

export function isPasswordHash(value: string | null | undefined): boolean {
  return Boolean(value && /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(value));
}

/**
 * Shared/default passwords rejected at login.
 * Matching is exact after trim: Exam2026, plus EXAM_STUDENT_DEFAULT_PASSWORD when set.
 * Generated roster passwords are never these values.
 */
export function isRejectedSharedPassword(password: string): boolean {
  const trimmed = password.trim();
  if (!trimmed) return false;
  if (trimmed === REJECTED_SHARED_STUDENT_PASSWORD) return true;
  const configured = process.env.EXAM_STUDENT_DEFAULT_PASSWORD?.trim();
  return Boolean(configured) && trimmed === configured;
}

/** Same plaintext policy used by student authentication. */
export function rosterPasswordAuthIssue(password: string | null | undefined): string | null {
  const value = password?.trim() ?? '';
  if (!value) return 'missing';
  if (value.length < MIN_ROSTER_PASSWORD_LENGTH) return 'too short';
  if (isRejectedSharedPassword(value)) return 'shared';
  return null;
}

function randomIndex(max: number): number {
  const limit = Math.floor(256 / max) * max;
  const bytes = new Uint8Array(1);
  for (;;) {
    crypto.getRandomValues(bytes);
    if (bytes[0]! < limit) return bytes[0]! % max;
  }
}

/** Unique password for one rostered student. */
export function generateRosterPassword(length = 12): string {
  const size = Math.max(length, MIN_ROSTER_PASSWORD_LENGTH);
  for (let attempt = 0; attempt < 12; attempt += 1) {
    let out = '';
    for (let i = 0; i < size; i += 1) {
      out += PASSWORD_ALPHABET[randomIndex(PASSWORD_ALPHABET.length)];
    }
    if (!rosterPasswordAuthIssue(out)) return out;
  }
  throw new Error('Could not generate a roster password that satisfies the login policy.');
}

export function rosterPasswordIssue(password: string | null | undefined): string | null {
  const value = password?.trim() ?? '';
  if (!value) return 'missing';
  if (isPasswordHash(value)) return null;
  return rosterPasswordAuthIssue(value);
}
