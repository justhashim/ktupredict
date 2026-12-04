// Home timetable: upcoming exams grouped by sitting. Students in a semester sit most papers at the
// same time, so the next sitting gets one live clock (driven by countdown.ts via [data-exam-clock])
// and every exam in it is listed underneath; later sittings show just their day and time.
import { examStatusKind, formatExamCountdown, getCountdownBreakdown, getExamSlot } from '../lib/countdown.ts';
import {
  groupBySession,
  selectUpcomingExams,
  sessionDate,
  sessionDayLabel,
  sessionTime,
  type UpcomingExamItem,
  type UpcomingSession,
} from '../lib/upcoming.ts';

const DEFAULT_VISIBLE_CAP = 6;
/** From this many days out, the text countdown drops minutes and seconds. */
const COARSE_FROM_DAYS = 2;
/** A row names at most this many branches. */
const MAX_ROW_BRANCHES = 2;
const TICK_MS = 1000;
const FILTER_KEY = 'ktupredict-upcoming-filter';

const SHORT_BRANCH_PILL: Readonly<Record<string, string>> = { cse: 'CSE', ece: 'ECE', eee: 'EEE', me: 'Mechanical', ce: 'Civil', el: 'EL' };
const CARD_BRANCH_LABEL: Readonly<Record<string, string>> = { cse: 'CSE', ece: 'ECE', eee: 'EEE', me: 'Mech', ce: 'Civil', el: 'EL' };

const pad2 = (n: number): string => String(n).padStart('00'.length, '0');

/** The text countdown: days and hours far out, down to seconds on the day. */
export function formatCardTimer(iso: string, nowMs: number): string {
  const b = getCountdownBreakdown(iso, nowMs);
  if (b.state !== 'upcoming') return '';
  if (b.days >= COARSE_FROM_DAYS) return formatExamCountdown(iso, 'short', 'In ', nowMs);
  if (b.days === 1) return `In 1d ${b.hours}h ${pad2(b.minutes)}m`;
  if (b.hours > 0) return `In ${b.hours}h ${pad2(b.minutes)}m ${pad2(b.seconds)}s`;
  return `In ${b.minutes}m ${pad2(b.seconds)}s`;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, ...kids: readonly (string | Node)[]): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  node.className = cls;
  node.append(...kids);
  return node;
};

function buildRow(item: UpcomingExamItem): HTMLLIElement {
  const li = el('li', item.st ? 'up-item has-forecast' : 'up-item');
  li.dataset.code = item.code;
  li.dataset.examAt = item.examAt;
  const a = el('a', 'up-row');
  a.href = `/${encodeURIComponent(item.code)}/`;
  const branches = item.branchSlugs.slice(0, MAX_ROW_BRANCHES).map((slug, i) => CARD_BRANCH_LABEL[slug] ?? item.branchLabels[i] ?? slug.toUpperCase()).join(', ');
  const meta = el('span', 'up-submeta', el('span', 'up-code', item.code), [item.semester, branches].filter(Boolean).join(' · '));
  if (item.st) meta.append(el('span', `st chip-s ${item.stKind}`, item.st));
  a.append(el('span', 'up-main', el('span', 'up-name', item.name), meta), el('span', 'up-go', item.st ? 'Open forecast' : 'Request'));
  li.append(a);
  return li;
}

function buildClock(iso: string, nowMs: number): HTMLElement {
  const parts = getCountdownBreakdown(iso, nowMs);
  const clock = el('div', 'up-clock');
  clock.dataset.examClock = '';
  clock.dataset.examAt = iso;
  clock.setAttribute('aria-hidden', 'true');
  const cell = (unit: string, value: string, label: string): HTMLElement => {
    const v = el('span', 'uc-v', value);
    v.dataset.clockUnit = unit;
    const u = el('span', 'uc-u', label);
    if (unit === 'days') u.dataset.clockLabel = 'days';
    return el('span', 'uc-cell', v, u);
  };
  clock.append(
    cell('days', String(parts.days), parts.days === 1 ? 'day' : 'days'),
    cell('hours', pad2(parts.hours), 'hrs'),
    cell('minutes', pad2(parts.minutes), 'min'),
    cell('seconds', pad2(parts.seconds), 'sec'),
  );
  return clock;
}

