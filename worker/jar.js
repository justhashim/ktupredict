import { json, safeEqual } from './push.js';

export const JAR_KV_KEY = 'jar:state';
export const DEFAULT_JAR = {
  label: 'Exam-week chaya jar',
  period: 'Dec 2026 exams',
  raised: 115,
  goal: 500,
  supporters: 5,
  updatedAt: '2026-12-06',
};

const cleanText = (value, fallback, maxLen) => {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim().slice(0, maxLen);
  return trimmed || fallback;
};

const nonNegInt = (value, fallback) => {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : fallback;
};

/** Normalize a persisted or incoming jar payload against defaults. */
export function normalizeJarState(input, fallback = DEFAULT_JAR) {
  const obj = input && typeof input === 'object' ? input : {};
  return {
    label: cleanText(obj.label, fallback.label, 60),
    period: cleanText(obj.period, fallback.period, 40),
    raised: nonNegInt(obj.raised, fallback.raised),
    goal: Math.max(1, nonNegInt(obj.goal, fallback.goal)),
    supporters: nonNegInt(obj.supporters, fallback.supporters),
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt.trim().slice(0, 40) : fallback.updatedAt,
  };
}

/** Read the live jar state from KV, or null when unset/unconfigured. */
export async function readJarState(env) {
  if (!env?.PUSH_SUBSCRIPTIONS) return null;
  const raw = await env.PUSH_SUBSCRIPTIONS.get(JAR_KV_KEY);
  if (!raw) return null;
  try {
    return normalizeJarState(JSON.parse(raw));
  } catch {
    return null;
  }
}

/** Persist a normalized jar state to KV. */
export async function writeJarState(env, nextState) {
  if (!env?.PUSH_SUBSCRIPTIONS) return { ok: false, state: normalizeJarState(nextState) };
  const state = normalizeJarState({ ...nextState, updatedAt: new Date().toISOString() });
  await env.PUSH_SUBSCRIPTIONS.put(JAR_KV_KEY, JSON.stringify(state));
  return { ok: true, state };
}

/** Apply a partial update or tip increment (`add`) to an existing jar state. */
export function applyJarPatch(current, patch) {
  const base = normalizeJarState(current);
  if (patch?.reset) {
    return normalizeJarState({
      ...base,
      raised: 0,
      supporters: 0,
      ...(patch.goal !== undefined ? { goal: patch.goal } : {}),
      ...(patch.label !== undefined ? { label: patch.label } : {}),
      ...(patch.period !== undefined ? { period: patch.period } : {}),
    });
  }
  const add = Number(patch?.add);
  const hasAdd = Number.isFinite(add) && add > 0;
  const addSupporters = patch?.supporters !== undefined
    ? nonNegInt(patch.supporters, 1)
    : (hasAdd ? 1 : base.supporters);
  return normalizeJarState({
    label: patch?.label ?? base.label,
    period: patch?.period ?? base.period,
    goal: patch?.goal ?? base.goal,
    raised: hasAdd ? base.raised + Math.round(add) : (patch?.raised ?? base.raised),
    supporters: hasAdd ? base.supporters + addSupporters : (patch?.supporters ?? base.supporters),
    updatedAt: base.updatedAt,
  });
}

function bearerToken(request) {
  const auth = request.headers.get('Authorization') ?? '';
  return auth.startsWith('Bearer ') ? auth.slice(7) : '';
}

/** Handle GET / POST / DELETE /api/jar requests. */
export async function handleJar(request, env) {
  if (request.method === 'GET' || request.method === 'HEAD') {
    const state = await readJarState(env);
    return json(
      { ok: true, configured: state !== null, state },
      200,
      { 'Cache-Control': state ? 'public, max-age=60, stale-while-revalidate=300' : 'public, max-age=60' },
    );
  }

  if (request.method === 'POST') {
    if (!env?.PUSH_SUBSCRIPTIONS || !env?.NOTIFY_API_TOKEN) {
      return json({ error: 'Jar updates are not configured.' }, 503);
    }
    if (!safeEqual(bearerToken(request), env.NOTIFY_API_TOKEN)) {
      return json({ error: 'Unauthorized.' }, 401);
    }
    let body;
    try { body = await request.json(); } catch { return json({ error: 'Invalid JSON.' }, 400); }
    if (!body || typeof body !== 'object') return json({ error: 'Invalid payload.' }, 400);

    const cur = (await readJarState(env)) ?? DEFAULT_JAR;
    const next = applyJarPatch(cur, body);
    const { state } = await writeJarState(env, next);
    return json({ ok: true, state });
  }

  if (request.method === 'DELETE') {
    if (!env?.PUSH_SUBSCRIPTIONS || !env?.NOTIFY_API_TOKEN) {
      return json({ error: 'Jar updates are not configured.' }, 503);
    }
    if (!safeEqual(bearerToken(request), env.NOTIFY_API_TOKEN)) {
      return json({ error: 'Unauthorized.' }, 401);
    }
    await env.PUSH_SUBSCRIPTIONS.delete(JAR_KV_KEY);
    return json({ ok: true, state: null });
  }

  return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD, POST, DELETE', 'X-Robots-Tag': 'noindex' } });
}

/** Parse an admin `/jar ...` Telegram command into a patch object, or null on invalid syntax. */
export function parseJarCommand(arg) {
  const trimmed = String(arg ?? '').trim();
  if (!trimmed) return { action: 'show' };
  const addMatch = trimmed.match(/^\+?(\d+)(?:\s+(\d+))?$/);
  if (addMatch) {
    const amount = Number(addMatch[1]);
    const supporters = addMatch[2] ? Number(addMatch[2]) : 1;
    if (amount <= 0) return null;
    return { action: 'patch', patch: { add: amount, supporters } };
  }
  const [subRaw, ...rest] = trimmed.split(/\s+/);
  const sub = subRaw.toLowerCase();
  const value = rest.join(' ').trim();
  if (sub === 'set' && /^\d+$/.test(value)) {
    return { action: 'patch', patch: { raised: Number(value) } };
  }
  if (sub === 'goal' && /^\d+$/.test(value) && Number(value) > 0) {
    return { action: 'patch', patch: { goal: Number(value) } };
  }
  if (sub === 'supporters' && /^\d+$/.test(value)) {
    return { action: 'patch', patch: { supporters: Number(value) } };
  }
  if (sub === 'period' && value) {
    return { action: 'patch', patch: { period: value } };
  }
  if (sub === 'label' && value) {
    return { action: 'patch', patch: { label: value } };
  }
  if (sub === 'reset' && !value) {
    return { action: 'patch', patch: { reset: true } };
  }
  return null;
}
