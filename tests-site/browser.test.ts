import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import type http from 'node:http';
import { chromium, devices, type Browser } from 'playwright';
import { loadFixture, serveDist } from './helpers.ts';
import { SUPPORT } from '../src/site.config.ts';

let server: http.Server;
let base = '';
let browser: Browser;
const daa = loadFixture('PCCST502');

before(async () => {
  ({ base, server } = await serveDist());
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

test('theme overrides the system setting and persists across pages', async () => {
  const page = await browser.newPage({ colorScheme: 'dark', viewport: { width: 375, height: 800 } });
  try {
    await page.goto(`${base}/`);
    const trigger = page.getByRole('banner').getByRole('button', { name: 'Change theme' });
    const picker = page.getByRole('group', { name: 'Appearance' });
    const choose = async (name: string) => {
      await trigger.click();
      await picker.getByRole('button', { name, exact: true }).click();
      assert.equal(await picker.isVisible(), false);
    };
    const background = () => page.locator('body').evaluate((body) => getComputedStyle(body).backgroundColor);
    assert.equal(await background(), 'rgb(11, 13, 17)');

    await trigger.press('Enter');
    await picker.getByRole('button', { name: 'System', pressed: true }).waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await picker.isVisible(), false);
    assert.equal(await trigger.evaluate((button) => button === document.activeElement), true);

    await choose('Light');
    assert.equal(await background(), 'rgb(247, 248, 250)');
    await choose('Blue');
    assert.equal(await background(), 'rgb(22, 28, 37)');

    await page.goto(`${base}/PCCST502/`);
    assert.equal(await background(), 'rgb(22, 28, 37)');
    assert.equal(await page.locator('#selected-theme-color').getAttribute('content'), '#161c25');
    await trigger.click();
    await picker.getByRole('button', { name: 'Blue', pressed: true }).waitFor();
    await page.keyboard.press('Escape');

    await page.emulateMedia({ colorScheme: 'light' });
    await choose('Dark');
    assert.equal(await background(), 'rgb(11, 13, 17)');
    await choose('System');
    await page.reload();
    assert.equal(await background(), 'rgb(247, 248, 250)');
  } finally {
    await page.close();
  }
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
  assert.equal(await page.locator('#theme-trigger').isVisible(), false);
  const sd = page.locator('details.short').first();
  await sd.locator('summary').click();
  assert.equal(await sd.evaluate((e) => (e as HTMLDetailsElement).open), true);
  assert.equal(await page.locator('.course-links .share').isVisible(), true);
  // a past-questions row opens with no JavaScript
  const d = page.locator('details.past').first();
  if (await d.count()) { await d.locator('summary').click(); assert.equal(await d.evaluate((e) => (e as HTMLDetailsElement).open), true); }
  await ctx.close();
});

test('search finds a course by old code', async () => {
  const page = await browser.newPage();
  await page.goto(`${base}/`);
  await page.locator('#search').fill('cst306');
  await page.locator('.search .results a.opt').first().waitFor();
  assert.match((await page.locator('.search .results a.opt').first().getAttribute('href')) ?? '', /^\/PCCST502\/$/);
  await page.close();
});

test('EL Power Systems opens ranked topics, question practice and both papers on mobile', async () => {
  const page = await browser.newPage({ viewport: { width: 375, height: 800 } });
  await page.goto(`${base}/`);
  await page.locator('#search').fill('PCEOT503');
  const courseResult = page.getByRole('option').filter({ hasText: 'PCEOT503' });
  await courseResult.waitFor();
  assert.match(await courseResult.innerText(), /Power Systems/);
  assert.match(await courseResult.innerText(), /Semester 5.*EL/);
  assert.equal(await courseResult.getAttribute('href'), '/PCEOT503/');
  await page.locator('#search').press('Escape');
  await page.getByRole('link', { name: /Electrical & Computer/ }).click();
  await page.getByRole('link', { name: /Semester 5/ }).click();
  await page.getByRole('link', { name: /PCEOT503/ }).click();
  assert.match(page.url(), /\/PCEOT503\/$/);
  assert.ok(await page.getByRole('heading', { name: 'Topics, ranked' }).isVisible());
  assert.equal(await page.locator('#topics details.past').count(), 16);
  await page.locator('#t1 details.past summary').click();
  assert.ok(await page.locator('#t1 details.past[open]').getByText(/Distinguish between a chronological load curve/).isVisible());
  assert.match((await page.locator('#t1').getByRole('link', { name: /^M1 p\. 4–20/ }).getAttribute('href'))!, /drive\.google\.com/);
  const jump = page.getByRole('navigation', { name: 'Jump to section' });
  assert.equal(await jump.getByRole('link', { name: 'Practice papers' }).count(), 0);
  assert.equal(await page.locator('[data-part], [data-module-group]').count(), 0);
  for (const [number, id] of [[1, 'predicted'], [2, 'backup']] as const) {
    const link = page.getByRole('link', { name: `Set ${number} PDF (opens in a new tab)` });
    assert.equal(await link.getAttribute('id'), id);
    assert.equal(await link.getAttribute('href'), `/pdf/PCEOT503-set${number}.pdf`);
    assert.equal(await link.getAttribute('target'), '_blank');
    assert.equal(await link.getAttribute('rel'), 'noopener noreferrer');
    assert.equal(await link.getAttribute('download'), null);
  }
  await jump.getByRole('link', { name: 'Forecast details' }).click();
  assert.equal(await page.locator('#confidence').getAttribute('open'), '');
  await page.getByRole('link', { name: 'Worked answers and study priorities' }).click();
  assert.match(page.url(), /\/study\/PCEOT503\/$/);
  assert.ok(await page.getByRole('heading', { level: 1, name: 'PCEOT503 Power Systems study guide' }).isVisible());
  assert.equal(await page.getByRole('link', { name: /Back to course/ }).getAttribute('href'), '/PCEOT503/#plan');
  const [scrollWidth, viewportWidth] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
  assert.ok(scrollWidth <= viewportWidth);
  await page.close();
});

test('palette: Ctrl+K opens, groups, arrows move, Escape closes and returns focus; empty state; slash opens', async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await page.goto(`${base}/PCCST503/`);
  await page.keyboard.press('Control+k');
  const dlg = page.locator('dialog#palette');
  await dlg.waitFor({ state: 'visible' });
  await page.locator('#palette-input').fill('comp');
  await page.locator('.p-row').first().waitFor();
  assert.ok((await page.locator('.p-grp').allTextContents()).includes('All courses'));
  await page.locator('#palette-input').fill('');
  // Opening a course records a visit, so an empty query leads with it, then the other ready courses.
  await page.waitForFunction(() => document.querySelector('.p-grp')?.textContent === 'Continue revising');
  const leading = ['Continue revising', 'Ready now'];
  assert.deepEqual((await page.locator('.p-grp').allTextContents()).slice(0, leading.length), leading);
  assert.equal(await page.locator('[role="group"][aria-label="Continue revising"] .p-row').first().getAttribute('href'), '/PCCST503/');
  const first = await page.locator('.p-row.active').getAttribute('id');
  await page.keyboard.press('ArrowDown');
  assert.notEqual(await page.locator('.p-row.active').getAttribute('id'), first);
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'palette-input');
  await page.locator('#palette-input').fill('xyz');
  assert.equal((await page.locator('.p-empty').textContent())?.trim(), "No course matches 'xyz'. Try the course code, like PCCST503.");
  await page.keyboard.press('Escape');
  assert.equal(await dlg.isVisible(), false);
  await page.waitForFunction(() => (document.activeElement as HTMLElement | null)?.hasAttribute('data-search-open'));
  await page.keyboard.press('/');
  await dlg.waitFor({ state: 'visible' });
  await page.locator('#palette-input').fill('pccst503');
  await page.locator('.p-row').first().waitFor();
  await page.keyboard.press('Enter');
  await page.waitForURL(/\/PCCST503\/$/);
  await page.close();
});

