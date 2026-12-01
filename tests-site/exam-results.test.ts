import test from 'node:test';
import assert from 'node:assert/strict';
import { coverage, questions, score } from '../src/lib/pccst503-results.ts';
import { readPage, textOf } from './helpers.ts';

test('PCCST503 coverage counts Part B alternatives once and combines sources per sub-question', () => {
  assert.equal(questions.length, 24);
  assert.equal(new Set(questions.map((question) => question.id)).size, 24);
  assert.deepEqual(score('topics'), { compulsory: 9, modules: [9, 9, 9, 9], total: 45 });
  assert.deepEqual(score('sets'), { compulsory: 6, modules: [9, 4, 4, 6], total: 29 });
  assert.deepEqual(score('combined'), { compulsory: 12, modules: [9, 9, 9, 9], total: 48 });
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
  assert.match(text, /Important topics only 45 \/60 75%/);
  assert.match(text, /Both predicted sets only 29 \/60 48\.3%/);
  assert.match(text, /Topics \+ predicted sets 48 \/60 80%/);
});

test('exam coverage is visible without JavaScript and reflected in the results metadata', () => {
  for (const route of ['', 'PCCST503']) {
    const html = readPage(route);
    const text = textOf(html);
    assert.match(text, /Top 12 topics only 45\/60 \(75%\)/);
    assert.match(text, /Both predicted sets only 29\/60 \(48\.3%\)/);
    assert.match(text, /Topics \+ predicted sets 48\/60 \(80%\)/);
    assert.match(html, /href="\/PCCST503\/results\/"[^>]*>See the (?:Machine Learning )?scoring breakdown/);
  }
  const html = readPage('PCCST503/results');
  assert.doesNotMatch(html, /content="noindex"/);
  const description = html.match(/<meta name="description" content="([^"]+)"/)?.[1];
  assert.match(description ?? '', /45\/60 \(75%\).*29\/60 \(48\.3%\).*48\/60 \(80%\)/);
  const structured = [...html.matchAll(/<script type="application\/ld\+json">([^<]+)<\/script>/g)]
    .map((match) => JSON.parse(match[1]));
  const article = structured.find((item) => item['@type'] === 'Article');
  assert.equal(article?.description, description);
  assert.equal(article?.mainEntityOfPage['@id'], 'https://ktupredict.live/PCCST503/results/');
});
