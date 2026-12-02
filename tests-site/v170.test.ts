import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { loadFixture, main, readPage, serveDist, textOf } from './helpers.ts';

const mc = loadFixture('PBCST504');
const html = readPage('PBCST504');
const text = textOf(main(html));

test('v1.7.0 supplemental practice sources appear in confidence section without polluting topic rows', () => {
  assert.ok(mc.practice?.sources?.length >= 2);
  const conf = textOf(html.slice(html.indexOf('id="confidence"')));
  assert.match(conf, /Practice sources used \(2\):.*CET SAC Series 1.*CET SAC Series 2/);
  assert.ok(!text.includes('Source:'));
});

test('v1.7.0 study plan shows Part B focus and uncovered syllabus topics', () => {
  const planStart = html.indexOf('id="plan"');
  const planEnd = html.indexOf('id="confidence"', planStart);
  const plan = textOf(html.slice(planStart, planEnd));
  assert.match(plan, /Part B focus in Set 1/);
  assert.match(plan, /Module 1:/);
  assert.match(plan, /Topics not yet in practice questions/);
  assert.doesNotMatch(plan, /predicted/i);
  assert.doesNotMatch(plan, /worked answer/i);
});

test('v1.7.0 first-exam topics show practice questions under details.practice-qs instead of details.past', () => {
  const count = (html.match(/<details class="practice-qs"/g) ?? []).length;
  assert.ok(count >= 30, `expected practice-qs disclosures, got ${count}`);
  assert.ok(!html.includes('class="past"'));
  assert.match(html, /<details class="practice-qs"[\s\S]*?<summary><span>\d+ practice questions?<\/span><\/summary>/);
});

test('PBCST504 renders cleanly at 375px with no horizontal overflow', async () => {
  const { base, server } = await serveDist();
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 375, height: 800 } });
    await page.goto(`${base}/PBCST504/`);
    const w = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
    assert.ok(w[0] <= w[1], `PBCST504: scrollWidth ${w[0]} > ${w[1]}`);
    await page.close();
  } finally {
    await browser.close();
    server.close();
  }
});
