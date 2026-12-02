// Official course documents: syllabus, model question paper and the two series (internal) test papers.
// Source: data/course-docs.json, written by scripts/build_course_docs.py from KSU Student Assist Cell,
// CET (sac.ksucet.in). Shape, per course code:
//   { "syllabus": { "url": "…#page=12" }, "model": { "url": "…" },
//     "series": [ { "url": "…", "batch": 2024, "held": "February 2025" }, { "url": "…", "batch": 2024 } ] }
// "batch" is SAC's year: the admission year of the class that sat the paper, not when it was held.
// "held" is the month printed on the paper, when the generator could read it.
// A link is kept only if it passes isDocUrl, so nothing else can become an href.
import fs from 'node:fs';

export type DocKind = 'syllabus' | 'model' | 'series';

export interface CourseDoc {
  readonly kind: DocKind;
  readonly label: string;
  readonly href: string;
  /** "February 2025": when a series paper was held */
  readonly held?: string;
  /** 2024: the batch that sat it, used when the paper names no date */
  readonly batch?: number;
}

interface RawDoc { readonly url?: unknown; readonly batch?: unknown; readonly held?: unknown }
interface RawDocs { readonly syllabus?: RawDoc; readonly model?: RawDoc; readonly series?: readonly RawDoc[] }

const MAX_SERIES = 2;
const PROXY_HOST = 'sac-pdf-proxy.ksucetsac2024.workers.dev';
const ASSET_PREFIX = 'https://github.com/mareomanoj6/ksu-cet-sac-assets/releases/download/';
// Only "#page=12" may follow the URL: it opens the syllabus at the course's first page.
// Matches: "#page=12", "" (no hash). Rejects: "#page=", "#page=1;x", "#top".
// https://regex101.com/?regex=%5E(%23page%3D%5Cd%7B1%2C4%7D)%3F%24&testString=%23page%3D12%0A%23page%3D%0A%23top&flags=gm
const PAGE_HASH = /^(#page=\d{1,4})?$/;

export const SOURCE_URL = 'https://sac.ksucet.in';
export const SOURCE_NAME = 'KSU Student Assist Cell, CET';

/** SAC's PDF proxy serving one of SAC's own GitHub release PDFs; anything else is rejected. */
export function isDocUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const parsed = ((): URL | null => {
    try { return new URL(value); } catch { return null; }
  })();
  if (!parsed || parsed.protocol !== 'https:' || parsed.hostname !== PROXY_HOST) return false;
  if (parsed.username || parsed.password || parsed.port || (parsed.pathname !== '/' && parsed.pathname !== '')) return false;
  if (!PAGE_HASH.test(parsed.hash) || [...parsed.searchParams.keys()].join() !== 'url') return false;
  const target = parsed.searchParams.get('url') ?? '';
  return target.startsWith(ASSET_PREFIX) && target.endsWith('.pdf') && !target.includes('..');
}

const docsFile = (): string => process.env.COURSE_DOCS ?? 'data/course-docs.json';

let cache: { readonly file: string; readonly data: Readonly<Record<string, RawDocs>> } | null = null;
const readAll = (): Readonly<Record<string, RawDocs>> => {
  const file = docsFile();
  if (cache?.file === file) return cache.data;
  const parsed: unknown = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  const data = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, RawDocs>) : {};
  cache = { file, data };
  return data;
};

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MIN_YEAR = 2000;
const MAX_YEAR = 2099;
const isYear = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= MIN_YEAR && n <= MAX_YEAR;

/** "February 2025" passes; "Feb 2025", "February" or "2025" do not. */
const heldOf = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return undefined;
  const [month, year, ...rest] = value.split(' ');
  return rest.length === 0 && MONTHS.includes(month) && isYear(Number(year)) ? value : undefined;
};

const toDoc = (kind: DocKind, label: string, raw: RawDoc | undefined): CourseDoc | null => {
  if (!raw || typeof raw !== 'object' || !isDocUrl(raw.url)) return null;
  if (kind !== 'series') return { kind, label, href: raw.url };
  const held = heldOf(raw.held);
  return { kind, label, href: raw.url, ...(held ? { held } : {}), ...(isYear(raw.batch) ? { batch: raw.batch } : {}) };
};

/** The documents available for a course, in reading order. Empty when none are listed or none are valid. */
export function getCourseDocs(code: string): readonly CourseDoc[] {
  const raw = Object.hasOwn(readAll(), code) ? readAll()[code] : undefined;
  if (!raw || typeof raw !== 'object') return [];
  const series = Array.isArray(raw.series) ? raw.series.slice(0, MAX_SERIES) : [];
  return [
    toDoc('syllabus', 'Syllabus', raw.syllabus),
    toDoc('model', 'Model paper', raw.model),
    ...series.map((s, i) => toDoc('series', `Series test ${i + 1}`, s)),
  ].filter((d): d is CourseDoc => d !== null);
}
