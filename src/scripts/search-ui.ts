// The hero search: an ARIA combobox with a dropdown of course options.
// Arrow keys move, Enter opens, Escape closes. "/" focuses it from anywhere on the page.
// Results come from /search-index.json and are rendered with textContent only (course text is untrusted).
import { filterIndex, groupHits, isReady, type IndexEntry } from './search.ts';

let index: IndexEntry[] | null = null;
let loading: Promise<void> | null = null;

const MAX_BRANCHES_SHOWN = 3;
const MAX_OLD_CODES_SHOWN = 2;
const ALL_RESULTS = 99;

const fetchIndex = async (): Promise<void> => {
  try {
    const r = await fetch('/search-index.json');
    index = (await r.json()) as IndexEntry[];
  } catch {
    loading = null;
  }
};
const load = (): Promise<void> => {
  loading ??= fetchIndex();
  return loading;
};

const BRANCH_SHORT: Readonly<Record<string, string>> = {
  'Computer Science and Engineering': 'CSE',
  'Electronics and Communication Engineering': 'ECE',
  'Electrical and Electronics Engineering': 'EEE',
  'Mechanical Engineering': 'ME',
  'Civil Engineering': 'CE',
};

/** Append text to el, underlining the parts that match any query word. */
const highlight = (el: HTMLElement, text: string, words: readonly string[]): void => {
  const lower = text.toLowerCase();
  const marks = words
    .map((w) => ({ at: lower.indexOf(w), len: w.length }))
    .filter((m) => m.at >= 0)
    .sort((a, b) => a.at - b.at);
  const end = marks.reduce((pos, m) => {
    if (m.at < pos) return pos;
    el.append(text.slice(pos, m.at));
    const mk = document.createElement('mark');
    mk.textContent = text.slice(m.at, m.at + m.len);
    el.append(mk);
    return m.at + m.len;
  }, 0);
  el.append(text.slice(end));
};

const STATUS = { past: 'Exam over', first: 'First exam', ok: 'Forecast', none: 'Not ready' } as const;
const statusOf = (e: IndexEntry): { label: string; kind: keyof typeof STATUS } => {
  const kind: keyof typeof STATUS = e.archive ? 'past' : e.first_exam && e.live ? 'first' : (e.live ? 'ok' : 'none');
  return { label: STATUS[kind], kind };
};

const option = (e: IndexEntry, id: string, words: readonly string[]): HTMLLIElement => {
  const li = document.createElement('li');
  li.setAttribute('role', 'presentation');
  const a = document.createElement('a');
  a.className = 'opt';
  a.id = id;
  a.href = `/${encodeURIComponent(e.code)}/`;
  a.setAttribute('role', 'option');
  a.setAttribute('aria-selected', 'false');
  a.tabIndex = -1;
  const t = document.createElement('span');
  t.className = 't';
  const c = document.createElement('span');
  c.className = 'c';
  highlight(c, e.code, words);
  const n = document.createElement('span');
  highlight(n, e.name, words);
  t.append(c, n);
  const m = document.createElement('span');
  m.className = 'm';
  const branches = e.branches.map((b) => BRANCH_SHORT[b] ?? b).slice(0, MAX_BRANCHES_SHOWN).join(', ');
  const old = e.old_codes.length > 0 ? `was ${e.old_codes.slice(0, MAX_OLD_CODES_SHOWN).join(', ')}` : '';
  m.textContent = [e.semester ? `Semester ${e.semester.replace('S', '')}` : '', branches, old].filter(Boolean).join('  ·  ');
  const st = statusOf(e);
  const s = document.createElement('span');
  s.className = `s chip-s ${st.kind}`;
  s.textContent = st.label;
  a.append(t, m, s);
  li.append(a);
  return li;
};

const group = (label: string): HTMLLIElement => {
  const li = document.createElement('li');
  li.className = 'grp';
  li.setAttribute('role', 'presentation');
  li.textContent = label;
  return li;
};

