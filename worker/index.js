import { handleJar } from './jar.js';
import { handlePush } from './push.js';
import { handleTelegram } from './telegram.js';

// Trending: the course pages the most students opened in the last 24 hours, from PostHog's own $pageview events.
// Unique visitors, not views, so one student refreshing a page cannot make it trend.
// Return up to 20 candidates so client-side filtering of unready or post-exam courses still fills the top 5.
const TRENDING_MAX = 20;
// Below these, the list says nothing true about other students, so it stays empty and the page shows Ready now.
const TRENDING_MIN_STUDENTS = 2;
const TRENDING_MIN_COURSES = 3;
const TRENDING_TTL = 300;
// Course pages are /CODE/ (plus /study/CODE/... and /print/CODE/...). Lowercase pages such as /about/ never match.
export const TRENDING_QUERY = `SELECT extract(properties.$pathname, '^/(?:study/|print/)?([A-Z0-9]{2,16})(?:/|$)') AS code,
  count(DISTINCT distinct_id) AS students
FROM events
WHERE event = '$pageview' AND timestamp > now() - INTERVAL 24 HOUR AND code != ''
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
  const cacheKey = new Request(new URL('/api/trending?v=3', request.url));
  const hit = await cache?.match(cacheKey);
  if (hit) return hit;
  const fail = () => new Response(JSON.stringify({ courses: [] }), {
    status: 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', 'X-Content-Type-Options': 'nosniff' },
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
  const cacheControl = courses.length > 0
    ? `public, max-age=${TRENDING_TTL}`
    : 'no-store';
  const res = new Response(JSON.stringify({ courses }), {
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': cacheControl,
      'X-Robots-Tag': 'noindex',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
    },
  });
  if (cache && courses.length > 0) {
    const put = cache.put(cacheKey, res.clone());
    if (ctx?.waitUntil) ctx.waitUntil(put); else await put;
  }
  return res;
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
    if (url.pathname === '/api/jar' || url.pathname === '/api/jar/') {
      return handleJar(request, env);
    }
    if (url.pathname.startsWith('/api/push/')) {
      return handlePush(request, url, env);
    }
    if (url.pathname.startsWith('/api/telegram/')) {
      return handleTelegram(request, url, env);
    }
    if (url.pathname === '/ph' || url.pathname.startsWith('/ph/')) {
      return proxyPostHog(request, url, env);
    }
    return env.ASSETS.fetch(request);
  },
};
