/** Time-till-exam calculation and formatting for KTU IST exam timestamps. */
export type CountdownVariant = 'short' | 'long';
export type ExamStatusKind = 'soon' | 'upcoming' | 'past';

const EXAM_TZ = 'Asia/Kolkata';
const EXAM_WINDOW_MS = 2.5 * 60 * 60 * 1000;
const SOON_WINDOW_MS = 48 * 60 * 60 * 1000;
const MINUTE_MS = 60_000;
const HOUR_MINUTES = 60;
const DAY_MINUTES = 24 * HOUR_MINUTES;

export interface CountdownBreakdown {
  state: 'upcoming' | 'in_progress' | 'over';
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
}

interface TemporalLike {
  Instant: {
    from(iso: string): { epochMilliseconds: number; toZonedDateTimeISO(tz: string): ZonedDateTimeLike };
    fromEpochMilliseconds(ms: number): { toZonedDateTimeISO(tz: string): ZonedDateTimeLike };
  };
}
interface ZonedDateTimeLike {
  until(other: ZonedDateTimeLike, opts: { largestUnit: string; smallestUnit: string }): { days: number; hours: number; minutes: number };
}

const getTemporal = (): TemporalLike | undefined => (globalThis as { Temporal?: TemporalLike }).Temporal;

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;

function diffParts(iso: string, nowMs: number): { diffMs: number; days: number; hours: number; minutes: number } | null {
  const temporal = getTemporal();
  if (temporal) {
    try {
      const targetInst = temporal.Instant.from(iso);
      const diffMs = targetInst.epochMilliseconds - nowMs;
      if (diffMs <= 0) return { diffMs, days: 0, hours: 0, minutes: 0 };
      const nowZdt = temporal.Instant.fromEpochMilliseconds(nowMs).toZonedDateTimeISO(EXAM_TZ);
      const targetZdt = targetInst.toZonedDateTimeISO(EXAM_TZ);
      const d = nowZdt.until(targetZdt, { largestUnit: 'day', smallestUnit: 'minute' });
      return { diffMs, days: d.days, hours: d.hours, minutes: d.minutes };
    } catch {
      return null;
    }
  }
  const targetMs = Date.parse(iso);
  if (Number.isNaN(targetMs)) return null;
  const diffMs = targetMs - nowMs;
  if (diffMs <= 0) return { diffMs, days: 0, hours: 0, minutes: 0 };
  const totalMinutes = Math.floor(diffMs / MINUTE_MS);
  const days = Math.floor(totalMinutes / DAY_MINUTES);
  const hours = Math.floor((totalMinutes % DAY_MINUTES) / HOUR_MINUTES);
  const minutes = totalMinutes % HOUR_MINUTES;
  return { diffMs, days, hours, minutes };
}

/**
 * Format time remaining until an exam ISO timestamp.
 * Uses Temporal.ZonedDateTime when available, with exact UTC-offset fallback.
 */
export function formatExamCountdown(
  iso: string,
  variant: CountdownVariant = 'short',
  prefix = 'In ',
  nowMs: number = Date.now(),
): string {
  const parts = diffParts(iso, nowMs);
  if (!parts) return '';
  const { diffMs, days, hours, minutes } = parts;
  if (diffMs <= -EXAM_WINDOW_MS) return 'Exam over';
  if (diffMs <= 0) return 'Exam in progress';
  if (days === 0 && hours === 0 && minutes === 0) return 'Starting now';

  let span = '';
  if (variant === 'short') {
    if (days >= 14) span = `${days}d`;
    else if (days >= 1) span = hours > 0 ? `${days}d ${hours}h` : `${days}d`;
    else if (hours >= 1) span = minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
    else span = `${minutes}m`;
  } else {
    if (days >= 14) span = plural(days, 'day');
    else if (days >= 1) span = hours > 0 ? `${plural(days, 'day')}, ${plural(hours, 'hour')}` : plural(days, 'day');
    else if (hours >= 1) span = minutes > 0 ? `${plural(hours, 'hour')}, ${plural(minutes, 'minute')}` : plural(hours, 'hour');
    else span = plural(minutes, 'minute');
  }
  return `${prefix}${span}`;
}

