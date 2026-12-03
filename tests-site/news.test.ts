import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { readPage, serveDist, textOf } from './helpers.ts';

/** Every rendered update candidate (strip or pill) on a page, in document order. */
const candidates = (html: string, kind = 'news-strip') =>
  // A whole <aside> whose class starts with kind: matches '<aside class="news-strip" ...>…</aside>', not '<aside class="toc">'.
  [...html.matchAll(new RegExp(`<aside[^>]*class="${kind}[^"]*"[^>]*>[\\s\\S]*?</aside>`, 'g'))].map((m) => {
    const open = m[0].slice(0, m[0].indexOf('>') + 1);
    const attr = (name: string) => open.split(`${name}="`)[1]?.split('"')[0];
    return { html: m[0], open, id: attr('data-news-id'), branches: attr('data-branches'), general: attr('data-general'),
      hidden: open.includes(' hidden'), text: textOf(m[0]) };
  });

const GROUP = 'Microcontrollers, plus 1 more subject';
const NONEWS = path.resolve('dist-test-nonews');

const EXAMNEWS = path.resolve('dist-test-examnews');
/** A fixture build with a different news file. */
const build = (outDir: string, news: string) => {
  fs.rmSync(outDir, { recursive: true, force: true });
  execFileSync('pnpm', ['exec', 'astro', 'build', '--outDir', outDir], {
    stdio: 'ignore',
    env: { ...process.env, PUBLIC_ADSENSE_CLIENT: 'ca-pub-0000000000000000', COURSES_DIR: 'site-fixtures/courses', CATALOGUE: 'site-fixtures/catalogue.json',
      COURSE_DOCS: 'site-fixtures/course-docs.json', NEWS: news, BUILD_DATE: '2026-12-03' },
  });
};

const MANYNEWS = path.resolve('dist-test-manynews');
/** A mixed-branch group (PBCST504 is CSE, PCEOT501 is EL in the catalogue) and more fresh items than any old cap. */
const MANY = [
  { id: '2026-12-03-pbcst504', date: '2026-12-03', kind: 'course', code: 'PBCST504', name: 'Microcontrollers', text: 'important topics', url: '/PBCST504/' },
  { id: '2026-12-03-pceot501', date: '2026-12-03', kind: 'course', code: 'PCEOT501', name: 'Microcontrollers and Embedded Systems', text: 'important topics', url: '/PCEOT501/' },
  ...Array.from({ length: 9 }, (_, i) => ({ id: `2026-12-02-x${i}`, date: '2026-12-02', kind: 'update', text: `Update ${i}`, url: '/' })),
];

before(() => {
  build(NONEWS, '/nonexistent/news.json');
  build(EXAMNEWS, 'site-fixtures/news-exam.json');
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'news-')), 'news.json');
  fs.writeFileSync(file, JSON.stringify(MANY));
  build(MANYNEWS, file);
});

/** The home card's rows: title, meta and whether the HTML hides them. */
const cardRows = (html: string) => {
  const card = html.slice(html.indexOf('<section class="news-card'), html.indexOf('</section>', html.indexOf('<section class="news-card')));
  return card.split('<li').slice(1).map((li) => ({
    hidden: li.slice(0, li.indexOf('>')).includes(' hidden'),
    title: textOf(li.slice(li.indexOf('class="title'), li.indexOf('class="meta'))).replace(/^class="title"[^>]*>/, ''),
    meta: textOf(li.slice(li.indexOf('class="meta'))),
  }));
};

test('home has the news card inside the hero, after the search, and no pill or strip', () => {
  const html = readPage('');
  const at = html.indexOf('<section class="news-card');
  const heroEnd = html.indexOf('</section>', html.indexOf('<section class="hero"'));
  assert.ok(at > html.indexOf('id="search"'), 'after the search box');
  assert.ok(at < html.indexOf('<section class="continue"'), 'inside the hero cover');
  assert.ok(at > html.indexOf('<section class="hero"') && at < heroEnd + 2000, 'in the hero');
  assert.ok(html.slice(at, at + 200).includes('aria-label="New on KTUPredict"'));
  assert.ok(!html.includes('news-pill'));
  assert.equal(candidates(html).length, 0);
});

test('card rows name courses with semester and branch, never codes', () => {
  const html = readPage('');
  const rows = cardRows(html);
  assert.ok(rows.some((r) => r.title.includes('Microcontrollers') && r.meta.includes('S5 · CSE')), JSON.stringify(rows));
  assert.ok(rows.some((r) => r.title.includes('Young Course Fixture')));
  assert.ok(rows.some((r) => r.title.includes('Results page updated') && r.meta.includes('Update')));
  const card = html.slice(html.indexOf('<section class="news-card'));
  assert.ok(!textOf(card.slice(0, card.indexOf('</section>'))).includes('PBCST504'));
});

test('card renders at most 3 visible rows without script', () => {
  const rows = cardRows(readPage(''));
  assert.equal(rows.length, 4);
  assert.deepEqual(rows.map((r) => r.hidden), [false, false, false, true]);
});

