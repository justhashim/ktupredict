import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DIST, loadFixture, main, pageExists, readPage, textOf } from './helpers.ts';

const c = loadFixture('PBCST504');
const html = readPage('PBCST504');
const t = textOf(main(html));
const section = (id: string, next: string): string => {
  const a = html.indexOf(`id="${id}"`);
  return html.slice(a, html.indexOf(`id="${next}"`, a + 1));
};

test('first-exam badge replaces the quality-check and early-release badges', () => {
  assert.ok(t.includes('First exam: no past papers yet'));
  assert.doesNotMatch(t, /Passed quality check|Released early/);
});

test('no headline, no holdout, no below-the-bar notice', () => {
  assert.equal(c.headline, null);
  assert.ok(!t.includes('Random picks:'));
  assert.ok(!t.includes('Study the top'));
  assert.doesNotMatch(t, /Below our usual bar|on past papers|newest paper/);
});

test('the badge reads at a glance and opens a short explanation', () => {
  const f = c.first_exam;
  const box = html.match(/<details class="badge-why"[^>]*>([\s\S]*?)<\/details>/)?.[1] ?? '';
  assert.ok(textOf(box).startsWith('First exam: no past papers yet'), box.slice(0, 300));
  const why = textOf(box);
  assert.ok(why.includes(`${f.old_code} was not used: only ${Math.round(f.overlap * 100)}% of its questions fit this syllabus.`));
  assert.ok(why.includes(`Set 1 and Set 2 cover ${f.covered} of ${f.of} ${f.groups ? 'topic groups' : 'topics'}.`));
  assert.ok(!html.includes('data-first-exam'), 'no separate notice block');
});

test('Set 1 and Set 2 captions are short and do not claim past questions', () => {
  const s1 = textOf(section('predicted', 'backup'));
  const left = c.first_exam.model_left_out;
  assert.ok(s1.includes(`Model paper questions, regrouped${left > 0 ? `; ${left} left out` : ''}. Not an official KTU paper.`), s1.slice(0, 300));
  assert.doesNotMatch(s1, /most repeated|Asked /);
  const s2 = textOf(section('backup', 'confidence'));
  assert.ok(s2.includes('More practice questions, not past papers. Not an official KTU paper.'));
  assert.doesNotMatch(s2, /most repeated|often-asked/);
});

test('nothing on a first-exam page is called a prediction (title, meta, headings)', () => {
  const grab = (re: RegExp) => html.match(re)?.[1] ?? '';
  const metas = [grab(/<title>([^<]*)<\/title>/), grab(/<meta name="description" content="([^"]*)"/), grab(/<meta property="og:title" content="([^"]*)"/),
    grab(/<meta property="og:description" content="([^"]*)"/), grab(/<meta name="twitter:description" content="([^"]*)"/)];
  assert.match(metas[0], /^PBCST504 Microcontrollers: important topics and practice papers \| KTUPredict$/);
  assert.ok(metas[2].includes('important topics and practice papers'));
  assert.ok(metas[1].includes('practice papers'));
  for (const m of metas) assert.doesNotMatch(m, /predicted/i, m);
  const heads = [...html.matchAll(/<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/g)].map((m) => textOf(m[1]));
  assert.ok(heads.includes('Practice paper (Set 1)'), heads.join('|'));
  assert.ok(heads.includes('Practice paper (Set 2)'));
  for (const h of heads) assert.doesNotMatch(h, /predicted/i, h);
  assert.doesNotMatch(t, /predicted/i);
  for (const page of ['print/PBCST504/set1', 'print/PBCST504/set2']) assert.doesNotMatch(textOf(readPage(page)), /predicted/i, page);
  // other courses keep their wording
  assert.match(readPage('PCCST502'), /<title>PCCST502 [^<]*important topics and predicted paper/);
});

test('search index and palette mark the course as a first exam', () => {
  const idx = JSON.parse(fs.readFileSync(path.join(DIST, 'search-index.json'), 'utf8'));
  assert.equal(idx.find((e: any) => e.code === 'PBCST504').first_exam, true);
  assert.equal(idx.find((e: any) => e.code === 'PCCST502').first_exam, undefined);
  const dir = path.join(DIST, '_astro');
  const js = fs.readdirSync(dir).filter((f) => f.endsWith('.js')).map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
  assert.ok(js.includes('First exam'));
});

test('questions carry no source labels on the page', () => {
  assert.equal(c.backup.A.length + c.backup.B.flatMap((b: any) => b.options.flat()).length, 16);
  assert.ok(!t.includes('Source:'));
  assert.equal((section('backup', 'confidence').match(/class="src[^"]*"/g) ?? []).length, 0);
});

test('confidence section has no backtest table and says nothing can be tested', () => {
  const conf = textOf(html.slice(html.indexOf('id="confidence"')));
  assert.ok(conf.includes('no past paper to test the ranking against'));
  assert.ok(!html.includes('<table'));
});

test('topics are not described as asked in past papers, and have no past-question lists', () => {
  assert.ok(!/asked in \d+ of \d+ papers/.test(t));
  assert.ok(!html.includes('class="past"'));
});

test('home and semester lists show the "First exam" chip', () => {
  const row = (page: string) => readPage(page).match(/<a href="\/PBCST504\/"[\s\S]*?<\/a>/)?.[0] ?? '';
  const sem = row('branch/cse/2024/s5');
  assert.ok(textOf(sem).includes('First exam'), sem);
  assert.match(sem, /chip-s first/);
  assert.ok(!/Forecast ready|Released early/.test(textOf(sem)));
  const home = row('');
  assert.ok(textOf(home).includes('First exam'), home);
  assert.match(home, /chip-s first/);
});

test('print pages use short first-exam labels and no sources', () => {
  assert.ok(pageExists('print/PBCST504/set1') && pageExists('print/PBCST504/set2'));
  const p1 = textOf(readPage('print/PBCST504/set1'));
  assert.ok(p1.includes('KTUPredict practice paper, Set 1: official model paper questions. Not an official KTU paper.'));
  assert.doesNotMatch(p1, /most repeated/);
  const p2 = textOf(readPage('print/PBCST504/set2'));
  assert.ok(p2.includes('KTUPredict practice paper, Set 2. Not an official KTU paper.'));
  assert.doesNotMatch(p2, /most repeated|Source:/);
});