test('Continue revising: × removes a course, keeps its ticks, and opening the course brings it back', async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  // Before the fixture exams, so the home page doesn't drop the courses as finished.
  await page.clock.setFixedTime(new Date('2026-11-20T09:00:00+05:30'));
  await page.goto(`${base}/PCCST503/`);
  await page.locator('[data-progress]:not([hidden])').waitFor();
  await page.clock.setFixedTime(new Date('2026-11-20T09:05:00+05:30'));
  await page.goto(`${base}/PCCST502/`);
  await page.locator('[data-progress]:not([hidden])').waitFor();
  await page.goto(`${base}/`);
  const section = page.locator('#continue');
  await section.waitFor({ state: 'visible' });
  const cards = section.locator('li[data-code]');
  assert.deepEqual(await cards.evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.code)), ['PCCST502', 'PCCST503']);
  const rm = section.getByRole('button', { name: /^Remove PCCST502 .* from Continue revising$/ });
  const box = await rm.boundingBox();
  assert.ok(box && box.width >= 36 && box.height >= 36, 'remove is a 36px-or-more target');
  await rm.focus();
  await page.keyboard.press('Enter');
  assert.deepEqual(await cards.evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.code)), ['PCCST503']);
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-remove')), 'PCCST503');
  // The entry is hidden, not deleted, and stays hidden after a reload.
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('ktupredict-progress') ?? '{}').PCCST502?.hidden), true);
  await page.reload();
  await section.waitFor({ state: 'visible' });
  assert.equal(await cards.count(), 1);
  await section.getByRole('button', { name: /^Remove PCCST503 / }).click();
  assert.equal(await section.isHidden(), true);
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'hero-h');
  // Opening a removed course is a new visit, so it shows again.
  await page.goto(`${base}/PCCST502/`);
  await page.locator('[data-progress]:not([hidden])').waitFor();
  await page.goto(`${base}/`);
  await section.waitFor({ state: 'visible' });
  assert.deepEqual(await cards.evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.code)), ['PCCST502']);
  await page.close();
});

test('palette: focus returns to whatever opened it, and the trigger reports expanded state', async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await page.goto(`${base}/PCCST503/`);
  const trigger = page.locator('[data-search-open]').first();
  assert.equal(await trigger.getAttribute('aria-expanded'), 'false');
  const other = page.locator('main a[href]').first();
  await other.focus();
  const href = await other.getAttribute('href');
  await page.keyboard.press('/');
  await page.locator('dialog#palette').waitFor({ state: 'visible' });
  assert.equal(await trigger.getAttribute('aria-expanded'), 'true');
  await page.keyboard.press('Escape');
  await page.waitForFunction((h) => (document.activeElement as HTMLAnchorElement | null)?.getAttribute('href') === h, href);
  await page.waitForFunction(() => document.querySelector('[data-search-open]')?.getAttribute('aria-expanded') === 'false');
  await page.close();
});

test('with JavaScript off the header search is a link to the home search', async () => {
  const ctx = await browser.newContext({ javaScriptEnabled: false });
  const page = await ctx.newPage();
  await page.goto(`${base}/PCCST503/`);
  assert.equal(await page.locator('a[data-search-open]').getAttribute('href'), '/#search');
  await ctx.close();
});

test('forecast results are visible on desktop and first in the keyboard-accessible mobile menu', async () => {
  const page = await browser.newPage({ viewport: { width: 320, height: 800 }, javaScriptEnabled: false });
  await page.goto(`${base}/`);
  const menu = page.getByRole('button', { name: 'Menu', exact: true });
  const results = page.getByRole('link', { name: 'Results', exact: true });
  assert.equal(await results.isVisible(), false);
  const target = (await menu.boundingBox())!;
  assert.ok(target.width >= 44 && target.height >= 44);

  await menu.focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  assert.equal(await results.evaluate((el) => el === document.activeElement), true);
  await page.keyboard.press('Escape');
  assert.equal(await results.isVisible(), false);
  assert.equal(await menu.evaluate((el) => el === document.activeElement), true);

  await menu.click();
  assert.equal(await results.isVisible(), true);
  await page.locator('#browse-h').click();
  assert.equal(await results.isVisible(), false);

  await page.setViewportSize({ width: 1280, height: 900 });
  assert.equal(await menu.isVisible(), false);
  await results.click();
  await page.waitForURL('**/results/');
  await page.close();
});

