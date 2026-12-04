import test from 'node:test';
import assert from 'node:assert/strict';
import { coverage, credit, gainedFromPapers, getReview, score } from '../src/lib/exam-reviews.ts';
import { readPage, textOf } from './helpers.ts';

test('the site menu links to all published forecast results and separates evidence types', () => {
  const home = readPage('');
  assert.match(home, /popovertarget="site-menu"[^>]*>[\s\S]*?<span[^>]*>Menu<\/span><\/button>/);
  assert.match(home, /<a href="\/results\/"[^>]*>Results<\/a>/);
  const html = readPage('results');
  const text = textOf(html);
  assert.match(html, /href="\/results\/" aria-current="page"[^>]*>Results/);
  assert.match(text, /Exam reviews.*PCCST503.*Top 15 topics only 49\.5\/60.*39\/60.*54\/60/);
  assert.match(text, /Exam reviews.*PBCST504.*Top 32 topics only 31\.5\/40.*33\/40.*35\.5\/40.*Past-paper tests/);
  assert.match(html, /href="\/ARC502\/#how-we-did"/);
  assert.match(text, /Past-paper tests.*PCCST502.*Top \d+ topics on past papers/);
  assert.match(text, /Unscored forecasts.*PCEOT503.*Syllabus-led practice forecast/);
  assert.doesNotMatch(text.slice(text.indexOf('Unscored forecasts')), /PBCST504/);
  assert.doesNotMatch(text, /PCCST501/);
  assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/);
});

test('PCCST503 coverage at the top-60% cut counts Part B alternatives once and combines sources per sub-question', () => {
  const ml = getReview('PCCST503')!;
  const { questions } = ml;
  assert.equal(ml.topicCut, 15);
  assert.equal(questions.length, 24);
  assert.equal(new Set(questions.map((question) => question.id)).size, 24);
  assert.deepEqual(score(ml, 'topics'), { compulsory: 13.5, modules: [9, 9, 9, 9], total: 49.5 });
  assert.deepEqual(score(ml, 'sets'), { compulsory: 12, modules: [9, 6, 4.5, 7.5], total: 39 });
  assert.deepEqual(score(ml, 'combined'), { compulsory: 18, modules: [9, 9, 9, 9], total: 54 });
  const q2 = questions.find((question) => question.id === '2')!;
  assert.equal(coverage(q2, 'topics'), 'Partial');
  assert.equal(credit(q2, 'topics'), 1.5);
  const q12a = questions.find((question) => question.id === '12a')!;
  assert.equal(coverage(q12a, 'sets'), 'Related');
  assert.equal(credit(q12a, 'sets'), 0);
  assert.deepEqual(gainedFromPapers(ml).map((question) => question.id), ['3', '6']);
  const q6 = questions.find((question) => question.id === '6')!;
  assert.equal(coverage(q6, 'topics'), 'Miss');
  assert.equal(coverage(q6, 'sets'), 'Full');
  assert.equal(coverage(q6, 'combined'), 'Full');
});

test('PBCST504 is scored at its own top-60% cut, with no credit for topics below it', () => {
  const mc = getReview('PBCST504')!;
  const { questions } = mc;
  assert.equal(mc.topicCut, 32);
  assert.equal(questions.length, 23);
  assert.equal(new Set(questions.map((question) => question.id)).size, 23);
  assert.deepEqual(score(mc, 'topics'), { compulsory: 9, modules: [6, 6, 6, 4.5], total: 31.5 });
  assert.deepEqual(score(mc, 'sets'), { compulsory: 12, modules: [4.5, 6, 6, 4.5], total: 33 });
  assert.deepEqual(score(mc, 'combined'), { compulsory: 13, modules: [6, 6, 6, 4.5], total: 35.5 });
  assert.deepEqual(gainedFromPapers(mc).map((question) => question.id), ['6', '7']);
  for (const review of [mc, getReview('PCCST503')!]) {
    const ranks = review.questions.flatMap((question) => question.topic ? [Number(question.topic.refs.slice(1))] : []);
    assert.ok(ranks.every((rank) => rank <= review.topicCut), `${review.code}: every credited topic must sit inside the cut: ${ranks}`);
  }
  const q12 = questions.find((question) => question.id === '12')!;
  assert.equal(q12.marks, 6);
  assert.equal(coverage(q12, 'combined'), 'Full');
});

