export interface IndexEntry {
  code: string;
  name: string;
  old_codes: string[];
  branches: string[];
  semester: string | null;
  live: boolean;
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
