import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { chromium, type Browser } from 'playwright';
import { DIST, readPage, textOf } from './helpers.ts';

const FORM_BASE = 'https://docs.google.com/forms/d/e/1FAIpQLSdny13r4zzwfQwvKS3qzbtRh9U3YioSrECGkmtzn5M3VX6BYw/viewform';
const TYPES: Record<string, string> = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json' };
let server: http.Server;
let base = '';
let browser: Browser;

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

test('home page has a compact request entry that is closed by default', () => {
  const h = readPage('');
  const m = h.match(/<div class="reqstrip[^>]*id="request"[^>]*>[\s\S]*?<\/details>/);
  assert.ok(m, 'request strip missing');
  assert.match(textOf(m[0]), /Can't find your course\? Request it/);
  assert.ok(!/<details[^>]*\sopen/.test(m[0]), 'strip must start closed');
  assert.ok(m[0].includes('data-mode="request"'));
  // no JS: a plain link to the form is still there
  assert.ok(h.includes(`href="${FORM_BASE}"`));
});

test('picker prefills the form for a not-ready course', async () => {
  const page = await browser.newPage();
  await page.goto(`${base}/`);
  await page.locator('.reqstrip summary').click();
  await page.locator('#request-search').fill('fluid');
  const row = page.locator('#request-search-list a.opt').first();
  await row.waitFor();
  const u = new URL((await row.getAttribute('href')) ?? '');
  assert.equal(u.origin + u.pathname, FORM_BASE);
  assert.equal(u.searchParams.get('entry.1849867850'), 'CE201');
  assert.equal(u.searchParams.get('entry.231251397'), 'Fluid Mechanics');
  assert.equal(u.searchParams.get('entry.1317500550'), 'Civil Engineering');
  assert.equal(await row.getAttribute('target'), '_blank');
  assert.equal(await row.getAttribute('rel'), 'noopener noreferrer');
  await page.close();
});

test('hero search: a not-ready course offers Request beside it', async () => {
  const page = await browser.newPage();
  await page.goto(`${base}/`);
  await page.locator('#search').fill('fluid');
  const req = page.locator('#search-list a.req').first();
  await req.waitFor();
  assert.match((await req.getAttribute('aria-label')) ?? '', /^Request CE201 Fluid Mechanics/);
  const u = new URL((await req.getAttribute('href')) ?? '');
  assert.equal(u.searchParams.get('entry.1849867850'), 'CE201');
  // the course page link is still there
  assert.equal(await page.locator('#search-list a.opt').first().getAttribute('href'), '/CE201/');
  // a ready course gets no Request button
  await page.locator('#search').fill('PCCST502');
  await page.locator('#search-list a.opt').first().waitFor();
  assert.equal(await page.locator('#search-list a.req').count(), 0);
  await page.close();
});

test('hero search: no match offers a request with the typed text', async () => {
  const page = await browser.newPage();
  await page.goto(`${base}/`);
  await page.locator('#search').fill('ZZZ999');
  const req = page.locator('#search-list a.req');
  await req.waitFor();
  assert.equal((await req.textContent())?.trim(), 'Request “ZZZ999”');
  assert.equal(new URL((await req.getAttribute('href')) ?? '').searchParams.get('entry.1849867850'), 'ZZZ999');
  await page.locator('#search').fill('quantum basket weaving');
  await page.waitForFunction(() => document.querySelector('#search-list a.req')?.textContent?.includes('quantum'));
  assert.equal(new URL((await req.getAttribute('href')) ?? '').searchParams.get('entry.231251397'), 'quantum basket weaving');
  await page.close();
});

test('request entry: no horizontal scroll at 360px and 44px targets', async () => {
  const page = await browser.newPage({ viewport: { width: 360, height: 800 } });
  await page.goto(`${base}/`);
  await page.locator('.reqstrip summary').click();
  await page.locator('#request-search').fill('a');
  await page.locator('#request-search-list a').first().waitFor();
  const w = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
  assert.ok(w[0] <= w[1], `scrollWidth ${w[0]} > ${w[1]}`);
  assert.ok((await page.locator('.reqstrip summary').boundingBox())!.height >= 44);
  await page.close();
});
