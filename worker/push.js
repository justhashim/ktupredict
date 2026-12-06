export const VALID_BRANCHES = new Set(['cse', 'ece', 'eee', 'me', 'ce', 'el']);
export const VALID_SEMESTERS = new Set(['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'S8']);
export const COURSE_CODE_RE = /^[A-Z0-9]{2,16}$/;
const DEFAULT_SUBJECT = 'mailto:hashimmohammed212@gmail.com';
export const MAX_SUBSCRIPTIONS_PER_BATCH = 20;
export const SENT_TTL_SECONDS = 30 * 86400;

const enc = new TextEncoder();

export function b64uEncode(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let bin = '';
  for (let i = 0; i < arr.length; i += 1) bin += String.fromCharCode(arr[i]);
  return btoa(bin).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

export function b64uDecode(str) {
  if (typeof str !== 'string' || !/^[A-Za-z0-9\-_]+={0,2}$/.test(str)) {
    throw new Error('Invalid base64url string');
  }
  const padded = str.replaceAll('-', '+').replaceAll('_', '/').padEnd(Math.ceil(str.length / 4) * 4, '=');
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

function concatBytes(...parts) {
  const total = parts.reduce((sum, p) => sum + p.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

function isDisallowedHost(hostname) {
  const h = hostname.toLowerCase();
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return true;
  if (/^(127\.|10\.|192\.168\.|0\.)/.test(h)) return true;
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(h)) return true;
  if (/^169\.254\./.test(h)) return true;
  if (h === '[::1]' || h === '::1' || h.startsWith('[fc') || h.startsWith('[fd') || h.startsWith('[fe80')) return true;
  return false;
}

export function isValidPushEndpoint(raw) {
  if (typeof raw !== 'string' || raw.length > 2048) return false;
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' && !u.username && !u.password && !isDisallowedHost(u.hostname);
  } catch {
    return false;
  }
}

export async function subscriptionKey(endpoint) {
  const digest = await crypto.subtle.digest('SHA-256', enc.encode(endpoint));
  const bytes = new Uint8Array(digest);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `sub:${hex}`;
}

export function normalizePrefs(input) {
  const all = Boolean(input?.all);
  const branches = [...new Set(
    (Array.isArray(input?.branches) ? input.branches : [])
      .map((b) => String(b).trim().toLowerCase())
      .filter((b) => VALID_BRANCHES.has(b)),
  )].sort();
  const semesters = [...new Set(
    (Array.isArray(input?.semesters) ? input.semesters : [])
      .map((s) => String(s).trim().toUpperCase())
      .filter((s) => VALID_SEMESTERS.has(s)),
  )].sort();
  const courses = [...new Set(
    (Array.isArray(input?.courses) ? input.courses : [])
      .map((c) => String(c).trim().toUpperCase())
      .filter((c) => COURSE_CODE_RE.test(c)),
  )].sort().slice(0, 30);
  return { all, branches, semesters, courses };
}

export function validateSubscription(body) {
  const sub = body?.subscription;
  if (!sub || typeof sub !== 'object') return { error: 'Missing push subscription.' };
  if (!isValidPushEndpoint(sub.endpoint)) return { error: 'Invalid push endpoint URL.' };
  let p256dh;
  let auth;
  try {
    p256dh = b64uDecode(sub.keys?.p256dh);
    auth = b64uDecode(sub.keys?.auth);
  } catch {
    return { error: 'Invalid push encryption keys.' };
  }
  if (p256dh.length !== 65 || p256dh[0] !== 0x04 || auth.length !== 16) {
    return { error: 'Unexpected push key lengths.' };
  }
  const prefs = normalizePrefs(body);
  if (!prefs.all && prefs.branches.length === 0 && prefs.semesters.length === 0 && prefs.courses.length === 0) {
    return { error: 'Pick all courses, a branch/semester, or at least one course.' };
  }
  return {
    record: {
      endpoint: sub.endpoint,
      keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth },
      ...prefs,
      updatedAt: new Date().toISOString(),
    },
  };
}

export function matchSubscription(sub, course) {
  const code = String(course?.code ?? '').trim().toUpperCase();
  const courses = Array.isArray(sub?.courses) ? sub.courses : [];
  if (code && courses.includes(code)) return true;
  if (sub?.all) return true;
  const branches = Array.isArray(sub?.branches) ? sub.branches : [];
  const semesters = Array.isArray(sub?.semesters) ? sub.semesters : [];
  if (branches.length === 0 && semesters.length === 0) return false;
  const courseBranches = Array.isArray(course?.branches)
    ? course.branches.map((b) => String(b).trim().toLowerCase())
    : [];
  const courseSem = course?.semester ? String(course.semester).trim().toUpperCase() : '';
  const branchOk = branches.length === 0 || courseBranches.some((b) => branches.includes(b));
  const semOk = semesters.length === 0 || (Boolean(courseSem) && semesters.includes(courseSem));
  return branchOk && semOk;
}

export function buildNotificationForSubscriber(matched) {
  if (matched.length === 1) {
    const c = matched[0];
    const summary = c.text ? `${c.text.charAt(0).toUpperCase()}${c.text.slice(1)}.` : 'Important topics and study priorities are now live.';
    return {
      title: `${c.code} ${c.name} is ready`,
      body: summary,
      url: c.url || `/${c.code}/`,
      tag: `ktupredict-${c.code}`,
    };
  }
  const names = matched.slice(0, 3).map((c) => `${c.code} ${c.name}`).join(', ');
  const extra = matched.length > 3 ? ` + ${matched.length - 3} more` : '';
  return {
    title: `${matched.length} new courses on KTUPredict`,
    body: `${names}${extra}`,
    url: '/news/',
    tag: `ktupredict-batch-${matched[0].code}`,
  };
}

export async function signVapidJwt({ endpoint, vapidPublicKey, vapidPrivateKey, subject = DEFAULT_SUBJECT, nowSec = Math.floor(Date.now() / 1000) }) {
  const pubBytes = b64uDecode(vapidPublicKey);
  if (pubBytes.length !== 65 || pubBytes[0] !== 0x04) throw new Error('Invalid VAPID public key');
  const privBytes = b64uDecode(vapidPrivateKey);
  if (privBytes.length !== 32) throw new Error('Invalid VAPID private key');

  const key = await crypto.subtle.importKey(
    'jwk',
    {
      kty: 'EC',
      crv: 'P-256',
      x: b64uEncode(pubBytes.slice(1, 33)),
      y: b64uEncode(pubBytes.slice(33, 65)),
      d: b64uEncode(privBytes),
    },
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  );

  const audience = new URL(endpoint).origin;
  const header = b64uEncode(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = b64uEncode(enc.encode(JSON.stringify({ aud: audience, exp: nowSec + 12 * 3600, sub: subject })));
  const signingInput = `${header}.${claims}`;
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(signingInput)));
  return `${signingInput}.${b64uEncode(sig)}`;
}

export async function encryptWebPush(subscription, payload) {
  const uaPublicBytes = b64uDecode(subscription.keys.p256dh);
  const authSecret = b64uDecode(subscription.keys.auth);
  const plaintext = enc.encode(typeof payload === 'string' ? payload : JSON.stringify(payload));

  const asKeyPair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPublicBytes = new Uint8Array(await crypto.subtle.exportKey('raw', asKeyPair.publicKey));
  const uaPublicKey = await crypto.subtle.importKey('raw', uaPublicBytes, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const sharedSecret = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaPublicKey }, asKeyPair.privateKey, 256));

  const prkKey = await crypto.subtle.importKey('raw', sharedSecret, 'HKDF', false, ['deriveBits']);
  const webPushInfo = concatBytes(enc.encode('WebPush: info\0'), uaPublicBytes, asPublicBytes);
  const ikm = new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: authSecret, info: webPushInfo },
    prkKey,
    256,
  ));

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const ikmKey = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  const cek = new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt, info: enc.encode('Content-Encoding: aes128gcm\0') },
    ikmKey,
    128,
  ));
  const nonce = new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt, info: enc.encode('Content-Encoding: nonce\0') },
    ikmKey,
    96,
  ));

  const aesKey = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const padded = concatBytes(plaintext, new Uint8Array([2]));
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aesKey, padded));

  const rs = new Uint8Array(4);
  new DataView(rs.buffer).setUint32(0, 4096, false);
  const header = concatBytes(salt, rs, new Uint8Array([asPublicBytes.length]), asPublicBytes);
  return concatBytes(header, ciphertext);
}

