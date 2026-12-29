import {
  getCodingLanguage,
  type CodingLanguageId,
} from '@/lib/coding/languages';
import { isServerlessHost } from '@/lib/coding/execute-environment';
import { executeJavaScriptInProcess } from '@/lib/coding/execute-inprocess-js';
import { executeViaJudge0, isJudge0Available } from '@/lib/coding/execute-judge0';
import { executeCodeLocal } from '@/lib/coding/execute-local';
import { executeViaWandbox } from '@/lib/coding/execute-wandbox';
import type { ExecuteResult } from '@/lib/coding/types';
import { createExecutionQueue } from '@/lib/coding/execution-queue';

export type { CodingLanguageId as CodingLanguage };
export type { ExecuteResult } from '@/lib/coding/types';

const PUBLIC_PISTON_HOST = 'emkc.org';

/**
 * Self-hosted Piston only. Public emkc.org Piston is whitelist-only since 2026-02-15
 * and returns HTTP 401 for unlisted apps — do not call it during exams.
 */
function pistonUrl(): string | null {
  const url = process.env.PISTON_API_URL?.trim();
  if (!url || url.includes('YOUR_')) return null;
  try {
    const host = new URL(url).hostname;
    if (host === PUBLIC_PISTON_HOST || host.endsWith('.emkc.org')) return null;
    return url;
  } catch {
    return null;
  }
}

// Piston's stock limits are 3000 ms run / 10000 ms compile; larger values are rejected with HTTP 400.
function envInt(name: string, fallback: number, min: number, max: number): number {
  const raw = Number(process.env[name]);
  return Number.isFinite(raw) && raw >= min ? Math.min(max, Math.floor(raw)) : fallback;
}

/** How long to wait for self-hosted Piston, including time queued behind other jobs during big contests. */
function pistonTimeoutMs(): number {
  const raw = Number(process.env.PISTON_TIMEOUT_MS);
  return Number.isFinite(raw) && raw >= 5_000 ? raw : 12_000;
}

/** On-prem: never run student code outside the Piston sandbox (no local spawn, no public runners). */
function sandboxOnly(): boolean {
  const flag = process.env.CODING_SANDBOX_ONLY?.trim().toLowerCase();
  // Fail closed: a missing runner URL must never fall back to local execution.
  return flag === '1' || flag === 'true';
}

function wandboxDisabled(): boolean {
  return process.env.CODING_DISABLE_WANDBOX === '1' || process.env.CODING_DISABLE_WANDBOX === 'true';
}

/** Piston executes Java as Main.java — public/main class must be Main. */
function prepareJavaSourceForPiston(source: string): string {
  let next = source.replace(/\r\n/g, '\n');
  if (/\bpublic\s+class\s+\w+/.test(next)) {
    next = next.replace(/\bpublic\s+class\s+\w+/, 'public class Main');
  } else if (/\bclass\s+\w+/.test(next)) {
    next = next.replace(/\bclass\s+\w+/, 'class Main');
  }
  return next;
}

function prepareSourceForPiston(languageId: CodingLanguageId, source: string): string {
  if (languageId === 'java') return prepareJavaSourceForPiston(source);
  return source;
}

async function executeViaPiston(
  languageId: CodingLanguageId,
  sourceCode: string,
  stdin: string,
  url: string,
  timeoutMs = 12_000,
  safeLimits = false,
): Promise<ExecuteResult> {
  const lang = getCodingLanguage(languageId);
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        language: lang.piston.language,
        version: lang.piston.version,
        files: [{ name: lang.fileName, content: prepareSourceForPiston(languageId, sourceCode) }],
        stdin,
        run_timeout: safeLimits ? 3_000 : envInt('PISTON_RUN_TIMEOUT_MS', Math.min(8_000, Math.max(3_000, timeoutMs - 2_000)), 1_000, 8_000),
        compile_timeout: Math.min(10_000, Math.max(4_000, timeoutMs - 1_000)),
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      if (!safeLimits && res.status === 400 && /timeout/i.test(text)) {
        return await executeViaPiston(languageId, sourceCode, stdin, url, timeoutMs, true);
      }
      throw new Error(`Piston HTTP ${res.status}${text ? `: ${text.slice(0, 200)}` : ''}`);
    }

    const data = (await res.json()) as {
      run?: { stdout?: string; stderr?: string; code?: number; memory?: number; signal?: string | null; message?: string | null };
      compile?: { stdout?: string; stderr?: string; code?: number };
    };

    const compileErr = data.compile?.stderr ?? '';
    const runOut = data.run?.stdout ?? '';
    const runErr = data.run?.stderr ?? '';
    const stderr = [compileErr, runErr].filter(Boolean).join('\n');
    return {
      stdout: runOut,
      stderr:
        stderr ||
        (data.run && data.run.code == null
          ? data.run.message || (data.run.signal && data.run.signal !== 'SIGKILL' ? `Stopped (${data.run.signal})` : 'Time limit exceeded')
          : ''),
      exitCode: data.run?.code ?? 1,
      runtimeMs: Date.now() - started,
      memoryKb: data.run?.memory != null ? Math.round(data.run.memory / 1024) : null,
      engine: 'piston',
    };
  } finally {
    clearTimeout(timer);
  }
}

