// Revision progress, kept only in this browser. One key holds every course the
// student has opened, so the home page can offer "Continue revising".
const KEY = 'ktupredict-progress';
const KEEP = 12;

export interface CourseProgress {
  readonly name: string;
  readonly total: number;
  readonly done: readonly number[];
  readonly at: number;
  /** ISO exam start, so "Continue revising" can show the countdown */
  readonly exam?: string;
  /** the first topic, in rank order, not yet revised */
  readonly next?: { readonly rank: number; readonly name: string };
  /** when each revised topic (by rank) was last revised, for spaced review */
  readonly doneAt?: Readonly<Record<string, number>>;
  /** fingerprint of the topic order these ranks refer to (orderKey) */
  readonly order?: string;
}
type Store = Record<string, CourseProgress>;

const isProgress = (v: unknown): v is CourseProgress => {
  if (!v || typeof v !== 'object') return false;
  const p = v as Record<string, unknown>;
  return typeof p.name === 'string' && typeof p.total === 'number' && typeof p.at === 'number'
    && Array.isArray(p.done) && p.done.every((n) => Number.isInteger(n))
    && (p.exam === undefined || typeof p.exam === 'string')
    && (p.order === undefined || typeof p.order === 'string')
    && (p.doneAt === undefined || (typeof p.doneAt === 'object' && p.doneAt !== null
      && Object.values(p.doneAt).every((t) => typeof t === 'number')))
    && (p.next === undefined || (typeof p.next === 'object' && p.next !== null
      && Number.isInteger((p.next as Record<string, unknown>).rank) && typeof (p.next as Record<string, unknown>).name === 'string'));
};

export const readAll = (): Store => {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    if (!raw || typeof raw !== 'object') return {};
    // A course code: 3–12 capitals or digits. Matches "PCCST503", rejects "../x" or "pccst503".
    // https://regex101.com/?regex=%5E%5BA-Z0-9%5D%7B3%2C12%7D%24&testString=PCCST503%0Apccst503%0A..%2Fx
    const CODE = /^[A-Z0-9]{3,12}$/;
    return Object.fromEntries(
      Object.entries(raw as Record<string, unknown>)
        .filter((pair): pair is [string, CourseProgress] => CODE.test(pair[0]) && isProgress(pair[1])),
    );
  } catch {
    return {};
  }
};

export const save = (code: string, entry: CourseProgress): void => {
  const all = { ...readAll(), [code]: entry };
  const kept = Object.entries(all).sort((a, b) => b[1].at - a[1].at).slice(0, KEEP);
  try { localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(kept))); } catch { /* storage blocked: progress lasts for this visit only */ }
};

export const recent = (n: number): readonly (CourseProgress & { readonly code: string })[] =>
  Object.entries(readAll())
    .map(([code, p]) => ({ code, ...p }))
    .sort((a, b) => b.at - a.at)
    .slice(0, n);

/** Fingerprint (FNV-1a, 32-bit hex) of the topic names in rank order. Saved ticks are ranks, so a re-export
 * that reorders topics changes this key and the old ticks no longer point at the topics they were made on. */
export const orderKey = (names: readonly string[]): string => {
  let h = 0x811c9dc5;
  for (const ch of names.join('\n')) {
    h ^= ch.codePointAt(0) ?? 0;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
};

/** True when saved ticks were made against a different topic order, so they must be cleared rather than
 * shown on the wrong topics. Entries saved before the order key existed are checked through their saved
 * "next" topic: if that rank now holds a different topic, the order changed. */
export const isStale = (saved: CourseProgress | undefined, order: string | undefined,
  nameAt: (rank: number) => string | undefined): boolean => {
  if (!saved || saved.done.length === 0 || order === undefined) return false;
  if (saved.order !== undefined) return saved.order !== order;
  return saved.next !== undefined && nameAt(saved.next.rank) !== saved.next.name;
};
