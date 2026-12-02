import {
  examStatusKind,
  formatExamCountdown,
  formatExamFullDateTime,
  getCountdownBreakdown,
  isExamFinished,
  type CountdownVariant,
} from '../lib/countdown.ts';

interface NextExamItem {
  code: string;
  name: string;
  examAt: string;
  slot: string | null;
  index: number;
  total: number;
  st: string | null;
  stKind: 'past' | 'first' | 'early' | 'ok' | 'none';
}

const pad2 = (n: number): string => String(n).padStart(2, '0');

function refreshNextExams(nowMs: number): void {
  for (const wrap of document.querySelectorAll<HTMLElement>('[data-next-exams]')) {
    const raw = wrap.dataset.nextExams;
    if (!raw) continue;
    let items: NextExamItem[];
    try {
      items = JSON.parse(raw) as NextExamItem[];
    } catch {
      continue;
    }
    const next = items.find((item) => !isExamFinished(item.examAt, nowMs));
    if (!next) {
      wrap.hidden = true;
      continue;
    }
    wrap.hidden = false;
    const link = wrap.querySelector<HTMLAnchorElement>('a.next-exam');
    if (!link) continue;
    link.href = `/${encodeURIComponent(next.code)}/`;
    const posEl = link.querySelector<HTMLElement>('.next-pos');
    const codeEl = link.querySelector<HTMLElement>('.next-code');
    const nameEl = link.querySelector<HTMLElement>('.next-name');
    const slotEl = link.querySelector<HTMLElement>('.next-slot');
    const dateEl = link.querySelector<HTMLTimeElement>('.next-date');
    const stEl = link.querySelector<HTMLElement>('.st');

    const parts = getCountdownBreakdown(next.examAt, nowMs);
    if (posEl) {
      posEl.textContent = parts.state === 'in_progress'
        ? `Exam in progress, ${next.index} of ${next.total}`
        : `Next exam, ${next.index} of ${next.total}`;
    }
    if (codeEl) codeEl.textContent = next.code;
    if (nameEl) nameEl.textContent = next.name;
    if (slotEl) {
      slotEl.textContent = next.slot ?? '';
      slotEl.hidden = !next.slot;
    }
    if (dateEl) {
      dateEl.setAttribute('datetime', next.examAt);
      dateEl.textContent = formatExamFullDateTime(next.examAt);
    }
    if (stEl) {
      stEl.className = `st chip-s ${next.stKind}`;
      stEl.textContent = next.st ?? 'Not ready yet';
    }

    const daysEl = link.querySelector<HTMLElement>('[data-unit="days"]');
    const daysLbl = link.querySelector<HTMLElement>('[data-unit-label="days"]');
    const hoursEl = link.querySelector<HTMLElement>('[data-unit="hours"]');
    const hoursLbl = link.querySelector<HTMLElement>('[data-unit-label="hours"]');
    const minsEl = link.querySelector<HTMLElement>('[data-unit="minutes"]');
    const secsEl = link.querySelector<HTMLElement>('[data-unit="seconds"]');

    if (daysEl) daysEl.textContent = String(parts.days);
    if (daysLbl) daysLbl.textContent = parts.days === 1 ? 'day' : 'days';
    if (hoursEl) hoursEl.textContent = String(parts.hours);
    if (hoursLbl) hoursLbl.textContent = parts.hours === 1 ? 'hour' : 'hours';
    if (minsEl) minsEl.textContent = pad2(parts.minutes);
    if (secsEl) secsEl.textContent = pad2(parts.seconds);

    link.classList.remove('soon', 'upcoming', 'past');
    link.classList.add(examStatusKind(next.examAt, nowMs));
  }
}

/** Course-cover clocks: days, hours, minutes and seconds; hidden once the exam starts. */
function refreshClocks(nowMs: number): void {
  document.querySelectorAll<HTMLElement>('[data-exam-clock]').forEach((clock) => {
    const iso = clock.dataset.examAt;
    if (!iso) return;
    const parts = getCountdownBreakdown(iso, nowMs);
    clock.toggleAttribute('hidden', parts.state !== 'upcoming');
    clock.classList.toggle('soon', examStatusKind(iso, nowMs) === 'soon');
    const set = (unit: string, text: string): void => {
      const el = clock.querySelector(`[data-clock-unit="${unit}"]`);
      if (el && el.textContent !== text) el.replaceChildren(text);
    };
    set('days', String(parts.days));
    set('hours', pad2(parts.hours));
    set('minutes', pad2(parts.minutes));
    set('seconds', pad2(parts.seconds));
    clock.querySelector('[data-clock-label="days"]')?.replaceChildren(parts.days === 1 ? 'day' : 'days');
  });
}

/** Refresh all rendered [data-exam-countdown] elements and semester next-exam banners against the live clock. */
export function refreshExamCountdowns(nowMs: number = Date.now()): void {
  refreshNextExams(nowMs);
  refreshClocks(nowMs);
  const els = document.querySelectorAll<HTMLElement>('[data-exam-countdown]');
  for (const el of els) {
    const iso = el.dataset.examAt ?? el.getAttribute('datetime');
    if (!iso) continue;
    const variant: CountdownVariant = el.dataset.examCountdown === 'long' ? 'long' : 'short';
    const prefix = el.dataset.examPrefix ?? 'In ';
    const text = formatExamCountdown(iso, variant, prefix, nowMs);
    if (text) el.textContent = text;
    const host = el.closest<HTMLElement>('.exam-when, .etime');
    if (host) {
      const kind = examStatusKind(iso, nowMs);
      host.classList.remove('soon', 'upcoming', 'past');
      host.classList.add(kind);
    }
  }
}

export function initExamCountdowns(): void {
  const hasNextBanner = document.querySelectorAll('[data-next-exams], [data-exam-clock]').length > 0;
  const hasCountdowns = document.querySelectorAll('[data-exam-countdown]').length > 0;
  if (!hasNextBanner && !hasCountdowns) return;
  refreshExamCountdowns();
  window.setInterval(() => refreshExamCountdowns(), hasNextBanner ? 1000 : 30_000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refreshExamCountdowns();
  });
}
