import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import worker, { pickTrending, TRENDING_QUERY } from '../worker/index.js';
import {
  b64uDecode,
  b64uEncode,
  buildNotificationForSubscriber,
  encryptWebPush,
  matchSubscription,
  signVapidJwt,
} from '../worker/push.js';

const origin = 'https://ktupredict.live';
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
  assert.deepEqual(pickTrending([['A1', 40], ['B2', 90], ['C3', 2], ['D4', 1]]), ['B2', 'A1', 'C3']);
  // Two courses above the bar is not a trend: say nothing
  assert.deepEqual(pickTrending([['A1', 400], ['B2', 90], ['C3', 1]]), []);
  assert.deepEqual(pickTrending([['A1', 20], ['B2', 20], ['C3', 20], ['D4', 20], ['E5', 20], ['F6', 20]]), ['A1', 'B2', 'C3', 'D4', 'E5', 'F6']);
  const twentyOne = Array.from({ length: 21 }, (_, i) => [`C${String(i + 1).padStart(2, '0')}`, 50 - i]);
  assert.equal(pickTrending(twentyOne).length, 20);
  assert.deepEqual(pickTrending([['home', 999], ['bad code', 99], ['', 50], 'junk', ['A1', '30'], ['B2', 30], ['C3', 30]]), ['A1', 'B2', 'C3']);
  assert.deepEqual(pickTrending(undefined), []);
});

const posthogEnv = { ...env, POSTHOG_PROJECT_ID: '12345', POSTHOG_PERSONAL_API_KEY: 'phx_test' };

test('trending asks PostHog for unique students per course page over exactly 24 hours and returns codes only', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ results: [['PCCST503', 120], ['GAMAT301', 60], ['PCCST502', 30]] }));
  const res = await worker.fetch(new Request(`${origin}/api/trending`), posthogEnv);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { courses: ['PCCST503', 'GAMAT301', 'PCCST502'] });
  assert.equal(res.headers.get('Cache-Control'), 'public, max-age=300');
  assert.equal(res.headers.get('X-Robots-Tag'), 'noindex');
  const [url, init] = fetch.mock.calls[0].arguments;
  assert.equal(String(url), 'https://eu.posthog.com/api/projects/12345/query/');
  assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer phx_test');
  const { query } = JSON.parse(init?.body as string);
  assert.equal(query.kind, 'HogQLQuery');
  assert.equal(query.query, TRENDING_QUERY);
  assert.match(TRENDING_QUERY, /INTERVAL 24 HOUR/);
  assert.match(TRENDING_QUERY, /count\(DISTINCT distinct_id\)/);
  assert.match(TRENDING_QUERY, /event = '\$pageview'/);

  await worker.fetch(new Request(`${origin}/api/trending`), { ...posthogEnv, POSTHOG_REGION: 'us' });
  assert.equal(String(fetch.mock.calls[1].arguments[0]), 'https://us.posthog.com/api/projects/12345/query/');

  const post = await worker.fetch(new Request(`${origin}/api/trending`, { method: 'POST' }), posthogEnv);
  assert.equal(post.status, 405);
});

test('trending does not cache empty results when too few courses qualify', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ results: [['PCCST503', 1]] }));
  const res = await worker.fetch(new Request(`${origin}/api/trending`), posthogEnv);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { courses: [] });
  assert.equal(res.headers.get('Cache-Control'), 'no-store');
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

test('wrangler.jsonc carries the PostHog project ID and routes /api/push/* to the worker', () => {
  // wrangler deploy replaces dashboard variables with this list; without the ID /api/trending answers 503.
  const config = JSON.parse(fs.readFileSync('wrangler.jsonc', 'utf8').replace(/^\s*\/\/.*$/gm, ''));
  assert.match(String(config.vars?.POSTHOG_PROJECT_ID ?? ''), /^\d+$/);
  assert.ok(config.assets?.run_worker_first?.includes('/api/push/*'));
  assert.ok(config.assets?.run_worker_first?.includes('/api/jar'));
});