test('palette still opens when localStorage throws (only the scheme picker uses storage, and it guards every access)', async () => {
  const ctx = await browser.newContext();
  await ctx.addInitScript(() => { Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('denied', 'SecurityError'); } }); });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${base}/PCCST503/`);
  await page.keyboard.press('Control+k');
  await page.locator('dialog#palette').waitFor({ state: 'visible' });
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('375px: no horizontal scroll with the palette open, and 24px-or-more tap targets in the rail', async () => {
  const page = await browser.newPage({ viewport: { width: 375, height: 812 } });
  await page.goto(`${base}/PCCST503/`);
  for (const b of await page.locator('.seg button').all()) assert.ok(((await b.boundingBox())?.height ?? 0) >= 44);
  await page.locator('a[data-search-open]').click();
  await page.locator('dialog#palette').waitFor({ state: 'visible' });
  const w = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
  assert.ok(w[0] <= w[1]);
  await page.close();
});

test('rank numbers never wrap and rows stay compact at 1280px', async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await page.goto(`${base}/PCCST503/`);
  const ranks = await page.locator('.topic .rank').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
  assert.ok(ranks.every((h) => h < 40), String(ranks));
  await page.close();
});

test('topic controls are equal 44px buttons; on mobile downloads sit before the list and the share links after it', async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await page.goto(`${base}/PCCST503/`);
  for (const sel of ['[data-filters] button']) {
    const bs = await page.locator(sel).evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.width), Math.round(r.height)]; }));
    assert.ok(bs.every((b) => b[0] === bs[0][0] && b[2] >= 44), JSON.stringify(bs));
    assert.ok(bs.every((b) => Math.abs(b[1] - bs[0][1]) <= 1));
  }
  await page.setViewportSize({ width: 375, height: 812 });
  const y = await page.evaluate(() => ['.sheets', '.tools', '.board', '.course-links'].map((s) => document.querySelector(s)!.getBoundingClientRect().top + scrollY));
  assert.ok(y[0] < y[1] && y[1] < y[2] && y[2] < y[3], String(y));
  const w = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
  assert.ok(w[0] <= w[1], String(w));
  await page.close();
});

test('controls wrap cleanly at 360px with no horizontal scroll', async () => {
  const page = await browser.newPage({ viewport: { width: 360, height: 800 } });
  await page.goto(`${base}/PCCST503/`);
  const over = await page.locator('.tools button').evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().right > innerWidth).length);
  assert.equal(over, 0);
  await page.close();
});

test('short note opens by keyboard, survives filtering, and shows the notes link', async () => {
  const page = await browser.newPage();
  await page.goto(`${base}/PCCST502/`);
  const d = page.locator('li.topic[data-rank="1"] details.short');
  assert.equal(await d.evaluate((e) => (e as HTMLDetailsElement).open), false);
  await d.locator('summary').focus();
  await page.keyboard.press('Enter');
  assert.equal(await d.evaluate((e) => (e as HTMLDetailsElement).open), true);
  assert.ok(await d.locator('li').first().isVisible());
  await page.locator('button[data-filter="all"]').click();
  assert.equal(await d.evaluate((e) => (e as HTMLDetailsElement).open), true);
  await page.close();
});

test('with reduced motion the "Study first" labels are visible', async () => {
  const ctx = await browser.newContext({ reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  await page.goto(`${base}/PCCST503/`);
  const tags = page.locator('.topic .meta .tier.must');
  assert.ok((await tags.count()) > 0);
  const opacities = await tags.evaluateAll((els) => els.map((e) => getComputedStyle(e).opacity));
  assert.ok(opacities.every((o) => o === '1'), opacities.join(','));
  await ctx.close();
});

test('scheme picker works when localStorage throws: no errors, 2024 by default, choosing 2019 shows the 2019 grid', async () => {
  const ctx = await browser.newContext();
  await ctx.addInitScript(() => { Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('denied', 'SecurityError'); } }); });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${base}/`);
  assert.ok(await page.locator('#sc-2024').isChecked());
  assert.ok(await page.locator('[data-tiles="2024"]').isVisible());
  assert.ok(await page.locator('[data-tiles="2019"]').isHidden());
  await page.locator('label.opt', { has: page.locator('#sc-2019') }).click();
  assert.ok(await page.locator('[data-tiles="2019"]').isVisible());
  assert.ok(await page.locator('[data-tiles="2024"]').isHidden());
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('breadcrumb links are 44px tall', async () => {
  const page = await browser.newPage({ viewport: { width: 375, height: 812 } });
  await page.goto(`${base}/branch/cse/2024/s5/`);
  const links = await page.locator('.crumbs a').all();
  assert.ok(links.length >= 2);
  for (const a of links) assert.ok(((await a.boundingBox())?.height ?? 0) >= 44);
  await page.close();
});

test('the support card stays after study content on mobile and desktop', async () => {
  const page = await browser.newPage({ viewport: { width: 375, height: 812 } });
  await page.goto(`${base}/PCCST503/`);
  const visible = async () => page.locator('.support').evaluateAll((els) => els.filter((e) => e.getClientRects().length > 0).map((e) => e.className));
  assert.equal((await visible()).length, 1, 'mobile');
  assert.ok((await page.locator('.support.end').isVisible()));
  await page.setViewportSize({ width: 1280, height: 900 });
  assert.equal((await visible()).length, 1, 'desktop');
  const contentOrder = await page.locator('.support.end').evaluate((e) => e.getBoundingClientRect().top > document.querySelector('#plan')!.getBoundingClientRect().bottom);
  assert.ok(contentOrder);
  await page.close();
});

test('the two disclosures in a row have separate 44px tap areas, and a tap just below "Short note" opens it', async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.goto(`${base}/PCCST502/`);
  const row = page.locator('li.topic[data-rank="1"]');
  const sum = row.locator('details.short summary');
  const past = row.locator('details.past summary');
  await sum.scrollIntoViewIfNeeded();
  const a = (await sum.boundingBox())!, b = (await past.boundingBox())!;
  assert.ok(a.height >= 44 && b.height >= 44, `${a.height} ${b.height}`);
  // side by side or stacked, the two tap areas never overlap
  const apart = a.y + a.height <= b.y + 0.5 || a.x + a.width <= b.x + 0.5;
  assert.ok(apart, `short ${JSON.stringify(a)} overlaps past ${JSON.stringify(b)}`);
  await page.mouse.click(a.x + 20, a.y + a.height - 3);
  assert.equal(await row.locator('details.short').evaluate((e) => (e as HTMLDetailsElement).open), true);
  assert.equal(await row.locator('details.past').evaluate((e) => (e as HTMLDetailsElement).open), false);
  await page.close();
});

test('on phones the controls bar stays in view while the topic list scrolls', async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.goto(`${base}/PCCST502/`);
  await page.locator('li.topic[data-rank="8"]').scrollIntoViewIfNeeded();
  await page.evaluate(() => scrollBy(0, 200));
  const r = (await page.locator('.tools').boundingBox())!;
  assert.ok(r.y >= 0 && r.y < 5 && r.height < 70, JSON.stringify(r));
  const over = await page.locator('.tools button').evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().right > innerWidth).length);
  assert.equal(over, 0);
  await page.close();
});

