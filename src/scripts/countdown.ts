import { examStatusKind, formatExamCountdown, formatExamDateTime, isExamFinished, type CountdownVariant } from '../lib/countdown.ts';

interface NextExamItem {
  code: string;
  name: string;
  examAt: string;
  st: string | null;
  stKind: 'past' | 'first' | 'early' | 'ok' | 'none';
}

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
    const codeEl = link.querySelector<HTMLElement>('.next-code');
    const nameEl = link.querySelector<HTMLElement>('.next-name');
    const cdEl = link.querySelector<HTMLElement>('.next-cd');
    const dateEl = link.querySelector<HTMLTimeElement>('.next-date');
    const stEl = link.querySelector<HTMLElement>('.st');
    const goEl = link.querySelector<HTMLElement>('.go');
    if (codeEl) codeEl.textContent = next.code;
    if (nameEl) nameEl.textContent = next.name;
    if (cdEl) {
      cdEl.dataset.examAt = next.examAt;
      cdEl.setAttribute('datetime', next.examAt);
      cdEl.textContent = formatExamCountdown(next.examAt, 'long', 'In ', nowMs);
    }
    if (dateEl) {
      dateEl.setAttribute('datetime', next.examAt);
      dateEl.textContent = formatExamDateTime(next.examAt);
    }
    if (stEl) {
      stEl.className = `st chip-s ${next.stKind}`;
      stEl.textContent = next.st ?? 'Not ready yet';
    }
    if (goEl) goEl.textContent = next.st ? 'Open' : 'Request';
    link.classList.remove('soon', 'upcoming', 'past');
    link.classList.add(examStatusKind(next.examAt, nowMs));
  }
}

/** Refresh all rendered [data-exam-countdown] elements and semester next-exam banners against the live clock. */
export function refreshExamCountdowns(nowMs: number = Date.now()): void {
  refreshNextExams(nowMs);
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
  if (document.querySelectorAll('[data-exam-countdown], [data-next-exams]').length === 0) return;
  refreshExamCountdowns();
  window.setInterval(() => refreshExamCountdowns(), 30_000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refreshExamCountdowns();
  });
}
