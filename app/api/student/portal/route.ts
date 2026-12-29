import { NextResponse } from 'next/server';
import { getDbService } from '@/lib/db/get-db-service';
import { isScheduleWindowOpen, type ExamScheduleRow } from '@/lib/exam-schedule';
import { normalizeRoll } from '@/lib/exam-schedule-slots';
import { createSharedTtlCache } from '@/lib/cache/shared-ttl-cache';
import { rollNumberFromUser } from '@/lib/admin/roll-number';
import { syncExpiredLiveExamSchedules } from '@/lib/exam-schedule-sync';
import { buildStudentPortalPayload } from '@/lib/student-portal';
import { resolveStudentTargeting } from '@/lib/student-profile-sync';
import { requireAuth } from '@/lib/server-auth';
import { prisma } from '@/lib/prisma';
import {
  parseElevateXExamConfig,
  resolveElevateXExamConfigForStudent,
  sanitizeStudentExamTopic,
} from '@/lib/placement/elevatex-exam-config';
import { isElevateXTestId } from '@/lib/elevatex';
import { findResumableElevateX } from '@/lib/elevatex/assigned-window';
import {
  buildRosterFirstStudentExams,
  dedupeFacultyExamSchedules,
  inferProfileFromRosterAssignments,
  loadStudentSlotAssignmentsByRoll,
  type ApprovedExamRequest,
} from '@/lib/student-portal-exams';
import { studentErrorPayload } from '@/lib/safe-student-error';

// Brief shared caching: hundreds of students poll the same handful of exams.
const ttl = process.env.NODE_ENV === 'test' ? 0 : 5_000;
const scheduleCache = createSharedTtlCache<ExamScheduleRow[]>({ ttlMs: ttl, staleOnErrorMs: 30_000 });
const requestCache = createSharedTtlCache<ApprovedExamRequest | null>({
  ttlMs: ttl,
  maxEntries: 100,
  staleOnErrorMs: 30_000,
});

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

  const activeSchedules = await scheduleCache.get('active', async () => {
    const { data, error } = await admin
      .from('exam_schedules')
      .select('*')
      .neq('status', 'ended')
      .order('starts_at', { ascending: true });
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as ExamScheduleRow[];
    return rows.length > 0 ? syncExpiredLiveExamSchedules(admin, rows) : rows;
  });

  let schedules = activeSchedules.filter(
    (s) => s.faculty_exam_request_id && rosterAssignments.has(String(s.faculty_exam_request_id)),
  );
  const wanted = [...new Set(schedules.map((s) => String(s.faculty_exam_request_id)))];
  const loaded = await Promise.all(
    wanted.map((id) =>
      requestCache.get(id, async () => {
        const { data, error } = await admin
          .from('faculty_exam_requests')
          .select(
            'id, title, topic, description, duration_minutes, target_years, target_branches, published_test_id, department, status',
          )
          .eq('id', id)
          .maybeSingle();
        if (error) throw new Error(error.message);
        return data && data.status === 'approved' && data.published_test_id
          ? (data as ApprovedExamRequest)
          : null;
      }),
    ),
  );

  const approved = loaded.filter((r): r is ApprovedExamRequest => r !== null);
  const publishedRequestIds = new Set(approved.map((r) => String(r.id)));
  schedules = schedules.filter((s) => publishedRequestIds.has(String(s.faculty_exam_request_id)));

  const extras = new Map<string, { duration_minutes?: number; topic?: string | null }>();
  for (const row of approved) {
    extras.set(String(row.id), {
      duration_minutes:
        isElevateXTestId(String(row.published_test_id)) && parseElevateXExamConfig(row.topic as string | null)
          ? Math.round(resolveElevateXExamConfigForStudent('cse', row.topic as string).examDurationSec / 60)
          : (row.duration_minutes as number),
      topic: sanitizeStudentExamTopic((row.topic as string | null) ?? null, department),
    });
  }

  const rosterExams = await buildRosterFirstStudentExams({
    admin,
    rollNumber,
    schedules,
    approvedRequests: approved,
    department,
    year,
    extras,
    assignments: rosterAssignments,
  });

  const facultyLive = dedupeFacultyExamSchedules(rosterExams.facultyLive).sort(
    (a, b) => new Date(a.starts_at).getTime() - new Date(b.starts_at).getTime(),
  );
  const facultyUpcoming = dedupeFacultyExamSchedules(rosterExams.facultyUpcoming).sort(
    (a, b) => new Date(a.starts_at).getTime() - new Date(b.starts_at).getTime(),
  );

  const resume = await findResumableElevateX(auth.ctx.user.id).catch((err) => {
    console.error('[student/portal] resume lookup failed', err);
    return null;
  });
  if (resume) {
    const { exam, deadline } = resume;
    const existing = facultyLive.find((s) => s.faculty_exam_request_id === exam.requestId && isScheduleWindowOpen(s));
    if (existing) existing.notice = 'Your attempt is in progress. Continue in the same browser to keep your answers.';
    else {
      const now = new Date().toISOString();
      facultyLive.splice(0, facultyLive.length, {
        id: exam.schedule.id,
        title: exam.title,
        description: null,
        notice: 'Your attempt is still in progress. Continue in the same browser to finish and submit.',
        faculty_exam_request_id: exam.requestId,
        test_id: 'placement_full',
        status: 'live',
        starts_at: exam.schedule.startsAt?.toISOString() ?? now,
        ends_at: deadline.toISOString(),
        target_departments: [],
        target_years: [],
        slot_number: null,
        slot_capacity: null,
        created_by: null,
        created_at: now,
        updated_at: now,
        kind: 'live',
        take_url: '/placement/assessment',
        duration_minutes: Math.round(exam.config.examDurationSec / 60),
        topic: null,
      });
    }
  }

  const slotNotices: never[] = [];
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
