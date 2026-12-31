import { createHash, randomBytes } from 'crypto';
import { ACADEMIC_YEARS, DEPARTMENTS } from '@/lib/college-brand';
import { validateRollNumber } from '@/lib/college-auth';
import { normalizeRoll } from '@/lib/exam-schedule-slots';

export type OpenLinkGuestInput = {
  fullName: string;
  rollNumber: string;
  branch: string;
  year: string;
  email: string;
};

export function normalizeGuestEmail(value: string): string {
  return value.trim().toLowerCase();
}

export function normalizeGuestRoll(value: string): string {
  return normalizeRoll(value);
}

export function validateOpenLinkGuest(input: OpenLinkGuestInput): string | null {
  const name = input.fullName.trim();
  if (name.length < 2 || name.length > 80) return 'Enter your full name.';
  const rollError = validateRollNumber(input.rollNumber);
  if (rollError) return rollError;
  if (!DEPARTMENTS.includes(input.branch as (typeof DEPARTMENTS)[number])) return 'Choose your branch.';
  if (!ACADEMIC_YEARS.includes(input.year as (typeof ACADEMIC_YEARS)[number])) return 'Choose your year.';
  const email = normalizeGuestEmail(input.email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 120) return 'Enter a valid email address.';
  return null;
}

/** Stable login roll for this open-link identity. The college roll is stored separately. */
export function guestRollForEmail(email: string): string {
  const hash = createHash('sha256').update(normalizeGuestEmail(email)).digest('hex').slice(0, 12).toUpperCase();
  return `OL${hash}`;
}

export function guestAuthEmail(rollNumber: string): string {
  return `${rollNumber.toLowerCase()}@openlink.rce.local`;
}

export function guestPasswordHashSeed(): string {
  return randomBytes(24).toString('hex');
}
