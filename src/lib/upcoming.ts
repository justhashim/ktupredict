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

export interface UpcomingSession {
  readonly examAt: string;
  readonly slot: string | null;
  readonly items: readonly UpcomingExamItem[];
}

/** Group sorted exams by start time, so a timetable shows each sitting once. Input order is kept. */
export function groupBySession(items: readonly UpcomingExamItem[]): UpcomingSession[] {
  return items.reduce<UpcomingSession[]>((groups, item) => {
    const last = groups[groups.length - 1];
    if (last && last.examAt === item.examAt) {
      return [...groups.slice(0, -1), { ...last, slot: last.slot ?? item.slot, items: [...last.items, item] }];
    }
    return [...groups, { examAt: item.examAt, slot: item.slot, items: [item] }];
  }, []);
}

const IST_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' });
const IST_LABEL = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short' });
const IST_TIME = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true });
const DAY_MS = 86_400_000;

/** "Today", "Tomorrow", or a short date like "Sat 5 Dec", judged on the IST calendar. */
export function sessionDayLabel(iso: string, nowMs: number = Date.now()): string {
  const target = IST_DAY.format(new Date(iso));
  if (target === IST_DAY.format(new Date(nowMs))) return 'Today';
  if (target === IST_DAY.format(new Date(nowMs + DAY_MS))) return 'Tomorrow';
  return IST_LABEL.format(new Date(iso)).replace(',', '');
}

/** The full date under a relative label, e.g. "Thu 3 Dec", and the start time, e.g. "1:30 pm". */
export const sessionDate = (iso: string): string => IST_LABEL.format(new Date(iso)).replace(',', '');
export const sessionTime = (iso: string): string => IST_TIME.format(new Date(iso));
