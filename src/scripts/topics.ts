// Module filter for the ranked list. The controls are hidden without JavaScript,
// and the list then shows every topic in rank order. Native <details> inside rows are untouched.
const root = document.querySelector<HTMLElement>('#topics');
const bar = root?.querySelector<HTMLElement>('[data-tools]');
if (root && bar) {
  const rows = [...root.querySelectorAll<HTMLElement>('li.topic')];
  const cutLine = root.querySelector<HTMLElement>('[data-cut-line]');
  const status = bar.querySelector<HTMLElement>('[data-status]');
  let mod = 'all';
  const apply = () => {
    for (const row of rows) row.hidden = mod !== 'all' && row.dataset.module !== mod;
    if (cutLine) cutLine.hidden = mod !== 'all';
  };
  const press = (group: Element, btn: Element) => {
    for (const b of group.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b === btn));
  };
  const say = () => {
    const n = rows.filter((r) => !r.hidden).length;
    if (status) status.textContent = `Showing ${n} topic${n === 1 ? '' : 's'}, ${mod === 'all' ? 'all modules' : `module ${mod}`}.`;
  };
  for (const btn of bar.querySelectorAll<HTMLButtonElement>('[data-filters] button')) {
    btn.addEventListener('click', () => {
      mod = btn.dataset.filter ?? 'all';
      press(btn.parentElement!, btn);
      apply();
      say();
    });
  }
  bar.setAttribute('data-ready', '');
}