test('Machine Learning forecast links to the exam results with all three published scores', () => {
  assert.match(readPage('PCCST503'), /href="\/PCCST503\/results\/"[^>]*>Nov 2026 exam results/);
  assert.doesNotMatch(readPage('PCCST502'), /href="\/PCCST503\/results\/"/);
  const results = readPage('PCCST503/results');
  assert.match(results, /href="\/PCCST503\/"[^>]*>.*Back to the forecast/);
  const text = textOf(results);
  assert.match(text, /Important topics only 49\.5 \/60 82\.5%/);
  assert.match(text, /Both predicted sets only 39 \/60 65%/);
  assert.match(text, /Topics \+ predicted sets 54 \/60 90%/);
  assert.match(text, /Partly covered questions count for half their marks/);
  assert.match(text, /Partial gets half the marks/);
  assert.match(text, /picked up 4\.5 more marks ?, from Q3 and Q6/);
  assert.match(text, /top 15 of 26 ranked topics, the top 60% of the list/);
  assert.match(text, /Updated 4 December 2026/);
});

test('Microcontrollers forecast links to its own exam review', () => {
  assert.match(readPage('PBCST504'), /href="\/PBCST504\/results\/"[^>]*>Nov 2026 exam results/);
  const forecastText = textOf(readPage('PBCST504'));
  assert.match(forecastText, /Top 32 topics only 31\.5\/40 \(78\.8%\)/);
  const results = readPage('PBCST504/results');
  assert.match(results, /href="\/PBCST504\/"[^>]*>.*Back to the forecast/);
  assert.match(results, /href="\/PBCST504\/#t26"/);
  const text = textOf(results);
  assert.match(text, /PBCST504 Microcontrollers forecast accuracy: November 2026 KTU exam/);
  assert.match(text, /Important topics only 31\.5 \/40 78\.8%/);
  assert.match(text, /Both practice papers only 33 \/40 82\.5%/);
  assert.match(text, /Topics \+ practice papers 35\.5 \/40 88\.8%/);
  assert.match(text, /first university exam/);
  assert.match(text, /Part A counts all 8 compulsory questions \(16 marks\).*up to 24 marks/);
  assert.match(text, /4 more marks ?, from Q6 and Q7/);
  assert.match(results, /commit\/370b236/);
  assert.doesNotMatch(text, /predicted/i);
});

test('exam coverage is visible on the forecast and reflected in the results metadata', () => {
  const forecast = readPage('PCCST503');
  const text = textOf(forecast);
  assert.match(text, /Top 15 topics only 49\.5\/60 \(82\.5%\)/);
  assert.match(text, /Both predicted sets only 39\/60 \(65%\)/);
  assert.match(text, /Topics \+ predicted sets 54\/60 \(90%\)/);
  assert.match(text, /partial matches half/);
  assert.match(forecast, /href="\/PCCST503\/results\/"[^>]*>See the scoring breakdown/);
  const html = readPage('PCCST503/results');
  assert.doesNotMatch(html, /content="noindex"/);
  const description = html.match(/<meta name="description" content="([^"]+)"/)?.[1];
  assert.match(description ?? '', /half marks for partly covered questions: top 15 topics 49\.5\/60 \(82\.5%\).*39\/60 \(65%\).*54\/60 \(90%\)/);
  const structured = [...html.matchAll(/<script type="application\/ld\+json">([^<]+)<\/script>/g)]
    .map((match) => JSON.parse(match[1]));
  const article = structured.find((item) => item['@type'] === 'Article');
  assert.equal(article?.description, description);
  assert.equal(article?.mainEntityOfPage['@id'], 'https://ktupredict.live/PCCST503/results/');
  assert.equal(article?.datePublished, '2026-12-02');
  assert.equal(article?.dateModified, '2026-12-04');
});
