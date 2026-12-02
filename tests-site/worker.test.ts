import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import worker, { pickTrending, TRENDING_QUERY } from '../worker/index.js';

const origin = 'https://www.ktupredict.live';
const env = {
  ASSETS: { fetch: async (request: Request) => new Response('asset', { status: new URL(request.url).pathname === '/' ? 200 : 404 }) },
};

test('the old /api/measure counter is gone: the path falls through to static assets', async () => {
  const res = await worker.fetch(new Request(`${origin}/api/measure`, { method: 'POST', body: '{}' }), env);
  assert.equal(res.status, 404);
  assert.equal(await res.text(), 'asset');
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

test('wrangler.jsonc carries the PostHog project ID, so a deploy cannot drop it', () => {
  // wrangler deploy replaces dashboard variables with this list; without the ID /api/trending answers 503.
  const config = JSON.parse(fs.readFileSync('wrangler.jsonc', 'utf8').replace(/^\s*\/\/.*$/gm, ''));
  assert.match(String(config.vars?.POSTHOG_PROJECT_ID ?? ''), /^\d+$/);
});
