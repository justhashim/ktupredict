import fs from 'node:fs';
import path from 'node:path';
import { BRANCHES } from './branches.ts';
import { getCatalogue, getCourses, getExamDate, type CatalogueEntry, type Course } from './courses.ts';

/** One entry in data/news.json (newest first). Course items keep the name so they still read well if the course leaves the site. */
export interface NewsItem {
  id: string; date: string; kind: 'course' | 'update';
  code?: string; name?: string; text: string; url: string;
}
/** What a visitor may see: one item, or several same-day new courses grouped. */
export interface Update {
  id: string; date: string; message: string; url: string;
  /** the same message for phones: at most about two lines */
  short: string;
  /** the news items it stands for, so a dismissal on one page holds on every page */
  items: string[];
  /** last day (IST) it may show, and the exam day (IST) its "Exam ..." text refers to */
  until: string; exam: string | null; examText: string;
  codes: string[]; branches: string[]; semesters: string[]; general: boolean;
  /** For a group whose courses differ by branch: the same update told for one branch (keyed by slug), naming only its courses. */
  variants: Record<string, UpdateVariant>;
}
export interface UpdateVariant { message: string; short: string; url: string; exam: string | null; examText: string }
/** One line in the home card: a news item named for students (no course codes). */
export interface NewsRow {
  id: string; date: string; until: string;
  /** exam day (IST) and its label when the exam is within a week; rendered apart so the browser can drop it once past */
  exam: string | null; examText: string;
  title: string; meta: string; url: string; branches: string[]; general: boolean;
}
/** Branches are slugs (cse, ece, ...). */
export interface CourseInfo { name: string; branches: string[]; semester: string; scheme?: string }
export interface CoursePlace { code: string; semester: string; branches: string[]; scheme?: string | null }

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

const addDays = (date: string, n: number): string => new Date(Date.parse(date) + n * DAY_MS).toISOString().slice(0, 10);

/** The exam day and its label when the exam is today or within the next week, else null. */
function soonExam(code: string, today: string, examDate: ExamDate): { day: string; text: string } | null {
  const iso = examDate(code);
  if (!iso) return null;
  const day = istDay(new Date(iso));
  const until = daysBetween(today, day);
  return until >= 0 && until <= EXAM_SOON_DAYS ? { day, text: `Exam ${examLabel(iso)}` } : null;
}

/** Fresh updates, newest first: same-day course items grouped, general items kept apart. */
export function freshUpdates(items: NewsItem[], today: string, info: Info, examDate: ExamDate,
  keep: (item: NewsItem) => boolean = () => true): Update[] {
  const fresh = items.filter((i) => keep(i) && daysBetween(i.date, today) >= 0 && daysBetween(i.date, today) <= FRESH_DAYS);
  const general: Update[] = fresh.filter((i) => i.kind !== 'course' || !i.code).map((item) => ({
    id: item.id, date: item.date, message: item.text, short: item.text, url: item.url, items: [item.id],
    until: addDays(item.date, FRESH_DAYS), exam: null, examText: '', codes: [], branches: [], semesters: [], general: true, variants: {},
  }));
  const courseItems = fresh.filter((i) => i.kind === 'course' && !!i.code);
  const days = [...new Set(courseItems.map((i) => i.date))];
  const courses = days.map((date) => dayUpdate(courseItems.filter((i) => i.date === date), date, today, info, examDate));
  // Newest date first; within a date, the order the items have in the file (a group sits where its first item is).
  const position = (u: Update): number => fresh.findIndex((i) => (u.general ? i.id === u.id : i.date === u.date && u.codes.includes(i.code ?? '')));
  return [...courses, ...general].sort((a, b) => b.date.localeCompare(a.date) || position(a) - position(b));
}

/** What students call a course: its name, never its code unless nothing else is known. */
const nameOf = (item: NewsItem, info: CourseInfo | undefined): string => info?.name || item.name || item.code || '';

/** One course item as its own update, or several same-day items as a group linking to /news/. */
function dayUpdate(group: NewsItem[], date: string, today: string, info: Info, examDate: ExamDate): Update {
  const sorted = [...group].sort((a, b) => (a.code ?? '').localeCompare(b.code ?? ''));
  const codes = sorted.map((i) => i.code ?? '');
  const infos = codes.map(info);
  const branches = [...new Set(infos.flatMap((c) => c?.branches ?? []))];
  const semesters = [...new Set(infos.flatMap((c) => (c?.semester ? [c.semester] : [])))];
  const base = { date, codes, branches, semesters, general: false, items: sorted.map((i) => i.id), until: addDays(date, FRESH_DAYS) };
  const name = nameOf(sorted[0], infos[0]);
  if (sorted.length > 1) {
    const more = sorted.length - 1;
    const message = `${name}, plus ${more} more subject${more === 1 ? '' : 's'}`;
    // A student of one branch should hear only about that branch's courses.
    const variants = Object.fromEntries(branches.flatMap((slug): [string, UpdateVariant][] => {
      const own = sorted.filter((i) => info(i.code ?? '')?.branches.includes(slug));
      if (own.length === sorted.length) return [];
      const v = dayUpdate(own, date, today, info, examDate);
      return [[slug, { message: v.message, short: v.short, url: v.url, exam: v.exam, examText: v.examText }]];
    }));
    return { ...base, id: `${date}-group-${codes.map((c) => c.toLowerCase()).join('-')}`, message,
      short: message, url: '/news/', exam: null, examText: '', variants };
  }
  const [item] = sorted;
  const exam = soonExam(codes[0], today, examDate);
  const suffix = exam ? ` ${exam.text}` : '';
  return { ...base, id: item.id, url: item.url, exam: exam?.day ?? null, examText: exam?.text ?? '', variants: {},
    message: `${name}: ${item.text}.${suffix}`, short: `${name} is ready.${suffix}` };
}

