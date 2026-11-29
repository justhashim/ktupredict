import fs from 'node:fs';
import path from 'node:path';

export interface NotesRef { module: number; pages: string; url: string | null; file: string | null }
export interface Topic {
  rank: number; name: string; module: number; tier: 'must' | 'high' | 'quick';
  asked: number; papers: number; notes: NotesRef[];
  /** archive courses only: did this topic come in the real paper, and for how many marks */
  came?: boolean; marks?: number;
  /** every past question tagged to this topic, newest first */
  past?: { session: string; marks: number; text: string }[];
  /** tagged past questions, readable or not; present only when more than `past` shows */
  past_total?: number;
}
export interface PaperQuestion {
  n: string; text: string; marks: number; topic_rank: number | null; seen: string[];
  /** archive courses only */
  topic_came?: boolean;
  /** first-exam Set 2 only: where the practice question comes from */
  source?: string;
}
export interface ArchiveQuestion { n: string; marks: number; text: string; topic: string | null; topic_rank: number | null }
export interface Archive {
  exam: string; n: number; of: number; share: string; total: number; score: number; random: number; came: number;
  /** the blind headline the snapshot made before the exam */
  said: { n: number; score: number };
  /** newest real paper the snapshot used, and the real exam's date (ISO) when known */
  latest_paper?: string | null; exam_date?: string;
  /** live-gate rules 1, 4, 5 this snapshot fails: recorded, not blocking */
  would_fail?: string[];
  curve: { share: string; n: number; forecast: number; random: number }[];
  real_paper: ArchiveQuestion[];
}
export interface PaperSet { A: PaperQuestion[]; B: { module: number; options: PaperQuestion[][] }[] }
export interface HoldoutLine {
  paper: string | null; share: string; pct: number; random_pct: number; gain_pp: number; optimistic: boolean;
}
/** First-exam tier: a new course with no past paper. old_apply and new_apply are fractions (0 to 1) of course
 * outcomes at Apply or higher; covered of `of` topics have a question in Set 1 or Set 2. */
export interface FirstExam {
  reason: string; old_code: string; overlap: number; old_apply: number; new_apply: number; covered: number; of: number;
  /** model-paper questions Set 1 does not use */
  model_left_out: number;
}
export interface Headline {
  n: number; of: number; score: number; random: number; total: number;
  basis: 'backtest'; share: string; holdout: HoldoutLine | null;
}
export interface Course {
  code: string; name: string; old_codes: string[]; branches: string[]; semester: string | null; scheme: string;
  status: 'live' | 'archive' | 'preview'; generated: string | null; skill_version: string | null;
  pattern: { part_a: number; part_a_marks: number; part_b_marks: number; modules: number; total: number };
  headline: Headline | null; topics: Topic[]; predicted: PaperSet | null; backup: PaperSet | null;
  module_notes: { module: number; text: string }[];
  confidence: {
    papers_used: string[]; basis: string | null;
    backtest: Record<string, { mean: number; worst: number; random: number }>; counts: { papers: number; questions: number };
  };
  pdf: { set1: string | null; set2: string | null };
  first_exam?: FirstExam;
  released_under_bar?: { gain: number; needed: number; reason: string };
  preview_reasons?: string[];
  archive?: Archive;
}
export interface CatalogueEntry { code: string; name: string; branches: string[]; semester: string; scheme: string }

const coursesDir = () => process.env.COURSES_DIR ?? 'courses';
const catalogueFile = () => process.env.CATALOGUE ?? 'data/catalogue.json';

/** Courses with a page: live forecasts and archived past results. Never a preview course. */
export function getCourses(): Course[] {
  const dir = path.resolve(coursesDir());
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort()
    .map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) as Course)
    .filter((c) => c.status === 'live' || c.status === 'archive');
}

/** Current forecasts only (what is "ready now"). */
export function getLiveCourses(): Course[] {
  return getCourses().filter((c) => c.status === 'live');
}

export function getArchiveCourses(): Course[] {
  return getCourses().filter((c) => c.status === 'archive');
}

export function getCatalogue(): CatalogueEntry[] {
  const file = path.resolve(catalogueFile());
  return fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, 'utf8')) as CatalogueEntry[]) : [];
}

/** Distinct `source` strings of a first-exam practice paper's questions, in order of first use. */
export function practiceSources(set: PaperSet): string[] {
  const qs = [...set.A, ...set.B.flatMap((b) => b.options.flat())];
  return [...new Set(qs.map((q) => q.source).filter((s): s is string => typeof s === 'string' && s.length > 0))];
}

/** Label of a first-exam Set 2, built from the sources its questions actually carry. */
export function practiceLabel(set: PaperSet): string {
  const src = practiceSources(set);
  return `practice questions, not past papers. Sources: ${src.length ? src.join('; ') : 'none recorded'}.`;
}

/** Whole-number percent of a 0 to 1 share. */
export const pctOf = (x: number): string => `${Math.round(x * 100)}%`;

/** "2026-11-29" -> "29 Nov 2026"; anything else is returned unchanged. */
export function longDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso;
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(m[2]) - 1];
  return mon ? `${Number(m[3])} ${mon} ${m[1]}` : iso;
}

/** True only when an archive's snapshot is known to be older than the exam it was scored against. */
export function builtBeforeExam(c: Pick<Course, 'generated' | 'archive'>): boolean {
  const d = c.archive?.exam_date;
  return !!c.generated && !!d && c.generated < d;
}

export function getCourse(code: string): Course | undefined {
  return getCourses().find((c) => c.code === code);
}
