export interface IndexEntry {
  code: string;
  name: string;
  old_codes: string[];
  branches: string[];
  semester: string | null;
  live: boolean;
  /** present (true) only for archive courses: a past result, still worth opening */
  archive?: boolean;
  /** present (true) only for live first-exam courses: no past paper exists yet */
  first_exam?: boolean;
  /** ISO 8601 exam timestamp in IST when known */
  exam_date?: string;
}

const MAX = 20;

/** Case-insensitive match on code, old codes and name words; live courses first; at most 20. */
export function filterIndex(index: IndexEntry[], query: string): IndexEntry[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const hits = index.filter((e) => {
    const codes = [e.code, ...e.old_codes].map((c) => c.toLowerCase());
    const nameWords = e.name.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    return words.every((w) => codes.some((c) => c.includes(w)) || nameWords.some((n) => n.startsWith(w)));
  });
  const live = hits.filter((e) => e.live);
  const rest = hits.filter((e) => !e.live);
  return [...live, ...rest].slice(0, MAX);
}

export const isReady = (e: IndexEntry): boolean => e.live || e.archive === true;

export interface Groups { ready: IndexEntry[]; rest: IndexEntry[] }

/** Split hits into "Ready now" (live and archive) and "All courses" (the rest). An empty query lists every ready course and the first few others. */
export function groupHits(index: IndexEntry[], query: string, restLimit = 8): Groups {
  const hits = query.trim() ? filterIndex(index, query) : index;
  const ready = hits.filter(isReady);
  const rest = hits.filter((e) => !isReady(e));
  return { ready, rest: query.trim() ? rest : rest.slice(0, restLimit) };
}
