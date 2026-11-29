import fs from 'node:fs';
import path from 'node:path';

export interface NotesRef { module: number; pages: string; url: string | null; file: string | null }
export interface Topic {
  rank: number; name: string; module: number; tier: 'must' | 'high' | 'quick';
  asked: number; papers: number; notes: NotesRef[];
}
export interface PaperQuestion { n: string; text: string; marks: number; topic_rank: number | null; seen: string[] }
export interface PaperSet { A: PaperQuestion[]; B: { module: number; options: PaperQuestion[][] }[] }
export interface HoldoutLine {
  paper: string | null; share: string; pct: number; random_pct: number; gain_pp: number; optimistic: boolean;
}
export interface Headline {
  n: number; of: number; score: number; random: number; total: number;
  basis: 'backtest'; share: string; holdout: HoldoutLine | null;
}
export interface Course {
  code: string; name: string; old_codes: string[]; branches: string[]; semester: string | null; scheme: string;
  status: 'live' | 'preview'; generated: string | null; skill_version: string | null;
  pattern: { part_a: number; part_a_marks: number; part_b_marks: number; modules: number; total: number };
  headline: Headline | null; topics: Topic[]; predicted: PaperSet | null; backup: PaperSet | null;
  module_notes: { module: number; text: string }[];
  confidence: {
    papers_used: string[]; basis: string | null;
    backtest: Record<string, { mean: number; worst: number; random: number }>; counts: { papers: number; questions: number };
  };
  pdf: { set1: string | null; set2: string | null };
  released_under_bar?: { gain: number; needed: number; reason: string };
  preview_reasons?: string[];
}
export interface CatalogueEntry { code: string; name: string; branches: string[]; semester: string; scheme: string }

const coursesDir = () => process.env.COURSES_DIR ?? 'courses';
const catalogueFile = () => process.env.CATALOGUE ?? 'data/catalogue.json';

export function getCourses(): Course[] {
  const dir = path.resolve(coursesDir());
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort()
    .map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) as Course)
    .filter((c) => c.status === 'live');
}

export function getCatalogue(): CatalogueEntry[] {
  const file = path.resolve(catalogueFile());
  return fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, 'utf8')) as CatalogueEntry[]) : [];
}

export function getCourse(code: string): Course | undefined {
  return getCourses().find((c) => c.code === code);
}
