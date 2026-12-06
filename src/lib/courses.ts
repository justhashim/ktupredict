import fs from 'node:fs';
import path from 'node:path';

export interface NotesRef { module: number; pages: string; url: string | null; file: string | null }
export interface Topic {
  rank: number; name: string; module: number; tier: 'must' | 'high' | 'quick';
  asked: number; papers: number; notes: NotesRef[];
  /** sort key only, never shown: past-paper marks summed over papers (the model paper counts double); first-exam courses use the model paper. On archive courses, marks in the real paper. */
  marks?: number;
  /** archive courses only: did this topic come in the real paper */
  came?: boolean;
  /** every past question tagged to this topic, newest first */
  past?: { session: string; marks: number; text: string }[];
  practice_questions?: { session: string; marks: number; text: string }[];
  /** tagged past questions, readable or not; present only when more than `past` shows */
  past_total?: number;
  /** untrusted short-note points, shown as escaped text (1 to 8 strings) */
  short?: string[];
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
 * outcomes at Apply or higher (omitted when no predecessor papers exist); covered of `of` topics have a question in Set 1 or Set 2. */
export interface FirstExam {
  reason: string; old_code?: string; overlap?: number; old_apply?: number; new_apply?: number;
  no_predecessor_papers?: boolean; covered: number; of: number;
  /** covered/of count topic groups (families), not single topics */
  groups?: boolean;
  /** model-paper questions Set 1 does not use */
  model_left_out: number;
}
export interface Headline {
  n: number; of: number; score: number; random: number; total: number;
  basis: 'backtest'; share: string; holdout: HoldoutLine | null;
}
export interface PracticeMeta {
  basis: 'same-course practice' | 'syllabus-led practice';
  sources: { label: string; course: string; kind: string }[];
  study_plan?: { module: number; primary: string; backup: string }[];
  uncovered?: { module: number; topics: { rank: number | null; name: string }[] }[];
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
  practice?: PracticeMeta;
  practice_forecast?: { evidence: { label: string; url: string }[]; guide: string };
  released_under_bar?: { gain: number; needed: number; reason: string };
  young_course?: { papers: number; needed: number; reason: string };
  old_syllabus_off?: { reason: string };
  preview_reasons?: string[];
  archive?: Archive;
}
export interface CatalogueEntry { code: string; name: string; branches: string[]; semester: string; scheme: string }

const coursesDir = () => process.env.COURSES_DIR ?? 'courses';
const catalogueFile = () => process.env.CATALOGUE ?? 'data/catalogue.json';
const examDatesFile = () => process.env.EXAM_DATES ?? 'data/exam-dates.json';

/** Courses with a page: live forecasts and archived past results. Never a preview course. */
export function getCourses(): Course[] {
  const dir = path.resolve(coursesDir());
  const courses = new Map<string, Course>();
  // Curated practice courses are independent of the exporter, which replaces courses/ on each run.
  for (const folder of [path.resolve('data/practice-courses'), dir]) {
    if (!fs.existsSync(folder)) continue;
    for (const file of fs.readdirSync(folder).filter((f) => f.endsWith('.json'))) {
      const course = JSON.parse(fs.readFileSync(path.join(folder, file), 'utf8')) as Course;
      if (course.practice_forecast) {
        for (const [i, paper] of [course.predicted, course.backup].entries()) {
          if (!paper) continue;
          for (const q of [...paper.A, ...paper.B.flatMap((block) => block.options.flat())]) {
            const topic = course.topics.find((t) => t.rank === q.topic_rank);
            if (topic) (topic.practice_questions ??= []).push({ session: `Set ${i + 1} · Q${q.n}`, marks: q.marks, text: q.text });
          }
        }
      }
      if (course.status === 'live' || course.status === 'archive') courses.set(course.code, course);
    }
  }
  return [...courses.values()].sort((a, b) => a.code.localeCompare(b.code));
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

let cachedExamDates: { file: string; map: Record<string, string> } | null = null;
export function getExamDates(): Record<string, string> {
  const file = path.resolve(examDatesFile());
  if (cachedExamDates && cachedExamDates.file === file) return cachedExamDates.map;
  const map = fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, string>) : {};
  cachedExamDates = { file, map };
  return map;
}

export function getExamDate(code: string): string | null {
  return getExamDates()[code] ?? null;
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
