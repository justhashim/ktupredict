import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import type http from 'node:http';
import { chromium, type Browser, type Page } from 'playwright';
import { FORM } from '../src/site.config.ts';
import { readPage, serveDist, textOf } from './helpers.ts';

const FORM_BASE = FORM.url;
let server: http.Server;
let base = '';
let browser: Browser;

before(async () => {
  ({ base, server } = await serveDist());
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); server?.close(); });

const param = (href: string | null, key: string): string | null => new URL(href ?? '').searchParams.get(key);
const noScroll = (page: Page) => page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);

/** Contrast ratio of two CSS rgb()/rgba() strings. */
const lum = (rgb: string): number => {
  const [r, g, b] = (rgb.match(/[\d.]+/g) ?? ['0', '0', '0']).slice(0, 3).map((v) => {
    const c = Number(v) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string): number => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

test('home page has a compact request entry that is closed by default', () => {
  const h = readPage('');
  const m = h.match(/<div class="reqstrip[^>]*id="request"[^>]*>[\s\S]*?<\/details>/);
  assert.ok(m, 'request strip missing');
  assert.match(textOf(m[0]), /Can't find your course\? Request it/);
  assert.ok(!/<details[^>]*\sopen/.test(m[0]), 'strip must start closed');
  assert.ok(m[0].includes('data-mode="request"'));
  // no JS: one plain link to the form, and no "needs JavaScript" message inside the strip
  assert.ok(m[0].includes(`href="${FORM_BASE}"`));
  assert.ok(!/Search needs JavaScript/.test(m[0]));
});

test('#request opens the strip on load and on hashchange', async () => {
  const page = await browser.newPage();
  await page.goto(`${base}/#request`);
  await page.waitForFunction(() => (document.querySelector('#request details') as HTMLDetailsElement).open);
  await page.goto(`${base}/`);
  assert.equal(await page.locator('#request details').evaluate((d) => (d as HTMLDetailsElement).open), false);
  await page.evaluate(() => { location.hash = '#request'; });
  await page.waitForFunction(() => (document.querySelector('#request details') as HTMLDetailsElement).open);
  await page.close();
});

test('picker prefills the form for a not-ready course', async () => {
  const page = await browser.newPage();
  await page.goto(`${base}/`);
  await page.locator('.reqstrip summary').click();
  await page.locator('#request-search').fill('fluid');
  const row = page.locator('#request-search-list a.opt').first();
  await row.waitFor();
  const href = await row.getAttribute('href');
  assert.equal(new URL(href ?? '').origin + new URL(href ?? '').pathname, FORM_BASE);
  assert.equal(param(href, FORM.code), 'CE201');
  assert.equal(param(href, FORM.name), 'Fluid Mechanics');
  assert.equal(param(href, FORM.branch), 'Civil Engineering');
  assert.equal(await row.getAttribute('target'), '_blank');
  assert.equal(await row.getAttribute('rel'), 'noopener noreferrer');
  assert.ok((await row.boundingBox())!.height >= 44, 'request row under 44px');
  await page.close();
});

test('picker: a ready course links to its course page, not the form', async () => {
  const page = await browser.newPage();
  await page.goto(`${base}/`);
  await page.locator('.reqstrip summary').click();
  await page.locator('#request-search').fill('PCCST502');
  const row = page.locator('#request-search-list a.opt').first();
  await row.waitFor();
  assert.equal(await row.getAttribute('href'), '/PCCST502/');
  assert.equal(await row.getAttribute('target'), null);
  await page.close();
});

test('hero search: a not-ready course links to its page with no Request button', async () => {
  const page = await browser.newPage();
  await page.goto(`${base}/`);
  await page.locator('#search').fill('fluid');
  const row = page.locator('#search-list a.opt').first();
  await row.waitFor();
  assert.equal(await row.getAttribute('href'), '/CE201/');
  assert.match((await row.textContent()) ?? '', /Not ready/);
  assert.equal(await page.locator('#search-list a.req').count(), 0);
  await page.close();
});

test('hero search: no match shows the example and a request row; Enter does not open it', async () => {
  const page = await browser.newPage();
  await page.goto(`${base}/`);
  let popups = 0;
  page.on('popup', () => { popups++; });
  await page.locator('#search').fill('ZZZ999');
  const req = page.locator('#search-list a.req');
  await req.waitFor();
  assert.match((await page.locator('#search-list .empty p').textContent()) ?? '', /No match\. Try the course code, like PCCST503\./);
  assert.equal((await req.textContent())?.trim(), 'Request “ZZZ999”');
  assert.equal(param(await req.getAttribute('href'), FORM.code), 'ZZZ999');
  assert.ok((await req.boundingBox())!.height >= 44);
  // nothing is active, so Enter does nothing
  assert.equal(await page.locator('#search').getAttribute('aria-activedescendant'), null);
  await page.locator('#search').press('Enter');
  await page.waitForTimeout(300);
  assert.equal(popups, 0);
  assert.equal(new URL(page.url()).pathname, '/');
  // arrowing to it and pressing Enter does request
  await page.locator('#search').press('ArrowDown');
  assert.equal(await page.locator('#search').getAttribute('aria-activedescendant'), await req.getAttribute('id'));
  const popup = page.waitForEvent('popup');
  await page.locator('#search').press('Enter');
  assert.ok(new URL((await popup).url()).hostname.length > 0);
  await page.close();
});

test('typed text is encoded, never injected; codes are uppercased; length is capped', async () => {
  const page = await browser.newPage();
  await page.goto(`${base}/`);
  const href = async (q: string): Promise<string> => {
    await page.locator('#search').fill(q);
    await page.waitForFunction((t) => document.querySelector('#search-list a.req')?.textContent?.includes(t.slice(0, 5)), q);
    return (await page.locator('#search-list a.req').getAttribute('href')) ?? '';
  };
  for (const q of ['a&b#c=d', 'http://evil.example/x?y=1&z=2']) {
    const h = await href(q);
    assert.equal(new URL(h).origin, 'https://docs.google.com');
    assert.equal(param(h, FORM.name), q);
    assert.equal(param(h, FORM.code), '');
  }
  assert.equal(param(await href('zz9'), FORM.code), 'ZZ9');
  const long = await href('x'.repeat(300));
  assert.equal(param(long, FORM.name)!.length, 100);
  await page.close();
});

test('option ids are unique and aria-activedescendant points at a visible option in the active box', async () => {
  const page = await browser.newPage();
  await page.goto(`${base}/`);
  await page.locator('.reqstrip summary').click();
  await page.locator('#search').fill('a');
  await page.locator('#search-list a.opt').first().waitFor();
  await page.locator('#request-search').fill('a');
  await page.locator('#request-search-list a.opt').first().waitFor();
  const ids = await page.locator('[id]').evaluateAll((els) => els.map((e) => e.id));
  assert.equal(new Set(ids).size, ids.length, 'duplicate ids on the page');
  for (const input of ['#search', '#request-search']) {
    await page.locator(input).fill('a');
    await page.locator(`${input}-list a`).first().waitFor();
    const ad = await page.locator(input).getAttribute('aria-activedescendant');
    assert.ok(ad, `${input}: no active option`);
    const opt = page.locator(`[id="${ad}"]`);
    assert.equal(await opt.count(), 1);
    assert.equal(await opt.isVisible(), true);
    assert.equal(await page.locator(`${input}-list [id="${ad}"]`).count(), 1, 'active option is in the other box');
  }
  await page.close();
});

test('no horizontal scroll at 360px: picker rows, hero rows and the no-match state', async () => {
  const page = await browser.newPage({ viewport: { width: 360, height: 800 } });
  await page.goto(`${base}/`);
  await page.locator('#search').fill('a');
  await page.locator('#search-list a.opt').first().waitFor();
  let w = await noScroll(page);
  assert.ok(w[0] <= w[1], `hero rows: scrollWidth ${w[0]} > ${w[1]}`);
  await page.locator('#search').fill('ZZZ999 and a very long unmatched course name that keeps going');
  await page.locator('#search-list a.req').waitFor();
  w = await noScroll(page);
  assert.ok(w[0] <= w[1], `no match: scrollWidth ${w[0]} > ${w[1]}`);
  await page.locator('#search').press('Escape');
  await page.locator('.reqstrip summary').click();
  await page.locator('#request-search').fill('a');
  await page.locator('#request-search-list a').first().waitFor();
  w = await noScroll(page);
  assert.ok(w[0] <= w[1], `picker: scrollWidth ${w[0]} > ${w[1]}`);
  assert.ok((await page.locator('.reqstrip summary').boundingBox())!.height >= 44);
  await page.close();
});

test('dark mode: the strip text and request button are readable', async () => {
  const page = await browser.newPage({ colorScheme: 'dark' });
  await page.goto(`${base}/`);
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  for (const sel of ['.reqstrip summary', '.reqstrip .rq']) {
    const fg = await page.locator(sel).first().evaluate((e) => getComputedStyle(e).color);
    assert.ok(contrast(fg, bg) >= 4.5, `${sel} contrast ${contrast(fg, bg).toFixed(2)} on ${bg}`);
  }
  await page.locator('.reqstrip summary').click();
  await page.locator('#request-search').fill('fluid');
  const row = page.locator('#request-search-list a.opt').first();
  await row.waitFor();
  await page.waitForTimeout(300);
  const [fg, rowBg] = await row.evaluate((e) => [getComputedStyle(e).color, getComputedStyle(e.closest('.panel')!).backgroundColor]);
  assert.ok(contrast(fg, rowBg) >= 4.5, `row contrast ${contrast(fg, rowBg).toFixed(2)}`);
  await page.close();
});
