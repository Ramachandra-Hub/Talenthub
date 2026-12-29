import { prisma } from '@/lib/prisma';
import { hashPassword, verifyPassword } from '@/lib/password';
import { studentAuthEmail } from '@/lib/college-auth';
import {
  generateRosterPassword,
  isPasswordHash,
  isRejectedSharedPassword,
  REJECTED_SHARED_STUDENT_PASSWORD,
} from '@/lib/roster-credentials';
import { formatRosterCredentialsCsv } from '@/lib/roster-credentials-export';
import type { ExamScheduleSlotInput } from '@/lib/exam-schedule-slots';

export type ReissuedRosterCredential = {
  id: string;
  rollNumber: string;
  email: string | null;
  studentName: string | null;
  department: string | null;
  year: string | null;
  slotNumber: number | null;
  password: string;
};

async function storedPasswordNeedsReissue(stored: string | null | undefined): Promise<boolean> {
  const value = stored?.trim() ?? '';
  if (!value) return true;
  if (!isPasswordHash(value)) return true;
  if (await verifyPassword(REJECTED_SHARED_STUDENT_PASSWORD, value)) return true;
  const configured = process.env.EXAM_STUDENT_DEFAULT_PASSWORD?.trim();
  if (configured && (await verifyPassword(configured, value))) return true;
  return false;
}

function credentialsCsv(rows: ReissuedRosterCredential[]): string {
  const bySlot = new Map<number, ExamScheduleSlotInput>();
  for (const row of rows) {
    const slotNumber = row.slotNumber ?? 1;
    const slot = bySlot.get(slotNumber) ?? {
      slot_number: slotNumber,
      exam_date: '',
      start_time: '',
      end_time: '',
      roster: [],
    };
    slot.roster.push({
      roll_number: row.rollNumber,
      email: row.email ?? undefined,
      student_name: row.studentName ?? undefined,
      branch: row.department ?? undefined,
      academic_year: row.year ?? undefined,
      password: row.password,
    });
    bySlot.set(slotNumber, slot);
  }
  return formatRosterCredentialsCsv([...bySlot.values()].sort((a, b) => a.slot_number - b.slot_number));
}

/**
 * Reissue unique passwords for roster rows that still hold a rejected, missing,
 * or plaintext credential. Students, schedules, and examination records stay in place.
 */
export async function reissueRejectedRosterCredentials(options?: {
  facultyExamRequestId?: string;
}): Promise<{ reissued: number; csv: string; credentials: ReissuedRosterCredential[] }> {
  const entries = await prisma.examSlotRosterEntry.findMany({
    where: options?.facultyExamRequestId
      ? { facultyExamRequestId: options.facultyExamRequestId }
      : undefined,
    orderBy: { createdAt: 'asc' },
  });

  const used = new Set<string>();
  const credentials: ReissuedRosterCredential[] = [];

  for (const entry of entries) {
    if (!(await storedPasswordNeedsReissue(entry.password))) continue;

    let password = generateRosterPassword();
    while (used.has(password) || isRejectedSharedPassword(password)) {
      password = generateRosterPassword();
    }
    used.add(password);

    const passwordHash = await hashPassword(password);
    await prisma.examSlotRosterEntry.update({
      where: { id: entry.id },
      data: { password: passwordHash },
    });

    const roll = entry.rollNumber.trim().toUpperCase();
    const email = studentAuthEmail(roll);
    await prisma.user.updateMany({
      where: {
        OR: [{ rollNumber: roll }, { email }],
      },
      data: { passwordHash },
    });

    credentials.push({
      id: entry.id,
      rollNumber: roll,
      email: entry.email,
      studentName: entry.studentName,
      department: entry.department,
      year: entry.year,
      slotNumber: entry.slotNumber,
      password,
    });
  }

  return {
    reissued: credentials.length,
    csv: credentials.length ? credentialsCsv(credentials) : 'roll,email,password,name,department,year,slot',
    credentials,
  };
}
