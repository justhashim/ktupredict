import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DIST, loadFixture, main, pageExists, readPage, textOf } from './helpers.ts';
import { getCourses } from '../src/lib/courses.ts';

const arc = loadFixture('ARC502');
const html = readPage('ARC502');
const text = textOf(main(html));
const a = arc.archive;

test('archive page leads with the score in the big headline', () => {
  assert.equal(arc.status, 'archive');
  assert.match(html, /<h2[^>]*>Exam over: how the forecast did \(Nov 2026\)<\/h2>/);
  assert.ok(text.includes(`We said: study the top ${a.n} topics, about ${a.said.score}/60. The real paper gave ${a.score}/60 for those ${a.n} topics (random picks: ${a.random}/60).`), text.slice(0, 600));
  assert.match(html, /<strong class="key"[^>]*>\d+\/60<\/strong>/);
  assert.ok(text.includes('It is a past result, not a promise.'));
  assert.ok(!text.includes('Passed quality check'));
  assert.ok(!/Study the top \d+ topics/.test(text));
  assert.match(html, /<p class="badge"[^>]*>Exam over<\/p>/);
});

test('cut line on an archive page speaks of the real paper, not past papers', () => {
  assert.ok(text.includes(`Your ${a.n} topics end here: ${a.score}/60 of the real Nov 2026 paper`), text.slice(0, 200));
  assert.ok(!/end here: [^]*?on past papers/.test(textOf(html.slice(html.indexOf('id="topics"'), html.indexOf('id="predicted"')))));
});

test('archive that would fail the live rules says so, and shows no tier pills', () => {
  assert.ok(text.includes('This run would not have passed our live quality check (30% of questions flagged as garbled (max 20%); its practice paper could not be filled with clean question wordings). It is shown as a record, not as a forecast to study from.'), text.slice(0, 900));
  assert.ok(!/Must do|Quick revise/.test(textOf(html.slice(html.indexOf('id="topics"'), html.indexOf('id="predicted"')))));
  assert.ok(!/class="tier /.test(html));
  const live = readPage('PCCST502');
  assert.ok(/class="tier must"/.test(live));
  assert.ok(!live.includes('would not have passed our live quality check'));
});

test('archive says when the snapshot was made and which papers it used', () => {
  assert.ok(text.includes('Rebuilt on 29 Nov 2026 from papers up to Apr 2026, without the Nov 2026 paper, by the automatic pipeline. Scored against the real paper.'), text.slice(0, 700));
});

test('score curve table lists forecast and random at each share', () => {
  const t = html.slice(html.indexOf('id="how-we-did"'), html.indexOf('id="topics"'));
  for (const r of a.curve) assert.ok(t.includes(r.share), r.share);
  assert.match(textOf(t), /Forecast.*Random/);
});

test('topic rows say came with marks, or did not come; came gets the highlighter', () => {
  const rows = html.match(/<li class="topic[ "][\s\S]*?<\/li>/g) ?? [];
  assert.equal(rows.length, arc.topics.length);
  arc.topics.forEach((tp: any, i: number) => {
    const r = textOf(rows[i]);
    if (tp.came) {
      assert.ok(r.includes(`Came: ${tp.marks} marks`), r);
      assert.match(rows[i], /class="[^"]*\bcame\b/);
    } else {
      assert.ok(r.includes("Didn't come"), r);
      assert.ok(!/class="[^"]*\bcame\b/.test(rows[i]));
    }
  });
  assert.ok(arc.topics.some((x: any) => x.came) && arc.topics.some((x: any) => !x.came));
});

test('no studied ticks, no request button, no filter bar', () => {
  const topics = textOf(html.slice(html.indexOf('id="topics"'), html.indexOf('id="predicted"')));
  assert.ok(!/studied|Tick a topic|done/.test(topics), topics.slice(0, 300));
  assert.ok(!/done-box/.test(html));
  assert.ok(!html.includes('docs.google.com/forms'));
  assert.ok(!/Request this course/.test(text));
  assert.ok(!/Tick a topic/.test(text));
});

test('every predicted-paper question shows whether its topic came', () => {
  const sec = html.slice(html.indexOf('id="predicted"'), html.indexOf('id="backup"'));
  const qs = sec.match(/<li class="q"[\s\S]*?<\/li>/g) ?? [];
  assert.ok(qs.length > 0);
  for (const q of qs) assert.match(textOf(q), /topic came|topic did not come/);
  assert.ok(/topic came/.test(sec) && /topic did not come/.test(sec));
});

