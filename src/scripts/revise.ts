// "Mark revised" on each ranked topic. Progress lives only in this browser (see progress.ts);
// without JavaScript the toggles and meters stay hidden and the list reads as before.
//
// Retention cues, all honest and none guilt-based:
// - the next unrevised topic is always named and linked (an open loop is easier to come back to);
// - the forecast's own top-N cut is a first, nearer goal on the bar (effort rises near a goal);
// - "only N left" appears once the end is close, and finishing says what it bought.
import { readAll, save } from './progress.ts';

const NEAR = 5;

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
  const done = new Set((readAll()[code]?.done ?? []).filter((r) => ranks.has(r)));
  const counts = [...document.querySelectorAll<HTMLElement>('[data-progress-done]')];
  const bar = meter.querySelector<HTMLElement>('[data-progress-bar]');
  const cut = meter.querySelector<HTMLElement>('[data-progress-cut]');
  const left = meter.querySelector<HTMLElement>('[data-progress-left]');
  const note = meter.querySelector<HTMLElement>('[data-progress-note]');
  const reset = meter.querySelector<HTMLButtonElement>('[data-progress-reset]');
  const short = document.querySelector<HTMLElement>('[data-progress-short]');

  const nextUp = (): TopicRef | undefined => topics.find((t) => !done.has(t.rank));
  const topDone = (): boolean => cutN > 0 && topics.slice(0, cutN).every((t) => done.has(t.rank));

  const noteFor = (next: TopicRef | undefined): readonly (string | Node)[] => {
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
      const on = done.has(Number(b.dataset.done));
      b.setAttribute('aria-pressed', String(on));
      b.querySelector('.dl')?.replaceChildren(on ? 'Revised' : 'Mark revised');
      b.closest('li.topic')?.classList.toggle('is-done', on);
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
    save(code, { name, total, done: [...done].sort((a, b) => a - b), at: Date.now(), ...(exam ? { exam } : {}), ...(next ? { next } : {}) });
  };

  toggles.forEach((b) => {
    b.removeAttribute('hidden');
    b.addEventListener('click', () => {
      const r = Number(b.dataset.done);
      if (done.has(r)) done.delete(r); else done.add(r);
      paint();
      persist();
    });
  });
  reset?.addEventListener('click', () => {
    done.clear();
    paint();
    persist();
  });

  meter.removeAttribute('hidden');
  short?.removeAttribute('hidden');
  paint();
  // Opening a course counts as a visit, so it shows under "Continue revising" on the home page.
  persist();
}
