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
}
type Store = Record<string, CourseProgress>;

const isProgress = (v: unknown): v is CourseProgress => {
  if (!v || typeof v !== 'object') return false;
  const p = v as Record<string, unknown>;
  return typeof p.name === 'string' && typeof p.total === 'number' && typeof p.at === 'number'
    && Array.isArray(p.done) && p.done.every((n) => Number.isInteger(n))
    && (p.exam === undefined || typeof p.exam === 'string')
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
