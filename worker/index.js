import { Redis } from '@upstash/redis/cloudflare';

const mainPages = new Set(['home', 'branch', 'about']);
const counts = new Set(['view_search', 'view_internal', 'view_other', 'view_direct',
  'notes', 'pdf', 'request', 'support', 'search_result', 'scroll_50', 'scroll_90']);
const durations = new Set(['paint_ms', 'first_action_ms', 'focus_seconds']);
const increment = `
redis.call('HINCRBY', KEYS[1], ARGV[1], ARGV[2])
if ARGV[3] == 'sample' then redis.call('HINCRBY', KEYS[1], ARGV[1] .. ':samples', 1) end
redis.call('EXPIRE', KEYS[1], 2678400)
return 1`;

// Trending: the course pages the most students opened in the last 48 hours, from PostHog's own $pageview events.
// Unique visitors, not views, so one student refreshing a page cannot make it trend.
const TRENDING_MAX = 5;
// Below these, the list says nothing true about other students, so it stays empty and the page shows Ready now.
const TRENDING_MIN_STUDENTS = 5;
const TRENDING_MIN_COURSES = 3;
const TRENDING_TTL = 900;
// Course pages are /CODE/ (plus /study/CODE/... and /print/CODE/...). Lowercase pages such as /about/ never match.
export const TRENDING_QUERY = `SELECT extract(properties.$pathname, '^/(?:study/|print/)?([A-Z0-9]{2,16})(?:/|$)') AS code,
  count(DISTINCT distinct_id) AS students
FROM events
WHERE event = '$pageview' AND timestamp > now() - INTERVAL 48 HOUR AND code != ''
GROUP BY code ORDER BY students DESC LIMIT 20`;

/** Top course codes from PostHog rows [[code, students], ...], or none when too few courses have real traffic. */
export function pickTrending(rows) {
  const ok = [];
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!Array.isArray(row)) continue;
    const code = String(row[0]);
    const students = Number(row[1]);
    if (/^[A-Z0-9]{2,16}$/.test(code) && Number.isFinite(students) && students >= TRENDING_MIN_STUDENTS) ok.push({ code, students });
  }
  if (ok.length < TRENDING_MIN_COURSES) return [];
  return ok.sort((a, b) => b.students - a.students || a.code.localeCompare(b.code)).slice(0, TRENDING_MAX).map((r) => r.code);
}

