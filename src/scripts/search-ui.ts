import { filterIndex, groupHits, type IndexEntry } from './search.ts';

let index: IndexEntry[] | null = null;
let loading: Promise<void> | null = null;

function load(): Promise<void> {
  loading ??= fetch('/search-index.json')
    .then((r) => r.json() as Promise<IndexEntry[]>)
    .then((j) => { index = j; })
    .catch(() => { loading = null; });
  return loading;
}

function item(e: IndexEntry): HTMLLIElement {
  const li = document.createElement('li');
  const a = document.createElement('a');
  a.href = `/${encodeURIComponent(e.code)}/`;
  a.textContent = `${e.code} ${e.name}`;
  li.append(a);
  if (e.live || e.archive) {
    const s = document.createElement('span');
    s.className = 'pill ready';
    s.textContent = e.live ? 'ready' : 'exam over';
    li.append(' ', s);
  }
  return li;
}

function render(list: HTMLElement, hits: IndexEntry[], query: string): void {
  if (hits.length === 0) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent = query.trim() ? `No course matches '${query.trim()}'. Try the course code, like PCCST503.` : '';
    list.replaceChildren(...(query.trim() ? [li] : []));
    return;
  }
  const { ready, rest } = groupHits(hits, '', 99);
  const out: HTMLElement[] = [];
  for (const [label, items] of [['Ready now', ready], ['All courses', rest]] as const) {
    if (items.length === 0) continue;
    const h = document.createElement('li');
    h.className = 'grp';
    h.textContent = label;
    out.push(h, ...items.map(item));
  }
  list.replaceChildren(...out);
}

for (const box of document.querySelectorAll<HTMLElement>('[data-search]')) {
  const input = box.querySelector<HTMLInputElement>('input');
  const list = box.querySelector<HTMLElement>('ul');
  if (!input || !list) continue;
  const run = () => { if (index) render(list, filterIndex(index, input.value), input.value); };
  input.addEventListener('focus', () => { void load().then(run); });
  input.addEventListener('input', () => { void load().then(run); });
}
