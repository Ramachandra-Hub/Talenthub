type SubmitFetch = () => Promise<Response>;

export type RetryOptions = {
  attempts?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  /** Retry network errors and every 5xx. Only safe for idempotent requests. */
  resilient?: boolean;
};

const TRANSIENT = [429, 502, 503, 504];

/** Exponential backoff with jitter so hundreds of clients do not retry in lockstep. */
export function retryDelayMs(attempt: number, baseDelayMs = 1000, maxDelayMs = 8000): number {
  const ceiling = Math.min(maxDelayMs, baseDelayMs * 2 ** attempt);
  return Math.round(ceiling / 2 + Math.random() * (ceiling / 2));
}

/** fetch with an upper bound, so a hung connection cannot stall the exam. */
export async function fetchWithTimeout(url: string, init: RequestInit = {}, timeoutMs = 20_000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { credentials: 'include', cache: 'no-store', ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/** Retry transient submit failures (503/502/504/429) with short backoff. */
export async function fetchSubmitWithRetry(fetchFn: SubmitFetch, options?: RetryOptions): Promise<Response> {
  const maxAttempts = Math.max(1, options?.attempts ?? 5);
  const baseDelayMs = options?.baseDelayMs ?? 1000;
  const resilient = Boolean(options?.resilient);
  let last: Response | null = null;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const isLast = attempt >= maxAttempts - 1;
    let res: Response;
    try {
      res = await fetchFn();
    } catch (err) {
      if (!resilient || isLast) throw err;
      await new Promise((r) => setTimeout(r, retryDelayMs(attempt, baseDelayMs, options?.maxDelayMs)));
      continue;
    }
    last = res;
    if (res.ok || res.status === 403 || res.status === 409) return res;
    const transient = TRANSIENT.includes(res.status) || (resilient && (res.status >= 500 || res.status === 408));
    if (!transient || isLast) return res;
    const delay = resilient ? retryDelayMs(attempt, baseDelayMs, options?.maxDelayMs) : baseDelayMs * (attempt + 1);
    await new Promise((r) => setTimeout(r, delay));
  }

  return last ?? new Response(null, { status: 503 });
}
