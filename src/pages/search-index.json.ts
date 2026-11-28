import type { APIRoute } from 'astro';
import { getCatalogue, getCourses } from '../lib/courses.ts';
import type { IndexEntry } from '../scripts/search.ts';

export const GET: APIRoute = () => {
  const live = new Map(getCourses().map((c) => [c.code, c]));
  const out = new Map<string, IndexEntry>();
  for (const e of getCatalogue()) {
    const c = live.get(e.code);
    out.set(e.code, { code: e.code, name: e.name, old_codes: c?.old_codes ?? [], branches: e.branches, semester: e.semester, live: !!c });
  }
  for (const c of live.values()) {
    if (!out.has(c.code)) out.set(c.code, { code: c.code, name: c.name, old_codes: c.old_codes, branches: c.branches, semester: c.semester, live: true });
  }
  const list = [...out.values()].sort((a, b) => a.code.localeCompare(b.code));
  return new Response(JSON.stringify(list), { headers: { 'Content-Type': 'application/json' } });
};
