import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pageExists, readPage, textOf } from './helpers.ts';
import { getCourses } from '../src/lib/courses.ts';
import { SUPPORT } from '../src/site.config.ts';

const live = getCourses();
const norm = (s: string) => s.replace(/\s+/g, ' ');
const pdfText = (file: string, extra: string[] = []) => norm(execFileSync('pdftotext', [...extra, file, '-']).toString());
const pages = (file: string) => Number(/Pages:\s+(\d+)/.exec(execFileSync('pdfinfo', [file]).toString())![1]);
const pageImage = (file: string, page: number) => execFileSync('pdftoppm', ['-f', String(page), '-l', String(page), '-r', '35', '-singlefile', '-png', file]);
const annotationLinks = (file: string) => [...execFileSync('pdfinfo', ['-url', file]).toString().matchAll(/^\s*(\d+)\s+Annotation\s+(\S+)\s*$/gm)]
  .map(([, page, url]) => ({ page: Number(page), url }));
const extraText = /Thank you for downloading|Support KTUPredict|not affiliated|not an official KTU paper|most repeated past questions|answer key|worked answer|ktupredict\.live/i;

test('print routes exist for each set, with no site chrome, and are noindex', () => {
  assert.ok(pageExists('print/PCCST502/set1'));
  assert.ok(pageExists('print/PCCST502/set2'));
  assert.ok(pageExists('print/PCEOT501/set1'));
  assert.ok(!pageExists('print/PCEOT501/set2'));
  const h = readPage('print/PCCST502/set1');
  assert.match(h, /<meta name="robots" content="noindex"/);
  assert.ok(!h.includes('site-header'));
  assert.match(h, /class="watermark" aria-hidden="true"><span class="logo[^"]*"[^>]*><svg/);
  assert.match(textOf(h), /PART A.*PART B/);
  assert.doesNotMatch(textOf(h), extraText);
});

test('every live course has its question-only PDFs on disk', () => {
  assert.ok(live.length > 0);
  for (const c of live) {
    for (const set of ['set1', 'set2'] as const) {
      const rel = c.pdf[set];
      if (!rel) {
        assert.ok(!fs.existsSync(`public/pdf/${c.code}-${set}.pdf`), `${c.code} ${set} should not exist`);
        continue;
      }
      const file = path.join('public', rel);
      assert.ok(fs.existsSync(file), `${file} missing: run pnpm run pdf`);
      const firstQuestionPage = pdfText(file, ['-f', '2', '-l', '2']);
      assert.ok(firstQuestionPage.includes(`Course Code: ${c.code} Course Name: ${c.name} Max. Marks: ${c.pattern.total}`), `${file} course heading`);
      const t = pdfText(file, ['-f', '2', '-l', String(pages(file) - 1)]);
      if (c.pattern.part_a > 0) {
        assert.match(t, /PART A/i);
        assert.match(t, /PART B/i);
      } else {
        assert.doesNotMatch(t, /PART A/i);
        assert.match(t, /Module 1/i);
      }
      assert.doesNotMatch(t, extraText);
      const paper = (set === 'set1' ? c.predicted : c.backup)!;
      const sample = c.pattern.part_a > 0 ? paper.A[0].text : paper.B[0].options[0][0].text;
      assert.ok(t.includes(sample.slice(0, 20)));
    }
  }
});

test('every PDF keeps both supplied covers and has a faint logo on every question page', () => {
  const frontPage = 'data/pdf/KTUPredict-A4-Cover.pdf';
  const cover = pageImage(frontPage, 1);
  const coverLinks = annotationLinks(frontPage).map((link) => link.url).sort();
  const backPage = 'data/pdf/KTUPredict-A4-Back-Page.pdf';
  const backImage = pageImage(backPage, 1);
  const backLinks = annotationLinks(backPage).map((link) => link.url).sort();
  const supportUrl = new URL(SUPPORT.url, 'https://ktupredict.live').href;
  assert.ok(coverLinks.includes('https://ktupredict.live/'), 'front cover homepage link');
  assert.ok(coverLinks.includes(supportUrl), 'front cover support link');
  assert.ok(backLinks.includes(supportUrl), 'back page support link');
  for (const c of live) {
    for (const set of ['set1', 'set2'] as const) {
      const rel = c.pdf[set];
      if (!rel) continue;
      const file = path.join('public', rel);
      const last = pages(file);
      assert.ok(pageImage(file, 1).equals(cover), `${file} first page matches the supplied cover`);
      assert.ok(pageImage(file, last).equals(backImage), `${file} last page matches the supplied back page`);
      assert.match(pdfText(file, ['-f', '2', '-l', '2']), c.pattern.part_a > 0 ? /PART A/ : /Module 1/);
      const links = annotationLinks(file);
      assert.deepEqual(links.filter((link) => link.page === 1).map((link) => link.url).sort(), coverLinks, `${file} cover links`);
      assert.deepEqual(links.filter((link) => link.page === last).map((link) => link.url).sort(), backLinks, `${file} back page links`);
      assert.ok(!links.some((link) => link.page > 1 && link.page < last), `${file} question pages have no links`);
      for (let p = 2; p < last; p++) {
        const image = execFileSync('pdftoppm', ['-gray', '-singlefile', '-r', '36', '-f', String(p), '-l', String(p), file]);
        const pgmHeader = /^P5\n\d+ \d+\n255\n/.exec(image.toString('latin1', 0, 30));
        assert.ok(pgmHeader, `${file} page ${p} grayscale render`);
        const pixels = image.subarray(pgmHeader[0].length);
        // At 8.5% opacity the black logo renders near 233 on white. Ordinary text antialiasing
        // does not fill this much of the page with such a narrow band of gray.
        const faint = pixels.reduce((sum, level) => sum + Number(level >= 231 && level <= 235), 0);
        assert.ok(faint > pixels.length * 0.07, `${file} page ${p} large faint watermark`);
      }
    }
  }
});

test('no stale PDFs', () => {
  const want = new Set(live.flatMap((c) => [c.pdf.set1, c.pdf.set2].filter(Boolean).map((p: string) => path.basename(p))));
  for (const f of fs.existsSync('public/pdf') ? fs.readdirSync('public/pdf') : []) assert.ok(want.has(f), `stale ${f}`);
});
