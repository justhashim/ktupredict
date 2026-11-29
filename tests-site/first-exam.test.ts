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

test('notice explains the tier, the old course and the coverage', () => {
  const f = c.first_exam;
  assert.ok(t.includes("This is the course's first exam, so no past paper exists and we cannot test how well this ranking does."));
  assert.ok(t.includes('built from the official syllabus, the official model paper and the ktunotes notes'));
  assert.ok(t.includes(`We did not use the older course ${f.old_code}: only ${Math.round(f.overlap * 100)}% of its questions fit this syllabus`));
  assert.ok(t.includes(`Apply or higher: ${Math.round(f.new_apply * 100)}% of this course's outcomes, ${Math.round(f.old_apply * 100)}% of ${f.old_code}'s`));
  assert.ok(t.includes(`Set 1 and Set 2 together cover ${f.covered} of ${f.of} topics.`));
  assert.ok(t.includes('cover every module'));
});

test('Set 1 and Set 2 headings do not claim past questions', () => {
  const s1 = textOf(section('predicted', 'backup'));
  assert.ok(s1.includes("the official model paper's questions regrouped into the exam layout, so their marks and numbering can differ from the model paper."));
  const left = c.first_exam.model_left_out;
  assert.ok(left > 0);
  assert.ok(s1.includes(`${left} model-paper question${left === 1 ? ' is' : 's are'} left out.`), s1.slice(0, 600));
  assert.doesNotMatch(s1, /most repeated|Asked /);
  const s2 = textOf(section('backup', 'confidence'));
  const sources = [...new Set([...c.backup.A, ...c.backup.B.flatMap((b: any) => b.options.flat())].map((q: any) => q.source))];
  assert.ok(sources.length >= 2);
  assert.ok(s2.includes(`practice questions, not past papers. Sources: ${sources.join('; ')}.`), s2.slice(0, 700));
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
  assert.ok(heads.includes('Practice paper (Set 1): official model paper'), heads.join('|'));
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

test('every Set 2 question shows its source', () => {
  const qs = [...c.backup.A, ...c.backup.B.flatMap((b: any) => b.options.flat())];
  assert.equal(qs.length, 16);
  const s2 = section('backup', 'confidence');
  assert.equal((s2.match(/class="src[^"]*"/g) ?? []).length, 16);
  const text = textOf(s2);
  for (const q of qs) assert.ok(text.includes(`Source: ${q.source}`), q.source);
});

test('confidence section has no backtest table and says nothing can be tested', () => {
  const conf = textOf(html.slice(html.indexOf('id="confidence"')));
  assert.ok(conf.includes('nothing to test the ranking against'));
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

test('print pages say the first-exam labels and show sources', () => {
  assert.ok(pageExists('print/PBCST504/set1') && pageExists('print/PBCST504/set2'));
  const p1 = textOf(readPage('print/PBCST504/set1'));
  assert.ok(p1.includes("Set 1: the official model paper's questions regrouped into the exam layout. Not an official KTU paper."));
  assert.doesNotMatch(p1, /most repeated/);
  const p2 = textOf(readPage('print/PBCST504/set2'));
  const sources = [...new Set([...c.backup.A, ...c.backup.B.flatMap((b: any) => b.options.flat())].map((q: any) => q.source))];
  assert.ok(p2.includes(`Set 2: practice questions, not past papers. Sources: ${sources.join('; ')}. Not an official KTU paper.`));
  assert.doesNotMatch(p2, /most repeated/);
  for (const q of [...c.backup.A, ...c.backup.B.flatMap((b: any) => b.options.flat())]) assert.ok(p2.includes(`Source: ${q.source}`), q.source);
});