function memoryKv() {
  const store = new Map<string, string>();
  return {
    store,
    async get(key: string) { return store.get(key) ?? null; },
    async put(key: string, val: string) { store.set(key, String(val)); },
    async delete(key: string) { store.delete(key); },
    async list({ prefix = '' } = {}) {
      const keys = [...store.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name }));
      return { keys, list_complete: true, cursor: '' };
    },
  };
}

async function generateVapidKeys() {
  const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const pubRaw = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
  const jwk = await crypto.subtle.exportKey('jwk', kp.privateKey);
  return {
    vapidPublicKey: b64uEncode(pubRaw),
    vapidPrivateKey: jwk.d!,
    publicKey: kp.publicKey,
  };
}

async function generateSubscriberKeys() {
  const kp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const pubRaw = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
  const auth = crypto.getRandomValues(new Uint8Array(16));
  return { kp, pubRaw, auth, p256dh: b64uEncode(pubRaw), authB64: b64uEncode(auth) };
}

async function decryptAes128Gcm(frame: Uint8Array, subscriber: Awaited<ReturnType<typeof generateSubscriberKeys>>) {
  const salt = frame.slice(0, 16);
  const idlen = frame[20];
  const asPublicBytes = frame.slice(21, 21 + idlen);
  const ciphertext = frame.slice(21 + idlen);

  const asPubKey = await crypto.subtle.importKey('raw', asPublicBytes, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: asPubKey }, subscriber.kp.privateKey, 256));
  const prkKey = await crypto.subtle.importKey('raw', shared, 'HKDF', false, ['deriveBits']);
  const info1 = new Uint8Array([...new TextEncoder().encode('WebPush: info\0'), ...subscriber.pubRaw, ...asPublicBytes]);
  const ikm = new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: subscriber.auth, info: info1 }, prkKey, 256));
  const ikmKey = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  const cek = new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info: new TextEncoder().encode('Content-Encoding: aes128gcm\0') }, ikmKey, 128));
  const nonce = new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info: new TextEncoder().encode('Content-Encoding: nonce\0') }, ikmKey, 96));
  const aesKey = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']);
  const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, aesKey, ciphertext));
  assert.equal(plain[plain.length - 1], 2);
  return JSON.parse(new TextDecoder().decode(plain.slice(0, -1)));
}

test('signVapidJwt and encryptWebPush produce valid ES256 VAPID JWTs and RFC 8291 aes128gcm payloads', async () => {
  const vapid = await generateVapidKeys();
  const sub = await generateSubscriberKeys();
  const endpoint = 'https://fcm.googleapis.com/fcm/send/abc123';

  const jwt = await signVapidJwt({
    endpoint,
    vapidPublicKey: vapid.vapidPublicKey,
    vapidPrivateKey: vapid.vapidPrivateKey,
  });
  const [hdr, pay, sig] = jwt.split('.');
  const verified = await crypto.subtle.verify(
    { name: 'ECDSA', hash: 'SHA-256' },
    vapid.publicKey,
    b64uDecode(sig),
    new TextEncoder().encode(`${hdr}.${pay}`),
  );
  assert.equal(verified, true);
  assert.equal(JSON.parse(new TextDecoder().decode(b64uDecode(pay))).aud, 'https://fcm.googleapis.com');

  const payload = { title: 'PCCST501 ready', body: 'Important topics live', url: '/PCCST501/' };
  const frame = await encryptWebPush({ endpoint, keys: { p256dh: sub.p256dh, auth: sub.authB64 } }, payload);
  const decrypted = await decryptAes128Gcm(frame, sub);
  assert.deepEqual(decrypted, payload);
});

