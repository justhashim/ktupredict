import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { chromium, type Browser } from 'playwright';
import { DIST, loadFixture } from './helpers.ts';

const TYPES: Record<string, string> = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.xml': 'application/xml' };
let server: http.Server;
let base = '';
let browser: Browser;
const daa = loadFixture('PCCST502');

before(async () => {
  server = http.createServer((req, res) => {
    const url = decodeURIComponent((req.url ?? '/').split('?')[0]);
    let file = path.join(DIST, url);
    if (!file.startsWith(DIST)) { res.writeHead(403).end(); return; }
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
    if (!fs.existsSync(file)) { res.writeHead(404).end('nf'); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
    res.end(fs.readFileSync(file));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); server?.close(); });

test('no horizontal scroll at 375px, even with hostile long text', async () => {
  const page = await browser.newPage({ viewport: { width: 375, height: 800 } });
  for (const code of ['PCCST502', 'XSS999', 'PCCST501', '']) {
    await page.goto(`${base}/${code}${code ? '/' : ''}`);
    const w = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
    assert.ok(w[0] <= w[1], `${code || 'home'}: scrollWidth ${w[0]} > ${w[1]}`);
  }
  await page.close();
});

test('hostile text never runs script', async () => {
  const page = await browser.newPage();
  let dialog = false;
  page.on('dialog', async (d) => { dialog = true; await d.dismiss(); });
  await page.goto(`${base}/XSS999/`);
  await page.waitForTimeout(200);
  assert.equal(dialog, false);
  assert.equal(await page.locator('main img').count(), 0);
  await page.close();
});

test('checkboxes toggle when localStorage throws', async () => {
  const ctx = await browser.newContext();
  await ctx.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('denied', 'SecurityError'); } });
  });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${base}/PCCST502/`);
  const rows = await page.locator('li.topic').count();
  assert.equal(rows, daa.topics.length);
  await page.locator('#t1 input.done-box').check();
  assert.equal(await page.locator('#t1').getAttribute('class').then((c) => /is-done/.test(c ?? '')), true);
  assert.equal((await page.locator('[data-progress]').textContent())?.trim(), `1 / ${rows} done`);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('done ticks persist across reloads when storage works', async () => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(`${base}/PCCST502/`);
  await page.locator('#t2 input.done-box').check();
  await page.reload();
  assert.equal(await page.locator('#t2 input.done-box').isChecked(), true);
  await ctx.close();
});

test('module filter hides other modules', async () => {
  const page = await browser.newPage();
  await page.goto(`${base}/PCCST502/`);
  await page.locator('button[data-filter="2"]').click();
  const visible = await page.locator('li.topic:visible').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.module));
  assert.ok(visible.length > 0 && visible.every((m) => m === '2'));
  await page.locator('button[data-filter="all"]').click();
  assert.equal(await page.locator('li.topic:visible').count(), daa.topics.length);
  await page.close();
});

test('with JavaScript off every topic shows and no dead controls', async () => {
  const ctx = await browser.newContext({ javaScriptEnabled: false });
  const page = await ctx.newPage();
  await page.goto(`${base}/PCCST502/`);
  assert.equal(await page.locator('li.topic:visible').count(), daa.topics.length);
  assert.equal(await page.locator('[data-filters]').isVisible(), false);
  await ctx.close();
});

test('search finds a course by old code', async () => {
  const page = await browser.newPage();
  await page.goto(`${base}/`);
  await page.locator('#search').fill('cst306');
  await page.locator('.search .results a').first().waitFor();
  assert.match((await page.locator('.search .results a').first().getAttribute('href')) ?? '', /^\/PCCST502\/$/);
  await page.close();
});
