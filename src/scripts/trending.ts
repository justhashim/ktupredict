// The courses students opened most in the last 48 hours, from /api/trending (counts stay on the server).
// Any failure, a slow answer or too few courses means no trending list: the page falls back to Ready now.
import type { IndexEntry } from './search.ts';

/** Fewer than this many is not a trend worth showing. The worker applies the same floor. */
export const TRENDING_MIN = 3;
export const TRENDING_MAX = 5;

let pending: Promise<string[]> | null = null;

const fetchTrending = async (): Promise<string[]> => {
  try {
    const r = await fetch('/api/trending', { credentials: 'omit', signal: AbortSignal.timeout(2500) });
    if (!r.ok) return [];
    const body = (await r.json()) as { courses?: unknown };
    return Array.isArray(body.courses) ? body.courses.filter((c): c is string => typeof c === 'string') : [];
  } catch {
    return [];
  }
};

export const loadTrending = (): Promise<string[]> => {
  pending ??= fetchTrending();
  return pending;
};

/** Index entries for the trending codes, in rank order: only courses with a live forecast, or none at all when too few remain. */
export function trendingEntries(index: readonly IndexEntry[], codes: readonly string[]): IndexEntry[] {
  const byCode = new Map(index.map((e) => [e.code, e]));
  const out = [...new Set(codes)]
    .map((c) => byCode.get(c))
    .filter((e): e is IndexEntry => e !== undefined && e.live && !e.archive)
    .slice(0, TRENDING_MAX);
  return out.length >= TRENDING_MIN ? out : [];
}
