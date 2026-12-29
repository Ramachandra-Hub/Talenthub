/** Bounded concurrency for code execution so a burst of students cannot overwhelm the runner. */

type Waiter = { grant: () => void; timer: ReturnType<typeof setTimeout> };

export class ExecutionQueueFullError extends Error {
  constructor() {
    super('The code runner is busy right now');
  }
}

export function createExecutionQueue(limit: number, maxWaiting: number) {
  let active = 0;
  const waiting: Waiter[] = [];

  const release = () => {
    const next = waiting.shift();
    if (next) {
      clearTimeout(next.timer);
      next.grant();
    } else {
      active -= 1;
    }
  };

  return {
    async run<T>(task: () => Promise<T>, maxWaitMs: number): Promise<T> {
      if (active < limit) {
        active += 1;
      } else {
        if (waiting.length >= maxWaiting) throw new ExecutionQueueFullError();
        await new Promise<void>((resolve, reject) => {
          const waiter: Waiter = {
            grant: resolve,
            timer: setTimeout(() => {
              const i = waiting.indexOf(waiter);
              if (i >= 0) waiting.splice(i, 1);
              reject(new ExecutionQueueFullError());
            }, maxWaitMs),
          };
          waiting.push(waiter);
        });
      }
      try {
        return await task();
      } finally {
        release();
      }
    },
    stats: () => ({ active, waiting: waiting.length }),
  };
}
