import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pageExists, readPage, textOf } from './helpers.ts';

const live = fs.readdirSync('courses').filter((f) => f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(path.join('courses', f), 'utf8')));
const norm = (s: string) => s.replace(/\s+/g, ' ');
const pdfText = (file: string, extra: string[] = []) => norm(execFileSync('pdftotext', [...extra, file, '-']).toString());
const pages = (file: string) => Number(/Pages:\s+(\d+)/.exec(execFileSync('pdfinfo', [file]).toString())![1]);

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
      assert.ok(fs.existsSync(file), `${file} missing: run npm run pdf`);
      const t = pdfText(file);
      const sources = (set === 'set2' && c.backup ? [...new Set([...c.backup.A, ...c.backup.B.flatMap((b: any) => b.options.flat())].map((q: any) => q.source))] : []);
      const which = c.first_exam
        ? (set === 'set1' ? "Set 1: the official model paper's questions regrouped into the exam layout" : `Set 2: practice questions, not past papers. Sources: ${sources.join('; ')}`)
        : set === 'set1' ? 'Set 1: built from the most repeated past questions' : 'Set 2: built from the next most repeated past questions';
      assert.ok(t.includes(`KTUPredict practice paper, ${which}. Not an official KTU paper.`), `${file} label`);
      assert.ok(t.includes(`ktupredict.vercel.app/${c.code} · topics and notes pages for every question`), `${file} footer`);
      assert.match(t, /Not affiliated with APJ Abdul Kalam Technological University/);
      assert.match(t, /PART A/i);
      assert.match(t, /PART B/i);
      assert.ok(!/answer key|worked answer/i.test(t));
      assert.ok(t.includes(c.predicted.A[0].text.slice(0, 20)) || set === 'set2');
    }
  }
});

test('footer on every page', () => {
  for (const c of live) {
    for (const set of ['set1', 'set2'] as const) {
      const rel = c.pdf[set];
      if (!rel) continue;
      const file = path.join('public', rel);
      for (let p = 1; p <= pages(file); p++) {
        const t = pdfText(file, ['-f', String(p), '-l', String(p)]);
        assert.ok(t.includes(`ktupredict.vercel.app/${c.code}`), `${file} page ${p}`);
        assert.ok(t.includes('Not affiliated with APJ Abdul Kalam Technological University'), `${file} page ${p} disclaimer`);
      }
    }
  }
});

test('no stale PDFs', () => {
  const want = new Set(live.flatMap((c) => [c.pdf.set1, c.pdf.set2].filter(Boolean).map((p: string) => path.basename(p))));
  for (const f of fs.existsSync('public/pdf') ? fs.readdirSync('public/pdf') : []) assert.ok(want.has(f), `stale ${f}`);
});
