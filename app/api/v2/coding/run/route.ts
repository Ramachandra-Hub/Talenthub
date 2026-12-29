import { NextResponse } from 'next/server';
import { getDbService } from '@/lib/db/get-db-service';
import { executeCode } from '@/lib/coding/execute';
import { parseCodingRunRequest } from '@/lib/coding/parse-run-request';
import { requireAuth } from '@/lib/server-auth';
import { rateLimitInMemory } from '@/lib/rate-limit';
import { auth } from '@/auth';
import { useAwsStack } from '@/lib/aws/stack';
import type { ExecuteResult } from '@/lib/coding/types';

export const runtime = 'nodejs';
export const maxDuration = 30;

/** Wandbox Java needs headroom; stay under common Vercel gateway limits. */
const INTERACTIVE_BUDGET_MS = 26_000;

function timeoutResult(): ExecuteResult {
  return {
    stdout: '',
    stderr:
      'Compile timed out. Click Compile & run again in a few seconds.\n(Remote compiler was slow — your code was not rejected.)',
    exitCode: 1,
    runtimeMs: INTERACTIVE_BUDGET_MS,
    memoryKb: null,
    engine: 'fallback',
  };
}

export async function POST(request: Request) {
  const authResult = await requireAuth(['student', 'admin'], request);
  if ('response' in authResult) return authResult.response;

  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
    }

    const parsed = parseCodingRunRequest(body);
    if ('error' in parsed) {
      // Empty editor is soft validation — 200 so the UI shows the message without Network 400.
      if (parsed.empty) {
        return NextResponse.json({
          stdout: '',
          stderr: parsed.error,
          exitCode: 1,
          runtimeMs: 0,
          memoryKb: null,
          engine: 'fallback',
          error: parsed.error,
        });
      }
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }

    const { language, sourceCode, stdin } = parsed;

    if (!rateLimitInMemory(`coding-run:${authResult.ctx.user.id}`, 30, 60_000).ok) {
      return NextResponse.json({
        stdout: '',
        stderr: 'Too many runs in a minute. Wait a few seconds and try again.',
        exitCode: 1,
        runtimeMs: 0,
        memoryKb: null,
        engine: 'fallback',
        unavailable: true,
      });
    }

    const result = await Promise.race([
      executeCode(language, sourceCode, stdin, { interactive: true }),
      new Promise<ExecuteResult>((resolve) =>
        setTimeout(() => resolve(timeoutResult()), INTERACTIVE_BUDGET_MS),
      ),
    ]);

    try {
      const service = getDbService();
      let userId: string | undefined;
      if (useAwsStack()) {
        userId = (await auth())?.user?.id;
      } else {
        userId = (await service.auth.getUser('')).data.user?.id;
      }
      if (service && userId) {
        await service.from('coding_submissions').insert({
          user_id: userId,
          language,
          source_code: sourceCode,
          stdin: stdin || null,
          stdout: result.stdout,
          stderr: result.stderr,
          status: result.exitCode === 0 ? 'accepted' : 'error',
          runtime_ms: result.runtimeMs,
          memory_kb: result.memoryKb,
        });
      }
    } catch {
      /* ignore */
    }

    return NextResponse.json({
      stdout: result.stdout,
      stderr: result.stderr,
      exitCode: result.exitCode,
      runtimeMs: result.runtimeMs,
      memoryKb: result.memoryKb,
      engine: result.engine,
      unavailable: result.engine === 'fallback',
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Execution failed';
    console.error('[coding/run]', message, error);
    return NextResponse.json(
      {
        stdout: '',
        stderr: `${message}\n\nClick Compile & run again.`,
        exitCode: 1,
        runtimeMs: 0,
        memoryKb: null,
        engine: 'fallback',
        unavailable: true,
        error: message,
      },
      { status: 200 },
    );
  }
}
