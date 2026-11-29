import { existsSync } from 'node:fs';
import { join } from 'node:path';
import catalogue from '../data/catalogue.json' with { type: 'json' };

const catalogued = new Set(catalogue.map(course => course.code));
const counts = new Set(['view_search', 'view_internal', 'view_other', 'view_direct',
  'notes', 'pdf', 'request', 'search_result', 'scroll_50', 'scroll_90']);
const durations = new Set(['paint_ms', 'first_action_ms', 'focus_seconds']);
const increment = `
redis.call('HINCRBY', KEYS[1], ARGV[1], ARGV[2])
if ARGV[3] == 'sample' then redis.call('HINCRBY', KEYS[1], ARGV[1] .. ':samples', 1) end
redis.call('EXPIRE', KEYS[1], 2678400)
return 1`;

export default async function measure(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).end();
  const { AUDIENCE_ORIGIN, UPSTASH_REDIS_REST_URL, UPSTASH_REDIS_REST_TOKEN,
    KV_REST_API_URL, KV_REST_API_TOKEN } = process.env;
  const [redisUrl, redisToken] = UPSTASH_REDIS_REST_URL && UPSTASH_REDIS_REST_TOKEN
    ? [UPSTASH_REDIS_REST_URL, UPSTASH_REDIS_REST_TOKEN]
    : [KV_REST_API_URL, KV_REST_API_TOKEN];
  if (!AUDIENCE_ORIGIN || !redisUrl || !redisToken) return res.status(503).end();
  if (req.headers.origin !== AUDIENCE_ORIGIN) return res.status(403).end();
  if (!req.headers['content-type']?.startsWith('application/json')) return res.status(415).end();
  const { page, device, event, value } = req.body ?? {};
  const publicPage = typeof page === 'string' && (['home', 'branch', 'about'].includes(page) ||
    (/^[A-Z0-9]{2,16}$/.test(page) && (catalogued.has(page) || existsSync(join(process.cwd(), 'courses', `${page}.json`)))));
  if (!publicPage ||
      !['narrow', 'wide'].includes(device) || !Number.isSafeInteger(value) ||
      !(counts.has(event) ? value === 1 : durations.has(event) && value >= 0 &&
        value <= (event === 'focus_seconds' ? 86400 : 86400000))) return res.status(400).end();
  const date = new Date().toISOString().slice(0, 10);
  try {
    const result = await fetch(redisUrl, {
      method: 'POST', headers: { Authorization: `Bearer ${redisToken}`, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(3000),
      body: JSON.stringify(['EVAL', increment, 1, `ktu:audience:${date}`, `${page}:${device}:${event}`, value,
        event.endsWith('_ms') ? 'sample' : 'count']),
    });
    if (!result.ok || (await result.json()).result !== 1) return res.status(503).end();
    return res.status(204).end();
  } catch { return res.status(503).end(); }
}
