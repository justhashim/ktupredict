// "Mark revised" on each ranked topic. Progress lives only in this browser (see progress.ts);
// without JavaScript the toggles and meters stay hidden and the list reads as before.
import { readAll, save } from './progress.ts';

const root = document.querySelector<HTMLElement>('#topics');
const code = root?.dataset.course;
const meter = document.querySelector<HTMLElement>('[data-progress]');
const toggles = [...(root?.querySelectorAll<HTMLButtonElement>('button[data-done]') ?? [])];

if (root && code && meter && toggles.length > 0) {
  const total = Number(meter.dataset.total) || toggles.length;
  const name = meter.dataset.name ?? code;
  const ranks = new Set(toggles.map((b) => Number(b.dataset.done)));
  const done = new Set((readAll()[code]?.done ?? []).filter((r) => ranks.has(r)));
  const counts = [...document.querySelectorAll<HTMLElement>('[data-progress-done]')];
  const bar = meter.querySelector<HTMLElement>('[data-progress-bar]');
  const reset = meter.querySelector<HTMLButtonElement>('[data-progress-reset]');
  const short = document.querySelector<HTMLElement>('[data-progress-short]');

  const paint = (): void => {
    toggles.forEach((b) => {
      const on = done.has(Number(b.dataset.done));
      b.setAttribute('aria-pressed', String(on));
      b.querySelector('.dl')?.replaceChildren(on ? 'Revised' : 'Mark revised');
      b.closest('li.topic')?.classList.toggle('is-done', on);
    });
    counts.forEach((c) => c.replaceChildren(String(done.size)));
    bar?.style.setProperty('--p', String(total > 0 ? done.size / total : 0));
    reset?.toggleAttribute('hidden', done.size === 0);
  };
  const persist = (): void => save(code, { name, total, done: [...done].sort((a, b) => a - b), at: Date.now() });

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
