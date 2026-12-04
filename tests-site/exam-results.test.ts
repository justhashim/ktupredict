import test from 'node:test';
import assert from 'node:assert/strict';
import { coverage, getReview, score } from '../src/lib/exam-reviews.ts';
import { readPage, textOf } from './helpers.ts';

test('the site menu links to all published forecast results and separates evidence types', () => {
  const home = readPage('');
  assert.match(home, /popovertarget="site-menu"[^>]*>[\s\S]*?<span[^>]*>Menu<\/span><\/button>/);
  assert.match(home, /<a href="\/results\/"[^>]*>Results<\/a>/);
  const html = readPage('results');
  const text = textOf(html);
  assert.match(html, /href="\/results\/" aria-current="page"[^>]*>Results/);
  assert.match(text, /Exam reviews.*PCCST503.*Top 15 topics only 48\/60.*29\/60.*51\/60/);
  assert.match(html, /href="\/ARC502\/#how-we-did"/);
  assert.match(text, /Past-paper tests.*PCCST502.*Top \d+ topics on past papers/);
  assert.match(text, /Unscored forecasts.*PBCST504.*First-exam forecast.*PCEOT503.*Syllabus-led practice forecast/);
  assert.doesNotMatch(text, /PCCST501/);
  assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/);
});

test('PCCST503 coverage at the top-60% cut counts Part B alternatives once and combines sources per sub-question', () => {
  const ml = getReview('PCCST503')!;
  const { questions } = ml;
  assert.equal(ml.topicCut, 15);
  assert.equal(questions.length, 24);
  assert.equal(new Set(questions.map((question) => question.id)).size, 24);
  assert.deepEqual(score(ml, 'topics'), { compulsory: 12, modules: [9, 9, 9, 9], total: 48 });
  assert.deepEqual(score(ml, 'sets'), { compulsory: 6, modules: [9, 4, 4, 6], total: 29 });
  assert.deepEqual(score(ml, 'combined'), { compulsory: 15, modules: [9, 9, 9, 9], total: 51 });
  const q6 = questions.find((question) => question.id === '6')!;
  assert.equal(coverage(q6, 'topics'), 'Miss');
  assert.equal(coverage(q6, 'sets'), 'Full');
  assert.equal(coverage(q6, 'combined'), 'Full');
});

test('Machine Learning forecast links to the exam results with all three published scores', () => {
  assert.match(readPage('PCCST503'), /href="\/PCCST503\/results\/"[^>]*>Nov 2026 exam results/);
  assert.doesNotMatch(readPage('PCCST502'), /href="\/PCCST503\/results\/"/);
  const results = readPage('PCCST503/results');
  assert.match(results, /href="\/PCCST503\/"[^>]*>.*Back to the forecast/);
  const text = textOf(results);
  assert.match(text, /Important topics only 48 \/60 80%/);
  assert.match(text, /Both predicted sets only 29 \/60 48\.3%/);
  assert.match(text, /Topics \+ predicted sets 51 \/60 85%/);
  assert.match(text, /top 15 of 26 ranked topics, the top 60% of the list/);
  assert.match(text, /Updated 4 December 2026/);
});

test('exam coverage is visible on the forecast and reflected in the results metadata', () => {
  const forecast = readPage('PCCST503');
  const text = textOf(forecast);
  assert.match(text, /Top 15 topics only 48\/60 \(80%\)/);
  assert.match(text, /Both predicted sets only 29\/60 \(48\.3%\)/);
  assert.match(text, /Topics \+ predicted sets 51\/60 \(85%\)/);
  assert.match(forecast, /href="\/PCCST503\/results\/"[^>]*>See the scoring breakdown/);
  const html = readPage('PCCST503/results');
  assert.doesNotMatch(html, /content="noindex"/);
  const description = html.match(/<meta name="description" content="([^"]+)"/)?.[1];
  assert.match(description ?? '', /top 15 topics 48\/60 \(80%\).*29\/60 \(48\.3%\).*51\/60 \(85%\)/);
  const structured = [...html.matchAll(/<script type="application\/ld\+json">([^<]+)<\/script>/g)]
    .map((match) => JSON.parse(match[1]));
  const article = structured.find((item) => item['@type'] === 'Article');
  assert.equal(article?.description, description);
  assert.equal(article?.mainEntityOfPage['@id'], 'https://ktupredict.live/PCCST503/results/');
  assert.equal(article?.datePublished, '2026-12-02');
  assert.equal(article?.dateModified, '2026-12-04');
});
