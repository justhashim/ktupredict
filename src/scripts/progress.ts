// Revision progress, kept only in this browser. One key holds every course the
// student has opened, so the home page can offer "Continue revising".
const KEY = 'ktupredict-progress';
const KEEP = 12;

export interface CourseProgress {
  readonly name: string;
  readonly total: number;
  /** revised topics, by topicId. Entries saved before topic IDs existed hold ranks instead (see migrate). */
  readonly done: readonly (string | number)[];
  readonly at: number;
  /** ISO exam start, so "Continue revising" can show the countdown */
  readonly exam?: string;
  /** the first topic, in rank order, not yet revised */
  readonly next?: { readonly rank: number; readonly name: string };
  /** when each revised topic (keyed like done) was last revised, for spaced review */
  readonly doneAt?: Readonly<Record<string, number>>;
  /** legacy rank-based entries only: fingerprint of the topic order those ranks refer to (orderKey) */
  readonly order?: string;
  /** removed from "Continue revising" by the student; the ticks stay, and the next visit clears it */
  readonly hidden?: boolean;
}
type Store = Record<string, CourseProgress>;

const isProgress = (v: unknown): v is CourseProgress => {
  if (!v || typeof v !== 'object') return false;
  const p = v as Record<string, unknown>;
  return typeof p.name === 'string' && typeof p.total === 'number' && typeof p.at === 'number'
    && Array.isArray(p.done) && (p.done.every((n) => Number.isInteger(n)) || p.done.every((n) => typeof n === 'string'))
    && (p.exam === undefined || typeof p.exam === 'string')
    && (p.order === undefined || typeof p.order === 'string')
    && (p.hidden === undefined || typeof p.hidden === 'boolean')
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

/** Take a course off "Continue revising" without losing its ticks. Opening the course saves a fresh
 * entry without the flag, so it comes back on its own. */
export const hide = (code: string): void => {
  const all = readAll();
  const entry = all[code];
  if (!entry) return;
  try { localStorage.setItem(KEY, JSON.stringify({ ...all, [code]: { ...entry, hidden: true } })); } catch { /* storage blocked */ }
};

export const recent = (n: number): readonly (CourseProgress & { readonly code: string })[] =>
  Object.entries(readAll())
    .filter(([, p]) => !p.hidden)
    .map(([code, p]) => ({ code, ...p }))
    .sort((a, b) => b.at - a.at)
    .slice(0, n);

/** FNV-1a, 32-bit, as 8 hex digits. */
const fnv = (text: string): string => {
  let h = 0x811c9dc5;
  for (const ch of text) {
    h ^= ch.codePointAt(0) ?? 0;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
};

/** Fingerprint of the topic names in rank order. Legacy ticks are ranks, so a re-export that reorders
 * topics changes this key and those ticks no longer point at the topics they were made on. */
export const orderKey = (names: readonly string[]): string => fnv(names.join('\n'));

/** Stable IDs for a course's topics: a hash of module and name, so a tick stays on its topic when a
 * re-export changes the ranks. A name repeated in one module gets -2, -3… in the order given. */
export const topicIds = (topics: readonly { readonly name: string; readonly module: number }[]): readonly string[] => {
  const seen = new Map<string, number>();
  return topics.map((t) => {
    const id = fnv(`${t.module}\n${t.name}`);
    const n = (seen.get(id) ?? 0) + 1;
    seen.set(id, n);
    return n === 1 ? id : `${id}-${n}`;
  });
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

export interface PageTopic { readonly rank: number; readonly name: string; readonly id: string }

/** A course's earlier topic orders, newest first: [order fingerprint (orderKey), topic IDs in rank order]. */
export type PastOrders = readonly (readonly [string, readonly string[]])[];

/** The topic IDs a legacy rank-based entry's ticks were made on, if its order is known: the page's own order,
 * or a past one found by its fingerprint or, for entries saved before fingerprints, by the saved "next" topic
 * sitting at its saved rank. When several past orders fit "next" but put the ticks on different topics, the
 * order is unknown: misplaced ticks are worse than cleared ones. */
const legacyTicks = (saved: CourseProgress, topics: readonly PageTopic[], order: string | undefined,
  past: PastOrders): readonly (string | undefined)[] | undefined => {
  const on = (ids: readonly string[]): readonly (string | undefined)[] => saved.done.map((r) => ids[Number(r) - 1]);
  const nameAt = (r: number): string | undefined => topics.find((t) => t.rank === r)?.name;
  if (!isStale(saved, order, nameAt)) return on(topics.map((t) => t.id));
  if (saved.order !== undefined) {
    const ids = past.find(([key]) => key === saved.order)?.[1];
    return ids && on(ids);
  }
  const next = saved.next;
  if (next === undefined) return undefined;
  const nameOf = new Map(topics.map((t) => [t.id, t.name]));
  const fits = past.filter(([, ids]) => nameOf.get(ids[next.rank - 1] ?? '') === next.name).map(([, ids]) => on(ids));
  const asSet = (ids: readonly (string | undefined)[]): string => [...ids].sort().join('\n');
  const same = fits.every((f) => asSet(f) === asSet(fits[0] ?? []));
  return fits.length > 0 && same ? fits[0] : undefined;
};

/** The saved ticks for the topics on this page, keyed by topic ID, with when each was last revised.
 * Legacy rank-based entries are moved onto IDs through the order they were saved against (the page's, or one
 * of the course's past orders); only if that order is unknown are they cleared (cleared: true). */
export const migrate = (saved: CourseProgress | undefined, topics: readonly PageTopic[], order: string | undefined,
  past: PastOrders = []):
  { readonly doneAt: ReadonlyMap<string, number>; readonly cleared: boolean } => {
  if (!saved || saved.done.length === 0) return { doneAt: new Map(), cleared: false };
  // Entries saved before review times existed count from their last visit.
  const when = (key: string): number => saved.doneAt?.[key] ?? saved.at;
  const ids = new Set(topics.map((t) => t.id));
  if (saved.done.every((d) => typeof d === 'string')) {
    return { doneAt: new Map(saved.done.filter((id) => ids.has(id)).map((id) => [id, when(id)])), cleared: false };
  }
  const placedOn = legacyTicks(saved, topics, order, past);
  if (placedOn === undefined) return { doneAt: new Map(), cleared: true };
  const placed = saved.done
    .map((r, i) => [placedOn[i], when(String(r))] as const)
    .filter((pair): pair is readonly [string, number] => pair[0] !== undefined && ids.has(pair[0]));
  return { doneAt: new Map(placed), cleared: false };
};
