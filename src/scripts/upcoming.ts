import {
  examStatusKind,
  formatExamCountdown,
  formatExamShortDateTime,
  getCountdownBreakdown,
} from '../lib/countdown.ts';
import { selectUpcomingExams, type UpcomingExamItem } from '../lib/upcoming.ts';

const DEFAULT_VISIBLE_CAP = 6;

const SHORT_BRANCH_PILL: Readonly<Record<string, string>> = {
  cse: 'CSE',
  ece: 'ECE',
  eee: 'EEE',
  me: 'Mechanical',
  ce: 'Civil',
  el: 'EL',
};

const CARD_BRANCH_LABEL: Readonly<Record<string, string>> = {
  cse: 'CSE',
  ece: 'ECE',
  eee: 'EEE',
  me: 'Mech',
  ce: 'Civil',
  el: 'EL',
};

const pad2 = (n: number): string => String(n).padStart(2, '0');

function formatCardTimer(iso: string, nowMs: number): string {
  const b = getCountdownBreakdown(iso, nowMs);
  if (b.state !== 'upcoming') return '';
  if (b.days >= 2) return formatExamCountdown(iso, 'short', 'In ', nowMs);
  if (b.days === 1) return `In 1d ${b.hours}h ${pad2(b.minutes)}m`;
  if (b.hours > 0) return `In ${b.hours}h ${pad2(b.minutes)}m ${pad2(b.seconds)}s`;
  return `In ${b.minutes}m ${pad2(b.seconds)}s`;
}

function buildRow(item: UpcomingExamItem, nowMs: number): HTMLLIElement {
  const li = document.createElement('li');
  li.className = item.st ? 'up-item has-forecast' : 'up-item';
  li.dataset.code = item.code;
  li.dataset.examAt = item.examAt;

  const a = document.createElement('a');
  a.className = 'up-row';
  a.href = `/${encodeURIComponent(item.code)}/`;

  const code = document.createElement('span');
  code.className = 'up-code';
  code.textContent = item.code;

  const main = document.createElement('span');
  main.className = 'up-main';
  const name = document.createElement('span');
  name.className = 'up-name';
  name.textContent = item.name;
  const sub = document.createElement('span');
  sub.className = 'up-submeta';
  const branchText = item.branchSlugs
    .slice(0, 2)
    .map((slug, i) => CARD_BRANCH_LABEL[slug] ?? item.branchLabels[i] ?? slug.toUpperCase())
    .join(' · ');
  sub.textContent = [item.semester, branchText, formatExamShortDateTime(item.examAt), item.slot].filter(Boolean).join(' · ');
  main.append(name, sub);

  const meta = document.createElement('span');
  meta.className = 'up-meta';

  const cd = document.createElement('time');
  cd.className = `up-cd ${examStatusKind(item.examAt, nowMs)}`;
  cd.setAttribute('datetime', item.examAt);
  cd.dataset.upCd = item.examAt;
  cd.textContent = formatCardTimer(item.examAt, nowMs);

  const st = document.createElement('span');
  st.className = `st chip-s ${item.stKind}`;
  st.textContent = item.st ?? 'Syllabus';

  meta.append(cd, st);
  a.append(code, main, meta);
  li.append(a);
  return li;
}