document.querySelectorAll<HTMLElement>('[data-search]').forEach((box) => {
  const input = box.querySelector<HTMLInputElement>('input');
  const list = box.querySelector<HTMLUListElement>('.results');
  const panel = box.querySelector<HTMLElement>('.panel');
  const clear = box.querySelector<HTMLButtonElement>('.clear');
  const status = box.querySelector<HTMLElement>('.status');
  if (!input || !list || !panel || !clear || !status) return;

  let active = -1;
  const options = (): HTMLAnchorElement[] => Array.from(list.querySelectorAll<HTMLAnchorElement>('.opt'));

  const setActive = (i: number): void => {
    const opts = options();
    if (opts.length === 0) { active = -1; input.removeAttribute('aria-activedescendant'); return; }
    active = (i + opts.length) % opts.length;
    opts.forEach((o, k) => o.setAttribute('aria-selected', String(k === active)));
    input.setAttribute('aria-activedescendant', opts[active].id);
    opts[active].scrollIntoView({ block: 'nearest' });
  };

  const open = (on: boolean): void => {
    panel.hidden = !on;
    input.setAttribute('aria-expanded', String(on));
    if (!on) { active = -1; input.removeAttribute('aria-activedescendant'); }
  };

  const render = (): void => {
    if (!index) return;
    const q = input.value.trim();
    clear.hidden = q.length === 0;
    // split the query on runs of whitespace: "machine  learning" -> ["machine", "learning"]; "cst306" stays one word
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!q) {
      const ready = index.filter(isReady);
      list.replaceChildren(group('Ready now'), ...ready.map((e, i) => option(e, `opt-${i}`, [])));
      status.textContent = '';
      open(ready.length > 0);
      return;
    }
    const hits = filterIndex(index, q);
    if (hits.length === 0) {
      const li = document.createElement('li');
      li.className = 'empty';
      li.textContent = `No course matches “${q}”. Try the course code, like PCCST503, or an older code like CST306.`;
      list.replaceChildren(li);
      status.textContent = 'No matching courses';
      open(true);
      return;
    }
    const { ready, rest } = groupHits(hits, '', ALL_RESULTS);
    const sections = [['Ready now', ready], ['All courses', rest]] as const;
    let n = 0;
    const rows = sections
      .filter(([, items]) => items.length > 0)
      .flatMap(([label, items]) => [group(label), ...items.map((e) => option(e, `opt-${n++}`, words))]);
    list.replaceChildren(...rows);
    status.textContent = `${hits.length} course${hits.length === 1 ? '' : 's'} found`;
    open(true);
    setActive(0);
  };

  const run = async (): Promise<void> => { await load(); render(); };
  const runNow = (): void => { void run(); };
  input.addEventListener('focus', runNow);
  input.addEventListener('input', runNow);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); if (panel.hidden) runNow(); else setActive(active + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(active - 1); }
    else if (e.key === 'Enter') {
      const opts = options();
      const target = opts[active] ?? opts[0];
      if (target) { e.preventDefault(); window.location.href = target.href; }
    } else if (e.key === 'Escape') {
      if (!panel.hidden) { e.preventDefault(); open(false); } else if (input.value) { input.value = ''; clear.hidden = true; }
    }
  });
  clear.addEventListener('click', () => { input.value = ''; input.focus(); runNow(); });
  list.addEventListener('mousemove', (e) => {
    const o = (e.target as HTMLElement).closest<HTMLAnchorElement>('.opt');
    if (o) setActive(options().indexOf(o));
  });
  document.addEventListener('pointerdown', (e) => { if (!box.contains(e.target as Node)) open(false); });
  box.addEventListener('focusout', (e) => { if (!box.contains(e.relatedTarget as Node | null)) open(false); });

  // "/" focuses this box instead of opening the header palette, unless the student is already typing somewhere.
  window.addEventListener('keydown', (e) => {
    const t = e.target as HTMLElement;
    const typing = t.closest('input, textarea, [contenteditable="true"]') !== null;
    if (e.key === '/' && !typing && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      e.stopImmediatePropagation();
      input.focus();
    }
  }, { capture: true });
});
