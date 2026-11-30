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
const firstPageImage = (file: string) => execFileSync('pdftoppm', ['-f', '1', '-l', '1', '-r', '35', '-singlefile', '-png', file]);

test('print routes exist for each set, with no site chrome, and are noindex', () => {
  assert.ok(pageExists('print/PCCST502/set1'));
  assert.ok(pageExists('print/PCCST502/set2'));
  assert.ok(pageExists('print/PCEOT501/set1'));
  assert.ok(!pageExists('print/PCEOT501/set2'));
  const h = readPage('print/PCCST502/set1');
  assert.match(h, /<meta name="robots" content="noindex"/);
  assert.ok(!h.includes('site-header'));
  const t = textOf(h);
  assert.ok(t.includes('KTUPredict practice paper, Set 1: built from the most repeated past questions. Not an official KTU paper.'));
  assert.ok(textOf(readPage('print/PCCST502/set2')).includes('KTUPredict practice paper, Set 2: built from the next most repeated past questions. Not an official KTU paper.'));
  assert.ok(!/worked answer|answer key/i.test(t));
  assert.ok(!/university|kerala/i.test(t.replace(/Not affiliated with APJ Abdul Kalam Technological University/, '')));
});

test('every live course has its PDFs on disk, labelled, with the footer', () => {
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
      const t = pdfText(file);
      const label = c.practice_forecast ? 'KTUPredict syllabus-led practice paper' : 'KTUPredict practice paper';
      const which = c.practice_forecast
        ? (set === 'set1' ? 'Set 1' : 'Set 2')
        : c.first_exam
        ? (set === 'set1' ? 'Set 1: official model paper questions' : 'Set 2')
        : set === 'set1' ? 'Set 1: built from the most repeated past questions' : 'Set 2: built from the next most repeated past questions';
      assert.ok(t.includes(`${label}, ${which}. Not an official KTU paper.`), `${file} label`);
      assert.ok(t.includes(`ktupredict.live/${c.code} · ${c.practice_forecast ? 'topics and worked checks' : 'topics and notes pages for every question'}`), `${file} footer`);
      assert.match(t, /Not affiliated with APJ Abdul Kalam Technological University/);
      assert.match(t, /PART A/i);
      assert.match(t, /PART B/i);
      assert.ok(!/answer key|worked answer/i.test(t));
      assert.ok(t.includes((set === 'set1' ? c.predicted : c.backup)!.A[0].text.slice(0, 20)));
      assert.match(t, /Thank you for downloading!/);
      assert.ok(execFileSync('pdfinfo', ['-url', file]).toString().includes(SUPPORT.url), `${file} clickable support link`);
    }
  }
});

test('every PDF starts with the supplied cover and keeps the watermark and footer on the paper pages', () => {
  const cover = firstPageImage('data/pdf/KTUPredict-A4-Cover.pdf');
  for (const c of live) {
    for (const set of ['set1', 'set2'] as const) {
      const rel = c.pdf[set];
      if (!rel) continue;
      const file = path.join('public', rel);
      assert.ok(firstPageImage(file).equals(cover), `${file} first page matches the supplied cover`);
      assert.match(pdfText(file, ['-f', '2', '-l', '2']), /PART A/);
      const links = execFileSync('pdfinfo', ['-url', file]).toString();
      assert.match(links, /^\s*1\s+Annotation\s+https:\/\/ktupredict\.live\/$/m, `${file} cover link`);
      assert.ok(links.split('\n').some((line) => norm(line.trim()) === `2 Annotation ${SUPPORT.url}`), `${file} paper support link`);
      for (let p = 2; p <= pages(file); p++) {
        const t = pdfText(file, ['-f', String(p), '-l', String(p)]);
        const raw = execFileSync('pdftotext', ['-f', String(p), '-l', String(p), '-raw', file, '-']).toString();
        assert.match(raw, /^ktupredict\.live$/m, `${file} page ${p} watermark`);
        assert.ok(t.includes(`ktupredict.live/${c.code}`), `${file} page ${p}`);
        assert.ok(t.includes('Not affiliated with APJ Abdul Kalam Technological University'), `${file} page ${p} disclaimer`);
      }
    }
  }
});

test('no stale PDFs', () => {
  const want = new Set(live.flatMap((c) => [c.pdf.set1, c.pdf.set2].filter(Boolean).map((p: string) => path.basename(p))));
  for (const f of fs.existsSync('public/pdf') ? fs.readdirSync('public/pdf') : []) assert.ok(want.has(f), `stale ${f}`);
});
