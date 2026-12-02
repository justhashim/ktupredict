/** Time-till-exam calculation and formatting for KTU IST exam timestamps. */
export type CountdownVariant = 'short' | 'long';
export type ExamStatusKind = 'soon' | 'upcoming' | 'past';

const EXAM_TZ = 'Asia/Kolkata';
const EXAM_WINDOW_MS = 2.5 * 60 * 60 * 1000;
const SOON_WINDOW_MS = 48 * 60 * 60 * 1000;
const MINUTE_MS = 60_000;
const HOUR_MINUTES = 60;
const DAY_MINUTES = 24 * HOUR_MINUTES;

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

/** True once the exam window (start + 2.5h) has elapsed. */
export function isExamFinished(iso: string, nowMs: number = Date.now()): boolean {
  const targetMs = Date.parse(iso);
  return Number.isNaN(targetMs) || nowMs - targetMs >= EXAM_WINDOW_MS;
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

/** Format an exam timestamp in IST, e.g. "3 Dec 2026, 1:30 PM". */
export function formatExamDateTime(iso: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso;
  return dateTimeFmt.format(new Date(ms)).replace(/\b(am|pm)\b/gi, (m) => m.toUpperCase());
}
