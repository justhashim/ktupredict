/** localStorage that never throws: any failure falls back to an in-memory map for the session. */
export function safeStorage(get: () => Storage | undefined): {
  read(key: string): string | null;
  write(key: string, v: string): void;
} {
  const mem = new Map<string, string>();
  return {
    read(key) {
      try {
        const v = get()?.getItem(key);
        if (typeof v === 'string') return v;
      } catch {
        /* fall through to memory */
      }
      return mem.get(key) ?? null;
    },
    write(key, v) {
      mem.set(key, v);
      try {
        get()?.setItem(key, v);
      } catch {
        /* kept in memory */
      }
    },
  };
}

export const doneKey = (code: string): string => `ktupredict:done:${code}`;

export function parseDone(raw: string | null): number[] {
  if (!raw) return [];
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((x): x is number => Number.isInteger(x)) : [];
  } catch {
    return [];
  }
}

export const serializeDone = (done: Set<number>): string => JSON.stringify([...done].sort((a, b) => a - b));

export function toggleDone(done: Set<number>, rank: number, on: boolean): Set<number> {
  const next = new Set(done);
  if (on) next.add(rank);
  else next.delete(rank);
  return next;
}
