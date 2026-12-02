import type { APIRoute } from 'astro';
import { getCatalogue, getCourses, getExamDates } from '../lib/courses.ts';
import type { IndexEntry } from '../scripts/search.ts';

export const GET: APIRoute = () => {
  const courses = new Map(getCourses().map((c) => [c.code, c]));
  const examDates = getExamDates();
  const archiveCodes = new Set(getCourses().filter((c) => c.status === 'archive').map((c) => c.code));
  const out = new Map<string, IndexEntry>();
  for (const e of getCatalogue()) {
    const c = courses.get(e.code);
    const examDate = examDates[e.code];
    out.set(e.code, { code: e.code, name: e.name, old_codes: c?.old_codes ?? [], branches: e.branches, semester: e.semester, live: c?.status === 'live', ...(c?.status === 'live' && c.first_exam ? { first_exam: true } : {}), ...(archiveCodes.has(e.code) ? { archive: true } : {}), ...(examDate ? { exam_date: examDate } : {}) });
  }
  for (const c of getCourses()) {
    if (!out.has(c.code)) {
      const examDate = examDates[c.code];
      out.set(c.code, { code: c.code, name: c.name, old_codes: c.old_codes, branches: c.branches, semester: c.semester, live: c.status === 'live', ...(c.status === 'live' && c.first_exam ? { first_exam: true } : {}), ...(c.status === 'archive' ? { archive: true } : {}), ...(examDate ? { exam_date: examDate } : {}) });
    }
  }
  const list = [...out.values()].sort((a, b) => a.code.localeCompare(b.code));
  return new Response(JSON.stringify(list), { headers: { 'Content-Type': 'application/json' } });
};