async function trending(request, env, ctx) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD', 'X-Robots-Tag': 'noindex' } });
  }
  const cache = globalThis.caches?.default;
  const cacheKey = new Request(new URL('/api/trending', request.url));
  const hit = await cache?.match(cacheKey);
  if (hit) return hit;
  const fail = () => new Response(JSON.stringify({ courses: [] }), {
    status: 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' },
  });
  const { POSTHOG_PROJECT_ID, POSTHOG_PERSONAL_API_KEY } = env;
  if (!/^\d+$/.test(String(POSTHOG_PROJECT_ID ?? '')) || !POSTHOG_PERSONAL_API_KEY) return fail();
  const region = (env.POSTHOG_REGION || env.PUBLIC_POSTHOG_REGION) === 'us' ? 'us' : 'eu';
  let courses;
  try {
    const r = await fetch(`https://${region}.posthog.com/api/projects/${POSTHOG_PROJECT_ID}/query/`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${POSTHOG_PERSONAL_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: { kind: 'HogQLQuery', query: TRENDING_QUERY }, name: 'ktupredict trending' }),
      signal: AbortSignal.timeout(5000),
    });
    if (!r.ok) return fail();
    courses = pickTrending((await r.json())?.results);
  } catch { return fail(); }
  const res = new Response(JSON.stringify({ courses }), {
    headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${TRENDING_TTL}`, 'X-Robots-Tag': 'noindex' },
  });
  if (cache) {
    const put = cache.put(cacheKey, res.clone());
    if (ctx?.waitUntil) ctx.waitUntil(put); else await put;
  }
  return res;
}

function reply(status) {
  const headers = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' };
  if (status === 405) headers.Allow = 'POST';
  return new Response(null, { status, headers });
}

async function measure(request, url, env) {
  if (request.method !== 'POST') return reply(405);
  const { AUDIENCE_ORIGIN, UPSTASH_REDIS_REST_URL, UPSTASH_REDIS_REST_TOKEN } = env;
  if (!AUDIENCE_ORIGIN) return reply(503);
  if (url.origin !== AUDIENCE_ORIGIN || request.headers.get('Origin') !== AUDIENCE_ORIGIN) return reply(403);
  if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') return reply(415);
  const body = await request.json().catch(() => null);
  const { page, device, event, value } = body ?? {};
  if (typeof page !== 'string' || !['narrow', 'wide'].includes(device) || !Number.isSafeInteger(value) ||
      !(counts.has(event) ? value === 1 : durations.has(event) && value >= 0 &&
        value <= (event === 'focus_seconds' ? 86400 : 86400000))) return reply(400);
  if (!mainPages.has(page)) {
    if (!/^[A-Z0-9]{2,16}$/.test(page)) return reply(400);
    // A course can be published outside the catalogue. Check the deployed Astro page.
    const course = await env.ASSETS.fetch(new Request(new URL(`/${page}/`, url), { method: 'HEAD' }));
    if (course.status !== 200) return reply(400);
  }
  if (!UPSTASH_REDIS_REST_URL || !UPSTASH_REDIS_REST_TOKEN) return reply(503);

  const date = new Date().toISOString().slice(0, 10);
  try {
    const redis = new Redis({
      url: UPSTASH_REDIS_REST_URL, token: UPSTASH_REDIS_REST_TOKEN, signal: AbortSignal.timeout(3000),
      retry: false, enableAutoPipelining: false,
    });
    const result = await redis.eval(increment, [`ktu:audience:${date}`], [
      `${page}:${device}:${event}`, value, event.endsWith('_ms') ? 'sample' : 'count',
    ]);
    return reply(result === 1 ? 204 : 503);
  } catch { return reply(503); }
}

async function proxyPostHog(request, url, env) {
  if (!['GET', 'POST', 'HEAD', 'OPTIONS'].includes(request.method)) {
    return new Response(null, { status: 405, headers: { Allow: 'GET, POST, HEAD, OPTIONS', 'X-Robots-Tag': 'noindex' } });
  }
  const region = (env.POSTHOG_REGION || env.PUBLIC_POSTHOG_REGION) === 'us' ? 'us' : 'eu';
  const suffix = url.pathname.slice(3) || '/';
  const targetHost = suffix.startsWith('/static/') ? `${region}-assets.i.posthog.com` : `${region}.i.posthog.com`;
  const targetUrl = `https://${targetHost}${suffix}${url.search}`;

  const headers = new Headers(request.headers);
  headers.delete('host');
  headers.delete('cookie');
  const clientIp = request.headers.get('CF-Connecting-IP');
  if (clientIp && !headers.has('X-Forwarded-For')) {
    headers.set('X-Forwarded-For', clientIp);
  }

  try {
    const upstream = await fetch(targetUrl, {
      method: request.method,
      headers,
      body: request.method === 'GET' || request.method === 'HEAD' ? undefined : request.body,
      redirect: 'follow',
    });
    const resHeaders = new Headers(upstream.headers);
    resHeaders.set('X-Robots-Tag', 'noindex');
    return new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: resHeaders,
    });
  } catch {
    return new Response(null, { status: 502, headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });
  }
}

export default {
  fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === '/api/trending' || url.pathname === '/api/trending/') {
      return trending(request, env, ctx);
    }
    if (url.pathname === '/api/measure' || url.pathname === '/api/measure/') {
      return measure(request, url, env);
    }
    if (url.pathname === '/ph' || url.pathname.startsWith('/ph/')) {
      return proxyPostHog(request, url, env);
    }
    return env.ASSETS.fetch(request);
  },
};