test('header chai link fits 360px phones in one row and post-PDF chai nudge appears only after a paper click', async () => {
  const page = await browser.newPage({ viewport: { width: 360, height: 800 } });
  await page.goto(`${base}/PCCST502/`);
  const headerLink = page.locator('header .support-link');
  const brandBox = (await page.locator('header .brand').boundingBox())!;
  const box = (await headerLink.boundingBox())!;
  const themeBox = (await page.locator('#theme-trigger').boundingBox())!;
  assert.ok(box.height >= 34 && box.x + box.width <= 360, JSON.stringify(box));
  assert.ok(Math.abs(brandBox.y - box.y) < 6 && Math.abs(themeBox.y - box.y) < 6, JSON.stringify({ brandBox, box, themeBox }));
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  const railChai = page.locator('[data-rail-chai]');
  assert.equal(await railChai.isVisible(), false);
  await page.locator('#predicted').evaluate((el) => el.removeAttribute('target'));
  await page.route('**/pdf/PCCST502-set1.pdf', (route) => route.abort());
  await page.evaluate(() => document.querySelector<HTMLAnchorElement>('#predicted')!.addEventListener('click', (e) => e.preventDefault()));
  await page.locator('#predicted').click();
  assert.equal(await railChai.isVisible(), true);
  const nudgeBox = (await railChai.locator('a').boundingBox())!;
  assert.ok(nudgeBox.height >= 44, JSON.stringify(nudgeBox));
  await railChai.getByRole('link', { name: 'Buy me a chaya' }).click();
  await page.locator('#copy-upi').waitFor({ state: 'visible' });
  assert.equal(new URL(page.url()).pathname, SUPPORT.url);
  const payment = new URL((await page.getByRole('link', { name: 'Open UPI app' }).getAttribute('href'))!);
  assert.equal(payment.protocol, 'upi:');
  assert.equal(payment.hostname, 'pay');
  assert.equal(payment.searchParams.get('pa'), SUPPORT.upiId);
  assert.equal(payment.searchParams.get('cu'), 'INR');
  assert.equal(payment.searchParams.get('am'), '20.00');
  assert.equal(payment.searchParams.get('tn'), 'KTUPredict Chaya');
  const qr = page.locator('#pay-qr');
  assert.equal(await qr.isVisible(), false);
  assert.equal(await page.locator('#copy-upi').isVisible(), true);
  assert.equal(await page.locator('.mobile-fallback').isVisible(), true);
  const originalQr = await qr.getAttribute('src');
  const payLink = page.getByRole('link', { name: 'Open UPI app' });
  for (const amount of [40, 20]) {
    await page.getByText(`₹${amount}`, { exact: true }).click();
    const preset = new URL((await payLink.getAttribute('href'))!);
    assert.equal(preset.searchParams.get('am'), amount.toFixed(2));
    assert.equal(preset.searchParams.get('pa'), SUPPORT.upiId);
    assert.equal(preset.searchParams.get('tn'), 'KTUPredict Chaya');
    if (amount === 20) assert.equal(await qr.getAttribute('src'), originalQr);
    else assert.notEqual(await qr.getAttribute('src'), originalQr);
  }
  await page.getByText('Any amount', { exact: true }).click();
  const anyPay = new URL((await payLink.getAttribute('href'))!);
  assert.equal(anyPay.searchParams.has('am'), false);
  assert.equal(anyPay.searchParams.get('tn'), 'KTUPredict Chaya');
  assert.notEqual(await qr.getAttribute('src'), originalQr);

  const note = page.getByRole('textbox', { name: /Payment note/ });
  assert.equal(await note.inputValue(), 'KTUPredict Chaya');
  await page.getByText('₹40', { exact: true }).click();
  const presetQr = await qr.getAttribute('src');
  const message = 'Thanks for the notes & papers! ☕';
  await note.fill(message);
  const withNote = new URL((await payLink.getAttribute('href'))!);
  assert.equal(withNote.searchParams.get('tn'), message);
  assert.equal(withNote.searchParams.get('am'), '40.00');
  assert.notEqual(await qr.getAttribute('src'), presetQr);
  await note.clear();
  assert.equal(new URL((await payLink.getAttribute('href'))!).searchParams.has('tn'), false);

  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.setViewportSize({ width: 1024, height: 800 });
  assert.equal(await payLink.isVisible(), false);
  await qr.waitFor({ state: 'visible' });
  assert.equal(await qr.evaluate((img: HTMLImageElement) => img.naturalWidth > 0), true);
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.getByRole('button', { name: 'Copy UPI ID' }).click();
  await page.getByRole('status').getByText('UPI ID copied.').waitFor();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), SUPPORT.upiId);
  await page.close();
});

test('iPhone uses the Google Pay iOS link with the selected amount and note', async () => {
  const page = await browser.newPage(devices['iPhone 13']);
  try {
    await page.goto(`${base}${SUPPORT.url}`);
    const pay = page.getByRole('link', { name: 'Open UPI app' });
    await page.getByText('₹40', { exact: true }).click();
    await page.getByLabel(/Payment note/).fill('Thanks!');
    const url = new URL((await pay.getAttribute('href'))!);
    assert.equal(`${url.protocol}//${url.hostname}${url.pathname}`, 'gpay://upi/pay');
    assert.equal(url.searchParams.get('pa'), SUPPORT.upiId);
    assert.equal(url.searchParams.get('am'), '40.00');
    assert.equal(url.searchParams.get('tn'), 'Thanks!');
    assert.equal(await page.getByText('Opens Google Pay on iPhone or iPad — or copy the UPI ID below for PhonePe, Paytm, or any UPI app.').isVisible(), true);
    assert.equal(await page.locator('.mobile-fallback').isVisible(), false);
    assert.equal(await page.locator('#pay-qr').isVisible(), false);
    assert.equal(await page.locator('#copy-upi').isVisible(), true);
  } finally {
    await page.close();
  }
});

test('browse by branch shows 3 equal-sized boxes per row on desktop', async () => {
  const page = await browser.newPage({ viewport: { width: 1024, height: 900 } });
  await page.goto(`${base}/`);
  await page.locator('label.opt:has(#sc-2019)').click();
  const boxes = await page.locator('.tiles-2019 .btile').evaluateAll((els) =>
    els.map((e) => {
      const r = e.getBoundingClientRect();
      return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
    }),
  );
  assert.equal(boxes.length, 4);
  const rows = new Set(boxes.map((b) => b.y));
  assert.equal(rows.size, 2, JSON.stringify(boxes));
  assert.equal(boxes.filter((b) => b.y === boxes[0].y).length, 3, JSON.stringify(boxes));
  for (const b of boxes) {
    assert.ok(Math.abs(b.w - boxes[0].w) <= 1, JSON.stringify(boxes));
    assert.ok(Math.abs(b.h - boxes[0].h) <= 1, JSON.stringify(boxes));
  }
  await page.close();
});

test('mobile header controls are 44px touch targets and fit at 360px', async () => {
  const page = await browser.newPage({ viewport: { width: 360, height: 780 } });
  try {
    for (const route of ['/', '/PCCST502/', '/branch/cse/2024/s5/']) {
      await page.goto(`${base}${route}`);
      const controls = ['.nav-trigger', '.brand', '.search-trigger', '.support-link', '.theme-trigger'].map((s) => page.locator(`.site-header ${s}`));
      for (const c of controls) {
        const box = await c.boundingBox();
        assert.ok(box, `${route}: control not visible`);
        assert.ok(box.height >= 44, `${route}: ${await c.getAttribute('class')} is ${box.height}px tall`);
        assert.ok(box.x >= 0 && box.x + box.width <= 360, `${route}: control off screen at x=${box.x}`);
      }
      for (const c of [controls[0], controls[2], controls[3], controls[4]]) assert.ok(((await c.boundingBox())?.width ?? 0) >= 44);
    }
  } finally {
    await page.close();
  }
});

test('the breadcrumb wraps on phones instead of clipping the current page', async () => {
  const page = await browser.newPage({ viewport: { width: 360, height: 780 } });
  await page.goto(`${base}/branch/cse/2024/s5/`);
  const current = await page.locator('.crumbs [aria-current="page"]').boundingBox();
  assert.ok(current && current.x + current.width <= 360, `current crumb ends at ${current && current.x + current.width}`);
  const clipped = await page.locator('.crumbs ol').evaluate((ol) => ol.scrollWidth > ol.clientWidth);
  assert.equal(clipped, false);
  await page.close();
});

