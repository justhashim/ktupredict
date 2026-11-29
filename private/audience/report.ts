import { Redis } from '@upstash/redis';

type Metrics = Record<string, number>;
const sources = ['search', 'internal', 'direct', 'other'];
export const views = (row: Metrics) => sources.reduce((sum, source) => sum + (row[`view_${source}`] ?? 0), 0);

export async function loadReport() {
  const { UPSTASH_REDIS_REST_URL, AUDIENCE_READ_TOKEN } = process.env;
  if (!UPSTASH_REDIS_REST_URL || !AUDIENCE_READ_TOKEN) throw new Error('Missing report credentials.');

  const now = Date.now();
  const dates = Array.from({ length: 30 }, (_, index) =>
    new Date(now - (29 - index) * 86400000).toISOString().slice(0, 10));
  const restUrl = URL.canParse(UPSTASH_REDIS_REST_URL) ? new URL(UPSTASH_REDIS_REST_URL) : null;
  if (restUrl?.protocol !== 'https:' || restUrl.username || restUrl.password || restUrl.port) {
    throw new Error('UPSTASH_REDIS_REST_URL must be the HTTPS REST URL (KV_REST_API_URL), not the Redis connection string (REDIS_URL).');
  }
  const redis = new Redis({
    url: restUrl.origin, token: AUDIENCE_READ_TOKEN, signal: AbortSignal.timeout(10000), retry: false,
  });
  const pipeline = redis.pipeline();
  for (const date of dates) pipeline.hgetall<Metrics>(`ktu:audience:${date}`);
  let results: (Metrics | null)[];
  try {
    results = await pipeline.exec<(Metrics | null)[]>();
  } catch {
    throw new Error('Could not read analytics from Upstash. Check the REST URL and read-only token in .env.analytics.');
  }
  if (results.length !== dates.length) {
    throw new Error('Analytics storage returned an incomplete report.');
  }

  const total: Metrics = Object.create(null);
  const pages = new Map<string, Metrics>();
  const devices = new Map<string, Metrics>();
  const daily = results.map((result, index) => {
    const metrics: Metrics = Object.create(null);
    for (const [key, count] of Object.entries(result ?? {})) {
      const [page, device, ...field] = key.split(':');
      const event = field.join(':');
      const value = Number(count);
      if (!/^(home|about|branch|[A-Z0-9]{2,16})$/.test(page) ||
          !['narrow', 'wide'].includes(device) || !/^[a-z0-9_]+(:samples)?$/.test(event) ||
          !Number.isSafeInteger(value) || value < 0) continue;
      if (!pages.has(page)) pages.set(page, Object.create(null));
      if (!devices.has(device)) devices.set(device, Object.create(null));
      for (const row of [metrics, total, pages.get(page)!, devices.get(device)!]) {
        row[event] = (row[event] ?? 0) + value;
      }
    }
    return { date: dates[index], views: views(metrics) };
  });
  return {
    total, daily, sources, pages: [...pages].sort((a, b) => views(b[1]) - views(a[1])),
    devices: [...devices].sort(([a], [b]) => a.localeCompare(b)),
  };
}