test('PDF downloads are labelled as predicted', () => {
  assert.ok(text.includes('Download Set 1 (PDF), as predicted'));
  assert.ok(text.includes('Download Set 2 (PDF), as predicted'));
});

test('the real paper is listed with the forecast topic and its rank', () => {
  const sec = textOf(html.slice(html.indexOf('id="real-paper"')));
  const q = a.real_paper[0];
  assert.ok(sec.includes(q.text));
  assert.match(sec, /B9a/);
  assert.match(sec, /forecast topic \d+/);
});

test('home hero carries one Proof line linking to the archive page, and the archive is in Ready now with its score', () => {
  const h = readPage('');
  const hero = h.slice(0, h.indexOf('id="ready"'));
  assert.ok(hero.includes('href="/ARC502/"'));
  assert.ok(textOf(hero).includes(`How we did: ARC502, ${a.exam}, the top ${a.n} topics covered ${a.score}/60 of the real paper (random picks: ${a.random}/60). See how`) || /How we did: \w+, Nov 2026, the top \d+ topics covered/.test(textOf(hero)), textOf(hero).slice(0, 900));
  assert.equal(textOf(main(h)).split('How we did').length - 1, 1);
  assert.ok(h.indexOf('class="proofs') < h.indexOf('class="excerpt'));
  const ready = h.slice(h.indexOf('id="ready"'), h.indexOf('id="browse"'));
  assert.ok(ready.includes('/ARC502/'));
  assert.ok(textOf(ready).includes(`Exam over: ${a.score}/60`), textOf(ready));
  assert.ok(textOf(ready).includes('Forecast'));
});

test('archive pages are in the sitemap, not-ready pages are not', () => {
  const xml = fs.readFileSync(path.join(DIST, 'sitemap-0.xml'), 'utf8');
  assert.ok(xml.includes('https://www.ktupredict.live/ARC502/'));
  assert.ok(!xml.includes('/PCCST501/'));
});

test('branch pages that exist are in the sitemap, and nothing else under /branch/ is', () => {
  const xml = fs.readFileSync(path.join(DIST, 'sitemap-0.xml'), 'utf8');
  const listed = [...xml.matchAll(/<loc>https:\/\/www\.ktupredict\.live(\/branch\/[^<]*)<\/loc>/g)].map((m) => m[1]).sort();
  const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : e.name === 'index.html' ? [path.join(d, e.name)] : []);
  const built = walk(path.join(DIST, 'branch')).map((f) => '/' + path.relative(DIST, path.dirname(f)) + '/').sort();
  assert.ok(built.length > 5);
  assert.deepEqual(listed, built);
  assert.ok(listed.includes('/branch/cse/2024/s5/'));
  assert.ok(!listed.includes('/branch/ce/2024/'));
});

test('archive course is not a live search result, and has print routes', () => {
  const idx = JSON.parse(fs.readFileSync(path.join(DIST, 'search-index.json'), 'utf8'));
  const e = idx.find((x: any) => x.code === 'ARC502');
  assert.equal(e.live, false);
  assert.deepEqual(e.old_codes, ['CST306']);
  assert.ok(pageExists('print/ARC502/set1'));
  assert.ok(textOf(readPage('print/ARC502/set1')).includes('As predicted before the Nov 2026 exam'));
});

test('getCourses allows live and archive, never preview', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'courses-'));
  for (const [code, status] of [['L1', 'live'], ['A1', 'archive'], ['P1', 'preview']]) {
    fs.writeFileSync(path.join(dir, `${code}.json`), JSON.stringify({ code, status }));
  }
  const before = process.env.COURSES_DIR;
  process.env.COURSES_DIR = dir;
  try {
    assert.deepEqual(getCourses().map((c) => c.code), ['A1', 'L1', 'PCEOT503']);
  } finally {
    if (before === undefined) delete process.env.COURSES_DIR; else process.env.COURSES_DIR = before;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the result support card sits after the topic list, not above it', () => {
  const h = readPage('ARC502');
  assert.ok(h.indexOf('class="support result"') > h.indexOf('id="topics"'));
  assert.equal((h.match(/class="support result"/g) ?? []).length, 1);
});
