// The hero search: an ARIA combobox with a dropdown of course options.
// Arrow keys move, Enter opens, Escape closes. "/" focuses it from anywhere on the page.
// Results come from /search-index.json and are rendered with textContent only (course text is untrusted).
import { filterIndex, getSearchIndex, groupHits, isReady, loadSearchIndex, type IndexEntry } from './search.ts';
import { formatExamCountdown } from '../lib/countdown.ts';
import { requestUrl } from '../lib/form.ts';
import { loadTrending, trendingEntries } from './trending.ts';

let index: IndexEntry[] | null = getSearchIndex();
let trending: string[] = [];

const MAX_BRANCHES_SHOWN = 3;
const MAX_OLD_CODES_SHOWN = 2;
const ALL_RESULTS = 99;
const MAX_TYPED = 100;
const MAX_TREND_CHIPS = 4;

const BRANCH_SHORT: Readonly<Record<string, string>> = {
  'Computer Science and Engineering': 'CSE',
  'Electronics and Communication Engineering': 'ECE',
  'Electrical and Electronics Engineering': 'EEE',
  'Mechanical Engineering': 'ME',
  'Civil Engineering': 'CE',
  'Electrical and Computer Engineering': 'EL',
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

/** A link to the prefilled request form. It opens in a new tab, so the student keeps their place here. */
const requestLink = (id: string, label: string, target: { code: string; name: string; branches: string[] }): HTMLAnchorElement => {
  const a = document.createElement('a');
  a.id = id;
  a.href = requestUrl(target);
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.setAttribute('role', 'option');
  a.setAttribute('aria-selected', 'false');
  a.tabIndex = -1;
  a.textContent = label;
  return a;
};

type Mode = 'course' | 'request';

const option = (e: IndexEntry, id: string, words: readonly string[], mode: Mode): HTMLLIElement => {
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
  const examCd = e.exam_date && !e.archive ? formatExamCountdown(e.exam_date, 'short') : '';
  m.textContent = [e.semester ? `Semester ${e.semester.replace('S', '')}` : '', examCd, branches, old].filter(Boolean).join('  ·  ');
  const st = statusOf(e);
  const s = document.createElement('span');
  s.className = `s chip-s ${st.kind}`;
  s.textContent = st.label;
  if (isReady(e)) {
    a.append(t, m, s);
    li.append(a);
    return li;
  }
  // Not ready: in the picker the row itself requests it. In the hero search it stays a link to the course page, which has its own request button.
  if (mode === 'request') {
    const r = requestLink(id, '', e);
    r.className = 'opt';
    s.textContent = 'Request';
    s.className = 's chip-s req-chip';
    const sr = document.createElement('span');
    sr.className = 'sr-only';
    sr.textContent = ' (opens the request form in a new tab)';
    r.append(t, m, s, sr);
    li.append(r);
    return li;
  }
  a.append(t, m, s);
  li.append(a);
  return li;
};

const group = (label: string, kind = ''): HTMLLIElement => {
  const li = document.createElement('li');
  li.className = kind ? `grp ${kind}` : 'grp';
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
  const mode: Mode = box.dataset.mode === 'request' ? 'request' : 'course';

  let active = -1;
  // true while the list holds only the "request what you typed" row: Enter must not open the form from there
  let noMatch = false;
  let searchTimer: number | undefined;
  const emitSearch = (query: string, hitsCount: number): void => {
    window.clearTimeout(searchTimer);
    if (query.length < 2) return;
    searchTimer = window.setTimeout(() => {
      window.dispatchEvent(new CustomEvent('ktu:search', { detail: { query, hits: hitsCount } }));
    }, 700);
  };
  const oid = (k: number | string): string => `${input.id}-opt-${k}`;
  const options = (): HTMLAnchorElement[] => Array.from(list.querySelectorAll<HTMLAnchorElement>('.opt, .req'));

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
    if (!on) { active = -1; noMatch = false; input.removeAttribute('aria-activedescendant'); list.replaceChildren(); }
  };

  const render = (): void => {
    if (!index) return;
    const q = input.value.trim();
    clear.hidden = q.length === 0;
    // split the query on runs of whitespace: "machine  learning" -> ["machine", "learning"]; "cst306" stays one word
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!q && mode === 'request') { list.replaceChildren(); status.textContent = ''; open(false); return; }
    if (!q) {
      // Nothing typed yet: what other students are opening first (recognition beats recall), then every ready course.
      const top = mode === 'course' ? trendingEntries(index, trending) : [];
      const topCodes = new Set(top.map((e) => e.code));
      const ready = index.filter((e) => isReady(e) && !topCodes.has(e.code));
      let k = 0;
      const rows = [
        ...(top.length > 0 ? [group('Trending now', 'trend-grp'), ...top.map((e) => option(e, oid(k++), [], mode))] : []),
        ...(ready.length > 0 ? [group('Ready now'), ...ready.map((e) => option(e, oid(k++), [], mode))] : []),
      ];
      list.replaceChildren(...rows);
      status.textContent = '';
      open(rows.length > 0);
      return;
    }
    const hits = filterIndex(index, q);
    emitSearch(q, hits.length);
    if (hits.length === 0) {
      const li = document.createElement('li');
      li.className = 'empty';
      li.setAttribute('role', 'presentation');
      const msg = document.createElement('p');
      msg.textContent = 'No match. Try the course code, like PCCST503.';
      // A code is letters and digits with at least one digit; anything else is taken as the course name. Typed text is capped.
      const typed = q.slice(0, MAX_TYPED);
      const isCode = /^[A-Za-z0-9]*\d[A-Za-z0-9]*$/.test(typed);
      const r = requestLink(oid('request'), `Request “${typed}”`, { code: isCode ? typed.toUpperCase() : '', name: isCode ? '' : typed, branches: [] });
      r.className = 'req';
      li.append(msg, r);
      list.replaceChildren(li);
      status.textContent = 'No matching courses. A request option is available.';
      open(true);
      noMatch = true;
      return;
    }
    noMatch = false;
    const { ready, rest } = groupHits(hits, '', ALL_RESULTS);
    const sections = [['Ready now', ready], [mode === 'request' ? 'Not ready: request one' : 'All courses', rest]] as const;
    let n = 0;
    const rows = sections
      .filter(([, items]) => items.length > 0)
      .flatMap(([label, items]) => [group(label), ...items.map((e) => option(e, oid(n++), words, mode))]);
    list.replaceChildren(...rows);
    status.textContent = `${hits.length} course${hits.length === 1 ? '' : 's'} found`;
    open(true);
    setActive(0);
  };

  const showSkeleton = (): void => {
    list.setAttribute('aria-busy', 'true');
    const frag = document.createDocumentFragment();
    for (let i = 0; i < 3; i++) {
      const li = document.createElement('li');
      li.className = 'opt-skel';
      li.setAttribute('aria-hidden', 'true');
      const t = document.createElement('span');
      t.className = 'sk-line sk-title';
      const m = document.createElement('span');
      m.className = 'sk-line sk-sub';
      li.append(t, m);
      frag.append(li);
    }
    list.replaceChildren(frag);
    status.textContent = 'Loading courses…';
    open(true);
  };

  const run = async (): Promise<void> => {
    index = getSearchIndex();
    if (index) {
      list.removeAttribute('aria-busy');
      render();
      return;
    }
    if (!list.querySelector('.opt-skel')) showSkeleton();
    index = await loadSearchIndex();
    list.removeAttribute('aria-busy');
    if (!box.contains(document.activeElement)) return;
    if (index) render();
    else open(false);
  };
  // Trending never holds up the dropdown: when it lands while the box is open and still empty, redraw.
  if (mode === 'course') void loadTrending().then((codes) => {
    trending = codes;
    if (!panel.hidden && !input.value.trim()) render();
  });

  // Chips under the box (home hero): fill immediately after DOM ready without an artificial idle wait.
  const chips = box.querySelector<HTMLElement>('[data-trend]');
  if (chips) {
    const fill = async (): Promise<void> => {
      const [loadedIndex, codes] = await Promise.all([loadSearchIndex(), loadTrending()]);
      index = loadedIndex;
      const top = index ? trendingEntries(index, codes).slice(0, MAX_TREND_CHIPS) : [];
      if (top.length === 0) return;
      chips.append(...top.map((e) => {
        const a = document.createElement('a');
        a.className = 'tpick';
        a.href = `/${encodeURIComponent(e.code)}/`;
        a.title = `${e.code} · ${e.name}`;
        a.dataset.trending = e.code;
        a.textContent = e.name;
        return a;
      }));
      chips.hidden = false;
    };
    void fill();
  }
  const runNow = (): void => { void run(); };
  const warm = (): void => { void loadSearchIndex(); };
  input.addEventListener('pointerenter', warm, { passive: true, once: true });
  input.addEventListener('touchstart', warm, { passive: true, once: true });
  input.addEventListener('focus', runNow);
  input.addEventListener('input', runNow);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); if (panel.hidden) runNow(); else setActive(active + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(active - 1); }
    else if (e.key === 'Enter') {
      const opts = options();
      const target = active >= 0 ? opts[active] : (noMatch ? undefined : opts[0]);
      if (target) { e.preventDefault(); target.click(); }
    } else if (e.key === 'Escape') {
      if (!panel.hidden) { e.preventDefault(); open(false); } else if (input.value) { input.value = ''; clear.hidden = true; }
    }
  });
  clear.addEventListener('click', () => { input.value = ''; input.focus(); runNow(); });
  list.addEventListener('mousemove', (e) => {
    const o = (e.target as HTMLElement).closest<HTMLAnchorElement>('.opt, .req');
    if (o) setActive(options().indexOf(o));
  });
  document.addEventListener('pointerdown', (e) => { if (!box.contains(e.target as Node)) open(false); });
  box.addEventListener('focusout', (e) => { if (!box.contains(e.relatedTarget as Node | null)) open(false); });

  // "/" focuses this box instead of opening the header palette, unless the student is already typing somewhere.
  if (mode === 'course') window.addEventListener('keydown', (e) => {
    const t = e.target as HTMLElement;
    const typing = t.closest('input, textarea, [contenteditable="true"]') !== null;
    if (e.key === '/' && !typing && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      e.stopImmediatePropagation();
      input.focus();
    }
  }, { capture: true });
});
