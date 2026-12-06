import { DONATION_JAR } from '../site.config.ts';

export interface JarState {
  label: string;
  period: string;
  raised: number;
  goal: number;
  supporters: number;
  updatedAt: string;
}

export interface JarView extends JarState {
  chayas: number;
  goalChayas: number;
  pct: number;
  rawPct: number;
  reached: boolean;
  remaining: number;
  visibleOnCards: boolean;
}

export const CHAYA_PRICE_INR = 20;

const cleanText = (value: unknown, fallback: string, maxLen: number): string => {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim().slice(0, maxLen);
  return trimmed || fallback;
};

const nonNegInt = (value: unknown, fallback: number): number => {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : fallback;
};

/** Normalize arbitrary jar input against the configured baseline. */
export function normalizeJar(input: unknown, fallback: JarState = DONATION_JAR): JarState {
  const obj = input && typeof input === 'object' ? (input as Record<string, unknown>) : {};
  const goal = Math.max(1, nonNegInt(obj.goal, fallback.goal));
  const raised = nonNegInt(obj.raised, fallback.raised);
  const supporters = nonNegInt(obj.supporters, fallback.supporters);
  return {
    label: cleanText(obj.label, fallback.label, 60),
    period: cleanText(obj.period, fallback.period, 40),
    raised,
    goal,
    supporters,
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt.trim().slice(0, 40) : fallback.updatedAt,
  };
}

/** Format an integer INR amount with Indian grouping (e.g. ₹1,500). */
export function formatRupees(amount: number): string {
  const n = Math.max(0, Math.round(Number(amount) || 0));
  return `₹${new Intl.NumberFormat('en-IN').format(n)}`;
}

/** Compute progress metrics for rendering the Chaya Jar UI. */
export function jarView(input: unknown = DONATION_JAR): JarView {
  const state = normalizeJar(input, DONATION_JAR);
  const rawPct = Math.round((state.raised / state.goal) * 100);
  const pct = Math.min(100, Math.max(0, rawPct));
  return {
    ...state,
    chayas: Math.floor(state.raised / CHAYA_PRICE_INR),
    goalChayas: Math.max(1, Math.round(state.goal / CHAYA_PRICE_INR)),
    pct,
    rawPct,
    reached: state.raised >= state.goal,
    remaining: Math.max(0, state.goal - state.raised),
    visibleOnCards: state.raised > 0,
  };
}

/** Short status summary line for the /support/ jar card. */
export function jarSummaryText(view: JarView): string {
  if (view.reached) {
    return `${view.chayas} of ${view.goalChayas} chayas (${formatRupees(view.raised)}) — goal covered for ${view.period}; extras fund next semester’s forecasts.`;
  }
  if (view.raised === 0) {
    return `0 of ${view.goalChayas} chayas so far — be the first to chip in ₹20 to keep forecasts & practice papers free.`;
  }
  const remainingChayas = Math.max(1, Math.ceil(view.remaining / CHAYA_PRICE_INR));
  const chayaWord = remainingChayas === 1 ? 'chaya' : 'chayas';
  const byLine = view.supporters > 0
    ? `${view.supporters} ${view.supporters === 1 ? 'supporter' : 'supporters'}, `
    : '';
  return `${view.chayas} of ${view.goalChayas} chayas in the jar (${byLine}${remainingChayas} ${chayaWord} left for ${view.period}).`;
}

/** Compact one-line summary for SupportCard across course and guide pages. */
export function jarCompactText(view: JarView): string {
  if (view.reached) {
    return `${view.label}: ${view.chayas} / ${view.goalChayas} chayas (${formatRupees(view.raised)}) · Goal covered`;
  }
  return `${view.label}: ${view.chayas} / ${view.goalChayas} chayas (${formatRupees(view.raised)} of ${formatRupees(view.goal)})`;
}

/** Preview line showing what the currently selected UPI tip adds to the jar. */
export function jarPreviewText(input: unknown, tipAmount: number | null): string {
  const view = jarView(input);
  if (tipAmount == null || !Number.isFinite(tipAmount) || tipAmount <= 0) {
    return `Any amount nudges the jar closer to ${view.goalChayas} chayas.`;
  }
  const add = Math.round(tipAmount);
  const addChayas = Math.max(1, Math.round(add / CHAYA_PRICE_INR));
  const nextRaised = view.raised + add;
  const nextChayas = Math.floor(nextRaised / CHAYA_PRICE_INR);
  const nextPct = Math.min(100, Math.round((nextRaised / view.goal) * 100));
  const unit = addChayas === 1 ? 'chaya' : 'chayas';
  return `Your ${formatRupees(add)} adds +${addChayas} ${unit} → ${nextChayas}/${view.goalChayas} chayas (${nextPct}%)`;
}
