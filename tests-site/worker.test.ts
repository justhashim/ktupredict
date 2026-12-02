import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { pickTrending, TRENDING_QUERY } from '../worker/index.js';

const origin = 'https://www.ktupredict.live';
const event = { page: 'PCCST503', device: 'narrow', event: 'paint_ms', value: 250 };
const env = {
  AUDIENCE_ORIGIN: origin,
  ASSETS: {
    fetch: async (request: Request) => {
      assert.equal(request.method, 'HEAD');
      return new Response(null, { status: new URL(request.url).pathname === '/PCCST503/' ? 200 : 404 });
    },
  },
};

function post(body = JSON.stringify(event), requestOrigin = origin, contentType = 'application/json') {
  return {
    method: 'POST',
    headers: { Origin: requestOrigin, 'Content-Type': contentType },
    body,
  };
}

test('measurement rejects invalid requests and never allows indexing or caching', async () => {
  const endpoint = `${origin}/api/measure`;
  const get = await worker.fetch(new Request(endpoint), env);
  assert.equal(get.status, 405);
  assert.equal(get.headers.get('Allow'), 'POST');
  assert.equal(get.headers.get('Cache-Control'), 'no-store');
  assert.equal(get.headers.get('X-Robots-Tag'), 'noindex');

  for (const [init, status] of [
    [post(undefined, 'null'), 403],
    [post(undefined, origin, 'text/plain'), 415],
    [post('{'), 400],
    [post(JSON.stringify({ ...event, page: 'NONEXISTENT' })), 400],
    [post(JSON.stringify({ ...event, value: -1 })), 400],
    [post(), 503],
  ] as const) {
    assert.equal((await worker.fetch(new Request(endpoint, init), env)).status, status);
  }
  const preview = new Request('https://preview.example.workers.dev/api/measure', post());
  assert.equal((await worker.fetch(preview, env)).status, 403);
});

test('measurement preserves the Upstash daily hash, timing samples and expiration', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ result: 1 }));
  const result = await worker.fetch(new Request(`${origin}/api/measure/`, post()), {
    ...env,
    UPSTASH_REDIS_REST_URL: 'https://redis.example',
    UPSTASH_REDIS_REST_TOKEN: 'test-token',
  });
  assert.equal(result.status, 204);
  assert.equal(fetch.mock.callCount(), 1);
  const [url, init] = fetch.mock.calls[0].arguments;
  assert.equal(new URL(String(url)).origin, 'https://redis.example');
  const [command, script, keyCount, key, field, value, marker] = JSON.parse(init?.body as string);
  assert.equal(command.toLowerCase(), 'eval');
  assert.match(script, /HINCRBY.*':samples'/);
  assert.match(script, /EXPIRE.*2678400/);
  assert.equal(keyCount, 1);
  assert.match(key, /^ktu:audience:\d{4}-\d\d-\d\d$/);
  assert.equal(field, 'PCCST503:narrow:paint_ms');
  assert.equal(value, 250);
  assert.equal(marker, 'sample');

  const supportRes = await worker.fetch(
    new Request(`${origin}/api/measure`, post(JSON.stringify({ page: 'PCCST503', device: 'narrow', event: 'support', value: 1 }))),
    { ...env, UPSTASH_REDIS_REST_URL: 'https://redis.example', UPSTASH_REDIS_REST_TOKEN: 'test-token' },
  );
  assert.equal(supportRes.status, 204);
});

test('PostHog reverse proxy routes static assets and ingest calls while stripping cookies', async (t) => {
  const calls: { url: string; method: string; headers: Headers }[] = [];
  t.mock.method(globalThis, 'fetch', async (url: unknown, init?: RequestInit) => {
    calls.push({ url: String(url), method: init?.method || 'GET', headers: new Headers(init?.headers) });
    return new Response('ok', { status: 200, headers: { 'Content-Type': 'application/javascript' } });
  });

  const badMethod = await worker.fetch(new Request(`${origin}/ph/e/`, { method: 'DELETE' }), env);
  assert.equal(badMethod.status, 405);
  assert.equal(badMethod.headers.get('X-Robots-Tag'), 'noindex');

  const assetRes = await worker.fetch(
    new Request(`${origin}/ph/static/array.js?v=1`, { headers: { Cookie: 'secret=1' } }),
    env,
  );
  assert.equal(assetRes.status, 200);
  assert.equal(assetRes.headers.get('X-Robots-Tag'), 'noindex');
  assert.equal(calls[0].url, 'https://eu-assets.i.posthog.com/static/array.js?v=1');
  assert.equal(calls[0].headers.get('cookie'), null);

  const ingestRes = await worker.fetch(
    new Request(`${origin}/ph/e/?ip=1`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.10' },
      body: '{"event":"$pageview"}',
    }),
    { ...env, POSTHOG_REGION: 'us' },
  );
  assert.equal(ingestRes.status, 200);
  assert.equal(calls[1].url, 'https://us.i.posthog.com/e/?ip=1');
  assert.equal(calls[1].headers.get('x-forwarded-for'), '203.0.113.10');
});

