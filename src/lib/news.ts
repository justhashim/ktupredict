import fs from 'node:fs';
import path from 'node:path';
import { BRANCHES } from './branches.ts';
import { getCatalogue, getCourses, getExamDate } from './courses.ts';

/** One entry in data/news.json (newest first). Course items keep the name so they still read well if the course leaves the site. */
export interface NewsItem {
  id: string; date: string; kind: 'course' | 'update';
  code?: string; name?: string; text: string; url: string;
}
/** What a visitor may see: one item, or several same-day new courses grouped. */
export interface Update {
  id: string; date: string; message: string; url: string;
  codes: string[]; branches: string[]; semesters: string[]; general: boolean;
}
/** Branches are slugs (cse, ece, ...). */
export interface CourseInfo { name: string; branches: string[]; semester: string }
export interface CoursePlace { code: string; semester: string; branches: string[] }

type Info = (code: string) => CourseInfo | undefined;
type ExamDate = (code: string) => string | null;

export const FRESH_DAYS = 14;
export const EXAM_SOON_DAYS = 7;
const DAY_MS = 86_400_000;

const newsFile = () => process.env.NEWS ?? 'data/news.json';

const isItem = (x: unknown): x is NewsItem => {
  const i = x as Record<string, unknown> | null;
  return !!i && typeof i === 'object'
    && ['id', 'date', 'text', 'url'].every((k) => typeof i[k] === 'string')
    && (i.kind === 'course' || i.kind === 'update');
};

/** Every valid item in the news file; [] when it is missing or not a list. */
export function getNews(): NewsItem[] {
  const file = path.resolve(newsFile());
  if (!fs.existsSync(file)) return [];
  const data: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
  return Array.isArray(data) ? data.filter(isItem) : [];
}

const istDay = (d: Date): string => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

/** The date the site is built for (IST), overridable for tests. */
export function buildDate(): string {
  return process.env.BUILD_DATE ?? istDay(new Date());
}

/** Whole days from `from` to `to`, both ISO calendar dates. */
const daysBetween = (from: string, to: string): number => Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);

const examLabel = (iso: string): string =>
  new Intl.DateTimeFormat('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })
    .format(new Date(iso)).replaceAll(',', '');

function examSuffix(code: string, today: string, examDate: ExamDate): string {
  const iso = examDate(code);
  if (!iso) return '';
  const until = daysBetween(today, istDay(new Date(iso)));
  return until >= 0 && until <= EXAM_SOON_DAYS ? ` Exam ${examLabel(iso)}` : '';
}

/** Fresh updates, newest first: same-day course items grouped, general items kept apart. */
export function freshUpdates(items: NewsItem[], today: string, info: Info, examDate: ExamDate,
  keep: (item: NewsItem) => boolean = () => true): Update[] {
  const fresh = items.filter((i) => keep(i) && daysBetween(i.date, today) >= 0 && daysBetween(i.date, today) <= FRESH_DAYS);
  const general: Update[] = fresh.filter((i) => i.kind !== 'course' || !i.code).map((item) => ({
    id: item.id, date: item.date, message: item.text, url: item.url, codes: [], branches: [], semesters: [], general: true,
  }));
  const courseItems = fresh.filter((i) => i.kind === 'course' && !!i.code);
  const days = [...new Set(courseItems.map((i) => i.date))];
  const courses = days.map((date) => dayUpdate(courseItems.filter((i) => i.date === date), date, today, info, examDate));
  // Newest date first; within a date, the order the items have in the file (a group sits where its first item is).
  const position = (u: Update): number => fresh.findIndex((i) => (u.general ? i.id === u.id : i.date === u.date && u.codes.includes(i.code ?? '')));
  return [...courses, ...general].sort((a, b) => b.date.localeCompare(a.date) || position(a) - position(b));
}

/** One course item as its own update, or several same-day items as a group linking to /news/. */
function dayUpdate(group: NewsItem[], date: string, today: string, info: Info, examDate: ExamDate): Update {
  const sorted = [...group].sort((a, b) => (a.code ?? '').localeCompare(b.code ?? ''));
  const codes = sorted.map((i) => i.code ?? '');
  const infos = codes.map(info);
  const branches = [...new Set(infos.flatMap((c) => c?.branches ?? []))];
  const semesters = [...new Set(infos.flatMap((c) => (c?.semester ? [c.semester] : [])))];
  const base = { date, codes, branches, semesters, general: false };
  if (sorted.length > 1) {
    return { ...base, id: `${date}-group-${codes.map((c) => c.toLowerCase()).join('-')}`,
      message: `${codes.length} new courses: ${codes.join(', ')}`, url: '/news/' };
  }
  const [item] = sorted;
  const title = [item.code, infos[0]?.name ?? item.name].filter(Boolean).join(' ');
  return { ...base, id: item.id, url: item.url,
    message: `${title}: ${item.text}.${examSuffix(codes[0], today, examDate)}` };
}

/** The one update to show on a course page: another course for the same semester and a shared branch. */
export function forCourse(items: NewsItem[], today: string, info: Info, examDate: ExamDate, course: CoursePlace): Update | null {
  const keep = (i: NewsItem): boolean => {
    if (i.kind !== 'course' || !i.code || i.code === course.code) return false;
    const c = info(i.code);
    return !!c && c.semester === course.semester && c.branches.some((b) => course.branches.includes(b));
  };
  return freshUpdates(items, today, info, examDate, keep)[0] ?? null;
}

const slugsOf = (names: string[]): string[] =>
  names.flatMap((n) => BRANCHES.filter((b) => b.name === n).map((b) => b.slug));

/** Course facts for news, from the courses on the site, else the catalogue. */
function siteInfo(): Info {
  // Courses on the site come last so they win over the catalogue.
  const map = new Map<string, CourseInfo>([
    ...getCatalogue().map((c): [string, CourseInfo] => [c.code, { name: c.name, branches: slugsOf(c.branches), semester: c.semester }]),
    ...getCourses().map((c): [string, CourseInfo] => [c.code, { name: c.name, branches: slugsOf(c.branches), semester: c.semester ?? '' }]),
  ]);
  return (code) => map.get(code);
}

/** Fresh updates for any page but a course page. */
export function siteUpdates(): Update[] {
  return freshUpdates(getNews(), buildDate(), siteInfo(), getExamDate);
}

/** The update for a course page (branches as full names, as courses store them), or null. */
export function courseUpdate(course: { code: string; semester: string | null; branches: string[] }): Update | null {
  if (!course.semester) return null;
  return forCourse(getNews(), buildDate(), siteInfo(), getExamDate,
    { code: course.code, semester: course.semester, branches: slugsOf(course.branches) });
}