function buildSession(session: UpcomingSession, rows: readonly UpcomingExamItem[], isNext: boolean, nowMs: number): HTMLElement {
  const sec = el('section', isNext ? 'up-session is-next' : 'up-session');
  sec.dataset.session = session.examAt;
  const day = sessionDayLabel(session.examAt, nowMs);
  const when = [day === sessionDate(session.examAt) ? '' : sessionDate(session.examAt), sessionTime(session.examAt), session.slot ?? '']
    .filter(Boolean).join(' · ');
  const cd = el('time', `up-cd ${examStatusKind(session.examAt, nowMs)}`, formatCardTimer(session.examAt, nowMs));
  cd.setAttribute('datetime', session.examAt);
  cd.dataset.upCd = session.examAt;
  const count = session.items.length;
  const head = el('header', 'up-shead',
    el('span', 'up-when', el('span', 'up-day', isNext ? `Next sitting: ${day}` : day), el('span', 'up-date', when)),
    cd,
    el('span', 'up-count', `${count} ${count === 1 ? 'exam' : 'exams'}`));
  if (isNext) head.append(buildClock(session.examAt, nowMs));
  sec.append(head, el('ul', 'up-list', ...rows.map(buildRow)));
  return sec;
}

const readFilter = (): string | null => {
  try { return localStorage.getItem(FILTER_KEY); } catch { return null; }
};
const writeFilter = (id: string): void => {
  try {
    localStorage.setItem(FILTER_KEY, id);
  } catch { /* storage blocked: the filter lasts for this visit */ }
};

interface RawUpcomingExamItem {
  code: string;
  name: string;
  examAt: string;
  semester: string;
  scheme?: string;
  slot?: string | null;
  branchSlugs: string[];
  branchLabels?: string[];
  st?: string | null;
  stKind?: UpcomingExamItem['stKind'];
}

