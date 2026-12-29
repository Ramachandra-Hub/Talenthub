import { studentAuthEmail } from '@/lib/college-auth';
import type { ExamScheduleSlotInput, ExamSlotRosterEntry } from '@/lib/exam-schedule-slots';
import {
  generateRosterPassword,
  isPasswordHash,
  isRejectedSharedPassword,
  rosterPasswordAuthIssue,
} from '@/lib/roster-credentials';

/** @deprecated Shared defaults are rejected. Kept only so old imports fail closed. */
export const DEFAULT_EXAM_STUDENT_PASSWORD = 'Exam2026';

function csvCell(value: string): string {
  return `"${String(value).replace(/"/g, '""')}"`;
}

export function resolveRosterPassword(student: ExamSlotRosterEntry): string {
  const password = student.password?.trim() ?? '';
  if (!password || isPasswordHash(password) || isRejectedSharedPassword(password)) {
    throw new Error(
      `No exportable password for ${student.roll_number}. Re-issue roster credentials and download the CSV immediately.`,
    );
  }
  return password;
}

/** Assign a unique password to every student who does not already have an issued one. */
export function enrichSlotsWithPasswords(
  slots: ExamScheduleSlotInput[],
): ExamScheduleSlotInput[] {
  const used = new Set<string>();
  return slots.map((slot) => ({
    ...slot,
    roster: slot.roster.map((student) => {
      const current = student.password?.trim() ?? '';
      const reusable =
        Boolean(current) &&
        (isPasswordHash(current) ||
          (!rosterPasswordAuthIssue(current) && !used.has(current)));
      const password = reusable ? current : generateRosterPassword();
      used.add(password);
      return { ...student, password };
    }),
  }));
}

export function formatRosterCredentialsCsv(slots: ExamScheduleSlotInput[]): string {
  const lines = ['roll,email,password,name,department,year,slot'];

  for (const slot of slots) {
    for (const student of slot.roster) {
      const row = [
        student.roll_number,
        student.email?.trim() || studentAuthEmail(student.roll_number),
        resolveRosterPassword(student),
        student.student_name ?? '',
        student.branch ?? '',
        student.academic_year ?? '',
        String(slot.slot_number),
      ];
      lines.push(row.map((value) => csvCell(value)).join(','));
    }
  }

  return lines.join('\n');
}

export function countRosterStudents(slots: ExamScheduleSlotInput[]): number {
  return slots.reduce((sum, slot) => sum + slot.roster.length, 0);
}

export function downloadTextFile(
  filename: string,
  content: string,
  mimeType = 'text/csv;charset=utf-8;',
): void {
  if (typeof window === 'undefined') return;

  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function downloadRosterCredentialsCsv(
  slots: ExamScheduleSlotInput[],
  filename: string,
): boolean {
  const enriched = enrichSlotsWithPasswords(slots);
  if (countRosterStudents(enriched) === 0) return false;
  downloadTextFile(filename, formatRosterCredentialsCsv(enriched));
  return true;
}

/** Drop plaintext passwords before roster JSON is stored. Hashes stay on the roster table. */
export function stripRosterPasswords(slots: ExamScheduleSlotInput[]): ExamScheduleSlotInput[] {
  return slots.map((slot) => ({
    ...slot,
    roster: slot.roster.map(({ password: _password, ...student }) => student),
  }));
}