/** Classify whether an exam is past, within 48 hours (soon), or further out. */
export function examStatusKind(iso: string, nowMs: number = Date.now()): ExamStatusKind {
  const targetMs = Date.parse(iso);
  if (Number.isNaN(targetMs)) return 'upcoming';
  const diffMs = targetMs - nowMs;
  if (diffMs <= -EXAM_WINDOW_MS) return 'past';
  if (diffMs <= SOON_WINDOW_MS) return 'soon';
  return 'upcoming';
}

export const UPCOMING_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

/** True when an exam has not started yet and begins within the next 7 days. */
export function isUpcomingWithinWindow(
  iso: string,
  nowMs: number = Date.now(),
  windowMs: number = UPCOMING_WINDOW_MS,
): boolean {
  const targetMs = Date.parse(iso);
  if (Number.isNaN(targetMs)) return false;
  const diffMs = targetMs - nowMs;
  return diffMs > 0 && diffMs <= windowMs;
}

/** True once the exam window (start + 2.5h) has elapsed. */
export function isExamFinished(iso: string, nowMs: number = Date.now()): boolean {
  const targetMs = Date.parse(iso);
  return Number.isNaN(targetMs) || nowMs - targetMs >= EXAM_WINDOW_MS;
}

/** Return live days, hours, minutes, and seconds remaining for the 4-tile timer. */
export function getCountdownBreakdown(iso: string, nowMs: number = Date.now()): CountdownBreakdown {
  const targetMs = Date.parse(iso);
  if (Number.isNaN(targetMs)) return { state: 'over', days: 0, hours: 0, minutes: 0, seconds: 0 };
  const diffMs = targetMs - nowMs;
  if (diffMs <= -EXAM_WINDOW_MS) return { state: 'over', days: 0, hours: 0, minutes: 0, seconds: 0 };
  if (diffMs <= 0) return { state: 'in_progress', days: 0, hours: 0, minutes: 0, seconds: 0 };
  const totalSeconds = Math.floor(diffMs / 1000);
  const days = Math.floor(totalSeconds / 86_400);
  const hours = Math.floor((totalSeconds % 86_400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return { state: 'upcoming', days, hours, minutes, seconds };
}

const dateTimeFmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: EXAM_TZ,
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
});

const weekdayFmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: EXAM_TZ,
  weekday: 'long',
});

const dayMonthFmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: EXAM_TZ,
  day: 'numeric',
  month: 'long',
});

const timeOnlyFmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: EXAM_TZ,
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
});

const shortWeekdayDayFmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: EXAM_TZ,
  weekday: 'short',
  day: 'numeric',
  month: 'short',
});

/** Format an exam timestamp concisely in IST, e.g. "Thu, 3 Dec · 1:30 PM". */
export function formatExamShortDateTime(iso: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso;
  const d = new Date(ms);
  const day = shortWeekdayDayFmt.format(d);
  const time = timeOnlyFmt.format(d).toUpperCase();
  return `${day} · ${time}`;
}

/** Format an exam timestamp in IST, e.g. "3 Dec 2026, 1:30 PM". */
export function formatExamDateTime(iso: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso;
  return dateTimeFmt.format(new Date(ms)).replace(/\b(am|pm)\b/gi, (m) => m.toUpperCase());
}

/** Format an exam timestamp as "Saturday, 5 December at 1:30 pm". */
export function formatExamFullDateTime(iso: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso;
  const d = new Date(ms);
  const weekday = weekdayFmt.format(d);
  const dayMonth = dayMonthFmt.format(d);
  const time = timeOnlyFmt.format(d).toLowerCase();
  return `${weekday}, ${dayMonth} at ${time}`;
}

const SLOT_2024_SUFFIX: Readonly<Record<string, string>> = {
  '101': 'Slot A', '121': 'Slot B', '122': 'Slot B', '103': 'Slot C', '104': 'Slot D', '105': 'Slot F',
  '301': 'Slot A', '302': 'Slot B', '303': 'Slot C', '304': 'Slot D', '305': 'Slot F', '346': 'Slot G', '347': 'Slot G',
  '501': 'Slot A', '502': 'Slot B', '503': 'Slot C', '504': 'Slot D', '595': 'Slot E',
};

