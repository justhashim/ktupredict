import { doneKey, parseDone, safeStorage, serializeDone, toggleDone } from '../lib/storage.ts';

const root = document.querySelector<HTMLElement>('#topics');
if (root) {
  const store = safeStorage(() => {
    try { return window.localStorage; } catch { return undefined; }
  });
  const key = doneKey(root.dataset.course ?? '');
  let done = new Set(parseDone(store.read(key)));
  const rows = [...root.querySelectorAll<HTMLElement>('li.topic')];
  const progress = root.querySelector<HTMLElement>('[data-progress]');
  const bar = root.querySelector<HTMLElement>('[data-filters]');

  const paint = () => {
    for (const row of rows) {
      const rank = Number(row.dataset.rank);
      const box = row.querySelector<HTMLInputElement>('input.done-box');
      if (box) box.checked = done.has(rank);
      row.classList.toggle('is-done', done.has(rank));
    }
    if (progress) {
      progress.hidden = false;
      progress.textContent = `${done.size} / ${rows.length} done`;
    }
  };

  for (const row of rows) {
    row.querySelector<HTMLInputElement>('input.done-box')?.addEventListener('change', (e) => {
      done = toggleDone(done, Number(row.dataset.rank), (e.target as HTMLInputElement).checked);
      store.write(key, serializeDone(done));
      paint();
    });
  }

  if (bar) {
    bar.hidden = false;
    for (const btn of bar.querySelectorAll<HTMLButtonElement>('button[data-filter]')) {
      btn.addEventListener('click', () => {
        const f = btn.dataset.filter;
        for (const b of bar.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b === btn));
        for (const row of rows) row.hidden = f !== 'all' && row.dataset.module !== f;
      });
    }
  }
  paint();
}
