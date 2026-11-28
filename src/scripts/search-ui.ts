import { filterIndex, type IndexEntry } from './search.ts';

let index: IndexEntry[] | null = null;
let loading: Promise<void> | null = null;

function load(): Promise<void> {
  loading ??= fetch('/search-index.json')
    .then((r) => r.json() as Promise<IndexEntry[]>)
    .then((j) => { index = j; })
    .catch(() => { loading = null; });
  return loading;
}

function render(list: HTMLElement, hits: IndexEntry[]): void {
  list.replaceChildren(
    ...hits.map((e) => {
      const li = document.createElement('li');
      const a = document.createElement('a');
      a.href = `/${encodeURIComponent(e.code)}/`;
      a.textContent = `${e.code} ${e.name}`;
      li.append(a);
      if (e.live) {
        const s = document.createElement('span');
        s.className = 'pill ready';
        s.textContent = 'ready';
        li.append(' ', s);
      }
      return li;
    }),
  );
}

for (const box of document.querySelectorAll<HTMLElement>('[data-search]')) {
  const input = box.querySelector<HTMLInputElement>('input');
  const list = box.querySelector<HTMLElement>('ul');
  if (!input || !list) continue;
  const run = () => { if (index) render(list, filterIndex(index, input.value)); };
  input.addEventListener('focus', () => { void load().then(run); });
  input.addEventListener('input', () => { void load().then(run); });
}
