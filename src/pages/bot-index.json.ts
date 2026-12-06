import type { APIRoute } from 'astro';
import { BRANCHES, SEMESTERS } from '../lib/branches.ts';
import { siteChannels } from '../lib/channels.ts';
import { getCatalogue, getCourses, getExamDates, type Course } from '../lib/courses.ts';
import { formatMarks, results, resultsPath, REVIEWS } from '../lib/exam-reviews.ts';
import { getNews } from '../lib/news.ts';
import { FORM } from '../site.config.ts';

const SLUG_BY_NAME = new Map<string, string>(BRANCHES.map((b) => [b.name, b.slug]));

function toSlugs(names: readonly string[]): string[] {
  return [...new Set(names.map((n) => SLUG_BY_NAME.get(n) ?? '').filter(Boolean))];
}

function summarizeCourse(
  c: Course | undefined,
  meta: { code: string; name: string; branches: readonly string[]; semester: string | null; scheme: string },
  examDate: string | null,
) {
  const rawBranches = c?.branches?.length ? c.branches : meta.branches;
  const status = c?.status === 'live' ? 'live' : c?.status === 'archive' ? 'archive' : 'upcoming';
  return {
    code: meta.code,
    name: c?.name || meta.name,
    old_codes: c?.old_codes ?? [],
    branches: toSlugs(rawBranches),
    firstBranch: rawBranches[0] ?? null,
    semester: c?.semester ?? meta.semester ?? null,
    scheme: c?.scheme ?? meta.scheme,
    status,
    ...(c?.status === 'live' && c.first_exam ? { first_exam: true } : {}),
    ...(examDate ? { exam_date: examDate } : {}),
    ...(c?.headline
      ? {
          headline: {
            n: c.headline.n,
            of: c.headline.of,
            score: c.headline.score,
            total: c.headline.total,
            share: c.headline.share,
          },
        }
      : {}),
    ...(c && (c.status === 'live' || c.status === 'archive')
      ? {
          topics: c.topics.slice(0, 5).map((t) => ({
            rank: t.rank,
            name: t.name,
            module: t.module,
          })),
        }
      : {}),
    ...(c?.pdf?.set1 || c?.pdf?.set2 ? { pdf: { set1: c.pdf.set1, set2: c.pdf.set2 } } : {}),
  };
}

export const GET: APIRoute = () => {
  const liveOrArchive = getCourses();
  const byCode = new Map(liveOrArchive.map((c) => [c.code, c]));
  const examDates = getExamDates();
  const out = new Map<string, ReturnType<typeof summarizeCourse>>();

  for (const e of getCatalogue()) {
    const c = byCode.get(e.code);
    out.set(e.code, summarizeCourse(c, e, examDates[e.code] ?? null));
  }
  for (const c of liveOrArchive) {
    if (!out.has(c.code)) {
      out.set(c.code, summarizeCourse(c, c, examDates[c.code] ?? null));
    }
  }

  const payload = {
    courses: [...out.values()].sort((a, b) => a.code.localeCompare(b.code)),
    news: getNews().slice(0, 15),
    reviews: REVIEWS.map((r) => ({
      code: r.code,
      name: r.name,
      session: r.session,
      sessionShort: r.sessionShort,
      maxMarks: r.maxMarks,
      papers: r.papers,
      url: resultsPath(r),
      results: results(r).map((m) => ({
        key: m.key,
        label: m.label,
        total: formatMarks(m.total),
        percent: m.percent,
      })),
    })),
    channels: siteChannels(),
    form: FORM,
    branches: BRANCHES,
    semesters: SEMESTERS,
  };

  return new Response(JSON.stringify(payload), {
    headers: { 'Content-Type': 'application/json' },
  });
};
