import { describe, expect, it } from 'vitest';
import {
  buildStudentSignInCredentials,
  normalizeOpenJoinProof,
} from '@/lib/exams/open-join-proof';

describe('student sign-in credentials', () => {
  it('treats Auth.js serialized empty proofs as absent', () => {
    expect(normalizeOpenJoinProof(undefined)).toBe('');
    expect(normalizeOpenJoinProof('undefined')).toBe('');
    expect(normalizeOpenJoinProof('null')).toBe('');
    expect(normalizeOpenJoinProof('  real.proof.value  ')).toBe('real.proof.value');
  });

  it('does not send an undefined open-join proof to NextAuth', () => {
    const credentials = buildStudentSignInCredentials({
      rollNumber: '24ME1A05A9',
      password: 'RosterPass9x',
    });
    const encoded = new URLSearchParams({
      ...credentials,
      redirect: 'false',
      callbackUrl: '/',
    });

    expect(credentials).toEqual({
      rollNumber: '24ME1A05A9',
      password: 'RosterPass9x',
    });
    expect(encoded.has('openJoinProof')).toBe(false);
    expect(encoded.toString()).not.toContain('openJoinProof=undefined');
  });

  it('keeps a real open-join proof when one was issued', () => {
    const credentials = buildStudentSignInCredentials({
      rollNumber: '24ME1A05A9',
      password: 'open-join',
      openJoinProof: 'user.abc.sig',
    });
    expect(credentials.openJoinProof).toBe('user.abc.sig');
  });
});