test('pickTrending keeps only courses with enough students and stays empty when too few qualify', () => {
  assert.deepEqual(pickTrending([['A1', 40], ['B2', 90], ['C3', 5], ['D4', 4]]), ['B2', 'A1', 'C3']);
  // Two courses above the bar is not a trend: say nothing
  assert.deepEqual(pickTrending([['A1', 400], ['B2', 90], ['C3', 3]]), []);
  assert.deepEqual(pickTrending([['A1', 20], ['B2', 20], ['C3', 20], ['D4', 20], ['E5', 20], ['F6', 20]]), ['A1', 'B2', 'C3', 'D4', 'E5']);
  assert.deepEqual(pickTrending([['home', 999], ['bad code', 99], ['', 50], 'junk', ['A1', '30'], ['B2', 30], ['C3', 30]]), ['A1', 'B2', 'C3']);
  assert.deepEqual(pickTrending(undefined), []);
});

const posthogEnv = { ...env, POSTHOG_PROJECT_ID: '12345', POSTHOG_PERSONAL_API_KEY: 'phx_test' };

test('trending asks PostHog for unique students per course page over exactly 48 hours and returns codes only', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ results: [['PCCST503', 120], ['GAMAT301', 60], ['PCCST502', 30]] }));
  const res = await worker.fetch(new Request(`${origin}/api/trending`), posthogEnv);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { courses: ['PCCST503', 'GAMAT301', 'PCCST502'] });
  assert.match(res.headers.get('Cache-Control') ?? '', /public, max-age=900/);
  assert.equal(res.headers.get('X-Robots-Tag'), 'noindex');
  const [url, init] = fetch.mock.calls[0].arguments;
  assert.equal(String(url), 'https://eu.posthog.com/api/projects/12345/query/');
  assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer phx_test');
  const { query } = JSON.parse(init?.body as string);
  assert.equal(query.kind, 'HogQLQuery');
  assert.equal(query.query, TRENDING_QUERY);
  assert.match(TRENDING_QUERY, /INTERVAL 48 HOUR/);
  assert.match(TRENDING_QUERY, /count\(DISTINCT distinct_id\)/);
  assert.match(TRENDING_QUERY, /event = '\$pageview'/);

  await worker.fetch(new Request(`${origin}/api/trending`), { ...posthogEnv, POSTHOG_REGION: 'us' });
  assert.equal(String(fetch.mock.calls[1].arguments[0]), 'https://us.posthog.com/api/projects/12345/query/');

  const post = await worker.fetch(new Request(`${origin}/api/trending`, { method: 'POST' }), posthogEnv);
  assert.equal(post.status, 405);
});

test('trending fails closed with an empty, uncached list', async (t) => {
  for (const e of [env, { ...posthogEnv, POSTHOG_PROJECT_ID: '../evil' }]) {
    const res = await worker.fetch(new Request(`${origin}/api/trending/`), e);
    assert.equal(res.status, 503);
    assert.deepEqual(await res.json(), { courses: [] });
    assert.equal(res.headers.get('Cache-Control'), 'no-store');
  }
  t.mock.method(globalThis, 'fetch', async () => new Response('rate limited', { status: 429 }));
  assert.equal((await worker.fetch(new Request(`${origin}/api/trending`), posthogEnv)).status, 503);
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('down'); });
  const down = await worker.fetch(new Request(`${origin}/api/trending`), posthogEnv);
  assert.equal(down.status, 503);
  assert.deepEqual(await down.json(), { courses: [] });
});
