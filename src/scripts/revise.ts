// "Mark revised" on each ranked topic. Progress lives only in this browser (see progress.ts);
// without JavaScript the toggles and meters stay hidden and the list reads as before.
//
// Retention cues, all honest and none guilt-based:
// - the next unrevised topic is always named and linked (an open loop is easier to come back to);
// - the forecast's own top-N cut is a first, nearer goal on the bar (effort rises near a goal);
// - "only N left" appears once the end is close, and finishing says what it bought.
import { isStale, readAll, save } from './progress.ts';

const NEAR = 5;
// Distributed practice: a topic revised this long ago is due for another look.
const REVIEW_AFTER_DAYS = 2;
const HOURS_PER_DAY = 24;
const MINUTES_PER_HOUR = 60;
const SECONDS_PER_MINUTE = 60;
const MS_PER_SECOND = 1000;
const DAY_MS = HOURS_PER_DAY * MINUTES_PER_HOUR * SECONDS_PER_MINUTE * MS_PER_SECOND;
const REVIEW_AFTER_MS = REVIEW_AFTER_DAYS * DAY_MS;

const root = document.querySelector<HTMLElement>('#topics');
const code = root?.dataset.course;
const meter = document.querySelector<HTMLElement>('[data-progress]');
const toggles = [...(root?.querySelectorAll<HTMLButtonElement>('button[data-done]') ?? [])];

interface TopicRef { readonly rank: number; readonly name: string }

const link = (t: TopicRef): HTMLAnchorElement => {
  const a = document.createElement('a');
  a.href = `#t${t.rank}`;
  a.append(`#${t.rank} ${t.name}`);
  return a;
};

if (root && code && meter && toggles.length > 0) {
  const total = Number(meter.dataset.total) || toggles.length;
  const name = meter.dataset.name ?? code;
  const exam = meter.dataset.exam;
  const cutN = Number(meter.dataset.cutN) || 0;
  const cutScore = meter.dataset.cutScore;
  const cutTotal = meter.dataset.cutTotal;
  const topics: readonly TopicRef[] = toggles
    .map((b) => ({ rank: Number(b.dataset.done), name: b.closest('li.topic')?.querySelector('.tn')?.textContent?.trim() ?? '' }))
    .sort((a, b) => a.rank - b.rank);
  const ranks = new Set(topics.map((t) => t.rank));
  const order = meter.dataset.order;
  const stored = readAll()[code];
  // A re-export that reorders topics would move rank-based ticks onto other topics: clear them once instead.
  const cleared = isStale(stored, order, (r) => topics.find((t) => t.rank === r)?.name);
  const saved = cleared ? undefined : stored;
  const done = new Set((saved?.done ?? []).filter((r) => ranks.has(r)));
  // Entries saved before review times existed count from their last visit.
  const doneAt = new Map<number, number>([...done].map((r) => [r, saved?.doneAt?.[String(r)] ?? saved?.at ?? Date.now()]));
  const isDue = (r: number): boolean => done.has(r) && Date.now() - (doneAt.get(r) ?? Date.now()) >= REVIEW_AFTER_MS;
  const counts = [...document.querySelectorAll<HTMLElement>('[data-progress-done]')];
  const bar = meter.querySelector<HTMLElement>('[data-progress-bar]');
  const cut = meter.querySelector<HTMLElement>('[data-progress-cut]');
  const left = meter.querySelector<HTMLElement>('[data-progress-left]');
  const note = meter.querySelector<HTMLElement>('[data-progress-note]');
  const reset = meter.querySelector<HTMLButtonElement>('[data-progress-reset]');
  const short = document.querySelector<HTMLElement>('[data-progress-short]');

  const nextUp = (): TopicRef | undefined => topics.find((t) => !done.has(t.rank));
  const topDone = (): boolean => cutN > 0 && topics.slice(0, cutN).every((t) => done.has(t.rank));

  let showCleared = cleared;
  const noteFor = (next: TopicRef | undefined): readonly (string | Node)[] => {
    if (showCleared && next) return ['The topic order was updated, so your earlier ticks were cleared. Start with ', link(next), '.'];
    const due = topics.filter((t) => isDue(t.rank));
    if (due.length > 0) {
      return [`${due.length} revised topic${due.length === 1 ? ' is' : 's are'} due for a second look. Start with `, link(due[0]), '.'];
    }
    if (!next) return ['Every topic revised. The night before, skim the short notes for the top ones again.'];
    if (done.size === 0) return ['Start with ', link(next), '.'];
    if (topDone() && done.size < total) {
      const marks = cutScore && cutTotal ? `, the topics behind about ${cutScore}/${cutTotal} on past papers` : '';
      return [`Top ${cutN} done${marks}. Next up: `, link(next), '.'];
    }
    return ['Next up: ', link(next), '.'];
  };

  const paint = (): void => {
    toggles.forEach((b) => {
      const r = Number(b.dataset.done);
      const on = done.has(r);
      const due = isDue(r);
      b.setAttribute('aria-pressed', String(on));
      b.classList.toggle('is-due', due);
      const label = [['Review due', due], ['Revised', on]].find(([, flag]) => flag)?.[0] ?? 'Mark revised';
      b.querySelector('.dl')?.replaceChildren(String(label));
      b.closest('li.topic')?.classList.toggle('is-done', on);
      b.closest('li.topic')?.classList.toggle('is-due', due);
    });
    const remaining = total - done.size;
    counts.forEach((c) => c.replaceChildren(String(done.size)));
    bar?.style.setProperty('--p', String(total > 0 ? done.size / total : 0));
    cut?.classList.toggle('reached', topDone());
    left?.replaceChildren(remaining > 0 && remaining <= NEAR && done.size > 0 ? `Only ${remaining} left` : '');
    note?.replaceChildren(...noteFor(nextUp()));
    reset?.toggleAttribute('hidden', done.size === 0);
  };
  const persist = (): void => {
    const next = nextUp();
    const stamps = Object.fromEntries([...doneAt].filter(([r]) => done.has(r)).map(([r, t]) => [String(r), t]));
    save(code, { name, total, done: [...done].sort((a, b) => a - b), at: Date.now(), doneAt: stamps, ...(exam ? { exam } : {}), ...(next ? { next } : {}), ...(order ? { order } : {}) });
  };

  toggles.forEach((b) => {
    b.removeAttribute('hidden');
    b.addEventListener('click', () => {
      const r = Number(b.dataset.done);
      // A due topic's first click records the review; otherwise the button toggles.
      if (isDue(r)) doneAt.set(r, Date.now());
      else if (done.has(r)) { done.delete(r); doneAt.delete(r); }
      else { done.add(r); doneAt.set(r, Date.now()); }
      showCleared = false;
      paint();
      persist();
    });
  });
  reset?.addEventListener('click', () => {
    done.clear();
    doneAt.clear();
    paint();
    persist();
  });

  meter.removeAttribute('hidden');
  short?.removeAttribute('hidden');
  paint();
  // Opening a course counts as a visit, so it shows under "Continue revising" on the home page.
  persist();
}
