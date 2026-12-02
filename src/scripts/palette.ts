import { groupHits, type IndexEntry } from './search.ts';
import { formatExamCountdown } from '../lib/countdown.ts';

const dlg = document.querySelector<HTMLDialogElement>('#palette');
const input = document.querySelector<HTMLInputElement>('#palette-input');
const list = document.querySelector<HTMLElement>('#palette-list');
const triggers = [...document.querySelectorAll<HTMLElement>('[data-search-open]')];

let index: IndexEntry[] | null = null;
let loading: Promise<void> | null = null;
const load = (): Promise<void> => {
  loading ??= fetch('/search-index.json')
    .then((r) => r.json() as Promise<IndexEntry[]>)
    .then((j) => { index = j; })
    .catch(() => { loading = null; });
  return loading;
};

if (dlg && input && list && typeof dlg.showModal === 'function') {
  let active = -1;
  let searchTimer: number | undefined;
  const emitSearch = (query: string, hitsCount: number): void => {
    window.clearTimeout(searchTimer);
    const trimmed = query.trim();
    if (trimmed.length < 2) return;
    searchTimer = window.setTimeout(() => {
      window.dispatchEvent(new CustomEvent('ktu:search', { detail: { query: trimmed, hits: hitsCount } }));
    }, 700);
  };
  const rows = (): HTMLAnchorElement[] => [...list.querySelectorAll<HTMLAnchorElement>('a.p-row')];

  const setActive = (i: number): void => {
    const r = rows();
    if (r.length === 0) { active = -1; input.removeAttribute('aria-activedescendant'); return; }
    active = (i + r.length) % r.length;
    r.forEach((el, k) => { el.classList.toggle('active', k === active); el.setAttribute('aria-selected', String(k === active)); });
    input.setAttribute('aria-activedescendant', r[active].id);
    r[active].scrollIntoView({ block: 'nearest' });
  };

  const row = (e: IndexEntry, n: number): HTMLAnchorElement => {
    const a = document.createElement('a');
    a.className = 'p-row';
    a.id = `pal-${n}`;
    a.setAttribute('role', 'option');
    a.href = `/${encodeURIComponent(e.code)}/`;
    const c = document.createElement('span'); c.className = 'c'; c.textContent = e.code;
    const nm = document.createElement('span'); nm.textContent = e.name;
    const st = document.createElement('span'); st.className = 'st';
    const status = e.live ? 'Forecast' : e.archive ? 'Exam over' : '';
    const examCd = e.exam_date && !e.archive ? formatExamCountdown(e.exam_date, 'short') : '';
    st.textContent = [examCd, status].filter(Boolean).join(' · ');
    a.append(c, nm, st);
    return a;
  };

  const render = (): void => {
    const q = input.value;
    list.replaceChildren();
    if (!index) {
      const p = document.createElement('p');
      p.className = 'p-empty';
      p.textContent = 'Could not load the course list. Check your connection and try again, or use the search on the home page.';
      list.append(p);
      return;
    }
    const { ready, rest } = groupHits(index, q);
    emitSearch(q, ready.length + rest.length);
    if (ready.length + rest.length === 0) {
      const p = document.createElement('p');
      p.className = 'p-empty';
      p.textContent = `No course matches '${q.trim()}'. Try the course code, like PCCST503.`;
      list.append(p);
      setActive(-1);
      return;
    }
    let n = 0;
    for (const [label, items] of [['Ready now', ready], ['All courses', rest]] as const) {
      if (items.length === 0) continue;
      const g = document.createElement('div');
      g.setAttribute('role', 'group');
      g.setAttribute('aria-label', label);
      const h = document.createElement('p'); h.className = 'p-grp'; h.setAttribute('aria-hidden', 'true'); h.textContent = label;
      g.append(h, ...items.map((e) => row(e, n++)));
      list.append(g);
    }
    setActive(0);
  };

  let opener: HTMLElement | null = null;
  const setExpanded = (on: boolean): void => { for (const t of triggers) t.setAttribute('aria-expanded', String(on)); };
  setExpanded(false);

  const open = (): void => {
    if (dlg.open) return;
    opener = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
    dlg.showModal();
    setExpanded(true);
    input.value = '';
    void load().then(render);
    input.focus();
  };
  const close = (): void => { if (dlg.open) dlg.close(); };
  dlg.addEventListener('close', () => {
    setExpanded(false);
    const back = opener && opener.isConnected ? opener : (triggers[0] ?? document.body);
    opener = null;
    back.focus?.();
  });
  dlg.addEventListener('click', (e) => { if (e.target === dlg) close(); });
  input.addEventListener('input', () => { void load().then(render); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(active + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(active - 1); }
    else if (e.key === 'Enter') { const r = rows()[active]; if (r) { e.preventDefault(); r.click(); } }
    else if (e.key === 'Tab') { e.preventDefault(); input.focus(); } // focus trap: the input is the only stop
  });
  list.addEventListener('mousemove', (e) => {
    const a = (e.target as HTMLElement).closest('a.p-row');
    const i = a ? rows().indexOf(a as HTMLAnchorElement) : -1;
    if (i >= 0 && i !== active) setActive(i);
  });

  for (const t of triggers) {
    t.setAttribute('role', 'button');
    t.setAttribute('aria-haspopup', 'dialog');
    t.addEventListener('click', (e) => { e.preventDefault(); open(); });
  }
  document.addEventListener('keydown', (e) => {
    const t = e.target as HTMLElement | null;
    const typing = !!t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); open(); }
    else if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !typing) { e.preventDefault(); open(); }
  });
}
