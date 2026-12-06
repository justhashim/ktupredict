import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { chromium, type Browser } from 'playwright';
import type http from 'node:http';
import { DIST, readPage, serveDist, textOf } from './helpers.ts';
import { channelsConfig } from '../src/lib/channels.ts';
import { buildRssXml } from '../src/lib/rss.ts';
import {
  describePushPrefs,
  EMPTY_PUSH_PREFS,
  isCourseAlertActive,
  isSemesterAlertActive,
  normalizePushPrefs,
  toggleCourseAlert,
  toggleSemesterAlert,
} from '../src/lib/push-prefs.ts';
import {
  enrichCourseNotifications,
  findNewCourseItems,
  formatTelegramMessage,
} from '../scripts/notify_new_courses.mjs';

test('RSS feed /rss.xml is generated from news.json with escaped XML and head discovery link', () => {
  const rss = fs.readFileSync(path.join(DIST, 'rss.xml'), 'utf8');
  assert.match(rss, /^<\?xml version="1\.0" encoding="UTF-8"\?>/);
  assert.match(rss, /<rss version="2\.0" xmlns:atom="http:\/\/www\.w3\.org\/2005\/Atom">/);
  assert.match(rss, /<atom:link href="https:\/\/ktupredict\.live\/rss\.xml" rel="self" type="application\/rss\+xml" \/>/);
  assert.match(rss, /<guid isPermaLink="false">2026-12-03-pbcst504<\/guid>/);
  assert.match(rss, /<title>PBCST504 Microcontrollers<\/title>/);
  assert.match(rss, /<category>CSE<\/category>/);
  assert.match(rss, /<category>S5<\/category>/);

  for (const route of ['', 'news', 'PCCST502']) {
    const html = readPage(route);
    assert.match(html, /<link rel="alternate" type="application\/rss\+xml"[^>]+href="\/rss\.xml"/, route);
  }
});

test('buildRssXml escapes XML special characters and orders newest first', () => {
  const xml = buildRssXml(
    [
      { id: 'old', date: '2026-12-01', kind: 'update', text: 'Old & <raw>', url: '/news/' },
      { id: 'new', date: '2026-12-03', kind: 'course', code: 'CS101', name: 'A & B', text: 'topics', url: '/CS101/' },
    ],
    (code) => (code === 'CS101' ? { name: 'Algorithms & Data', branches: ['cse'], semester: 'S3' } : undefined),
    () => null,
  );
  assert.ok(xml.indexOf('<guid isPermaLink="false">new</guid>') < xml.indexOf('<guid isPermaLink="false">old</guid>'));
  assert.ok(xml.includes('CS101 Algorithms &amp; Data'));
  assert.ok(xml.includes('Old &amp; &lt;raw&gt;'));
  assert.ok(!xml.includes('<raw>'));
});

test('channelsConfig validates Telegram and WhatsApp HTTPS URLs only', () => {
  assert.deepEqual(
    channelsConfig('https://t.me/ktupredict', 'https://whatsapp.com/channel/0029Va12345'),
    { telegram: 'https://t.me/ktupredict', whatsapp: 'https://whatsapp.com/channel/0029Va12345' },
  );
  assert.deepEqual(
    channelsConfig('http://t.me/insecure', 'https://evil.example/wa'),
    { telegram: null, whatsapp: null },
  );
  assert.deepEqual(channelsConfig('', undefined), { telegram: null, whatsapp: null });
});

test('push-prefs helpers merge and toggle courses and branch/semesters cleanly', () => {
  const p1 = toggleSemesterAlert(EMPTY_PUSH_PREFS, 'cse', 'S5', true);
  assert.deepEqual(p1, { all: false, branches: ['cse'], semesters: ['S5'], courses: [] });
  assert.equal(isSemesterAlertActive(p1, 'cse', 'S5'), true);
  assert.equal(isSemesterAlertActive(p1, 'ece', 'S5'), false);

  const p2 = toggleCourseAlert(p1, 'pccst501', true);
  assert.deepEqual(p2, { all: false, branches: ['cse'], semesters: ['S5'], courses: ['PCCST501'] });
  assert.equal(isCourseAlertActive(p2, 'PCCST501'), true);
  assert.match(describePushPrefs(p2), /CSE \(S5\) \+ 1 saved course/);

  const p3 = toggleCourseAlert(p2, 'PCCST501', false);
  assert.deepEqual(p3, p1);
  assert.deepEqual(normalizePushPrefs({ branches: ['cse', 'invalid'], semesters: ['S5', 'S9'], courses: ['bad code', 'CS101'] }), {
    all: false,
    branches: ['cse'],
    semesters: ['S5'],
    courses: ['CS101'],
  });
});