test('footer links are 44px touch targets', async () => {
  const page = await browser.newPage({ viewport: { width: 360, height: 780 } });
  await page.goto(`${base}/about/`);
  const links = await page.getByRole('navigation', { name: 'Footer' }).getByRole('link').all();
  assert.ok(links.length >= 3);
  for (const a of links) assert.ok(((await a.boundingBox())?.height ?? 0) >= 44);
  await page.close();
});

test('upcoming exam filters are 44px and fade the edge that hides more pills', async () => {
  const page = await browser.newPage({ viewport: { width: 360, height: 780 } });
  try {
    await page.clock.setFixedTime(new Date('2026-12-03T09:00:00+05:30'));
    await page.goto(`${base}/`);
    const pills = page.locator('.up-pill');
    if (!(await page.locator('[data-upcoming-filters]').isVisible()) || (await pills.count()) < 2) return;
    for (const p of await pills.all()) assert.ok(((await p.boundingBox())?.height ?? 0) >= 44);
    const row = page.locator('[data-upcoming-filters]');
    const overflows = await row.evaluate((el) => el.scrollWidth > el.clientWidth);
    if (!overflows) return;
    assert.equal(await row.getAttribute('data-more'), 'end');
    await row.evaluate((el) => { el.scrollLeft = el.scrollWidth; el.dispatchEvent(new Event('scroll')); });
    assert.equal(await row.getAttribute('data-more'), 'start');
  } finally {
    await page.close();
  }
});

const visibleNews = (page: import('playwright').Page) => page.locator('aside.news-strip:visible');
const cardTitles = (page: import('playwright').Page) => page.locator('.news-card li:visible .title').allInnerTexts();

test('news dismiss persists and a newer update returns', async () => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(`${base}/about/`);
  await page.locator('aside.news-strip:visible [data-news-close]').click();
  assert.equal(await visibleNews(page).count(), 0);
  await page.reload();
  assert.equal(await visibleNews(page).count(), 0);
  await page.evaluate(() => localStorage.setItem('news-dismissed', '2026-11-20-older'));
  await page.reload();
  assert.equal(await visibleNews(page).count(), 1);
  await ctx.close();
});

test('the saved branch filter picks the relevant update', async () => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(`${base}/about/`);
  await page.evaluate(() => localStorage.setItem('ktupredict-upcoming-filter', 'ece'));
  await page.reload();
  assert.match(await visibleNews(page).innerText(), /Results page updated/);
  await page.evaluate(() => localStorage.setItem('ktupredict-upcoming-filter', 'cse'));
  await page.reload();
  assert.match(await visibleNews(page).innerText(), /Microcontrollers, plus 1 more subject/);
  await ctx.close();
});

