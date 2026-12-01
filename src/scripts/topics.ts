// Module filter for the ranked list. The controls are hidden without JavaScript,
// and the list then shows every topic in rank order. Native <details> inside rows are untouched.
const root = document.querySelector<HTMLElement>('#topics');
const bar = root?.querySelector<HTMLElement>('[data-tools]');
const filters = bar?.querySelector<HTMLElement>('[data-filters]');
if (root && bar && filters) {
  const buttons = [...filters.querySelectorAll<HTMLButtonElement>('button')];
  const rows = [...root.querySelectorAll<HTMLElement>('li.topic')];
  const cutLine = root.querySelector<HTMLElement>('[data-cut-line]');
  const status = bar.querySelector<HTMLElement>('[data-status]');
  let mod = 'all';
  const apply = () => {
    for (const row of rows) row.hidden = mod !== 'all' && row.dataset.module !== mod;
    if (cutLine) cutLine.hidden = mod !== 'all';
  };
  const say = () => {
    const n = rows.filter((r) => !r.hidden).length;
    if (status) status.textContent = `Showing ${n} topic${n === 1 ? '' : 's'}, ${mod === 'all' ? 'all modules' : `module ${mod}`}.`;
  };
  buttons.forEach((btn, index) => {
    btn.addEventListener('click', () => {
      mod = btn.dataset.filter ?? 'all';
      for (const button of buttons) button.setAttribute('aria-pressed', String(button === btn));
      filters.style.setProperty('--filter-index', String(index));
      apply();
      say();
      window.dispatchEvent(new CustomEvent('ktu:topic-filter', { detail: { module: mod } }));
    });
  });
  bar.setAttribute('data-ready', '');
}
