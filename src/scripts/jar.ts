import {
  formatRupees,
  jarCompactText,
  jarSummaryText,
  jarView,
  type JarState,
} from '../lib/jar.ts';
import { DONATION_JAR } from '../site.config.ts';

const JAR_CACHE_KEY = 'ktupredict-jar-v1';
const JAR_CACHE_TTL_MS = 2 * 60 * 1000;

let inflight: Promise<JarState | null> | null = null;
let currentState: JarState = { ...DONATION_JAR };

function readCachedJar(): JarState | null | undefined {
  try {
    const raw = sessionStorage.getItem(JAR_CACHE_KEY);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as { at?: unknown; state?: JarState | null };
    if (typeof parsed.at !== 'number' || Date.now() - parsed.at > JAR_CACHE_TTL_MS) return undefined;
    return parsed.state ?? null;
  } catch {
    return undefined;
  }
}

function writeCachedJar(state: JarState | null): void {
  try {
    sessionStorage.setItem(JAR_CACHE_KEY, JSON.stringify({ at: Date.now(), state }));
  } catch { /* storage blocked */ }
}

async function fetchJarState(): Promise<JarState | null> {
  try {
    const res = await fetch('/api/jar', {
      credentials: 'omit',
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { state?: unknown };
    const state = body?.state && typeof body.state === 'object' ? (body.state as JarState) : null;
    writeCachedJar(state);
    return state;
  } catch {
    return null;
  }
}

export function getCurrentJarState(): JarState {
  return currentState;
}

export function applyJarToDom(root: ParentNode, state: JarState): void {
  const view = jarView(state);
  currentState = {
    label: view.label,
    period: view.period,
    raised: view.raised,
    goal: view.goal,
    supporters: view.supporters,
    updatedAt: view.updatedAt,
  };

  const widgets = root.querySelectorAll<HTMLElement>('[data-jar-widget]');
  for (const w of widgets) {
    if (w.dataset.jarWidget === 'compact') {
      w.hidden = !view.visibleOnCards;
    }
    const setText = (sel: string, val: string) => {
      const el = w.querySelector(sel);
      if (el) el.textContent = val;
    };
    setText('[data-jar-title]', view.label);
    setText('[data-jar-period]', view.period);
    setText('[data-jar-raised]', formatRupees(view.raised));
    setText('[data-jar-goal]', formatRupees(view.goal));
    setText('[data-jar-chayas]', String(view.chayas));
    setText('[data-jar-goal-chayas]', String(view.goalChayas));
    setText('[data-jar-summary]', jarSummaryText(view));
    setText('[data-jar-compact]', jarCompactText(view));

    const bar = w.querySelector<HTMLElement>('[data-jar-bar]');
    if (bar) {
      bar.setAttribute('aria-valuemax', String(view.goal));
      bar.setAttribute('aria-valuenow', String(view.raised));
    }
    const fill = w.querySelector<HTMLElement>('[data-jar-fill]');
    if (fill) {
      fill.style.width = `${view.pct}%`;
    }
  }
}

export async function hydrateJar(root: ParentNode = document): Promise<JarState> {
  if (root.querySelectorAll('[data-jar-widget]').length === 0) return currentState;
  const cached = readCachedJar();
  const state = cached !== undefined ? cached : await (inflight ??= fetchJarState());
  if (state && typeof state.raised === 'number') {
    applyJarToDom(root, state);
  }
  return currentState;
}
