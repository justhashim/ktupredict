// Exam reviews: each published forecast scored question by question against the real university paper.
// Every review uses the same study cut, the top 60% of the ranked topic list.
import { pccst503 } from './reviews/pccst503.ts';
import { pbcst504 } from './reviews/pbcst504.ts';

/**
 * A source's match to one exam sub-question. No flag is a full match. `partial` covers about half of what is
 * asked (one part of a two-part question, or the method on a different case) and earns half the marks.
 * `related` is the same area but a different question, and earns nothing.
 */
export type Match = { refs: string; partial?: true; related?: true };
export type Status = 'Full' | 'Partial' | 'Related' | 'Miss';
export type Question = {
  id: string;
  marks: number;
  prompt: string;
  /** The ranked topic inside the cut that covers the question; leave it out when only topics below the cut do. */
  topic?: Match;
  sets?: Match;
  evidence: string;
};
export type Review = {
  code: string;
  name: string;
  /** Exam session, e.g. "November 2026". */
  session: string;
  /** The same session for tight spaces, e.g. "Nov 2026". */
  sessionShort: string;
  /** Match against the as-published forecast, not a post-exam export. */
  forecastCommit: string;
  topicCount: number;
  topicCut: number;
  maxMarks: number;
  partA: { count: number; marks: number };
  moduleMarks: number;
  paperLinks: readonly [string, string];
  /** How the methodology names the university paper. */
  paper: string;
  published: string;
  updated?: string;
  /** Context shown under the introduction, such as a course sitting its first exam. */
  note?: string;
  /** What the course page calls its two papers: first-exam courses never call them predicted. */
  papers: 'predicted' | 'practice';
  questions: Question[];
};

export const methods = [
  { key: 'topics', short: 'Topics' },
  { key: 'sets', short: 'Sets 1 + 2' },
  { key: 'combined', short: 'Combined' },
] as const;
export type Method = typeof methods[number]['key'];

const LABELS: Record<Review['papers'], Record<Method, string>> = {
  predicted: { topics: 'Important topics only', sets: 'Both predicted sets only', combined: 'Topics + predicted sets' },
  practice: { topics: 'Important topics only', sets: 'Both practice papers only', combined: 'Topics + practice papers' },
};

export const methodLabel = (review: Review, method: Method): string => LABELS[review.papers][method];

export function methodDetail(review: Review, method: Method): string {
  if (method === 'topics') return `The top ${review.topicCut} of ${review.topicCount} ranked topics, the top 60% of the list.`;
  if (method === 'sets') return 'Practice questions from either PDF, with no credit from the ranked topics.';
  return 'Full matches from either source, counting each actual sub-question once.';
}

const SOURCES: Record<Method, ReadonlyArray<'topic' | 'sets'>> = { topics: ['topic'], sets: ['sets'], combined: ['topic', 'sets'] };

/** Best first: combined takes the better of the two sources for each sub-question. */
const RANKED: readonly Status[] = ['Full', 'Partial', 'Related', 'Miss'];
const statusOf = (match: Match | undefined): Status => {
  if (!match) return 'Miss';
  if (match.related) return 'Related';
  return match.partial ? 'Partial' : 'Full';
};
/** A partly covered sub-question earns half its printed marks. */
const PARTIAL_SHARE = 0.5;
const CREDIT: Record<Status, number> = { Full: 1, Partial: PARTIAL_SHARE, Related: 0, Miss: 0 };

export function coverage(question: Question, method: Method): Status {
  const found = new Set(SOURCES[method].map((source) => statusOf(question[source])));
  return RANKED.find((status) => found.has(status)) ?? 'Miss';
}

/** Marks a sub-question earns under a method: all of them for Full, half for Partial. */
export const credit = (question: Question, method: Method): number => question.marks * CREDIT[coverage(question, method)];

/** Part B gives two alternative questions per module, and the student answers one. */
const OPTIONS_PER_MODULE = 2;
const PERCENT = 100;

/** Part A ids are plain numbers ("8"); Part B sub-parts carry a letter ("9a"), which Number() rejects as NaN. */
const isPartA = (review: Review, q: Question) => Number.isInteger(Number(q.id)) && Number(q.id) <= review.partA.count;
const questionNumber = (q: Question) => parseInt(q.id, 10);

/** Part B questions grouped by module: 9 or 10, 11 or 12, and so on. */
function moduleOptions(review: Review): Question[][][] {
  const partB = review.questions.filter((q) => !isPartA(review, q));
  const moduleCount = new Set(partB.map(questionNumber)).size / OPTIONS_PER_MODULE;
  return Array.from({ length: moduleCount }, (_, index) => {
    const first = review.partA.count + 1 + index * OPTIONS_PER_MODULE;
    return Array.from({ length: OPTIONS_PER_MODULE }, (__, option) =>
      partB.filter((q) => questionNumber(q) === first + option));
  });
}

export function score(review: Review, method: Method) {
  const marksFor = (rows: Question[]) => rows.reduce((marks, q) => marks + credit(q, method), 0);
  const compulsory = marksFor(review.questions.filter((q) => isPartA(review, q)));
  const modules = moduleOptions(review).map((options) => Math.max(...options.map(marksFor)));
  return { compulsory, modules, total: compulsory + modules.reduce((sum, marks) => sum + marks, 0) };
}

/** The questions a student would answer under a method: all of Part A, then the better option in each module. */
function answered(review: Review, method: Method): Question[] {
  const marksFor = (rows: Question[], by: Method) => rows.reduce((marks, q) => marks + credit(q, by), 0);
  // On a tie, keep the option the topics alone would pick, so a draw is not reported as a gain.
  const better = (a: Question[], b: Question[]) => marksFor(a, method) - marksFor(b, method) || marksFor(a, 'topics') - marksFor(b, 'topics');
  const chosen = moduleOptions(review).map((options) =>
    options.reduce((best, option) => (better(option, best) > 0 ? option : best)));
  return [...review.questions.filter((q) => isPartA(review, q)), ...chosen.flat()];
}

/** Questions where adding the two papers raised the marks, among the ones a student would answer. */
export const gainedFromPapers = (review: Review): Question[] =>
  answered(review, 'combined').filter((q) => credit(q, 'combined') > credit(q, 'topics'));

/** Marks as printed: whole numbers stay whole, half marks keep their .5. */
export const formatMarks = (marks: number): string => (Number.isInteger(marks) ? String(marks) : marks.toFixed(1));

export function results(review: Review) {
  return methods.map((method) => {
    const marks = score(review, method.key);
    return {
      ...method, ...marks, label: methodLabel(review, method.key), detail: methodDetail(review, method.key),
      percent: Number((marks.total / review.maxMarks * PERCENT).toFixed(1)),
    };
  });
}

export const examName = (review: Review) => `${review.session} KTU ${review.name} exam (${review.code})`;
export const resultsPath = (review: Review) => `/${review.code}/results/`;

export function resultsDescription(review: Review): string {
  const [topics, sets, combined] = results(review);
  const of = `/${review.maxMarks}`;
  return `${examName(review)} coverage, with half marks for partly covered questions: top ${review.topicCut} topics ${formatMarks(topics.total)}${of} (${topics.percent}%), both ${review.papers} papers ${formatMarks(sets.total)}${of} (${sets.percent}%), combined ${formatMarks(combined.total)}${of} (${combined.percent}%).`;
}

export const REVIEWS: readonly Review[] = [pccst503, pbcst504];
export const getReview = (code: string): Review | undefined => REVIEWS.find((review) => review.code === code);
