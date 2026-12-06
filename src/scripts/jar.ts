import {
  formatRupees,
  jarCompactText,
  jarPreviewText,
  jarSummaryText,
  jarView,
  type JarState,
} from '../lib/jar.ts';
import { DONATION_JAR } from '../site.config.ts';

const JAR_CACHE_KEY = 'ktupredict-jar-v1';
const JAR_CACHE_TTL_MS = 2 * 60 * 1000;
const JAR_TOP_Y = 58;
const JAR_BOTTOM_Y = 191;
const JAR_CHAMBER_H = JAR_BOTTOM_Y - JAR_TOP_Y;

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

function jarCoords(pct: number) {
  const clamped = Math.min(100, Math.max(0, Number(pct) || 0));
  const fillH = Number(((clamped / 100) * JAR_CHAMBER_H).toFixed(2));
  const fillY = Number((JAR_BOTTOM_Y - fillH).toFixed(2));
  const waveOffset = Number((fillY - JAR_TOP_Y).toFixed(2));
  return { clamped, fillH, fillY, waveOffset };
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

  const { clamped, fillH, fillY, waveOffset } = jarCoords(view.pct);
  const visibleCoins = Math.min(10, Math.max(view.supporters, view.chayas));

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
    setText('[data-jar-supporters]', `${view.supporters} ${view.supporters === 1 ? 'supporter' : 'supporters'}`);
    setText('[data-jar-summary]', jarSummaryText(view));
    setText('[data-jar-compact]', jarCompactText(view));

    const bar = w.querySelector<HTMLElement>('[data-jar-bar]');
    if (bar) {
      bar.setAttribute('aria-label', view.label);
      bar.setAttribute('aria-valuemax', String(view.goal));
      bar.setAttribute('aria-valuenow', String(view.raised));
    }

    const liquidRect = w.querySelector<SVGRectElement>('[data-jar-liquid-rect]');
    if (liquidRect) {
      liquidRect.setAttribute('y', String(fillY));
      liquidRect.setAttribute('height', String(fillH + 16));
    }
    const liquidWave = w.querySelector<SVGPathElement>('[data-jar-liquid-wave]');
    if (liquidWave) {
      liquidWave.setAttribute('transform', `translate(0, ${waveOffset})`);
      liquidWave.setAttribute('opacity', clamped > 0 ? '0.65' : '0');
    }

    const coins = w.querySelectorAll<SVGGElement>('[data-jar-coin-slot]');
    for (const coin of coins) {
      const idx = Number(coin.dataset.jarCoinSlot ?? -1);
      coin.setAttribute('opacity', idx >= 0 && idx < visibleCoins ? '1' : '0');
    }
  }
}

export function applyJarPreviewToDom(root: ParentNode, tipAmount: number | null, animateDrop = false): void {
  const state = currentState;
  const view = jarView(state);
  const widgets = root.querySelectorAll<HTMLElement>('[data-jar-widget="full"]');
  for (const w of widgets) {
    const previewNote = w.querySelector<HTMLElement>('[data-jar-preview-note]');
    if (previewNote) previewNote.textContent = jarPreviewText(state, tipAmount);

    const previewGroup = w.querySelector<SVGGElement>('[data-jar-preview-group]');
    const previewRect = w.querySelector<SVGRectElement>('[data-jar-preview-rect]');
    const previewWave = w.querySelector<SVGPathElement>('[data-jar-preview-wave]');
    if (previewGroup && previewRect && previewWave) {
      if (tipAmount && Number.isFinite(tipAmount) && tipAmount > 0) {
        const nextPct = Math.min(100, Math.round(((view.raised + tipAmount) / Math.max(1, view.goal)) * 100));
        if (nextPct > view.pct) {
          const { fillH, fillY, waveOffset } = jarCoords(nextPct);
          previewRect.setAttribute('y', String(fillY));
          previewRect.setAttribute('height', String(fillH + 16));
          previewWave.setAttribute('transform', `translate(0, ${waveOffset})`);
          previewGroup.removeAttribute('hidden');
        } else {
          previewGroup.setAttribute('hidden', '');
        }
      } else {
        previewGroup.setAttribute('hidden', '');
      }
    }

    if (animateDrop) {
      const fig = w.querySelector<HTMLElement>('[data-jar-figure]');
      if (fig) {
        fig.classList.remove('is-dropping');
        void fig.offsetWidth;
        fig.classList.add('is-dropping');
      }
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
