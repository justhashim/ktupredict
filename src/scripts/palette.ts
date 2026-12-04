import { getSearchIndex, groupHits, isReady, loadSearchIndex, type IndexEntry } from './search.ts';
import { examStatusKind, formatExamCountdown, isExamFinished } from '../lib/countdown.ts';
import { BRANCHES } from '../lib/branches.ts';
import { recent } from './progress.ts';

const shortBranch = new Map(BRANCHES.map((b) => [b.name, b.short]));

const el = (tag: string, cls: string, ...kids: readonly (string | Node)[]): HTMLElement => {
  const node = document.createElement(tag);
  node.className = cls;
  node.append(...kids);
  return node;
};

/** The text with each query word marked where it starts a word (names) or appears anywhere (codes). */
const marked = (text: string, words: readonly string[], anywhere: boolean): readonly (string | Node)[] => {
  const lower = text.toLowerCase();
  // A letter (it has case) or a digit; undefined (before the start) is not.
  const isWordChar = (ch: string | undefined): boolean =>
    ch !== undefined && (ch.toLowerCase() !== ch.toUpperCase() || (ch >= '0' && ch <= '9'));
  const wordStart = (w: string): number =>
    [...lower].findIndex((_, i) => lower.startsWith(w, i) && !isWordChar(lower[i - 1]));
  const spans = words
    .flatMap((w) => {
      const start = anywhere ? lower.indexOf(w) : wordStart(w);
      return start < 0 ? [] : [[start, start + w.length] as const];
    })
    .sort((a, b) => a[0] - b[0])
    .filter((span, i, all) => i === 0 || span[0] >= all[i - 1][1]);
  const out = spans.reduce<{ readonly nodes: readonly (string | Node)[]; readonly from: number }>(
    (acc, [a, b]) => ({ nodes: [...acc.nodes, text.slice(acc.from, a), el('mark', '', text.slice(a, b))], from: b }),
    { nodes: [], from: 0 },
  );
  return [...out.nodes, text.slice(out.from)].filter((n) => n !== '');
};

const dlg = document.querySelector<HTMLDialogElement>('#palette');
const input = document.querySelector<HTMLInputElement>('#palette-input');
const list = document.querySelector<HTMLElement>('#palette-list');
const triggers = [...document.querySelectorAll<HTMLElement>('[data-search-open]')];

/** Queries shorter than this are not reported to analytics. */
const MIN_REPORTED_QUERY = 2;
/** Wait this long after the last keystroke before reporting a query. */
const REPORT_DELAY_MS = 700;
/** How many in-progress courses lead the empty-query list. */
const RECENT_SHOWN = 3;

type Kind = 'past' | 'first' | 'ok' | 'none';
const STATUS: Readonly<Record<Kind, string>> = { past: 'Exam over', first: 'First exam', ok: 'Forecast ready', none: 'Not ready yet' };
const kindOf = (e: IndexEntry): Kind =>
  (([['past', e.archive === true], ['first', e.first_exam === true], ['ok', e.live]] as const).find(([, on]) => on)?.[0]) ?? 'none';

let index: IndexEntry[] | null = getSearchIndex();

