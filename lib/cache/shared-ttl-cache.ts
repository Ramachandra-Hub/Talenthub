/**
 * Per-process TTL cache with single-flight loading.
 * When hundreds of students request the same exam data at once, only one
 * database read runs per worker.
 */
type Entry<T> = { value?: T; expiresAt: number; hasValue: boolean; pending?: Promise<T> };

export type SharedTtlCache<T> = {
  get(key: string, load: () => Promise<T>): Promise<T>;
  invalidate(key?: string): void;
};

export function createSharedTtlCache<T>(options: {
  ttlMs: number;
  maxEntries?: number;
  /** Serve the last good value for this long when a refresh fails. */
  staleOnErrorMs?: number;
}): SharedTtlCache<T> {
  const max = options.maxEntries ?? 200;
  const stale = options.staleOnErrorMs ?? 0;
  const map = new Map<string, Entry<T>>();

  return {
    get(key, load) {
      const now = Date.now();
      const hit = map.get(key);
      if (hit?.hasValue && hit.expiresAt > now) return Promise.resolve(hit.value as T);
      if (hit?.pending) return hit.pending;

      const entry: Entry<T> = hit ?? { expiresAt: 0, hasValue: false };
      const pending = (async () => {
        try {
          const value = await load();
          entry.value = value;
          entry.hasValue = true;
          entry.expiresAt = Date.now() + options.ttlMs;
          return value;
        } catch (err) {
          if (entry.hasValue && stale > 0 && Date.now() - entry.expiresAt < stale) {
            return entry.value as T;
          }
          if (map.get(key) === entry) map.delete(key);
          throw err;
        } finally {
          entry.pending = undefined;
        }
      })();
      entry.pending = pending;
      if (!hit) {
        if (map.size >= max) {
          const oldest = map.keys().next().value;
          if (oldest !== undefined) map.delete(oldest);
        }
        map.set(key, entry);
      }
      return pending;
    },
    invalidate(key) {
      if (key === undefined) map.clear();
      else map.delete(key);
    },
  };
}
