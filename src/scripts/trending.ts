// The courses students opened most in the last 24 hours, from /api/trending (counts stay on the server).
// Any failure, a slow answer or too few courses means no trending list: the page falls back to Ready now.
import type { IndexEntry } from './search.ts';
import { isExamFinished } from '../lib/countdown.ts';

/** Fewer than this many is not a trend worth showing. The worker applies the same floor. */
export const TRENDING_MIN = 3;
export const TRENDING_MAX = 5;

const TREND_CACHE_KEY = 'ktupredict-trending-v2';
const TREND_CACHE_TTL_MS = 5 * 60 * 1000;

let pending: Promise<string[]> | null = null;

/** Synchronously read recent trending codes if cached within the 15-minute window. */
export function getCachedTrending(): string[] | null {
  try {
    const raw = localStorage.getItem(TREND_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { at?: unknown; courses?: unknown };
    if (typeof parsed.at !== 'number' || Date.now() - parsed.at > TREND_CACHE_TTL_MS) return null;
    if (!Array.isArray(parsed.courses)) return null;
    const valid = parsed.courses.filter((c): c is string => typeof c === 'string');
    return valid.length >= TRENDING_MIN ? valid : null;
  } catch {
    return null;
  }
}

const writeCachedTrending = (courses: string[]): void => {
  if (courses.length < TRENDING_MIN) return;
  try {
    localStorage.setItem(TREND_CACHE_KEY, JSON.stringify({ at: Date.now(), courses }));
  } catch { /* storage blocked */ }
};

const fetchTrending = async (): Promise<string[]> => {
  try {
    const r = await fetch('/api/trending', { credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(2500) });
    if (!r.ok) return [];
    const body = (await r.json()) as { courses?: unknown };
    const courses = Array.isArray(body.courses) ? body.courses.filter((c): c is string => typeof c === 'string') : [];
    writeCachedTrending(courses);
    return courses;
  } catch {
    return [];
  }
};

export const loadTrending = (): Promise<string[]> => {
  const cached = getCachedTrending();
  if (cached) return Promise.resolve(cached);
  pending ??= fetchTrending();
  return pending;
};

/** Index entries for the trending codes, in rank order: only live, upcoming courses, or none at all when too few remain. */
export function trendingEntries(index: readonly IndexEntry[], codes: readonly string[], nowMs: number = Date.now()): IndexEntry[] {
  const byCode = new Map(index.map((e) => [e.code, e]));
  const out = [...new Set(codes)]
    .map((c) => byCode.get(c))
    .filter((e): e is IndexEntry => e !== undefined && e.live && !e.archive && (!e.exam_date || !isExamFinished(e.exam_date, nowMs)))
    .slice(0, TRENDING_MAX);
  return out.length >= TRENDING_MIN ? out : [];
}
