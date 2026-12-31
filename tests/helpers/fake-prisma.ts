import { randomUUID } from 'node:crypto';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Row = Record<string, any>;

const val = (v: any) => (v instanceof Date ? v.getTime() : v ?? null);

function matches(row: Row, where: Row = {}): boolean {
  return Object.entries(where).every(([key, cond]) => {
    if (key === 'AND') return cond.every((c: Row) => matches(row, c));
    if (key === 'OR') return cond.some((c: Row) => matches(row, c));
    if (key === 'NOT') return !matches(row, cond);
    if (key === 'examId_rollNumber') return matches(row, cond);
    const v = val(row[key]);
    if (cond && typeof cond === 'object' && !(cond instanceof Date)) {
      if ('in' in cond) return cond.in.includes(v);
      if ('not' in cond) return v !== val(cond.not);
      if ('contains' in cond) return String(v ?? '').includes(cond.contains);
      if ('gte' in cond || 'lte' in cond) {
        return v != null && (!('gte' in cond) || v >= val(cond.gte)) && (!('lte' in cond) || v <= val(cond.lte));
      }
      if ('path' in cond) return cond.path.reduce((o: any, k: string) => o?.[k], row[key]) === cond.equals;
      throw new Error(`fake prisma: unsupported filter on ${key}`);
    }
    return v === val(cond);
  });
}

/** Just enough of Prisma, in memory, to run the open-link flow end to end. */
export function createFakePrisma() {
  const tables: Record<string, Row[]> = {};
  const rows = (name: string) => (tables[name] ??= []);
  const defaults: Record<string, Row> = {
    exam: { openLinkEnabled: false, openLinkToken: null, openLinkNoCameraToken: null, openLinkPassword: null, subjects: [], updatedAt: new Date() },
    examOpenLinkEntry: { cameraRequired: true },
    testAttempt: { completedAt: null },
    user: { college: null },
  };
  const view = (name: string, row: Row | undefined) =>
    !row
      ? null
      : name === 'exam'
        ? { ...row, _count: { openLinkEntries: rows('examOpenLinkEntry').filter((e) => e.examId === row.id).length } }
        : { ...row };

  const model = (name: string) => {
    const find = (args: Row = {}) => {
      let out = rows(name).filter((r) => matches(r, args.where));
      const [k, dir] = Object.entries(args.orderBy ?? {})[0] ?? [];
      if (k) out = [...out].sort((a, b) => (val(a[k]) > val(b[k]) ? 1 : -1) * (dir === 'desc' ? -1 : 1));
      return args.take ? out.slice(0, args.take) : out;
    };
    const insert = (data: Row) => {
      const row = { id: randomUUID(), createdAt: new Date(), ...defaults[name], ...data };
      rows(name).push(row);
      return view(name, row);
    };
    return {
      findUnique: async (a: Row) => view(name, find(a)[0]),
      findFirst: async (a: Row) => view(name, find(a)[0]),
      findMany: async (a: Row) => find(a).map((r) => view(name, r)),
      create: async (a: Row) => insert(a.data),
      createMany: async (a: Row) => {
        for (const d of a.data) if (!rows(name).some((r) => r.id === d.id)) insert(d);
        return { count: a.data.length };
      },
      update: async (a: Row) => view(name, Object.assign(find(a)[0]!, a.data)),
      updateMany: async (a: Row) => {
        const hit = find(a);
        hit.forEach((r) => Object.assign(r, a.data));
        return { count: hit.length };
      },
      deleteMany: async (a: Row) => {
        const hit = find(a);
        tables[name] = rows(name).filter((r) => !hit.includes(r));
        return { count: hit.length };
      },
      groupBy: async (a: Row) => {
        const k = a.by[0];
        const counts = new Map<any, number>();
        for (const r of find(a)) counts.set(r[k], (counts.get(r[k]) ?? 0) + 1);
        return [...counts].map(([id, n]) => ({ [k]: id, _count: { _all: n } }));
      },
    };
  };

  const client: any = new Proxy(
    {},
    {
      get: (_, prop: string) => {
        if (prop === '$transaction') return (ops: Promise<unknown>[]) => Promise.all(ops);
        if (prop === '$reset') return () => Object.keys(tables).forEach((k) => delete tables[k]);
        if (prop === '$rows') return rows;
        if (prop === 'then') return undefined;
        return model(prop);
      },
    },
  );
  return client;
}
