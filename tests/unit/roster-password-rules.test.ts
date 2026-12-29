import { describe, expect, it } from 'vitest';
import { hashPassword } from '@/lib/password';
import {
  generateRosterPassword,
  isPasswordHash,
  isRejectedSharedPassword,
  rosterPasswordIssue,
} from '@/lib/roster-credentials';

describe('roster password rules', () => {
  it('generates unique passwords of at least 8 characters', () => {
    const passwords = new Set(Array.from({ length: 40 }, () => generateRosterPassword()));
    expect(passwords.size).toBe(40);
    for (const password of passwords) {
      expect(password.length).toBeGreaterThanOrEqual(8);
      expect(isRejectedSharedPassword(password)).toBe(false);
    }
  });

  it('rejects missing, short, and shared passwords', () => {
    expect(rosterPasswordIssue('')).toBe('missing');
    expect(rosterPasswordIssue('short')).toBe('too short');
    expect(rosterPasswordIssue('Exam2026')).toBe('shared');
    expect(rosterPasswordIssue('RosterPass9')).toBeNull();
  });

  it('recognizes bcrypt hashes', async () => {
    expect(isPasswordHash(await hashPassword('RosterPass9'))).toBe(true);
    expect(isPasswordHash('Exam2026')).toBe(false);
  });
});
