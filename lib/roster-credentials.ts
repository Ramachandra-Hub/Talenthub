/** Previous shared default. Never issue or accept this as a student password. */
export const REJECTED_SHARED_STUDENT_PASSWORD = 'Exam2026';

const PASSWORD_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';

export function isPasswordHash(value: string | null | undefined): boolean {
  return Boolean(value && /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(value));
}

export function isRejectedSharedPassword(password: string): boolean {
  const trimmed = password.trim();
  return (
    trimmed === REJECTED_SHARED_STUDENT_PASSWORD ||
    trimmed === process.env.EXAM_STUDENT_DEFAULT_PASSWORD?.trim()
  );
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
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += PASSWORD_ALPHABET[randomIndex(PASSWORD_ALPHABET.length)];
  }
  return out;
}

export function rosterPasswordIssue(password: string | null | undefined): string | null {
  const value = password?.trim() ?? '';
  if (!value) return 'missing';
  if (isPasswordHash(value)) return null;
  if (value.length < 8) return 'too short';
  if (isRejectedSharedPassword(value)) return 'shared';
  return null;
}