export function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

export function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const ba = enc.encode(a);
  const bb = enc.encode(b);
  if (ba.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ba.length; i += 1) diff |= ba[i] ^ bb[i];
  return diff === 0;
}

function isPushConfigured(env) {
  return Boolean(env?.PUSH_SUBSCRIPTIONS && env?.VAPID_PUBLIC_KEY && env?.VAPID_PRIVATE_KEY);
}

export async function listAllKeys(kv, prefix) {
  const keys = [];
  let cursor;
  do {
    const page = await kv.list({ prefix, cursor });
    for (const k of page.keys) keys.push(k.name);
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  return keys;
}

export function normalizeCourseNotifications(rawCourses) {
  return (Array.isArray(rawCourses) ? rawCourses : [])
    .map((c) => ({
      id: String(c?.id ?? c?.code ?? '').trim(),
      code: String(c?.code ?? '').trim().toUpperCase(),
      name: String(c?.name ?? '').trim(),
      text: typeof c?.text === 'string' ? c.text.trim() : '',
      url: typeof c?.url === 'string' && c.url.startsWith('/') ? c.url : '',
      branches: Array.isArray(c?.branches) ? c.branches.map((b) => String(b).trim().toLowerCase()).filter((b) => VALID_BRANCHES.has(b)) : [],
      semester: typeof c?.semester === 'string' && VALID_SEMESTERS.has(c.semester.trim().toUpperCase()) ? c.semester.trim().toUpperCase() : '',
    }))
    .filter((c) => COURSE_CODE_RE.test(c.code) && c.name);
}

export async function handlePush(request, url, env) {
  const path = url.pathname.replace(/\/+$/, '');

  if (path === '/api/push/config') {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD', 'X-Robots-Tag': 'noindex' } });
    }
    const enabled = isPushConfigured(env);
    return json({ enabled, vapidPublicKey: enabled ? env.VAPID_PUBLIC_KEY : null });
  }

  if (path === '/api/push/status') {
    if (request.method !== 'POST') {
      return new Response(null, { status: 405, headers: { Allow: 'POST', 'X-Robots-Tag': 'noindex' } });
    }
    if (!isPushConfigured(env)) return json({ enabled: false, subscribed: false }, 503);
    let body;
    try { body = await request.json(); } catch { return json({ error: 'Invalid JSON.' }, 400); }
    if (!isValidPushEndpoint(body?.endpoint)) return json({ error: 'Invalid endpoint.' }, 400);
    const raw = await env.PUSH_SUBSCRIPTIONS.get(await subscriptionKey(body.endpoint));
    if (!raw) return json({ enabled: true, subscribed: false });
    try {
      const sub = JSON.parse(raw);
      return json({ enabled: true, subscribed: true, ...normalizePrefs(sub) });
    } catch {
      return json({ enabled: true, subscribed: false });
    }
  }

  if (path === '/api/push/subscribe') {
    if (request.method !== 'POST') {
      return new Response(null, { status: 405, headers: { Allow: 'POST', 'X-Robots-Tag': 'noindex' } });
    }
    if (!isPushConfigured(env)) return json({ error: 'Push notifications are not configured.' }, 503);
    let body;
    try { body = await request.json(); } catch { return json({ error: 'Invalid JSON.' }, 400); }
    const { record, error } = validateSubscription(body);
    if (error) return json({ error }, 400);
    await env.PUSH_SUBSCRIPTIONS.put(await subscriptionKey(record.endpoint), JSON.stringify(record));
    return json({ ok: true, ...normalizePrefs(record) });
  }

  if (path === '/api/push/unsubscribe') {
    if (request.method !== 'POST') {
      return new Response(null, { status: 405, headers: { Allow: 'POST', 'X-Robots-Tag': 'noindex' } });
    }
    if (!isPushConfigured(env)) return json({ error: 'Push notifications are not configured.' }, 503);
    let body;
    try { body = await request.json(); } catch { return json({ error: 'Invalid JSON.' }, 400); }
    const endpoint = body?.endpoint ?? body?.subscription?.endpoint;
    if (!isValidPushEndpoint(endpoint)) return json({ error: 'Invalid endpoint.' }, 400);
    await env.PUSH_SUBSCRIPTIONS.delete(await subscriptionKey(endpoint));
    return json({ ok: true });
  }

  if (path === '/api/push/send') {
    if (request.method !== 'POST') {
      return new Response(null, { status: 405, headers: { Allow: 'POST', 'X-Robots-Tag': 'noindex' } });
    }
    if (!isPushConfigured(env) || !env.NOTIFY_API_TOKEN) {
      return json({ error: 'Push sending is not configured.' }, 503);
    }
    const auth = request.headers.get('Authorization') ?? '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
    if (!safeEqual(token, env.NOTIFY_API_TOKEN)) {
      return json({ error: 'Unauthorized.' }, 401);
    }
    let body;
    try { body = await request.json(); } catch { return json({ error: 'Invalid JSON.' }, 400); }
    const force = Boolean(body?.force);
    const incoming = normalizeCourseNotifications(body?.courses);
    if (incoming.length === 0) return json({ error: 'No valid courses provided.' }, 400);

    const coursesToSend = [];
    for (const c of incoming) {
      const sentKey = `sent:${c.id || c.code}`;
      if (!force && await env.PUSH_SUBSCRIPTIONS.get(sentKey)) continue;
      coursesToSend.push(c);
    }
    if (coursesToSend.length === 0) {
      return json({ ok: true, sent: 0, skipped: incoming.length, removed: 0, failed: 0 });
    }

    const keys = await listAllKeys(env.PUSH_SUBSCRIPTIONS, 'sub:');
    let sent = 0;
    let removed = 0;
    let failed = 0;
    let matchedSubscribers = 0;

    for (let i = 0; i < keys.length; i += MAX_SUBSCRIPTIONS_PER_BATCH) {
      const slice = keys.slice(i, i + MAX_SUBSCRIPTIONS_PER_BATCH);
      await Promise.all(slice.map(async (key) => {
        const raw = await env.PUSH_SUBSCRIPTIONS.get(key);
        if (!raw) return;
        let sub;
        try { sub = JSON.parse(raw); } catch { return; }
        const matched = coursesToSend.filter((c) => matchSubscription(sub, c));
        if (matched.length === 0) return;
        matchedSubscribers += 1;

        try {
          const payload = buildNotificationForSubscriber(matched);
          const jwt = await signVapidJwt({
            endpoint: sub.endpoint,
            vapidPublicKey: env.VAPID_PUBLIC_KEY,
            vapidPrivateKey: env.VAPID_PRIVATE_KEY,
            subject: env.VAPID_SUBJECT || DEFAULT_SUBJECT,
          });
          const bodyBytes = await encryptWebPush(sub, payload);
          const res = await fetch(sub.endpoint, {
            method: 'POST',
            headers: {
              Authorization: `vapid t=${jwt}, k=${env.VAPID_PUBLIC_KEY}`,
              'Content-Encoding': 'aes128gcm',
              'Content-Type': 'application/octet-stream',
              TTL: '86400',
              Urgency: 'normal',
            },
            body: bodyBytes,
            signal: AbortSignal.timeout(8000),
          });
          if (res.status === 404 || res.status === 410) {
            await env.PUSH_SUBSCRIPTIONS.delete(key);
            removed += 1;
          } else if (res.ok) {
            sent += 1;
          } else {
            failed += 1;
          }
        } catch {
          failed += 1;
        }
      }));
    }

    for (const c of coursesToSend) {
      await env.PUSH_SUBSCRIPTIONS.put(`sent:${c.id || c.code}`, new Date().toISOString(), { expirationTtl: SENT_TTL_SECONDS });
    }

    return json({ ok: true, courses: coursesToSend.length, matchedSubscribers, sent, removed, failed });
  }

  return json({ error: 'Not found.' }, 404);
}
