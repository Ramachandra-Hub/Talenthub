import { prisma } from '@/lib/prisma';
import { isElevateXTestId } from '@/lib/elevatex';

/** Only a published request and this student's live, selected slot may release the paper. */
export async function assignedElevateXWindow(id: string, roll: string) {
  if (!roll || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) return false;
  const s = await prisma.examSchedule.findUnique({
    where: { id },
    select: { status: true, startsAt: true, endsAt: true, testId: true,
      facultyExamRequestId: true, slotNumber: true },
  });
  if (!s || s.status !== 'live' || !s.facultyExamRequestId ||
      (s.testId && !isElevateXTestId(s.testId))) return false;
  const rid = s.facultyExamRequestId;
  const [request, rows] = await Promise.all([
    prisma.facultyExamRequest.findUnique({
      where: { id: rid }, select: { status: true, publishedTestId: true },
    }),
    prisma.examSlotRosterEntry.findMany({
      where: { OR: [{ scheduleId: id }, { facultyExamRequestId: rid, scheduleId: null }],
        rollNumber: { equals: roll, mode: 'insensitive' } },
      select: { scheduleId: true, facultyExamRequestId: true, slotNumber: true },
    }),
  ]);
  const now = Date.now();
  if (request?.status !== 'approved' || !isElevateXTestId(request.publishedTestId) ||
      (s.startsAt && s.startsAt.getTime() > now) || (s.endsAt && s.endsAt.getTime() <= now)) return false;
  return rows.some((row: { scheduleId: string | null; slotNumber: number | null; facultyExamRequestId: string | null }) => {
    if (row.facultyExamRequestId && row.facultyExamRequestId !== rid) return false;
    if (row.scheduleId) return row.scheduleId === id &&
      (row.slotNumber == null || s.slotNumber == null || row.slotNumber === s.slotNumber);
    return row.facultyExamRequestId === rid && s.slotNumber != null && row.slotNumber === s.slotNumber;
  });
}