export function initUpcomingExams(): void {
  const section = document.querySelector<HTMLElement>('#upcoming[data-upcoming-exams]');
  if (!section) return;
  const raw = section.dataset.upcomingExams;
  if (!raw) return;

  let allItems: UpcomingExamItem[];
  try {
    allItems = JSON.parse(raw) as UpcomingExamItem[];
  } catch {
    return;
  }

  const list = section.querySelector<HTMLUListElement>('[data-upcoming-list]');
  const filtersEl = section.querySelector<HTMLElement>('[data-upcoming-filters]');
  const summaryEl = section.querySelector<HTMLElement>('[data-upcoming-summary]');
  const moreWrap = section.querySelector<HTMLElement>('[data-upcoming-more-wrap]');
  const moreBtn = section.querySelector<HTMLButtonElement>('[data-upcoming-more]');
  if (!list || !filtersEl) return;

  let activeFilter = 'all';
  let expanded = false;
  let lastStructureKey = '';

  const getFiltered = (active: UpcomingExamItem[]): UpcomingExamItem[] => {
    if (activeFilter === 'ready') return active.filter((item) => Boolean(item.st));
    if (activeFilter !== 'all') return active.filter((item) => item.branchSlugs.includes(activeFilter));
    return active;
  };

  const render = (nowMs: number, force = false): void => {
    const active = selectUpcomingExams(allItems, nowMs);
    if (active.length === 0) {
      section.hidden = true;
      if (lastStructureKey !== 'empty') {
        list.replaceChildren();
        filtersEl.replaceChildren();
        lastStructureKey = 'empty';
      }
      return;
    }
    section.hidden = false;

    const readyCount = active.filter((item) => Boolean(item.st)).length;
    const branchMap = new Map<string, { label: string; count: number }>();
    for (const item of active) {
      item.branchSlugs.forEach((slug, i) => {
        const label = item.branchLabels[i] ?? slug.toUpperCase();
        const prev = branchMap.get(slug);
        branchMap.set(slug, { label, count: (prev?.count ?? 0) + 1 });
      });
    }

    if (activeFilter === 'ready' && readyCount === 0) activeFilter = 'all';
    if (activeFilter !== 'all' && activeFilter !== 'ready' && !branchMap.has(activeFilter)) activeFilter = 'all';

    const filtered = getFiltered(active);
    const limit = activeFilter === 'all' && !expanded ? DEFAULT_VISIBLE_CAP : filtered.length;
    const visible = filtered.slice(0, limit);
    const structureKey = `${activeFilter}:${expanded ? 1 : 0}:${visible.map((v) => v.code).join(',')}:${active.length}`;

    if (summaryEl) {
      const noun = active.length === 1 ? 'exam' : 'exams';
      summaryEl.textContent = readyCount > 0
        ? `${active.length} ${noun} in the next 7 days · ${readyCount} with forecasts`
        : `${active.length} ${noun} in the next 7 days`;
    }

    if (force || structureKey !== lastStructureKey) {
      lastStructureKey = structureKey;

      const pills: { id: string; label: string; count: number }[] = [
        { id: 'all', label: 'All', count: active.length },
      ];
      if (readyCount > 0 && readyCount < active.length) {
        pills.push({ id: 'ready', label: 'Forecasts ready', count: readyCount });
      }
      for (const [slug, info] of branchMap) {
        pills.push({ id: slug, label: SHORT_BRANCH_PILL[slug] ?? info.label, count: info.count });
      }

      filtersEl.replaceChildren(
        ...pills.map((pill) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'up-pill';
          btn.dataset.filter = pill.id;
          btn.setAttribute('aria-pressed', String(activeFilter === pill.id));
          btn.textContent = `${pill.label} ${pill.count}`;
          btn.addEventListener('click', () => {
            if (activeFilter === pill.id) return;
            activeFilter = pill.id;
            expanded = false;
            render(Date.now(), true);
          });
          return btn;
        }),
      );

      list.replaceChildren(...visible.map((item) => buildRow(item, nowMs)));

      if (moreWrap && moreBtn) {
        const hasOverflow = activeFilter === 'all' && filtered.length > DEFAULT_VISIBLE_CAP;
        moreWrap.hidden = !hasOverflow;
        if (hasOverflow) {
          moreBtn.setAttribute('aria-expanded', String(expanded));
          moreBtn.textContent = expanded
            ? 'Show fewer'
            : `Show all ${filtered.length} exams`;
        }
      }
    } else {
      for (const cd of list.querySelectorAll<HTMLElement>('[data-up-cd]')) {
        const iso = cd.dataset.upCd;
        if (!iso) continue;
        const txt = formatCardTimer(iso, nowMs);
        if (txt) cd.textContent = txt;
        const kind = examStatusKind(iso, nowMs);
        cd.classList.remove('soon', 'upcoming', 'past');
        cd.classList.add(kind);
      }
    }
  };

  moreBtn?.addEventListener('click', () => {
    expanded = !expanded;
    render(Date.now(), true);
  });

  render(Date.now(), true);
  window.setInterval(() => render(Date.now()), 1000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) render(Date.now());
  });
}
