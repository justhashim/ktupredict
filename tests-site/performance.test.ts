import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { chromium, type Browser } from 'playwright';
import { DIST, readPage, serveDist } from './helpers.ts';
import type http from 'node:http';

test('hashed /_astro/ files are cached for a year; other files are not', () => {
  const headers = fs.readFileSync(path.join(DIST, '_headers'), 'utf8');
  const rule = headers.match(/^\/_astro\/\*\n((?:[ \t]+.+\n)+)/m);
  assert.ok(rule, '/_astro/* rule present');
  assert.match(rule[1], /Cache-Control: public, max-age=31536000, immutable/);
  assert.equal(headers.match(/immutable/g)?.length, 1, 'only /_astro/ is immutable');
  // Every file in that folder must carry a content hash, or a year-long cache would serve stale copies.
  for (const f of fs.readdirSync(path.join(DIST, '_astro'))) assert.match(f, /\.[\w-]{8}\.\w+$/, f);

  const searchRule = headers.match(/^\/search-index\.json\n((?:[ \t]+.+\n)+)/m);
  assert.ok(searchRule, '/search-index.json rule present');
  assert.match(searchRule[1], /Cache-Control: public, max-age=300, stale-while-revalidate=86400/);

  const globalRule = headers.match(/^\/\*\n((?:[ \t]+.+\n)+)/m);
  assert.ok(globalRule, '/* security headers rule present');
  assert.match(globalRule[1], /X-Content-Type-Options: nosniff/);
  assert.match(globalRule[1], /Referrer-Policy: strict-origin-when-cross-origin/);
  assert.match(globalRule[1], /X-Frame-Options: SAMEORIGIN/);
  assert.match(globalRule[1], /Permissions-Policy:/);
  assert.match(globalRule[1], /Cross-Origin-Opener-Policy: same-origin-allow-popups/);
  assert.match(globalRule[1], /Content-Security-Policy-Report-Only:/);
});

test('pages carry their CSS inline: no render-blocking stylesheet request after the HTML', () => {
  for (const r of ['', 'about', 'PCCST502', 'branch/cse']) {
    const html = readPage(r);
    assert.doesNotMatch(html, /<link[^>]+rel="stylesheet"/, r);
    assert.match(html, /<style>/, r);
  }
});