test('about page strip lists fresh candidates newest first, only the first shown without script', () => {
  const c = candidates(readPage('about'));
  assert.deepEqual(c.map((x) => x.id), ['2026-12-03-group-pbcst504-yng305', '2026-12-02-results', '2026-12-02-gnest305']);
  assert.ok(c[0].text.includes(GROUP));
  assert.ok(c[1].text.includes('Results page updated'));
  assert.deepEqual(c.map((x) => x.hidden), [false, true, true]);
  assert.equal(c[0].branches, 'cse');
  assert.equal(c[0].general, 'false');
  assert.equal(c[1].general, 'true');
  assert.ok(c[0].open.includes('aria-label="Site update"'));
  const button = c[0].html.slice(c[0].html.indexOf('<button'));
  assert.ok(button.slice(0, button.indexOf('>')).includes('aria-label="Dismiss this update"'));
  assert.ok(button.slice(0, button.indexOf('>')).includes('data-news-close'));
  assert.ok(c[0].html.includes('href="/news/"') && c[0].html.includes('news-all'));
  assert.ok(!readPage('about').includes('PCCST502 Design'), 'stale item never shows');
});

test('course page shows only same-semester, shared-branch news', () => {
  const daa = candidates(readPage('PCCST502'));
  assert.equal(daa.length, 1);
  assert.ok(daa[0].text.includes(GROUP));
  const pb = candidates(readPage('PBCST504'));
  assert.equal(pb.length, 1);
  assert.ok(pb[0].text.startsWith('New Young Course Fixture: important topics.'), pb[0].text);
  // PCEOT501 is an S5 Electrical and Computer course: no shared branch. BTK101 has no semester or branch.
  assert.equal(candidates(readPage('PCEOT501')).length, 0);
  assert.equal(candidates(readPage('BTK101')).length, 0);
});

test('news page lists every item newest first', () => {
  const html = readPage('news');
  const text = textOf(html);
  const order = ['Microcontrollers', 'Young Course Fixture', 'Results page updated', 'Design and Analysis of Algorithms'].map((t) => text.indexOf(t));
  assert.ok(order.every((i) => i > 0), String(order));
  assert.deepEqual([...order].sort((a, b) => a - b), order);
  assert.ok(html.includes('<time datetime="2026-12-03"'));
  assert.equal(candidates(html).length, 0, 'no strip on the news page itself');
});

test("footer links What's new", () => {
  const html = readPage('about');
  assert.ok(html.slice(html.indexOf('<footer')).includes('<a href="/news/">What\'s new</a>'));
});

test('privacy mentions the dismissed update', () => {
  assert.ok(textOf(readPage('privacy')).includes('which site updates you dismissed'));
});

test('no strip or pill when the news file is missing', () => {
  const page = (route: string) => fs.readFileSync(path.join(NONEWS, route, 'index.html'), 'utf8');
  assert.equal(candidates(page('about')).length, 0);
  assert.ok(!page('').includes('class="news-card'));
  assert.ok(textOf(page('news')).includes('No updates yet'));
});

test('a past exam date drops out of the update in the browser', async () => {
  assert.ok(textOf(fs.readFileSync(path.join(EXAMNEWS, 'about', 'index.html'), 'utf8')).includes('Exam Thu 3 Dec'));
  const { base, server } = await serveDist(EXAMNEWS);
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext();
    await ctx.clock.setFixedTime(new Date('2026-12-03T10:00:00+05:30'));
    const page = await ctx.newPage();
    await page.goto(`${base}/about/`);
    assert.match(await page.locator('aside.news-strip:visible').innerText(), /Exam Thu 3 Dec/);
    await ctx.clock.setFixedTime(new Date('2026-12-04T10:00:00+05:30'));
    await page.reload();
    const text = await page.locator('aside.news-strip:visible').innerText();
    assert.match(text, /Microcontrollers: important topics/);
    assert.doesNotMatch(text, /Exam/);
  } finally {
    await browser.close();
    server.close();
  }
});

test('the home card renders every fresh item, so a saved branch never loses its own news to a cap', () => {
  const html = fs.readFileSync(path.join(MANYNEWS, 'index.html'), 'utf8');
  const card = html.slice(html.indexOf('<section class="news-card'));
  assert.equal(card.slice(0, card.indexOf('</section>')).split('<li').length - 1, MANY.length);
});

test('a mixed-branch group names only the saved branch\'s course', async () => {
  const { base, server } = await serveDist(MANYNEWS);
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const strip = () => page.locator('aside.news-strip:visible').innerText();
    await page.goto(`${base}/about/`);
    assert.match(await strip(), /Microcontrollers, plus 1 more subject/);
    await page.evaluate(() => localStorage.setItem('ktupredict-upcoming-filter', 'el'));
    await page.reload();
    assert.match(await strip(), /Microcontrollers and Embedded Systems: important topics\./);
    assert.equal(await page.locator('aside.news-strip:visible a.news-msg').getAttribute('href'), '/PCEOT501/');
    await page.evaluate(() => localStorage.setItem('ktupredict-upcoming-filter', 'cse'));
    await page.reload();
    assert.match(await strip(), /Microcontrollers: important topics\./);
    assert.doesNotMatch(await strip(), /plus/);
  } finally {
    await browser.close();
    server.close();
  }
});
