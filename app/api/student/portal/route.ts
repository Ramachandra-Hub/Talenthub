import { NextResponse } from 'next/server';
import { getDbService } from '@/lib/db/get-db-service';
import { type ExamScheduleRow } from '@/lib/exam-schedule';
import {
  buildStudentSlotExamPortalNotices,
  normalizeRoll,
} from '@/lib/exam-schedule-slots';
import { rollNumberFromUser } from '@/lib/admin/roll-number';
import { syncExpiredLiveExamSchedules } from '@/lib/exam-schedule-sync';
import { buildStudentPortalPayload } from '@/lib/student-portal';
import { resolveStudentTargeting } from '@/lib/student-profile-sync';
import { requireAuth } from '@/lib/server-auth';
import { prisma } from '@/lib/prisma';
import { sanitizeStudentExamTopic } from '@/lib/placement/elevatex-exam-config';
import {
  buildRosterFirstStudentExams,
  dedupeFacultyExamSchedules,
  inferProfileFromRosterAssignments,
  loadStudentSlotAssignmentsByRoll,
  type ApprovedExamRequest,
} from '@/lib/student-portal-exams';
import { studentErrorPayload } from '@/lib/safe-student-error';

export async function GET() {
  const auth = await requireAuth(['student']);
  if ('response' in auth) return auth.response;

  try {
    return await loadStudentPortal(auth);
  } catch (err) {
    console.error('[student/portal]', err);
    return NextResponse.json(studentErrorPayload('Could not load examinations', err), { status: 500 });
  }
}