test('the revise note ships with its first-visit text, as revise.ts would write it', () => {
  assert.match(readPage('PCCST502'), /data-progress-note[^>]*>Start with <a href="#t1"[^>]*>#1 [^<]+<\/a>\.<\/p>/);
});

let browser: Browser;
let server: http.Server;
let base = '';
before(async () => {
  browser = await chromium.launch();
  ({ base, server } = await serveDist());
});
after(async () => { await browser?.close(); server?.close(); });

test('a course page does not shift once its scripts reveal the meter and toggles (CLS)', async () => {
  const page = await browser.newPage({ viewport: { width: 412, height: 915 } });
  try {
    await page.addInitScript(() => {
      (window as any).__cls = 0;
      new PerformanceObserver((list) => {
        for (const e of list.getEntries() as any[]) if (!e.hadRecentInput) (window as any).__cls += e.value;
      }).observe({ type: 'layout-shift', buffered: true });
    });
    // Hold the module scripts back so the page paints before they run, as on a slow phone.
    await page.route('**/_astro/*.js', async (r) => { await new Promise((res) => setTimeout(res, 300)); await r.continue(); });
    await page.goto(`${base}/PCCST502/`, { waitUntil: 'load' });
    await page.locator('[data-progress]:not([hidden])').waitFor();
    await page.locator('[data-focus-start]:not([hidden])').waitFor();
    await page.waitForTimeout(300);
    const cls = await page.evaluate(() => (window as any).__cls as number);
    assert.ok(cls < 0.02, `CLS ${cls}`);
  } finally {
    await page.close();
  }
});

test('the revise meter is visible before any script runs, so LCP does not wait for JS', async () => {
  const page = await browser.newPage({ viewport: { width: 412, height: 915 } });
  try {
    // Astro inlines small module scripts, so strip every module script to see the page before they run.
    await page.route(`${base}/PCCST502/`, async (r) => {
      const html = await (await r.fetch()).text();
      await r.fulfill({ contentType: 'text/html', body: html.replace(/<script type="module"[\s\S]*?<\/script>/g, '') });
    });
    await page.goto(`${base}/PCCST502/`, { waitUntil: 'load' });
    assert.equal(await page.locator('html.js').count(), 1, 'inline head script ran');
    assert.equal(await page.locator('[data-focus-start][hidden]').count(), 1, 'module scripts did not run');
    assert.ok(await page.locator('[data-progress-note]').isVisible(), 'note visible');
    assert.ok(await page.locator('[data-progress-note] a[href="#t1"]').isVisible());
    // buttons that need their script stay invisible but keep their space
    assert.equal(await page.locator('[data-focus-start]').evaluate((b) => getComputedStyle(b).visibility), 'hidden');
  } finally {
    await page.close();
  }
});

test('PostHog does not start until the page has loaded', async () => {
  const src = fs.readFileSync('src/components/PostHog.astro', 'utf8');
  const inline = src.match(/<script is:inline define:vars=\{\{ config \}\}>([\s\S]*?)<\/script>/)?.[1];
  assert.ok(inline, 'inline PostHog script found');
  const config = JSON.stringify({ apiKey: 'phc_test', apiHost: '/ph', uiHost: 'https://eu.posthog.com' });
  const html = `<!doctype html><script>(() => { const config = ${JSON.stringify(config)};${inline}})()</script><p>hi</p><img src="/slow.png">`;

  const page = await browser.newPage();
  const order: string[] = [];
  try {
    await page.route('http://ph.test/', (r) => r.fulfill({ contentType: 'text/html', body: html }));
    await page.route('http://ph.test/slow.png', async (r) => {
      await new Promise((res) => setTimeout(res, 400));
      order.push('slow image');
      await r.fulfill({ status: 204 });
    });
    const started = new Promise<void>((resolve) => page.route('http://ph.test/ph/static/array.js', async (r) => {
      order.push('posthog');
      await r.fulfill({ contentType: 'text/javascript', body: '' });
      resolve();
    }));
    await page.goto('http://ph.test/');
    await started;
    assert.deepEqual(order, ['slow image', 'posthog']);
    assert.equal(await page.evaluate(() => typeof (window as any).posthog?.capture), 'function');
  } finally {
    await page.close();
  }
});

test('PostHog stays off under Global Privacy Control', async () => {
  const src = fs.readFileSync('src/components/PostHog.astro', 'utf8');
  const inline = src.match(/<script is:inline define:vars=\{\{ config \}\}>([\s\S]*?)<\/script>/)![1];
  const config = JSON.stringify({ apiKey: 'phc_test', apiHost: '/ph', uiHost: 'https://eu.posthog.com' });
  const page = await browser.newPage();
  try {
    await page.addInitScript(() => Object.defineProperty(navigator, 'globalPrivacyControl', { value: true }));
    let requested = false;
    await page.route('http://ph.test/ph/**', (r) => { requested = true; return r.abort(); });
    await page.route('http://ph.test/', (r) => r.fulfill({ contentType: 'text/html', body: `<!doctype html><script>(() => { const config = ${JSON.stringify(config)};${inline}})()</script>` }));
    await page.goto('http://ph.test/', { waitUntil: 'load' });
    await page.waitForTimeout(300);
    assert.equal(requested, false);
    assert.equal(await page.evaluate(() => 'posthog' in window), false);
  } finally {
    await page.close();
  }
});

test('returning-user Continue revising renders before first paint with zero CLS', async () => {
  const ctx = await browser.newContext({ viewport: { width: 412, height: 915 } });
  try {
    await ctx.addInitScript(() => {
      localStorage.setItem('ktupredict-progress', JSON.stringify({
        PCCST502: { name: 'Data Structures', total: 20, done: ['t1', 't2'], at: Date.now(), next: { rank: 3, name: 'Trees' } },
      }));
      (window as any).__cls = 0;
      new PerformanceObserver((list) => {
        for (const e of list.getEntries() as any[]) if (!e.hadRecentInput) (window as any).__cls += e.value;
      }).observe({ type: 'layout-shift', buffered: true });
    });
    const page = await ctx.newPage();
    await page.route('**/_astro/*.js', async (r) => { await new Promise((res) => setTimeout(res, 300)); await r.continue(); });
    await page.goto(`${base}/`, { waitUntil: 'load' });
    await page.locator('#continue:not([hidden])').waitFor();
    await page.waitForTimeout(300);
    const cls = await page.evaluate(() => (window as any).__cls as number);
    assert.ok(cls < 0.02, `home returning CLS ${cls}`);
  } finally {
    await ctx.close();
  }
});

test('SearchPalette and SearchBox show immediate skeletons while search-index.json loads', async () => {
  const page = await browser.newPage({ viewport: { width: 412, height: 915 } });
  try {
    await page.route('**/search-index.json', async (r) => {
      await new Promise((res) => setTimeout(res, 350));
      await r.continue();
    });
    await page.goto(`${base}/about/`, { waitUntil: 'domcontentloaded' });
    await page.click('[data-search-open]');
    assert.ok((await page.locator('#palette-list .p-skel').count()) >= 3, 'palette shows skeleton rows immediately');
    await page.locator('#palette-list a.p-row').first().waitFor();
    assert.equal(await page.locator('#palette-list .p-skel').count(), 0);

    // Fresh page for SearchBox (separate navigation without sessionStorage warm cache? clear first)
    await page.evaluate(() => sessionStorage.clear());
    await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
    await page.locator('#search').focus();
    assert.ok((await page.locator('.search .opt-skel').count()) >= 2, 'search box shows skeleton rows immediately');
    await page.locator('.search .opt').first().waitFor();
    assert.equal(await page.locator('.search .opt-skel').count(), 0);
  } finally {
    await page.close();
  }
});

test('pages preload both body and display fonts and deprioritize AdSense', () => {
  const html = readPage('');
  assert.match(html, /geist-latin-wght-normal\.[^"]+\.woff2"[^>]*as="font"/);
  assert.match(html, /archivo-latin-wght-normal\.[^"]+\.woff2"[^>]*as="font"/);
  assert.match(html, /<script[^>]+fetchpriority="low"[^>]+adsbygoogle\.js/);
});