/** The one update to show on a course page: another course for the same semester and a shared branch. */
export function forCourse(items: NewsItem[], today: string, info: Info, examDate: ExamDate, course: CoursePlace): Update | null {
  const keep = (i: NewsItem): boolean => {
    if (i.kind !== 'course' || !i.code || i.code === course.code) return false;
    const c = info(i.code);
    const sameScheme = !c?.scheme || !course.scheme || c.scheme === course.scheme;
    return !!c && sameScheme && c.semester === course.semester && c.branches.some((b) => course.branches.includes(b));
  };
  return freshUpdates(items, today, info, examDate, keep)[0] ?? null;
}

/** "CSE", "CSE, ECE", "3 branches" or "All branches". */
export function branchLabel(slugs: string[]): string {
  if (slugs.length >= BRANCHES.length) return 'All branches';
  return slugs.length > 2 ? `${slugs.length} branches` : slugs.map((s) => s.toUpperCase()).join(', ');
}

/** One row per fresh item, newest first (file order within a date): the home card's list. */
export function freshRows(items: NewsItem[], today: string, info: Info, examDate: ExamDate): NewsRow[] {
  return items
    .filter((i) => daysBetween(i.date, today) >= 0 && daysBetween(i.date, today) <= FRESH_DAYS)
    .map((item, position) => ({ item, position }))
    .sort((a, b) => b.item.date.localeCompare(a.item.date) || a.position - b.position)
    .map(({ item }): NewsRow => {
      const base = { id: item.id, date: item.date, until: addDays(item.date, FRESH_DAYS), url: item.url };
      if (item.kind !== 'course' || !item.code) {
        return { ...base, exam: null, examText: '', title: item.text, meta: 'Update', branches: [], general: true };
      }
      const c = info(item.code);
      const exam = soonExam(item.code, today, examDate);
      return { ...base, exam: exam?.day ?? null, examText: exam?.text ?? '', title: nameOf(item, c),
        meta: [c?.semester ?? '', branchLabel(c?.branches ?? [])].filter(Boolean).join(' · '),
        branches: c?.branches ?? [], general: false };
    });
}

const slugsOf = (names: string[]): string[] =>
  names.flatMap((n) => BRANCHES.filter((b) => b.name === n).map((b) => b.slug));

/**
 * Course facts for news, chosen the way the course page chooses them: branches from the catalogue
 * (course files may list none), name, semester and scheme from the course file when it has them.
 */
export function courseInfoMap(catalogue: CatalogueEntry[], courses: Course[]): Map<string, CourseInfo> {
  const entries = new Map(catalogue.map((e) => [e.code, e]));
  const files = new Map(courses.map((c) => [c.code, c]));
  return new Map([...new Set([...entries.keys(), ...files.keys()])].map((code): [string, CourseInfo] => {
    const e = entries.get(code);
    const c = files.get(code);
    return [code, {
      name: c?.name ?? e?.name ?? '',
      branches: slugsOf(e?.branches ?? c?.branches ?? []),
      semester: c?.semester ?? e?.semester ?? '',
      scheme: c?.scheme ?? e?.scheme ?? '',
    }];
  }));
}

function siteInfo(): Info {
  const map = courseInfoMap(getCatalogue(), getCourses());
  return (code) => map.get(code);
}

/** Rows for the home card. */
export function siteRows(): NewsRow[] {
  return freshRows(getNews(), buildDate(), siteInfo(), getExamDate);
}

/** Fresh updates for any page but a course page. */
export function siteUpdates(): Update[] {
  return freshUpdates(getNews(), buildDate(), siteInfo(), getExamDate);
}

/** The update for a course page (branches as full names, as courses store them), or null. */
export function courseUpdate(course: { code: string; semester: string | null; branches: string[]; scheme?: string | null }): Update | null {
  if (!course.semester) return null;
  return forCourse(getNews(), buildDate(), siteInfo(), getExamDate,
    { code: course.code, semester: course.semester, branches: slugsOf(course.branches), scheme: course.scheme });
}