/** Host/container infra failures — not student code errors; retry another runner. */
function isInfraRunnerFailure(text: string): boolean {
  const t = text.toLowerCase();
  return (
    t.includes('enoent') ||
    t.includes('not found') ||
    t.includes('was not found') ||
    t.includes('runtime not found') ||
    t.includes('cannot run') ||
    t.includes('serverless cannot run') ||
    t.includes('oci runtime error') ||
    t.includes('crun: clone') ||
    t.includes('crun:') ||
    t.includes('resource temporarily unavailable') ||
    t.includes('cannot allocate memory') ||
    t.includes('failed to create shim task') ||
    t.includes('container create failed') ||
    t.includes('runc:') ||
    t.includes('no space left') ||
    t.includes('failed to get uid') ||
    t.includes('exit status: 125') ||
    t.includes('wandbox http 500') ||
    t.includes('wandbox http 502') ||
    t.includes('wandbox http 503') ||
    t.includes('remote runner failed')
  );
}

function localRuntimeMissing(result: ExecuteResult): boolean {
  // Successful sandboxed output such as "Not Found" is the student's answer.
  if (result.engine === 'piston') {
    if (result.exitCode === 0) return false;
    const err = String(result.stderr ?? '').toLowerCase();
    return /runtime is unknown|oci runtime|runc:|resource temporarily unavailable|failed to create/.test(err);
  }
  return isInfraRunnerFailure(`${result.stderr} ${result.stdout}`);
}

function softFailure(languageId: CodingLanguageId, message: string, started: number): ExecuteResult {
  const lang = getCodingLanguage(languageId);
  const clean = message
    .replace(/this operation was aborted/gi, 'remote compiler timed out')
    .replace(/piston http 401[^|]*/gi, '')
    .replace(/oci runtime error[^|]*/gi, '')
    .replace(/crun:[^|]*/gi, '')
    .replace(/resource temporarily unavailable[^|]*/gi, '')
    .replace(/failed to get uid[^|]*/gi, 'temporary sandbox error')
    .replace(/\s*\|\s*/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return {
    stdout: '',
    stderr: `${lang.label}: ${clean || 'Remote compiler unavailable'}\n\nClick Compile & run again. Paste sample input if your program reads stdin.`,
    exitCode: 1,
    runtimeMs: Date.now() - started,
    memoryKb: null,
    engine: 'fallback',
  };
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

/**
 * Remote chain: optional Piston → Judge0 CE → Wandbox.
 * Judge0 first for reliability while Wandbox intermittently returns uid/exit 125.
 */
async function executeRemote(
  languageId: CodingLanguageId,
  sourceCode: string,
  stdin: string,
  interactive = false,
): Promise<ExecuteResult> {
  const errors: string[] = [];

  const piston = pistonUrl();
  if (piston) {
    try {
      const pistonResult = await executeViaPiston(
        languageId,
        sourceCode,
        stdin,
        piston,
        interactive ? 12_000 : 15_000,
      );
      if (!localRuntimeMissing(pistonResult)) {
        return pistonResult;
      }
      errors.push(pistonResult.stderr || 'Piston container unavailable');
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
    }
  }

  if (isJudge0Available()) {
    try {
      const judge0Result = await executeViaJudge0(languageId, sourceCode, stdin);
      if (!localRuntimeMissing(judge0Result)) {
        return judge0Result;
      }
      errors.push(judge0Result.stderr || 'Judge0 unavailable');
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
    }
  }

  if (!wandboxDisabled()) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const wandboxResult = await executeViaWandbox(languageId, sourceCode, stdin);
        if (!localRuntimeMissing(wandboxResult)) {
          return wandboxResult;
        }
        errors.push(wandboxResult.stderr || 'Wandbox sandbox unavailable');
      } catch (err) {
        errors.push(err instanceof Error ? err.message : String(err));
      }
      if (attempt === 0) await sleep(350);
    }
  }

  const detail = errors
    .filter(
      (e) =>
        !/piston http 401|whitelist only|oci runtime|crun:|resource temporarily unavailable/i.test(
          e,
        ),
    )
    .join(' | ');
  throw new Error(detail || 'Remote compiler unavailable. Try again in a few seconds.');
}