test('matchSubscription and buildNotificationForSubscriber handle branch, semester, course, and batch rules', () => {
  const course = { code: 'PCCST501', name: 'Computer Networks', branches: ['cse'], semester: 'S5', text: 'important topics', url: '/PCCST501/' };
  assert.equal(matchSubscription({ all: true, branches: [], semesters: [], courses: [] }, course), true);
  assert.equal(matchSubscription({ all: false, branches: ['cse'], semesters: ['S5'], courses: [] }, course), true);
  assert.equal(matchSubscription({ all: false, branches: ['ece'], semesters: ['S5'], courses: [] }, course), false);
  assert.equal(matchSubscription({ all: false, branches: ['cse'], semesters: ['S3'], courses: [] }, course), false);
  assert.equal(matchSubscription({ all: false, branches: [], semesters: [], courses: ['PCCST501'] }, course), true);

  const single = buildNotificationForSubscriber([course]);
  assert.equal(single.title, 'PCCST501 Computer Networks is ready');
  assert.equal(single.url, '/PCCST501/');

  const multi = buildNotificationForSubscriber([course, { code: 'UCHUT346', name: 'Engineering Economics', branches: ['cse'], semester: 'S6' }]);
  assert.equal(multi.title, '2 new courses on KTUPredict');
  assert.equal(multi.url, '/news/');
});

test('/api/push/* validates subscriptions, prevents SSRF, dispatches pushes, and cleans up 410 endpoints', async (t) => {
  const unconfigured = await worker.fetch(new Request(`${origin}/api/push/config`), env);
  assert.equal(unconfigured.status, 200);
  assert.deepEqual(await unconfigured.json(), { enabled: false, vapidPublicKey: null });

  const vapid = await generateVapidKeys();
  const kv = memoryKv();
  const pushEnv = {
    ...env,
    PUSH_SUBSCRIPTIONS: kv,
    VAPID_PUBLIC_KEY: vapid.vapidPublicKey,
    VAPID_PRIVATE_KEY: vapid.vapidPrivateKey,
    NOTIFY_API_TOKEN: 'secret-token',
  };

  const cfg = await worker.fetch(new Request(`${origin}/api/push/config`), pushEnv);
  assert.deepEqual(await cfg.json(), { enabled: true, vapidPublicKey: vapid.vapidPublicKey });

  const sub1 = await generateSubscriberKeys();
  const sub2 = await generateSubscriberKeys();

  // Reject localhost SSRF endpoint
  const ssrf = await worker.fetch(new Request(`${origin}/api/push/subscribe`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ subscription: { endpoint: 'https://localhost/steal', keys: { p256dh: sub1.p256dh, auth: sub1.authB64 } }, all: true }),
  }), pushEnv);
  assert.equal(ssrf.status, 400);

  // Subscribe sub1 (CSE S5) and sub2 (ECE S5, expired 410 later, plus specific course PCCST501)
  const ep1 = 'https://fcm.googleapis.com/fcm/send/sub1';
  const ep2 = 'https://fcm.googleapis.com/fcm/send/sub2';
  const r1 = await worker.fetch(new Request(`${origin}/api/push/subscribe`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ subscription: { endpoint: ep1, keys: { p256dh: sub1.p256dh, auth: sub1.authB64 } }, branches: ['cse'], semesters: ['S5'] }),
  }), pushEnv);
  assert.equal(r1.status, 200);

  await worker.fetch(new Request(`${origin}/api/push/subscribe`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ subscription: { endpoint: ep2, keys: { p256dh: sub2.p256dh, auth: sub2.authB64 } }, branches: ['ece'], courses: ['PCCST501'] }),
  }), pushEnv);

  const st1 = await worker.fetch(new Request(`${origin}/api/push/status`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ endpoint: ep1 }),
  }), pushEnv);
  assert.deepEqual(await st1.json(), { enabled: true, subscribed: true, all: false, branches: ['cse'], semesters: ['S5'], courses: [] });

  // Unauthorized send fails
  const unauth = await worker.fetch(new Request(`${origin}/api/push/send`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer wrong' },
    body: JSON.stringify({ courses: [{ id: 'n1', code: 'PCCST501', name: 'Computer Networks', branches: ['cse'], semester: 'S5' }] }),
  }), pushEnv);
  assert.equal(unauth.status, 401);

  const delivered: { url: string; body: Uint8Array }[] = [];
  t.mock.method(globalThis, 'fetch', async (url: unknown, init?: RequestInit) => {
    const target = String(url);
    delivered.push({ url: target, body: new Uint8Array(init?.body as Uint8Array) });
    if (target === ep2) return new Response(null, { status: 410 });
    return new Response(null, { status: 201 });
  });

  const sendRes = await worker.fetch(new Request(`${origin}/api/push/send`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer secret-token' },
    body: JSON.stringify({
      courses: [{ id: '2026-12-06-pccst501', code: 'PCCST501', name: 'Computer Networks', text: 'important topics', url: '/PCCST501/', branches: ['cse'], semester: 'S5' }],
    }),
  }), pushEnv);
  assert.equal(sendRes.status, 200);
  assert.deepEqual(await sendRes.json(), { ok: true, courses: 1, matchedSubscribers: 2, sent: 1, removed: 1, failed: 0 });
  assert.equal(delivered.length, 2);

  const msg1 = await decryptAes128Gcm(delivered.find((d) => d.url === ep1)!.body, sub1);
  assert.equal(msg1.title, 'PCCST501 Computer Networks is ready');

  // ep2 returned 410 so it was removed
  const st2 = await worker.fetch(new Request(`${origin}/api/push/status`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ endpoint: ep2 }),
  }), pushEnv);
  assert.deepEqual(await st2.json(), { enabled: true, subscribed: false });

  // Second send with same id is idempotent (skipped)
  const sendAgain = await worker.fetch(new Request(`${origin}/api/push/send`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer secret-token' },
    body: JSON.stringify({
      courses: [{ id: '2026-12-06-pccst501', code: 'PCCST501', name: 'Computer Networks', branches: ['cse'], semester: 'S5' }],
    }),
  }), pushEnv);
  assert.deepEqual(await sendAgain.json(), { ok: true, sent: 0, skipped: 1, removed: 0, failed: 0 });

  // Unsubscribe sub1 cleanly
  const unsub1 = await worker.fetch(new Request(`${origin}/api/push/unsubscribe`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ endpoint: ep1 }),
  }), pushEnv);
  assert.deepEqual(await unsub1.json(), { ok: true });
});

