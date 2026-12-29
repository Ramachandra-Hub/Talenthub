import { describe, expect, it } from 'vitest';
import type { ExamScheduleSlotInput } from '@/lib/exam-schedule-slots';
import {
  enrichSlotsWithPasswords,
  formatRosterCredentialsCsv,
  resolveRosterPassword,
} from '@/lib/roster-credentials-export';
import { isRejectedSharedPassword } from '@/lib/roster-credentials';

const sampleSlots: ExamScheduleSlotInput[] = [
  {
    slot_number: 1,
    exam_date: '2026-06-01',
    start_time: '09:00',
    end_time: '11:00',
    roster: [
      { roll_number: 'RCE001', student_name: 'Alice', branch: 'CSE', academic_year: 'I Year' },
      { roll_number: 'RCE002', password: 'CustomPass1', branch: 'ECE', academic_year: 'II Year' },
    ],
  },
];

describe('resolveRosterPassword', () => {
  it('rejects a missing password and the old shared password', () => {
    expect(() => resolveRosterPassword({ roll_number: 'RCE001' })).toThrow(/No exportable password/);
    expect(isRejectedSharedPassword('Exam2026')).toBe(true);
  });

  it('exports the password that was issued', () => {
    expect(resolveRosterPassword({ roll_number: 'RCE002', password: 'Secret99' })).toBe('Secret99');
  });
});

describe('enrichSlotsWithPasswords', () => {
  it('issues unique passwords and keeps an existing individual password', () => {
    const enriched = enrichSlotsWithPasswords(sampleSlots);
    const first = enriched[0]?.roster[0]?.password ?? '';
    const second = enriched[0]?.roster[1]?.password ?? '';
    expect(first.length).toBeGreaterThanOrEqual(8);
    expect(first).not.toBe('Exam2026');
    expect(second).toBe('CustomPass1');
    expect(first).not.toBe(second);
  });
});

describe('formatRosterCredentialsCsv', () => {
  it('exports the same issued passwords', () => {
    const enriched = enrichSlotsWithPasswords(sampleSlots);
    const csv = formatRosterCredentialsCsv(enriched);
    expect(csv.split('\n')[0]).toBe('roll,email,password,name,department,year,slot');
    expect(csv).toContain(enriched[0]!.roster[0]!.password!);
    expect(csv).toContain('CustomPass1');
    expect(csv).not.toContain('Exam2026');
  });
});
