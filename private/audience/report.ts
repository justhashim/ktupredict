type Metrics = Record<string, number>;
const sources = ['search', 'internal', 'direct', 'other'];
export const views = (row: Metrics) => sources.reduce((sum, source) => sum + (row[`view_${source}`] ?? 0), 0);

export async function loadReport() {
  const { UPSTASH_REDIS_REST_URL, AUDIENCE_READ_TOKEN } = process.env;
  if (!UPSTASH_REDIS_REST_URL || !AUDIENCE_READ_TOKEN) throw new Error('Missing report credentials.');

  const now = Date.now();
  const dates = Array.from({ length: 30 }, (_, index) =>
    new Date(now - (29 - index) * 86400000).toISOString().slice(0, 10));
  const url = new URL('/pipeline', UPSTASH_REDIS_REST_URL);
  const response = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${AUDIENCE_READ_TOKEN}`, 'Content-Type': 'application/json',
      'Upstash-Response-Format': 'resp2' },
    body: JSON.stringify(dates.map(date => ['HGETALL', `ktu:audience:${date}`])),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error(`Analytics storage returned HTTP ${response.status}.`);
  const results = await response.json();
  if (!Array.isArray(results) || results.length !== dates.length || results.some(row => !Array.isArray(row.result))) {
    throw new Error('Analytics storage returned an incomplete report.');
  }

  const total: Metrics = Object.create(null);
  const pages = new Map<string, Metrics>();
  const devices = new Map<string, Metrics>();
  const daily = results.map(({ result }, index) => {
    const metrics: Metrics = Object.create(null);
    for (let i = 0; i < result.length; i += 2) {
      const [page, device, ...field] = String(result[i]).split(':');
      const event = field.join(':');
      const value = Number(result[i + 1]);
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
