import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { main, pageExists, readPage, textOf, DIST } from './helpers.ts';
import { requestUrl } from '../src/lib/form.ts';
import { filterIndex } from '../src/scripts/search.ts';

const catalogue = JSON.parse(fs.readFileSync('site-fixtures/catalogue.json', 'utf8'));
const idx = JSON.parse(fs.readFileSync(path.join(DIST, 'search-index.json'), 'utf8'));
const unescape = (s: string) => s.replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"');

test('not-ready page', () => {
  const entry = catalogue.find((e: any) => e.code === 'PCCST501');
  const html = readPage('PCCST501');
  assert.ok(textOf(main(html)).includes("We're not confident enough in this one yet"));
  const href = [...html.matchAll(/<a [^>]*href="([^"]+)"/g)].map((m) => unescape(m[1])).find((h) => h.startsWith('https://docs.google.com/forms'));
  assert.equal(href, requestUrl(entry));
  assert.ok(!/noindex/.test(html));
  assert.match(html, /<title>PCCST501 Computer Networks: important topics and predicted paper \| KTUPredict<\/title>/);
});

test('home browse', () => {
  const html = readPage('');
  const t = textOf(main(html));
  for (const b of ['Computer Science and Engineering', 'Electronics and Communication Engineering', 'Electrical and Electronics Engineering', 'Mechanical Engineering', 'Civil Engineering']) {
    assert.ok(t.includes(b), b);
  }
  assert.match(t, /Study the topics that actually come\. Exam forecasts for KTU courses, with the notes pages to read\./);
  assert.match(html, /<details[^>]*data-branch="Computer Science and Engineering"/);
  assert.ok(/data-semester="S5"/.test(html));
  assert.ok(html.includes('href="/PCCST502/"'));
  assert.ok(html.includes('href="/PCCST501/"'));
  assert.ok(html.includes('id="search"'));
});

test('live courses are marked ready in browse', () => {
  const full = readPage('');
  const html = full.slice(full.indexOf('id="browse"'));
  const m = html.match(/<li[^>]*>\s*<a href="\/PCCST502\/"[\s\S]*?<\/li>/);
  assert.ok(m && /ready/i.test(m[0]));
  const n = html.match(/<li[^>]*>\s*<a href="\/PCCST501\/"[\s\S]*?<\/li>/);
  assert.ok(n && !/ready/i.test(n[0]));
});

test('branch-less live course has a page, is searchable, is outside branch browsing', () => {
  assert.ok(pageExists('PCEOT501'));
  const e = idx.find((x: any) => x.code === 'PCEOT501');
  assert.deepEqual([e.live, e.branches], [true, []]);
  const html = readPage('');
  const browse = html.slice(html.indexOf('id="browse"'), html.indexOf('</main>'));
  assert.ok(browse.includes('/PCCST502/'));
  assert.ok(!browse.includes('/PCEOT501/'));
  assert.ok(html.slice(0, html.indexOf('id="browse"')).includes('href="/PCEOT501/"'));
  assert.ok(filterIndex(idx, 'pceot')[0].code === 'PCEOT501');
});

test('search index', () => {
  const daa = idx.find((e: any) => e.code === 'PCCST502');
  assert.equal(daa.live, true);
  assert.deepEqual(daa.old_codes, ['CST306', 'CS302']);
  assert.equal(idx.find((e: any) => e.code === 'PCCST501').live, false);
  assert.ok(idx.some((e: any) => e.code === 'ITT201' && e.live === false));
  assert.deepEqual(Object.keys(daa).sort(), ['branches', 'code', 'live', 'name', 'old_codes', 'semester']);
});

test('filterIndex', () => {
  assert.equal(filterIndex(idx, 'cst306')[0].code, 'PCCST502');
  assert.equal(filterIndex(idx, 'design ana')[0].code, 'PCCST502');
  assert.equal(filterIndex(idx, 'COMPUTER NET')[0].code, 'PCCST501');
  assert.deepEqual(filterIndex(idx, ''), []);
  assert.deepEqual(filterIndex(idx, '   '), []);
  assert.deepEqual(filterIndex(idx, 'zzzzqq'), []);
  const live = filterIndex([{ code: 'A1', name: 'Networks', old_codes: [], branches: [], semester: 'S1', live: false }, { code: 'B1', name: 'Networks', old_codes: [], branches: [], semester: 'S1', live: true }], 'networks');
  assert.deepEqual(live.map((e) => e.code), ['B1', 'A1']);
  const many = Array.from({ length: 40 }, (_, i) => ({ code: `X${i}`, name: 'Same', old_codes: [], branches: [], semester: 'S1', live: false }));
  assert.equal(filterIndex(many, 'same').length, 20);
});

test('sitemap excludes print routes', () => {
  const xml = fs.readFileSync(path.join(DIST, 'sitemap-0.xml'), 'utf8');
  assert.ok(xml.includes('https://ktupredict.vercel.app/PCCST502/'));
  assert.ok(xml.includes('https://ktupredict.vercel.app/PCCST501/'));
  assert.ok(xml.includes('https://ktupredict.vercel.app/PCEOT501/'));
  assert.ok(!xml.includes('/print/'));
});

test('about page', () => {
  const t = textOf(main(readPage('about')));
  assert.match(t, /quality (gate|check)/i);
  assert.match(t, /Not affiliated/i);
  assert.match(t, /ktunotes/i);
  assert.match(t, /headline/i);
  assert.match(t, /rolling test on past papers/i);
  assert.match(t, /average of at least 10 points .* 30%, 40%, 50% and 60%/i);
  assert.match(t, /newest paper .* not worse than random/i);
  assert.match(t, /at least four usable past papers/i);
  assert.match(t, /at most a fifth/i);
  assert.doesNotMatch(t, /track record/i);
  assert.doesNotMatch(t, /worst test result|worst case/i);
});

test('404 has search and a way home', () => {
  const html = fs.readFileSync(path.join(DIST, '404.html'), 'utf8');
  assert.ok(html.includes('id="search"'));
  assert.ok(html.includes('href="/"'));
});

test('footer on every kind of page', () => {
  for (const r of ['', 'about', 'PCCST502', 'PCCST501']) {
    assert.match(textOf(readPage(r)), /Not affiliated with APJ Abdul Kalam Technological University/);
  }
});

test('about page says an owner can release a course below the bar', () => {
  assert.match(textOf(main(readPage('about'))), /owner can release a course that misses the second check, and its page then says so/);
});