if (dlg && input && list && typeof dlg.showModal === 'function') {
  let active = -1;
  let searchTimer: number | undefined;
  const emitSearch = (query: string, hitsCount: number): void => {
    window.clearTimeout(searchTimer);
    const trimmed = query.trim();
    if (trimmed.length < MIN_REPORTED_QUERY) return;
    searchTimer = window.setTimeout(() => {
      window.dispatchEvent(new CustomEvent('ktu:search', { detail: { query: trimmed, hits: hitsCount } }));
    }, REPORT_DELAY_MS);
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

  const row = (e: IndexEntry, n: number, words: readonly string[], done?: { readonly n: number; readonly of: number }): HTMLAnchorElement => {
    const a = document.createElement('a');
    a.className = 'p-row';
    a.id = `pal-${n}`;
    a.setAttribute('role', 'option');
    a.href = `/${encodeURIComponent(e.code)}/`;
    const kind = kindOf(e);
    const branch = e.branches.map((b) => shortBranch.get(b) ?? b)[0];
    const meta = el('span', 'meta', el('span', 'c', ...marked(e.code, words, true)));
    if (e.semester) meta.append(el('span', '', [e.semester, branch].filter(Boolean).join(' · ')));
    meta.append(done ? el('span', 'prog', `${done.n} of ${done.of} revised`) : el('span', `chip-s ${kind}`, STATUS[kind]));
    if (done) meta.lastElementChild?.setAttribute('style', `--p:${done.of > 0 ? done.n / done.of : 0}`);
    const end = el('span', 'end');
    if (e.exam_date && !e.archive && !isExamFinished(e.exam_date)) end.append(el('span', `cd ${examStatusKind(e.exam_date)}`, formatExamCountdown(e.exam_date, 'short')));
    end.append(el('span', 'go', '↵'));
    end.lastElementChild?.setAttribute('aria-hidden', 'true');
    a.append(el('span', 'nm', ...marked(e.name, words, false)), meta, end);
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
    // Split on runs of whitespace: "data  mining" gives ["data", "mining"]; "data" gives ["data"].
    // https://regex101.com/?regex=%5Cs%2B&testString=data%20%20mining
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    // With no query, start where the student left off: courses with saved revision progress.
    const byCode = new Map(index.map((e) => [e.code, e]));
    const mine = q.trim() ? [] : recent(RECENT_SHOWN).flatMap((p) => {
      const e = byCode.get(p.code);
      return e && isReady(e) ? [{ e, done: { n: Math.min(p.done.length, p.total), of: p.total } }] : [];
    });
    const mineCodes = new Set(mine.map((m) => m.e.code));
    const groups = [
      ['Continue revising', mine],
      ['Ready now', ready.filter((e) => !mineCodes.has(e.code)).map((e) => ({ e, done: undefined }))],
      ['All courses', rest.map((e) => ({ e, done: undefined }))],
    ] as const;
    groups
      .filter(([, items]) => items.length > 0)
      .reduce((n, [label, items]) => {
        const g = document.createElement('div');
        g.setAttribute('role', 'group');
        g.setAttribute('aria-label', label);
        const h = el('p', 'p-grp', label);
        h.setAttribute('aria-hidden', 'true');
        g.append(h, ...items.map((item, i) => row(item.e, n + i, words, item.done)));
        list.append(g);
        return n + items.length;
      }, 0);
    setActive(0);
  };

  let opener: HTMLElement | null = null;
  const setExpanded = (on: boolean): void => { triggers.forEach((t) => t.setAttribute('aria-expanded', String(on))); };
  setExpanded(false);

  const showSkeleton = (): void => {
    list.setAttribute('aria-busy', 'true');
    const frag = document.createDocumentFragment();
    for (let i = 0; i < 4; i++) {
      const sk = el('div', 'p-skel', el('span', 'sk-line sk-title'), el('span', 'sk-line sk-sub'));
      sk.setAttribute('aria-hidden', 'true');
      frag.append(sk);
    }
    list.replaceChildren(frag);
  };

  const refresh = async (): Promise<void> => {
    index = getSearchIndex();
    if (index) {
      list.removeAttribute('aria-busy');
      render();
      return;
    }
    if (!list.querySelector('.p-skel')) showSkeleton();
    index = await loadSearchIndex();
    list.removeAttribute('aria-busy');
    if (dlg.open) render();
  };
  // The on-screen keyboard shrinks the visual viewport, not the layout one: size the list to what is
  // actually visible so the last results can scroll above the keyboard instead of hiding under it.
  const vv = window.visualViewport;
  const fit = (): void => { dlg.style.setProperty('--palette-vh', `${Math.round(vv?.height ?? window.innerHeight)}px`); };
  const open = (): void => {
    if (dlg.open) return;
    fit();
    vv?.addEventListener('resize', fit);
    opener = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
    dlg.showModal();
    setExpanded(true);
    input.value = '';
    void refresh();
    input.focus();
  };
  const close = (): void => { if (dlg.open) dlg.close(); };
  dlg.addEventListener('close', () => {
    vv?.removeEventListener('resize', fit);
    setExpanded(false);
    const back = opener && opener.isConnected ? opener : (triggers[0] ?? document.body);
    opener = null;
    back.focus?.();
  });
  dlg.addEventListener('click', (e) => { if (e.target === dlg) close(); });
  dlg.querySelector('[data-palette-close]')?.addEventListener('click', close);
  input.addEventListener('input', () => { void refresh(); });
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

  triggers.forEach((t) => {
    t.setAttribute('role', 'button');
    t.setAttribute('aria-haspopup', 'dialog');
    const warm = (): void => { void loadSearchIndex(); };
    t.addEventListener('pointerenter', warm, { passive: true, once: true });
    t.addEventListener('focusin', warm, { passive: true, once: true });
    t.addEventListener('click', (e) => { e.preventDefault(); open(); });
  });
  document.addEventListener('keydown', (e) => {
    const t = e.target as HTMLElement | null;
    // A form field tag name: matches "INPUT" or "SELECT", rejects "BUTTON" or "INPUTS".
    // https://regex101.com/?regex=%5E%28INPUT%7CTEXTAREA%7CSELECT%29%24&testString=INPUT%0ABUTTON%0AINPUTS
    const typing = !!t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); open(); }
    else if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !typing) { e.preventDefault(); open(); }
  });
}
