// Module filter and order for the ranked list. The controls are hidden without JavaScript,
// and the list then stays in rank order. Native <details> inside rows are untouched.
const root = document.querySelector<HTMLElement>('#topics');
const bar = root?.querySelector<HTMLElement>('[data-tools]');
if (root && bar) {
  const list = root.querySelector<HTMLElement>('ol.board')!;
  const rows = [...root.querySelectorAll<HTMLElement>('li.topic')];
  const byRank = [...rows];
  const byMarks = [...rows].sort((a, b) => Number(b.dataset.marks ?? 0) - Number(a.dataset.marks ?? 0) || Number(a.dataset.rank) - Number(b.dataset.rank));
  const cutLine = root.querySelector<HTMLElement>('[data-cut-line]');
  const status = bar.querySelector<HTMLElement>('[data-status]');
  let mod = 'all';
  let sort = 'rank';
  const apply = () => {
    for (const row of rows) row.hidden = mod !== 'all' && row.dataset.module !== mod;
    if (cutLine) cutLine.hidden = mod !== 'all' || sort !== 'rank';
    root.dataset.sort = sort;
  };
  const press = (group: Element, btn: Element) => {
    for (const b of group.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b === btn));
  };
  const say = () => {
    const n = rows.filter((r) => !r.hidden).length;
    if (status) status.textContent = `Showing ${n} topic${n === 1 ? '' : 's'}, ${mod === 'all' ? 'all modules' : `module ${mod}`}, ordered by ${sort}.`;
  };
  for (const btn of bar.querySelectorAll<HTMLButtonElement>('[data-filters] button')) {
    btn.addEventListener('click', () => {
      mod = btn.dataset.filter ?? 'all';
      press(btn.parentElement!, btn);
      apply();
      say();
    });
  }
  for (const btn of bar.querySelectorAll<HTMLButtonElement>('[data-sorts] button')) {
    btn.addEventListener('click', () => {
      sort = btn.dataset.sort === 'marks' ? 'marks' : 'rank';
      press(btn.parentElement!, btn);
      // keep the cut line first in rank order; moving the rows never touches their open/closed state
      for (const row of sort === 'marks' ? byMarks : byRank) list.append(row);
      if (cutLine && sort === 'rank') list.insertBefore(cutLine, rows.find((r) => r.classList.contains('after')) ?? null);
      apply();
      say();
    });
  }
  bar.setAttribute('data-ready', '');
}