test('/api/jar reads KV state when configured and guards mutations with NOTIFY_API_TOKEN', async () => {
  const emptyRes = await worker.fetch(new Request(`${origin}/api/jar`), env);
  assert.equal(emptyRes.status, 200);
  assert.deepEqual(await emptyRes.json(), { ok: true, configured: false, state: null });

  const kv = memoryKv();
  const jarEnv = { ...env, PUSH_SUBSCRIPTIONS: kv, NOTIFY_API_TOKEN: 'jar-secret' };

  const unauth = await worker.fetch(new Request(`${origin}/api/jar`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer wrong' },
    body: JSON.stringify({ add: 20 }),
  }), jarEnv);
  assert.equal(unauth.status, 401);

  const addRes = await worker.fetch(new Request(`${origin}/api/jar`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer jar-secret' },
    body: JSON.stringify({ add: 20 }),
  }), jarEnv);
  assert.equal(addRes.status, 200);
  const added = await addRes.json() as { ok: boolean; state: { raised: number; supporters: number; goal: number } };
  assert.equal(added.ok, true);
  assert.equal(added.state.raised, 135);
  assert.equal(added.state.supporters, 6);

  const setRes = await worker.fetch(new Request(`${origin}/api/jar/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer jar-secret' },
    body: JSON.stringify({ add: 40, goal: 2000, period: 'Jan 2027' }),
  }), jarEnv);
  assert.equal(setRes.status, 200);
  const updated = await setRes.json() as { state: { raised: number; supporters: number; goal: number; period: string } };
  assert.equal(updated.state.raised, 175);
  assert.equal(updated.state.supporters, 7);
  assert.equal(updated.state.goal, 2000);
  assert.equal(updated.state.period, 'Jan 2027');

  const getRes = await worker.fetch(new Request(`${origin}/api/jar`), jarEnv);
  assert.equal(getRes.status, 200);
  const live = await getRes.json() as { configured: boolean; state: { raised: number; goal: number } };
  assert.equal(live.configured, true);
  assert.equal(live.state.raised, 175);
  assert.equal(live.state.goal, 2000);

  const delRes = await worker.fetch(new Request(`${origin}/api/jar`, {
    method: 'DELETE',
    headers: { Authorization: 'Bearer jar-secret' },
  }), jarEnv);
  assert.deepEqual(await delRes.json(), { ok: true, state: null });
});