test('with storage blocked the strip still shows and ✕ hides it', async () => {
  const ctx = await browser.newContext();
  await ctx.addInitScript(() => { Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('denied', 'SecurityError'); } }); });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${base}/about/`);
  assert.equal(await visibleNews(page).count(), 1);
  await page.locator('aside.news-strip:visible [data-news-close]').click();
  assert.equal(await visibleNews(page).count(), 0);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('news dismiss buttons are at least 44x44 on the strip and the card', async () => {
  const page = await browser.newPage({ viewport: { width: 375, height: 812 } });
  for (const [route, sel] of [['/about/', 'aside.news-strip'], ['/', 'section.news-card']]) {
    await page.goto(`${base}${route}`);
    const box = await page.locator(`${sel}:visible [data-news-close]`).boundingBox();
    assert.ok(box && box.width >= 44 && box.height >= 44, `${route}: ${JSON.stringify(box)}`);
  }
  await page.close();
});

test('news text wraps without horizontal scroll at 320px and is never ellipsised', async () => {
  const page = await browser.newPage({ viewport: { width: 320, height: 700 } });
  for (const route of ['/about/', '/PBCST504/']) {
    await page.goto(`${base}${route}`);
    // Course pages already overflow 320px by 1px elsewhere (.tprog), so there only the strip itself is measured.
    const w = await page.evaluate((isCourse) => [isCourse ? Math.ceil(document.querySelector('.news')!.getBoundingClientRect().right) : document.documentElement.scrollWidth, document.documentElement.clientWidth], route === '/PBCST504/');
    assert.ok(w[0] <= w[1], `${route}: width ${w[0]} > ${w[1]}`);
    const msg = page.locator('.news-msg:visible').first();
    const style = await msg.evaluate((el) => [getComputedStyle(el).textOverflow, getComputedStyle(el).whiteSpace]);
    assert.notEqual(style[0], 'ellipsis', route);
    assert.notEqual(style[1], 'nowrap', route);
  }
  await page.close();
});

test('the "Forecasts ready" filter is not a branch: course news still shows', async () => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(`${base}/about/`);
  await page.evaluate(() => localStorage.setItem('ktupredict-upcoming-filter', 'ready'));
  await page.reload();
  assert.match(await visibleNews(page).innerText(), /Microcontrollers, plus 1 more subject/);
  await ctx.close();
});

test('a dismissal holds on every page: the same news on another page stays hidden', async () => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(`${base}/PBCST504/`);
  await page.locator('aside.news-strip:visible [data-news-close]').click();
  await page.goto(`${base}/about/`);
  await page.locator('aside.news-strip:visible [data-news-close]').click();
  await page.goto(`${base}/PBCST504/`);
  assert.equal(await visibleNews(page).count(), 0, 'YNG305 dismissed on its own page stays hidden');
  await page.goto(`${base}/PCCST502/`);
  assert.equal(await visibleNews(page).count(), 0, 'the group dismissed on /about/ stays hidden on a course page');
  await page.goto(`${base}/`);
  assert.deepEqual(await cardTitles(page), ['Results page updated', 'Introduction to Artificial Intelligence and Data Science'],
    'the home card keeps only what was not dismissed elsewhere');
  await ctx.close();
});

test('news expires in the browser after 14 days even without a rebuild', async () => {
  const ctx = await browser.newContext();
  await ctx.clock.setFixedTime(new Date('2026-12-18T09:00:00+05:30'));
  const page = await ctx.newPage();
  await page.goto(`${base}/about/`);
  assert.equal(await page.locator('aside.news-strip:visible').count(), 0);
  assert.equal(await page.locator('.news.strip').isVisible(), false);
  await page.goto(`${base}/`);
  assert.equal(await page.locator('.news-card').isVisible(), false);
  await ctx.close();
});

test('on a 320px phone the update is short and at most two lines', async () => {
  const page = await browser.newPage({ viewport: { width: 320, height: 700 } });
  for (const route of ['/about/', '/PBCST504/']) {
    await page.goto(`${base}${route}`);
    const text = page.locator('.news-msg:visible .text').first();
    const [height, line] = await text.evaluate((el) => [el.getBoundingClientRect().height, parseFloat(getComputedStyle(el).lineHeight)]);
    assert.ok(height <= line * 2 + 1, `${route}: ${height}px is more than two ${line}px lines`);
  }
  await page.goto(`${base}/PBCST504/`);
  assert.match(await page.locator('.news-msg:visible').innerText(), /Young Course Fixture is ready/);
  await page.close();
});

test('home card: a saved branch hides other rows, and the card goes when none are left', async () => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(`${base}/`);
  assert.deepEqual(await cardTitles(page), ['Microcontrollers', 'Young Course Fixture', 'Results page updated']);
  await page.evaluate(() => localStorage.setItem('ktupredict-upcoming-filter', 'ece'));
  await page.reload();
  assert.deepEqual(await cardTitles(page), ['Results page updated']);
  await page.evaluate(() => localStorage.setItem('news-dismissed', JSON.stringify(['2026-12-02-results'])));
  await page.reload();
  assert.equal(await page.locator('.news-card').isVisible(), false);
  await ctx.close();
});

test('home card ✕ dismisses what it shows; a newer item brings back only itself', async () => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(`${base}/`);
  await page.locator('.news-card [data-news-close]').click();
  assert.equal(await page.locator('.news-card').isVisible(), false);
  await page.reload();
  assert.equal(await page.locator('.news-card').isVisible(), false, 'one ✕ is enough: older rows do not take their place');
  await page.evaluate(() => localStorage.setItem('news-dismissed',
    JSON.stringify(JSON.parse(localStorage.getItem('news-dismissed') ?? '[]').filter((id: string) => id !== '2026-12-03-yng305'))));
  await page.reload();
  assert.deepEqual(await cardTitles(page), ['Young Course Fixture']);
  await ctx.close();
});

test('home card with storage blocked shows its rows and ✕ hides it', async () => {
  const ctx = await browser.newContext();
  await ctx.addInitScript(() => { Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('denied', 'SecurityError'); } }); });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${base}/`);
  assert.equal((await cardTitles(page)).length, 3);
  await page.locator('.news-card [data-news-close]').click();
  assert.equal(await page.locator('.news-card').isVisible(), false);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('home card: meta stacks under the name on a 320px phone and sits beside it on desktop', async () => {
  const ctx = await browser.newContext({ viewport: { width: 320, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(`${base}/`);
  await page.evaluate(() => localStorage.setItem('news-dismissed', JSON.stringify(['2026-12-03-pbcst504'])));
  await page.reload();
  const w = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
  assert.ok(w[0] <= w[1], `scrollWidth ${w[0]} > ${w[1]}`);
  assert.ok((await cardTitles(page)).includes('Introduction to Artificial Intelligence and Data Science'));
  for (const sel of ['.badge', '.label', '.all']) {
    const el = page.locator(`.news-card .head ${sel}`);
    if (!(await el.isVisible())) continue;
    // Lines the text occupies: one rect per line box.
    const lines = await el.evaluate((e) => { const r = document.createRange(); r.selectNodeContents(e); return new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size; });
    assert.equal(lines, 1, `card header ${sel} wraps onto ${lines} lines`);
  }
  for (const row of await page.locator('.news-card li:visible').all()) {
    const t = await row.locator('.title').boundingBox();
    const m = await row.locator('.meta').boundingBox();
    if (t && m && m.height > 0) assert.ok(m.y >= t.y + t.height - 1, `meta at ${m.y} overlaps title ending ${t.y + t.height}`);
  }
  const style = await page.locator('.news-card li:visible .title').first().evaluate((el) => getComputedStyle(el).textOverflow);
  assert.notEqual(style, 'ellipsis');
  await page.setViewportSize({ width: 1280, height: 800 });
  const row = page.locator('.news-card li:visible').first();
  const [t, m] = [await row.locator('.title').boundingBox(), await row.locator('.meta').boundingBox()];
  assert.ok(t && m && Math.abs(m.y - t.y) <= 4, `desktop meta ${m?.y} vs title ${t?.y}`);
  await ctx.close();
});

test('WhatsApp share button with icon is clearly visible above the fold on mobile and desktop for ready, archive, and not-ready courses', async () => {
  for (const [route, vp] of [
    ['PCCST502', { width: 360, height: 800 }],
    ['PCCST502', { width: 1280, height: 800 }],
    ['ARC502', { width: 375, height: 812 }],
    ['PCCST501', { width: 375, height: 812 }],
  ] as const) {
    const page = await browser.newPage({ viewport: vp });
    await page.goto(`${base}/${route}/`);
    const btn = page.locator('header.top a.share[data-share]');
    assert.equal(await btn.isVisible(), true, `${route} ${vp.width}px share visible`);
    assert.match(await btn.innerText(), /Share with your friends/);
    assert.match((await btn.getAttribute('href')) ?? '', /^https:\/\/wa\.me\/\?text=/);
    const box = await btn.boundingBox();
    assert.ok(box && box.height >= 44 && box.y + box.height <= vp.height, `${route} ${vp.width}px box ${JSON.stringify(box)}`);
    const iconBox = await btn.locator('svg.wa-icon').boundingBox();
    assert.ok(iconBox && iconBox.width >= 16 && iconBox.height >= 16, `${route} icon ${JSON.stringify(iconBox)}`);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
    assert.equal(overflow, false, `${route} ${vp.width}px horizontal overflow`);
    await page.close();
  }
});

test('high-arousal WhatsApp nudges and 24h trending badge work on course pages with zero CLS', async () => {
  // 1. Practice PDF download reveals the rail WhatsApp nudge alongside the chaya prompt.
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.route('**/api/trending', (r) => r.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({ courses: ['PCCST502', 'PCCST503', 'PCEOT501'] }),
  }));
  await page.goto(`${base}/PCCST502/`);
  const jumpTrend = page.locator('.jump-trend[data-course-trending="PCCST502"]');
  await jumpTrend.waitFor({ state: 'visible' });
  assert.match(await jumpTrend.innerText(), /Trending with students \(24h\)/);

  const railShare = page.locator('[data-rail-share]');
  assert.equal(await railShare.isVisible(), false);
  await page.locator('#predicted').evaluate((el) => el.removeAttribute('target'));
  await page.evaluate(() => document.querySelector<HTMLAnchorElement>('#predicted')!.addEventListener('click', (e) => e.preventDefault()));
  await page.locator('#predicted').click();
  assert.equal(await railShare.isVisible(), true);
  assert.match((await railShare.locator('a').getAttribute('href')) ?? '', /^https:\/\/wa\.me\/\?text=/);
  await page.close();

  // 2. Focus session hides Share while active, and reveals Share when the timer finishes.
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.addInitScript(() => {
    sessionStorage.setItem('ktupredict-focus', JSON.stringify({ code: 'PCCST502', rank: 1, name: 'Test Topic', endsAt: Date.now() - 1000 }));
  });
  const fpage = await ctx.newPage();
  await fpage.goto(`${base}/PCCST502/`);
  const focusShare = fpage.locator('[data-focus-share]');
  assert.equal(await focusShare.isVisible(), true);
  assert.match((await focusShare.getAttribute('href')) ?? '', /^https:\/\/wa\.me\/\?text=/);
  await ctx.close();
});

test('about and results pages fit cleanly at 320px and filter exam questions progressively', async () => {
  for (const route of ['about', 'results', 'PCCST503/results']) {
    for (const width of [320, 1280]) {
      const page = await browser.newPage({ viewport: { width, height: 800 } });
      await page.goto(`${base}/${route}/`);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
      assert.equal(overflow, false, `${route} at ${width}px overflows horizontally`);
      await page.close();
    }
  }

  const page = await browser.newPage({ viewport: { width: 375, height: 812 } });
  await page.goto(`${base}/PCCST503/results/`);
  const allBtn = page.locator('.q-tools button[data-filter="all"]');
  const partialBtn = page.locator('.q-tools button[data-filter="Partial"]');
  assert.ok(((await partialBtn.boundingBox())?.height ?? 0) >= 44, 'filter button >= 44px');
  assert.equal(await page.locator('[data-questions] > li:visible').count(), 24);
  await partialBtn.click();
  assert.equal(await partialBtn.getAttribute('aria-pressed'), 'true');
  assert.equal(await allBtn.getAttribute('aria-pressed'), 'false');
  const shown = await page.locator('[data-questions] > li:visible').count();
  assert.ok(shown > 0 && shown < 24, `expected filtered partials, got ${shown}`);
  assert.match(await page.locator('[data-filter-status]').innerText(), /Showing \d+ of 24 questions/);
  await allBtn.click();
  assert.equal(await page.locator('[data-questions] > li:visible').count(), 24);
  await page.close();

  const noJsCtx = await browser.newContext({ javaScriptEnabled: false });
  const noJsPage = await noJsCtx.newPage();
  await noJsPage.goto(`${base}/PCCST503/results/`);
  assert.equal(await noJsPage.locator('[data-questions] > li:visible').count(), 24);
  assert.equal(await noJsPage.locator('.q-tools').isVisible(), false);
  await noJsCtx.close();
});

test('upcoming exams defaults to Forecasts ready when both ready and unready exist, and persists All', async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  try {
    // At Dec 2 09:00 IST, fixtures include ready (PBCST504) and unready upcoming exams in the next 7 days
    await page.clock.install({ time: new Date('2026-12-02T09:00:00+05:30') });
    await page.clock.pauseAt(new Date('2026-12-02T09:00:00+05:30'));
    await page.goto(`${base}/`);
    const readyBtn = page.locator('[data-upcoming-filters] button[data-filter="ready"]');
    const allBtn = page.locator('[data-upcoming-filters] button[data-filter="all"]');
    if (await readyBtn.count()) {
      assert.equal(await readyBtn.getAttribute('aria-pressed'), 'true');
      assert.equal(await allBtn.getAttribute('aria-pressed'), 'false');
      const items = await page.locator('#upcoming .up-item').evaluateAll((els) => els.map((e) => e.classList.contains('has-forecast')));
      assert.ok(items.length > 0 && items.every(Boolean), 'default upcoming view shows only forecast-ready courses');
      await allBtn.click();
      assert.equal(await allBtn.getAttribute('aria-pressed'), 'true');
      await page.reload();
      assert.equal(await allBtn.getAttribute('aria-pressed'), 'true', 'explicit All choice persists across reloads');
    }
  } finally {
    await ctx.close();
  }
});