test('notify_new_courses detects diff, enriches fixture metadata, and formats Telegram HTML', () => {
  const prev = [{ id: 'a1', date: '2026-12-01', kind: 'course', code: 'OLD101', text: 'topics', url: '/OLD101/' }];
  const next = [
    { id: 'u1', date: '2026-12-03', kind: 'update', text: 'Results updated', url: '/results/' },
    { id: 'n1', date: '2026-12-03', kind: 'course', code: 'PBCST504', name: 'Microcontrollers', text: 'important topics', url: '/PBCST504/' },
    ...prev,
  ];
  const diff = findNewCourseItems(prev, next);
  assert.deepEqual(diff.map((d) => d.code), ['PBCST504']);

  const catalogue = JSON.parse(fs.readFileSync('site-fixtures/catalogue.json', 'utf8'));
  const examDates = { PBCST504: '2026-12-10T09:30:00+05:30' };
  const enriched = enrichCourseNotifications(diff, { catalogue, coursesDir: 'site-fixtures/courses', examDates });
  assert.equal(enriched.length, 1);
  assert.deepEqual(enriched[0].branches, ['cse']);
  assert.equal(enriched[0].semester, 'S5');

  const msg = formatTelegramMessage(enriched[0]);
  assert.match(msg, /<b>PBCST504 — Microcontrollers<\/b>/);
  assert.match(msg, /S5 · CSE/);
  assert.match(msg, /https:\/\/ktupredict\.live\/PBCST504\//);
});

test('notification UI hooks, privacy policy, and sw.js are present in build', () => {
  const home = readPage('');
  assert.ok(home.includes('href="/news/#alerts"'));
  assert.ok(home.includes('href="https://t.me/ktupredict"'));
  assert.ok(home.includes('href="https://whatsapp.com/channel/0029VbEai0a17EmwohI6C52E"'));

  const news = readPage('news');
  assert.ok(news.includes('id="alerts"'));
  assert.ok(news.includes('href="/rss.xml"'));
  assert.ok(news.includes('href="https://t.me/ktupredict"'));
  assert.ok(news.includes('href="https://whatsapp.com/channel/0029VbEai0a17EmwohI6C52E"'));
  assert.ok(news.includes('name="alert-branch"'));
  assert.ok(news.includes('name="alert-sem"'));

  const unready = readPage('PCCST501');
  assert.ok(unready.includes('data-notify-course="PCCST501"'));

  const ready = readPage('PCCST502');
  assert.ok(!ready.includes('data-notify-course='));

  const sem = readPage('branch/cse/2024/s5');
  assert.ok(sem.includes('data-notify-branch="cse"'));
  assert.ok(sem.includes('data-notify-sem="S5"'));

  const privacy = textOf(readPage('privacy'));
  assert.match(privacy, /Course notifications/);
  assert.match(privacy, /push subscription/i);

  assert.ok(fs.existsSync(path.join(DIST, 'sw.js')));
  const headers = fs.readFileSync(path.join(DIST, '_headers'), 'utf8');
  assert.match(headers, /^\/sw\.js\n[ \t]+Cache-Control: public, max-age=0, must-revalidate/m);
});

let browser: Browser;
let server: http.Server;
let base = '';
before(async () => {
  browser = await chromium.launch();
  ({ base, server } = await serveDist());
});
after(async () => { await browser?.close(); server?.close(); });

test('alerts panel and unready course notify button work smoothly with mocked Web Push APIs', async () => {
  const page = await browser.newPage({ viewport: { width: 412, height: 915 } });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));

  const serverSubs = new Map<string, any>();
  await page.route('**/api/push/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/push/config') {
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ enabled: true, vapidPublicKey: 'BP_' + 'A'.repeat(84) }) });
    }
    const body = route.request().postDataJSON() as any;
    if (url.pathname === '/api/push/status') {
      const saved = serverSubs.get(body.endpoint);
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify(saved ? { enabled: true, subscribed: true, ...saved } : { enabled: true, subscribed: false }) });
    }
    if (url.pathname === '/api/push/subscribe') {
      const saved = { all: Boolean(body.all), branches: body.branches ?? [], semesters: body.semesters ?? [], courses: body.courses ?? [] };
      serverSubs.set(body.subscription.endpoint, saved);
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, ...saved }) });
    }
    if (url.pathname === '/api/push/unsubscribe') {
      serverSubs.delete(body.endpoint);
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true }) });
    }
    return route.fulfill({ status: 404 });
  });

  await page.addInitScript(() => {
    const endpoint = 'https://push.example/sub/browser-test-1';
    let activeSub: any = null;
    const makeSub = () => ({
      endpoint,
      toJSON: () => ({ endpoint, keys: { p256dh: 'B' + 'A'.repeat(86), auth: 'A'.repeat(22) } }),
      unsubscribe: async () => { activeSub = null; return true; },
    });
    Object.defineProperty(window, 'Notification', {
      configurable: true,
      value: {
        permission: 'granted',
        requestPermission: async () => 'granted',
      },
    });
    Object.defineProperty(window, 'PushManager', { configurable: true, value: function PushManager() {} });
    const reg = {
      pushManager: {
        getSubscription: async () => activeSub,
        subscribe: async () => { activeSub = makeSub(); return activeSub; },
      },
    };
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        register: async () => reg,
        getRegistration: async () => (activeSub ? reg : undefined),
        ready: Promise.resolve(reg),
      },
    });
  });

  await page.goto(`${base}/news/#alerts`);
  await page.locator('input[name="alert-branch"][value="cse"]').check();
  await page.locator('input[name="alert-sem"][value="S5"]').check();
  await page.locator('[data-alerts-save]').click();
  await page.locator('[data-notify-status]').waitFor({ state: 'visible' });
  assert.match(await page.locator('[data-notify-status]').innerText(), /CSE \(S5\)/);

  // Subscribing to an unready course preserves the branch+semester alert
  await page.goto(`${base}/PCCST501/`);
  const btn = page.locator('[data-notify-course="PCCST501"]');
  await btn.click();
  await page.locator('[data-notify-status]').waitFor({ state: 'visible' });
  assert.match(await btn.innerText(), /Notifying when PCCST501 is ready/);
  assert.deepEqual(serverSubs.get('https://push.example/sub/browser-test-1'), {
    all: false,
    branches: ['cse'],
    semesters: ['S5'],
    courses: ['PCCST501'],
  });

  // Back on /news/, the saved course chip shows up
  await page.goto(`${base}/news/#alerts`);
  assert.ok(await page.locator('[data-alerts-course-list] a[href="/PCCST501/"]').isVisible());
  assert.deepEqual(errors, []);
  await page.close();
});