async function loadStudentPortal(
  auth: Exclude<Awaited<ReturnType<typeof requireAuth>>, { response: NextResponse }>,
) {

  const admin = getDbService();
  if (!admin) {
    return NextResponse.json(
      buildStudentPortalPayload({
        evaloraLive: [],
        evaloraUpcoming: [],
        facultyLive: [],
        facultyUpcoming: [],
        slotNotices: [],
        department: null,
        year: null,
      }),
    );
  }

  const { data: authUser } = await admin.auth.admin.getUserById(auth.ctx.resolved.id);
  const authMeta = (authUser?.user?.user_metadata ?? {}) as Record<string, unknown>;
  const profile = await resolveStudentTargeting(
    admin,
    auth.ctx.resolved.id,
    authMeta,
    auth.ctx.resolved.email,
  );

  const dbUser = await prisma.user.findUnique({
    where: { id: auth.ctx.resolved.id },
    select: { rollNumber: true },
  });
  let rollNumber = dbUser?.rollNumber ? normalizeRoll(dbUser.rollNumber) : '';
  if (!rollNumber) {
    rollNumber = normalizeRoll(
      rollNumberFromUser(auth.ctx.resolved.email ?? auth.ctx.user.email ?? '', authMeta),
    );
  }

  const rosterAssignments = rollNumber
    ? await loadStudentSlotAssignmentsByRoll(admin, rollNumber)
    : new Map();

  if (!rollNumber || rosterAssignments.size === 0) {
    return NextResponse.json({
      ...buildStudentPortalPayload({
        evaloraLive: [],
        evaloraUpcoming: [],
        facultyLive: [],
        facultyUpcoming: [],
        slotNotices: [],
        department: profile.branch,
        year: profile.academic_year,
        message: rollNumber
          ? 'No examination is assigned to this roll number.'
          : 'Sign in with your roll number to see scheduled examinations.',
      }),
      studentName: profile.full_name ?? auth.ctx.user.email ?? null,
    });
  }

  const inferred = inferProfileFromRosterAssignments(
    rosterAssignments,
    profile.branch ?? auth.ctx.resolved.department ?? null,
    profile.academic_year ?? auth.ctx.resolved.academicYear ?? null,
  );

  const department =
    profile.branch?.trim() ||
    auth.ctx.resolved.department?.trim() ||
    inferred.department;
  const year =
    profile.academic_year?.trim() ||
    auth.ctx.resolved.academicYear?.trim() ||
    inferred.year;

  const [{ data: scheduleRows }, { data: approvedRequests }] = await Promise.all([
    admin
      .from('exam_schedules')
      .select('*')
      .neq('status', 'ended')
      .order('starts_at', { ascending: true }),
    admin
      .from('faculty_exam_requests')
      .select(
        'id, title, topic, description, duration_minutes, target_years, target_branches, published_test_id, department, schedule_slots_json, uses_slot_scheduling',
      )
      .eq('status', 'approved')
      .not('published_test_id', 'is', null),
  ]);

  let schedules = (scheduleRows ?? []) as ExamScheduleRow[];
  if (schedules.length > 0) {
    schedules = await syncExpiredLiveExamSchedules(admin, schedules);
  }

  const approved = (approvedRequests ?? []) as ApprovedExamRequest[];
  const publishedRequestIds = new Set(approved.map((r) => String(r.id)));
  schedules = schedules.filter((s) => {
    const reqId = s.faculty_exam_request_id;
    if (!reqId) return false;
    return publishedRequestIds.has(String(reqId));
  });

  const facultyIds = [
    ...new Set(
      schedules
        .map((s) => s.faculty_exam_request_id as string | null)
        .filter(Boolean) as string[],
    ),
  ];

  const extras = new Map<string, { duration_minutes?: number; topic?: string | null }>();
  for (const row of approved) {
    extras.set(String(row.id), {
      duration_minutes: row.duration_minutes as number,
      topic: sanitizeStudentExamTopic((row.topic as string | null) ?? null, department),
    });
  }
  if (facultyIds.length) {
    const missing = facultyIds.filter((id) => !extras.has(id));
    if (missing.length) {
      const { data: facultyRows } = await admin
        .from('faculty_exam_requests')
        .select('id, duration_minutes, topic')
        .in('id', missing);
      for (const row of facultyRows ?? []) {
        extras.set(row.id as string, {
          duration_minutes: row.duration_minutes as number,
          topic: sanitizeStudentExamTopic((row.topic as string | null) ?? null, department),
        });
      }
    }
  }

  const examTitlesByRequestId = new Map<string, string>();
  for (const row of approved) {
    examTitlesByRequestId.set(String(row.id), String(row.title));
  }
  for (const schedule of schedules) {
    const reqId = schedule.faculty_exam_request_id;
    if (!reqId || examTitlesByRequestId.has(reqId)) continue;
    const baseTitle = schedule.title
      .replace(/\s+[^\w\s]\s+Slot\s+\d+.*$/i, '')
      .trim();
    if (baseTitle) examTitlesByRequestId.set(reqId, baseTitle);
  }

  const rosterExams = await buildRosterFirstStudentExams({
    admin,
    rollNumber,
    schedules,
    approvedRequests: approved,
    department,
    year,
    extras,
  });

  const slotFilter = new Map(
    [...rosterAssignments.entries()].map(([reqId, assignment]) => [reqId, assignment.slot_number]),
  );

  const facultyLive = dedupeFacultyExamSchedules(rosterExams.facultyLive, slotFilter).sort(
    (a, b) => new Date(a.starts_at).getTime() - new Date(b.starts_at).getTime(),
  );
  const facultyUpcoming = dedupeFacultyExamSchedules(rosterExams.facultyUpcoming, slotFilter).sort(
    (a, b) => new Date(a.starts_at).getTime() - new Date(b.starts_at).getTime(),
  );

  const slotNotices = await buildStudentSlotExamPortalNotices(admin, {
    schedules,
    department,
    year,
    rollNumber,
    examTitlesByRequestId,
  });

  return NextResponse.json({
    ...buildStudentPortalPayload({
      evaloraLive: [],
      evaloraUpcoming: [],
      facultyLive,
      facultyUpcoming,
      slotNotices,
      department,
      year,
    }),
    studentName: profile.full_name ?? auth.ctx.user.email ?? null,
  });
}