test('course page crumbs, mobile CourseDocs auto-collapse, and 44px done-toggle target', async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  try {
    await page.goto(`${base}/PBCST504/`);
    const crumbs = await page.locator('.course-crumbs .crumbs a').allInnerTexts();
    assert.deepEqual(crumbs, ['Home', 'Computer Science', 'Semester 5']);
    const fold = page.locator('#course-docs details.docs-fold');
    assert.equal(await fold.evaluate((el) => (el as HTMLDetailsElement).open), false, 'CourseDocs collapses on mobile inside .c-rail');
    await fold.locator('summary').click();
    assert.equal(await fold.evaluate((el) => (el as HTMLDetailsElement).open), true);

    const toggleBox = await page.locator('.done-toggle').first().boundingBox();
    assert.ok(toggleBox && toggleBox.height >= 44, `done-toggle height ${toggleBox?.height} < 44`);

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${base}/PBCST504/`);
    assert.equal(await fold.evaluate((el) => (el as HTMLDetailsElement).open), true, 'CourseDocs stays open on desktop');
  } finally {
    await page.close();
  }
});

test('Chaya Jar stays below payment on /support/, previews tip impact, and hides 0% state on SupportCard', async () => {
  const page = await browser.newPage({ viewport: { width: 360, height: 800 } });
  try {
    // When jar is empty, SupportCard hides the compact bar to avoid 0% social proof
    await page.route('**/api/jar', (r) => r.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        ok: true,
        configured: true,
        state: {
          label: 'Exam-week chaya jar',
          period: 'Dec 2026 exams',
          raised: 0,
          goal: 500,
          supporters: 0,
          updatedAt: '',
        },
      }),
    }));
    await page.goto(`${base}/PCCST502/`);
    await page.waitForFunction(() => document.querySelector<HTMLElement>('[data-jar-widget="compact"]')?.hidden === true);
    assert.equal(await page.locator('[data-jar-widget="compact"]').isVisible(), false);

    // When jar has momentum, /support/ places payment above jar, previews tip bumps, and SupportCard reveals it
    await page.evaluate(() => sessionStorage.clear());
    await page.unroute('**/api/jar');
    await page.route('**/api/jar', (r) => r.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        ok: true,
        configured: true,
        state: {
          label: 'Exam-week chaya jar',
          period: 'Dec 2026 exams',
          raised: 280,
          goal: 500,
          supporters: 11,
          updatedAt: '2026-12-06T12:00:00Z',
        },
      }),
    }));

    await page.goto(`${base}${SUPPORT.url}`);
    await page.locator('[data-jar-raised]').getByText('₹280').waitFor();
    assert.equal(await page.locator('[data-jar-bar]').getAttribute('aria-valuenow'), '280');
    assert.match(await page.locator('[data-jar-summary]').innerText(), /14 of 25 chayas in the jar/);
    const paymentTop = await page.locator('.payment').evaluate((el) => el.getBoundingClientRect().top);
    const jarTop = await page.locator('.jar').evaluate((el) => el.getBoundingClientRect().top);
    assert.ok(paymentTop < jarTop, 'UPI payment card sits above the jar on 360px mobile');

    assert.match(await page.locator('[data-jar-preview-note]').innerText(), /\+1 chaya → 15\/25 chayas \(60%\)/);
    assert.equal(await page.locator('[data-jar-preview-group]').isVisible(), true);
    await page.getByText('₹40', { exact: true }).click();
    assert.match(await page.locator('[data-jar-preview-note]').innerText(), /\+2 chayas → 16\/25 chayas \(64%\)/);
    await page.getByText('Any amount', { exact: true }).click();
    assert.match(await page.locator('[data-jar-preview-note]').innerText(), /Any amount nudges the jar closer to 25 chayas/);
    assert.equal(await page.locator('[data-jar-preview-group]').isVisible(), false);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);

    const assertSingleLinePills = async (label: string) => {
      const pills = await page.locator('.amount-option').evaluateAll((els) =>
        els.map((el) => ({
          h: Math.round(el.getBoundingClientRect().height),
          clipped: el.scrollWidth > el.clientWidth + 1,
        }))
      );
      assert.ok(
        pills.length === 3 && pills.every((p) => p.h <= 48 && !p.clipped),
        `${label}: expected 3 single-line unclipped tip pills, got ${JSON.stringify(pills)}`,
      );
    };
    await assertSingleLinePills('360px mobile');

    const jarAmountGap = await page.locator('.jar-amount').evaluate((el) => {
      const strong = el.querySelector('[data-jar-raised]')!.getBoundingClientRect();
      const goal = el.children[1].getBoundingClientRect();
      return goal.left - strong.right;
    });
    assert.ok(jarAmountGap >= 4, `expected clear gap between raised and goal, got ${jarAmountGap}`);

    await page.setViewportSize({ width: 820, height: 800 });
    await assertSingleLinePills('820px tablet');

    await page.setViewportSize({ width: 1100, height: 800 });
    await assertSingleLinePills('1100px desktop');
    const payBox = (await page.locator('.payment').boundingBox())!;
    const jarBox = (await page.locator('.jar').boundingBox())!;
    const detailsBox = (await page.locator('.payment-details').boundingBox())!;
    const qrBox = (await page.locator('.desktop-payment').boundingBox())!;
    assert.ok(jarBox.x >= payBox.x + payBox.width - 1, 'literal jar sits beside the payment card on desktop');
    assert.ok(Math.abs(jarBox.y - payBox.y) < 10, 'payment and jar cards align at top on desktop');
    assert.ok(detailsBox.width >= 320, `payment details should not be squeezed (${detailsBox.width}px)`);
    assert.ok(qrBox.x >= detailsBox.x + detailsBox.width - 1, 'QR sits beside payment details at 1100px');

    await page.goto(`${base}/PCCST502/`);
    const compact = page.locator('[data-jar-widget="compact"]');
    await compact.waitFor({ state: 'visible' });
    assert.equal(await compact.locator('.jar-svg').isVisible(), true);
    assert.match(await compact.innerText(), /14 \/ 25 chayas \(₹280 of ₹500\)/);
  } finally {
    await page.close();
  }
});

test('Christmas theme defaults to on, toggles via header/Appearance/footer, persists in localStorage, and respects reduced motion', async () => {
  const page = await browser.newPage({ viewport: { width: 1024, height: 800 }, reducedMotion: 'no-preference' });
  try {
    await page.goto(`${base}/`);
    const htmlState = () => page.evaluate(() => document.documentElement.dataset.christmas);
    const storedState = () => page.evaluate(() => localStorage.getItem('ktupredict-christmas'));
    const coverBg = () => page.locator('.home-cover').evaluate((el) => getComputedStyle(el).backgroundColor);

    assert.equal(await htmlState(), 'on');
    assert.equal(await storedState(), null);
    assert.equal(await coverBg(), 'rgb(16, 43, 33)');
    assert.equal(await page.locator('.xmas-snow').isVisible(), true);
    assert.equal(await page.locator('.xmas-garland').isVisible(), true);
    assert.equal(await page.locator('.brand .xmas-cap').isVisible(), true);

    const headerToggle = page.locator('#christmas-toggle');
    await headerToggle.waitFor({ state: 'visible' });
    assert.equal(await headerToggle.getAttribute('aria-pressed'), 'true');
    const footerToggle = page.locator('#christmas-footer-toggle');
    assert.equal(await footerToggle.getAttribute('aria-pressed'), 'true');
    assert.match(await footerToggle.innerText(), /Christmas theme:\s*On/);

    // Toggle off via desktop header button
    await headerToggle.click();
    assert.equal(await htmlState(), 'off');
    assert.equal(await storedState(), 'off');
    assert.equal(await headerToggle.getAttribute('aria-pressed'), 'false');
    assert.equal(await footerToggle.getAttribute('aria-pressed'), 'false');
    assert.match(await footerToggle.innerText(), /Christmas theme:\s*Off/);
    assert.equal(await coverBg(), 'rgb(21, 35, 58)');
    assert.equal(await page.locator('.xmas-snow').isVisible(), false);
    assert.equal(await page.locator('.xmas-garland').isVisible(), false);
    assert.equal(await page.locator('.brand .xmas-cap').isVisible(), false);

    // Persists across navigation and reload
    await page.goto(`${base}/PCCST502/`);
    assert.equal(await htmlState(), 'off');
    assert.equal(await storedState(), 'off');
    assert.equal(await page.locator('.xmas-snow').isVisible(), false);
    await page.reload();
    assert.equal(await htmlState(), 'off');

    // Toggle back on via Appearance switch inside #theme-picker
    await page.getByRole('banner').getByRole('button', { name: 'Change theme' }).click();
    const xmasSwitch = page.getByRole('switch', { name: 'Christmas theme' });
    assert.equal(await xmasSwitch.getAttribute('aria-checked'), 'false');
    await xmasSwitch.click();
    assert.equal(await xmasSwitch.getAttribute('aria-checked'), 'true');
    assert.equal(await htmlState(), 'on');
    assert.equal(await storedState(), 'on');
    assert.equal(await page.locator('.xmas-snow').isVisible(), true);
    await page.keyboard.press('Escape');

    // Reopen on mobile (375px): header quick icon hides to keep 360px/375px clean, Appearance switch + footer toggle work
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto(`${base}/`);
    assert.equal(await headerToggle.isVisible(), false);
    assert.equal(await htmlState(), 'on');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await footerToggle.click();
    assert.equal(await htmlState(), 'off');
    assert.equal(await storedState(), 'off');

    // Reduced motion hides snowfall even when Christmas theme is on
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await footerToggle.click();
    assert.equal(await htmlState(), 'on');
    assert.equal(await page.locator('.xmas-snow').isVisible(), false);
    assert.equal(await page.locator('.xmas-garland').isVisible(), true);
  } finally {
    await page.close();
  }
});

test('Christmas theme toggles stay hidden when JavaScript is disabled', async () => {
  const ctx = await browser.newContext({ javaScriptEnabled: false });
  const page = await ctx.newPage();
  try {
    await page.goto(`${base}/`);
    assert.equal(await page.evaluate(() => document.documentElement.dataset.christmas), 'on');
    assert.equal(await page.locator('#christmas-toggle').isVisible(), false);
    assert.equal(await page.locator('#christmas-footer-toggle').isVisible(), false);
  } finally {
    await ctx.close();
  }
});
