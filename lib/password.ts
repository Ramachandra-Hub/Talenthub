import { compare, hash } from 'bcryptjs';
import type { Worker } from 'node:worker_threads';

const ROUNDS = 12;

/*
 * bcryptjs is pure JavaScript and blocks the event loop. Offloading it to a small
 * worker pool keeps exam traffic responsive while hundreds of students sign in.
 * Built-ins are resolved lazily so this module stays safe in browser bundles.
 */
type Job = {
  op: 'hash' | 'compare';
  plain: string;
  arg: string | number;
  resolve: (value: string | boolean) => void;
  fallback: () => void;
};
type Slot = { worker: Worker; job: Job | null };
type Pool = { slots: Slot[]; queue: Job[]; size: number; disabled: boolean };

const WORKER_SOURCE = `
const { parentPort, workerData } = require('node:worker_threads');
const bcrypt = require(workerData.bcryptPath);
parentPort.on('message', (m) => {
  try {
    const value = m.op === 'hash' ? bcrypt.hashSync(m.plain, m.arg) : bcrypt.compareSync(m.plain, m.arg);
    parentPort.postMessage({ value });
  } catch (err) {
    parentPort.postMessage({ error: true });
  }
});
`;

const store = globalThis as typeof globalThis & { __talenthubBcryptPool?: Pool };

function builtin<T>(name: string): T | null {
  const proc = (globalThis as { process?: { getBuiltinModule?: (id: string) => unknown } }).process;
  if (!proc || typeof proc.getBuiltinModule !== 'function' || typeof window !== 'undefined') return null;
  return (proc.getBuiltinModule(name) as T) ?? null;
}

function getPool(): Pool | null {
  if (store.__talenthubBcryptPool) return store.__talenthubBcryptPool;
  const threads = builtin<typeof import('node:worker_threads')>('node:worker_threads');
  const mod = builtin<typeof import('node:module')>('node:module');
  const path = builtin<typeof import('node:path')>('node:path');
  const os = builtin<typeof import('node:os')>('node:os');
  if (!threads || !mod || !path || !os || process.env.NEXT_RUNTIME === 'edge') return null;

  const configured = Number(process.env.BCRYPT_WORKERS);
  const cores = os.availableParallelism?.() ?? os.cpus().length;
  const size = Number.isFinite(configured) && configured >= 0
    ? Math.min(32, Math.floor(configured))
    : Math.max(1, Math.min(12, cores - 1));
  const pool: Pool = { slots: [], queue: [], size, disabled: size === 0 || !threads.isMainThread };
  store.__talenthubBcryptPool = pool;
  if (pool.disabled) return pool;

  try {
    const bcryptPath = mod.createRequire(path.join(process.cwd(), 'package.json')).resolve('bcryptjs');
    for (let i = 0; i < size; i += 1) spawn(pool, threads, bcryptPath);
  } catch {
    disable(pool);
  }
  return pool;
}

function disable(pool: Pool) {
  pool.disabled = true;
  for (const slot of pool.slots.splice(0)) {
    slot.job?.fallback();
    slot.job = null;
    void slot.worker.terminate();
  }
  for (const job of pool.queue.splice(0)) job.fallback();
}

function spawn(pool: Pool, threads: typeof import('node:worker_threads'), bcryptPath: string) {
  const slot: Slot = {
    worker: new threads.Worker(WORKER_SOURCE, { eval: true, workerData: { bcryptPath } }),
    job: null,
  };
  slot.worker.on('message', (m: { value?: string | boolean; error?: boolean }) => {
    const job = slot.job;
    slot.job = null;
    if (job) {
      if (m.error) job.fallback();
      else job.resolve(m.value as string | boolean);
    }
    pump(pool);
  });
  slot.worker.on('error', () => disable(pool));
  slot.worker.on('exit', () => {
    if (!pool.disabled) disable(pool);
  });
  slot.worker.unref();
  pool.slots.push(slot);
}

function pump(pool: Pool) {
  for (const slot of pool.slots) {
    if (!slot.job && pool.queue.length) {
      const job = pool.queue.shift()!;
      slot.job = job;
      slot.worker.ref();
      slot.worker.postMessage({ op: job.op, plain: job.plain, arg: job.arg });
    } else if (!slot.job) {
      slot.worker.unref();
    }
  }
}

function run<T extends string | boolean>(
  op: Job['op'],
  plain: string,
  arg: string | number,
  direct: () => Promise<T>,
): Promise<T> {
  const pool = getPool();
  if (!pool || pool.disabled || typeof plain !== 'string') return direct();
  return new Promise<T>((resolve, reject) => {
    pool.queue.push({
      op,
      plain,
      arg,
      resolve: resolve as Job['resolve'],
      fallback: () => {
        direct().then(resolve, reject);
      },
    });
    pump(pool);
  });
}

export async function hashPassword(plain: string): Promise<string> {
  return run('hash', plain, ROUNDS, () => hash(plain, ROUNDS));
}

/** Roster hashes use a lighter cost: bursts of exam-day logins must verify in seconds. */
export const ROSTER_ROUNDS = 10;

export async function hashRosterSecret(plain: string): Promise<string> {
  return run('hash', plain, ROSTER_ROUNDS, () => hash(plain, ROSTER_ROUNDS));
}

export async function verifyPassword(plain: string, passwordHash: string | null | undefined): Promise<boolean> {
  if (!passwordHash) return false;
  return run('compare', plain, passwordHash, () => compare(plain, passwordHash));
}