export function initUpcomingExams(): void {
  const section = document.querySelector<HTMLElement>('#upcoming');
  const dataEl = section?.querySelector<HTMLScriptElement>('script[data-upcoming-exams]');
  const raw = dataEl?.textContent ?? section?.dataset.upcomingExams;
  if (!section || !raw) return;

  const parsed = ((): UpcomingExamItem[] | null => {
    try {
      const list = JSON.parse(raw) as RawUpcomingExamItem[];
      return list.map((item) => ({
        code: item.code,
        name: item.name,
        examAt: item.examAt,
        semester: item.semester,
        scheme: item.scheme ?? '',
        slot: item.slot !== undefined ? item.slot : getExamSlot(item.code),
        branchSlugs: item.branchSlugs,
        branchLabels: item.branchLabels ?? item.branchSlugs.map((slug) => CARD_BRANCH_LABEL[slug] ?? slug.toUpperCase()),
        st: item.st ?? null,
        stKind: item.stKind ?? 'none',
      }));
    } catch { return null; }
  })();
  if (!parsed) return;
  const allItems = parsed;

  const list = section.querySelector<HTMLElement>('[data-upcoming-list]');
  const filtersEl = section.querySelector<HTMLElement>('[data-upcoming-filters]');
  const summaryEl = section.querySelector<HTMLElement>('[data-upcoming-summary]');
  const moreWrap = section.querySelector<HTMLElement>('[data-upcoming-more-wrap]');
  const moreBtn = section.querySelector<HTMLButtonElement>('[data-upcoming-more]');
  if (!list || !filtersEl) return;

  // On phones the pills scroll sideways: mark which edges hide more pills (CSS fades them), and keep the
  // selected pill in view without moving the page vertically.
  const markEdges = (): void => {
    const { scrollLeft, scrollWidth, clientWidth } = filtersEl;
    const more = [scrollLeft > 1 ? 'start' : '', scrollLeft + clientWidth < scrollWidth - 1 ? 'end' : ''].filter(Boolean).join(' ');
    if (more) filtersEl.dataset.more = more;
    else delete filtersEl.dataset.more;
  };
  const revealActivePill = (): void => {
    const pill = filtersEl.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!pill || filtersEl.scrollWidth <= filtersEl.clientWidth) return;
    const left = pill.getBoundingClientRect().left - filtersEl.getBoundingClientRect().left + filtersEl.scrollLeft;
    const right = left + pill.offsetWidth;
    if (left < filtersEl.scrollLeft) filtersEl.scrollLeft = Math.max(0, left - 40);
    else if (right > filtersEl.scrollLeft + filtersEl.clientWidth) filtersEl.scrollLeft = right - filtersEl.clientWidth + 40;
  };
  filtersEl.addEventListener('scroll', markEdges, { passive: true });
  window.addEventListener('resize', markEdges, { passive: true });

  let savedFilter = readFilter();
  let activeFilter = savedFilter ?? 'all';
  let expanded = false;
  let lastStructureKey = '';

  const matches = (item: UpcomingExamItem): boolean =>
    activeFilter === 'all' || (activeFilter === 'ready' ? Boolean(item.st) : item.branchSlugs.includes(activeFilter));

  const render = (nowMs: number, force = false): void => {
    const active = selectUpcomingExams(allItems, nowMs);
    section.toggleAttribute('hidden', active.length === 0);
    if (active.length === 0) {
      if (lastStructureKey !== 'empty') {
        list.replaceChildren();
        filtersEl.replaceChildren();
        lastStructureKey = 'empty';
      }
      return;
    }

    const readyCount = active.filter((item) => Boolean(item.st)).length;
    const branchCounts = active.reduce((m, item) => {
      item.branchSlugs.forEach((slug, i) => m.set(slug, { label: item.branchLabels[i] ?? slug.toUpperCase(), count: (m.get(slug)?.count ?? 0) + 1 }));
      return m;
    }, new Map<string, { label: string; count: number }>());

    const hasReadySplit = readyCount > 0 && readyCount < active.length;
    const defaultFilter = hasReadySplit ? 'ready' : 'all';
    const known = savedFilter !== null && (savedFilter === 'all' || (savedFilter === 'ready' ? readyCount > 0 : branchCounts.has(savedFilter)));
    activeFilter = known && savedFilter !== null ? savedFilter : defaultFilter;

    const filtered = active.filter(matches);
    const limit = expanded ? filtered.length : DEFAULT_VISIBLE_CAP;
    const visible = filtered.slice(0, limit);
    const structureKey = `${activeFilter}:${expanded ? 1 : 0}:${visible.map((v) => v.code).join(',')}:${active.length}`;

    if (summaryEl) {
      const noun = active.length === 1 ? 'exam' : 'exams';
      const sittings = groupBySession(active).length;
      if (activeFilter === 'ready') {
        summaryEl.replaceChildren(`${readyCount} upcoming ${readyCount === 1 ? 'exam' : 'exams'} with forecasts ready · ${active.length} total in the next 7 days`);
      } else if (activeFilter === 'all') {
        summaryEl.replaceChildren(`${active.length} ${noun} over ${sittings} ${sittings === 1 ? 'sitting' : 'sittings'} in the next 7 days${readyCount > 0 ? `, ${readyCount} with forecasts` : ''}`);
      } else {
        const info = branchCounts.get(activeFilter);
        const label = SHORT_BRANCH_PILL[activeFilter] ?? info?.label ?? activeFilter.toUpperCase();
        const filteredReady = filtered.filter((item) => Boolean(item.st)).length;
        summaryEl.replaceChildren(`${filtered.length} ${label} ${filtered.length === 1 ? 'exam' : 'exams'} in the next 7 days${filteredReady > 0 ? `, ${filteredReady} with forecasts` : ''}`);
      }
    }

    if (force || structureKey !== lastStructureKey) {
      lastStructureKey = structureKey;
      const pills = [
        ...(hasReadySplit ? [{ id: 'ready', label: 'Forecasts ready', count: readyCount }] : []),
        { id: 'all', label: 'All', count: active.length },
        ...[...branchCounts].map(([slug, info]) => ({ id: slug, label: SHORT_BRANCH_PILL[slug] ?? info.label, count: info.count })),
      ];
      filtersEl.replaceChildren(...pills.map((pill) => {
        const btn = el('button', 'up-pill', `${pill.label} `, el('span', 'n', String(pill.count)));
        btn.type = 'button';
        btn.dataset.filter = pill.id;
        btn.setAttribute('aria-pressed', String(activeFilter === pill.id));
        btn.addEventListener('click', () => {
          if (activeFilter === pill.id) return;
          savedFilter = pill.id;
          activeFilter = pill.id;
          writeFilter(pill.id);
          expanded = false;
          render(Date.now(), true);
        });
        return btn;
      }));
      revealActivePill();
      markEdges();

      // Sittings come from every filtered exam, so a sitting's count stays true when its rows are capped.
      const shown = new Set(visible.map((v) => v.code));
      list.replaceChildren(...groupBySession(filtered)
        .map((s, i) => ({ s, i, rows: s.items.filter((item) => shown.has(item.code)) }))
        .filter(({ rows }) => rows.length > 0)
        .map(({ s, i, rows }) => buildSession(s, rows, i === 0, nowMs)));

      const hasOverflow = filtered.length > DEFAULT_VISIBLE_CAP;
      moreWrap?.toggleAttribute('hidden', !hasOverflow);
      moreBtn?.setAttribute('aria-expanded', String(expanded));
      moreBtn?.replaceChildren(expanded ? 'Show fewer' : `Show all ${filtered.length} exams`);
    } else {
      list.querySelectorAll<HTMLElement>('[data-up-cd]').forEach((cd) => {
        const iso = cd.dataset.upCd;
        if (!iso) return;
        const txt = formatCardTimer(iso, nowMs);
        if (txt && cd.textContent !== txt) cd.replaceChildren(txt);
        cd.classList.remove('soon', 'upcoming', 'past');
        cd.classList.add(examStatusKind(iso, nowMs));
      });
    }
  };

  moreBtn?.addEventListener('click', () => {
    expanded = !expanded;
    render(Date.now(), true);
  });

  render(Date.now(), true);
  window.setInterval(() => render(Date.now()), TICK_MS);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) render(Date.now());
  });
}