const SLOT_2019: Readonly<Record<string, string>> = {
  MAT101: 'Slot A', MAT102: 'Slot A', PHT100: 'Slot B', PHT110: 'Slot B', CYT100: 'Slot B',
  EST100: 'Slot C', EST110: 'Slot C', EST120: 'Slot D', EST130: 'Slot D',
  HUN101: 'Slot E', HUN102: 'Slot E', EST102: 'Slot F',
  MAT201: 'Slot A', MAT203: 'Slot A', CET201: 'Slot B', ECT201: 'Slot B', EET201: 'Slot B', MET201: 'Slot B',
  CST201: 'Slot B', CET203: 'Slot C', CST203: 'Slot C', ECT203: 'Slot C', EET203: 'Slot C', MET203: 'Slot C',
  CET205: 'Slot D', CST205: 'Slot D', ECT205: 'Slot D', EET205: 'Slot D', MET205: 'Slot D',
  EST200: 'Slot E', HUT200: 'Slot E', MCN201: 'Slot F',
  MAT202: 'Slot A', MAT204: 'Slot A', MAT206: 'Slot A',
  CET202: 'Slot B', CST202: 'Slot B', ECT202: 'Slot B', EET202: 'Slot B', MET202: 'Slot B',
  CET204: 'Slot C', CST204: 'Slot C', ECT204: 'Slot C', EET204: 'Slot C', MET204: 'Slot C',
  CET206: 'Slot D', CST206: 'Slot D', ECT206: 'Slot D', EET206: 'Slot D', MET206: 'Slot D', MCN202: 'Slot F',
  CET301: 'Slot A', CST301: 'Slot A', ECT301: 'Slot A', EET301: 'Slot A', MET301: 'Slot A',
  CET303: 'Slot B', CST303: 'Slot B', ECT303: 'Slot B', EET303: 'Slot B', MET303: 'Slot B',
  CET305: 'Slot C', CST305: 'Slot C', ECT305: 'Slot C', EET305: 'Slot C', MET305: 'Slot C',
  CET307: 'Slot D', CST307: 'Slot D', ECT307: 'Slot D', EET307: 'Slot D', MET307: 'Slot D',
  CET309: 'Slot E', CST309: 'Slot E', HUT300: 'Slot E', HUT310: 'Slot E', MCN301: 'Slot F',
  CET302: 'Slot A', CST302: 'Slot A', ECT302: 'Slot A', EET302: 'Slot A', MET302: 'Slot A',
  CET304: 'Slot B', CST304: 'Slot B', ECT304: 'Slot B', EET304: 'Slot B', MET304: 'Slot B',
  CET306: 'Slot C', CST306: 'Slot C', ECT306: 'Slot C', EET306: 'Slot C', MET306: 'Slot C',
  CET308: 'Slot F', CST308: 'Slot F', ECT308: 'Slot F', EET308: 'Slot F', MET308: 'Slot F',
  MCN401: 'Slot D',
};

/** Return the KTU timetable slot label (e.g. "Slot F") when known. */
export function getExamSlot(code: string): string | null {
  if (/^[A-Z]{4,6}\d{3}$/.test(code)) {
    const suffix = code.slice(-3);
    if (SLOT_2024_SUFFIX[suffix]) return SLOT_2024_SUFFIX[suffix];
    if (suffix.startsWith('52')) return 'Slot E';
  }
  if (SLOT_2019[code]) return SLOT_2019[code];
  if (/^[A-Z]{2}T3[1-8]2$/.test(code)) return 'Slot D';
  if (/^[A-Z]{2}T401$/.test(code)) return 'Slot A';
  if (/^[A-Z]{2}T4[1-7]3$/.test(code)) return 'Slot B';
  if (/^[A-Z]{2}T4[1-7]5$/.test(code)) return 'Slot C';
  return null;
}
