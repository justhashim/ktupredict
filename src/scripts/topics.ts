// Module filter for the ranked list (the filter is hidden without JavaScript).
const root = document.querySelector<HTMLElement>('#topics');
const bar = document.querySelector<HTMLElement>('[data-filters]');
if (root && bar) {
  const rows = [...root.querySelectorAll<HTMLElement>('li.topic')];
  const cutLine = root.querySelector<HTMLElement>('[data-cut-line]');
  for (const btn of bar.querySelectorAll<HTMLButtonElement>('button[data-filter]')) {
    btn.addEventListener('click', () => {
      const f = btn.dataset.filter ?? 'all';
      for (const b of bar.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b === btn));
      for (const row of rows) row.hidden = f !== 'all' && row.dataset.module !== f;
      if (cutLine) cutLine.hidden = f !== 'all';
    });
  }
  bar.setAttribute('data-ready', '');
}
