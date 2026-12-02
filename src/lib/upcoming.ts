import { UPCOMING_WINDOW_MS, isUpcomingWithinWindow } from './countdown.ts';

export type UpcomingStatusKind = 'ok' | 'first' | 'early' | 'none';

export interface UpcomingExamItem {
  code: string;
  name: string;
  examAt: string;
  semester: string;
  scheme: string;
  slot: string | null;
  branchSlugs: string[];
  branchLabels: string[];
  st: string | null;
  stKind: UpcomingStatusKind;
}

/** Filter scheduled exams to those starting strictly within (nowMs, nowMs + 7 days], sorted soonest -> forecast-ready -> code. */
export function selectUpcomingExams(
  items: readonly UpcomingExamItem[],
  nowMs: number = Date.now(),
  windowMs: number = UPCOMING_WINDOW_MS,
): UpcomingExamItem[] {
  return items
    .filter((item) => isUpcomingWithinWindow(item.examAt, nowMs, windowMs))
    .sort((a, b) => (
      Date.parse(a.examAt) - Date.parse(b.examAt)
      || Number(Boolean(b.st)) - Number(Boolean(a.st))
      || a.code.localeCompare(b.code)
    ));
}
