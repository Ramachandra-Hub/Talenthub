import { ELEVATEX_TEST_ID } from '@/lib/elevatex';

/* eslint-disable @typescript-eslint/no-explicit-any */

/** Stand-in for the faculty request writer, which needs a real database. */
export async function fakeCreateExamRequest(input: any) {
  const { prisma } = (await import('@/lib/prisma')) as any;
  const row = await prisma.facultyExamRequest.create({
    data: { title: input.title, topic: input.topic, status: 'approved', publishedTestId: ELEVATEX_TEST_ID, testType: input.testType },
  });
  return { requestId: row.id, testId: ELEVATEX_TEST_ID, department: input.primaryDepartment, target_branches: [] };
}
