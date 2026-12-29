import { prisma } from '@/lib/prisma';

export function rosterRoll(value: string | null | undefined): string {
  return String(value ?? '').trim().toUpperCase().replace(/\s+/g, '');
}

export type RosterMembership = {
  requestId: string | null;
  scheduleId: string | null;
  slotNumber: number | null;
  studentName: string | null;
  department: string | null;
  year: string | null;
};

/** Every exam roster that contains this roll number, regardless of slot. */
export async function loadRosterMemberships(rollNumber: string): Promise<RosterMembership[]> {
  const roll = rosterRoll(rollNumber);
  if (!roll) return [];
  const rows = await prisma.examSlotRosterEntry.findMany({
    where: { rollNumber: { in: Array.from(new Set([roll, roll.toLowerCase(), rollNumber.trim()])) } },
    orderBy: { createdAt: 'desc' },
    select: {
      facultyExamRequestId: true,
      scheduleId: true,
      slotNumber: true,
      studentName: true,
      department: true,
      year: true,
    },
  });

  const unlinked = rows.filter((r) => !r.facultyExamRequestId && r.scheduleId).map((r) => r.scheduleId!);
  const owner = new Map<string, string | null>();
  if (unlinked.length) {
    const schedules = await prisma.examSchedule.findMany({
      where: { id: { in: unlinked } },
      select: { id: true, facultyExamRequestId: true },
    });
    for (const s of schedules) owner.set(s.id, s.facultyExamRequestId);
  }

  return rows.map((r) => ({
    requestId: r.facultyExamRequestId ?? (r.scheduleId ? owner.get(r.scheduleId) ?? null : null),
    scheduleId: r.scheduleId,
    slotNumber: r.slotNumber,
    studentName: r.studentName,
    department: r.department,
    year: r.year,
  }));
}

export async function findRosterMembership(rollNumber: string, requestId: string): Promise<RosterMembership | null> {
  const memberships = await loadRosterMemberships(rollNumber);
  return memberships.find((m) => m.requestId === requestId) ?? null;
}