function normalizeStdin(stdin: string): string {
  if (!stdin) return '';
  return stdin.endsWith('\n') ? stdin : `${stdin}\n`;
}

// Shared across route bundles in the same process.
const queueStore = globalThis as typeof globalThis & {
  __codingQueue?: ReturnType<typeof createExecutionQueue>;
};
const executionQueue = (queueStore.__codingQueue ??= createExecutionQueue(
  envInt('CODING_MAX_CONCURRENCY', 16, 1, 512),
  2000,
));
const MAX_OUTPUT = 64_000;

export async function executeCode(
  languageId: CodingLanguageId,
  sourceCode: string,
  stdin = '',
  options?: { interactive?: boolean },
): Promise<ExecuteResult> {
  const started = Date.now();
  try {
    const result = await executionQueue.run(
      () => executeCodeNow(languageId, sourceCode, stdin, options),
      options?.interactive ? 15_000 : 5 * 60_000,
    );
    if ((result.stdout?.length ?? 0) > MAX_OUTPUT || (result.stderr?.length ?? 0) > MAX_OUTPUT) {
      return { ...result, stdout: (result.stdout ?? '').slice(0, MAX_OUTPUT), stderr: (result.stderr ?? '').slice(0, MAX_OUTPUT) };
    }
    return result;
  } catch (error) {
    return softFailure(languageId, error instanceof Error ? error.message : 'Code runner busy', started);
  }
}

async function executeCodeNow(
  languageId: CodingLanguageId,
  sourceCode: string,
  stdin = '',
  options?: { interactive?: boolean },
): Promise<ExecuteResult> {
  const started = Date.now();
  stdin = normalizeStdin(stdin);
  const interactive = Boolean(options?.interactive);

  if (sandboxOnly()) {
    const url = pistonUrl();
    if (!url) return softFailure(languageId, 'The code runner is unavailable', started);
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const result = await executeViaPiston(languageId, sourceCode, stdin, url, pistonTimeoutMs());
        if (!localRuntimeMissing(result) || attempt === 1) return result;
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        if (/runtime is unknown/i.test(msg)) {
          return softFailure(languageId, 'This language is not available for this exam', started);
        }
        console.warn('[coding] sandbox run failed:', msg);
        if (attempt === 1 || /abort/i.test(msg)) break;
      }
      await sleep(300);
    }
    return softFailure(languageId, 'The code runner is busy right now', started);
  }

  if (isServerlessHost()) {
    if (languageId === 'javascript') {
      try {
        const inProc = executeJavaScriptInProcess(sourceCode, stdin);
        if (inProc.exitCode === 0 || !localRuntimeMissing(inProc)) {
          return inProc;
        }
      } catch {
        /* remote */
      }
    }
    try {
      return await executeRemote(languageId, sourceCode, stdin, interactive);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Remote execution failed';
      return softFailure(languageId, msg, started);
    }
  }

  const piston = pistonUrl();
  if (piston) {
    try {
      const pistonResult = await executeViaPiston(
        languageId,
        sourceCode,
        stdin,
        piston,
        pistonTimeoutMs(),
      );
      if (!localRuntimeMissing(pistonResult) || sandboxOnly()) {
        return pistonResult;
      }
    } catch (error) {
      if (sandboxOnly()) {
        const msg = error instanceof Error ? error.message : 'Code runner busy';
        return softFailure(languageId, msg, started);
      }
    }
  }

  try {
    const local = await executeCodeLocal(languageId, sourceCode, stdin);
    if (localRuntimeMissing(local)) {
      if (languageId === 'javascript') {
        try {
          return executeJavaScriptInProcess(sourceCode, stdin);
        } catch {
          /* remote */
        }
      }
      try {
        return await executeRemote(languageId, sourceCode, stdin);
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Remote execution failed';
        return softFailure(languageId, msg, started);
      }
    }
    return local;
  } catch (error) {
    try {
      return await executeRemote(languageId, sourceCode, stdin);
    } catch {
      const msg = error instanceof Error ? error.message : 'Execution failed';
      return softFailure(languageId, msg, started);
    }
  }
}
