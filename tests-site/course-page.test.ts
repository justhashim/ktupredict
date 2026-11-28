import test from 'node:test';
import assert from 'node:assert/strict';
import { loadFixture, main, readPage, textOf } from './helpers.ts';

const daa = loadFixture('PCCST502');
const pceot = loadFixture('PCEOT501');
const html = readPage('PCCST502');
const text = textOf(main(html));
const xss = readPage('XSS999');

const section = (h: string, id: string, next: string): string => {
  const a = h.indexOf(`id="${id}"`);
  const b = h.indexOf(`id="${next}"`, a + 1);
  return h.slice(a, b === -1 ? undefined : b);
};

test('title and headline', () => {
  assert.match(html, /<title>PCCST502 Design and Analysis of Algorithms: important topics and predicted paper \| KTUPredict<\/title>/);
  assert.match(html, /<link rel="canonical" href="https:\/\/ktupredict\.vercel\.app\/PCCST502\/"/);
  const h = daa.headline;
  assert.ok(text.includes(`Study these ${h.n} topics → about ${h.score}/60 on the model paper (random picks: ${h.random}/60)`), text.slice(0, 600));
});

test('headline says last paper only for a real paper', () => {
  const t = textOf(main(readPage('PCEOT501')));
  assert.match(t, /Study these \d+ topics → about \d+\/60 on the last paper \(random picks: \d+\/60\)/);
});

test('headline wording for a backtest basis', () => {
  const t = textOf(main(readPage('BTK101')));
  assert.match(t, /about \d+\/60 on past papers \(random picks: \d+\/60\)/);
  assert.ok(!/on the last paper/.test(t));
  assert.ok(!/href="\/pdf\/BTK101/.test(readPage('BTK101')));
});

test('header and badge', () => {
  assert.match(text, /PCCST502/);
  assert.match(text, /Computer Science and Engineering/);
  assert.match(text, /passed quality check/i);
  assert.match(text, /Earlier codes: CST306, CS302/);
});

test('predicted paper layout', () => {
  const s = section(html, 'predicted', 'backup');
  assert.equal((s.match(/data-part="A"/g) ?? []).length, 8);
  assert.equal((s.match(/data-module-group="/g) ?? []).length, 4);
  assert.ok((textOf(s).match(/answer one/gi) ?? []).length >= 4);
  const qs = daa.predicted.A.length + daa.predicted.B.flatMap((b: any) => b.options.flat()).length;
  assert.equal((s.match(/href="#t\d+"/g) ?? []).length, qs);
  assert.match(text, /Not an official KTU paper/);
});

test('backup paper present with set 2 and absent without', () => {
  assert.ok(html.includes('id="backup"'));
  assert.match(text, /other often-asked questions/);
  assert.doesNotMatch(text, /most likely one of these/);
  const p = readPage('PCEOT501');
  assert.ok(!p.includes('id="backup"'));
  assert.ok(!p.includes('/pdf/PCEOT501-set2.pdf'));
  assert.ok(p.includes('/pdf/PCEOT501-set1.pdf'));
});

test('downloads', () => {
  assert.ok(html.includes('href="/pdf/PCCST502-set1.pdf"'));
  assert.ok(html.includes('href="/pdf/PCCST502-set2.pdf"'));
});

test('topic rows', () => {
  const rows = html.match(/<li[^>]*class="[^"]*\btopic\b[^"]*"[^>]*>/g) ?? [];
  assert.equal(rows.length, daa.topics.length);
  assert.ok(html.includes('id="t1"') && html.includes('data-module="1"'));
  assert.match(text, /Must do/);
  assert.match(text, /Quick revise/);
  assert.match(text, /asked in \d+ of 8 papers/);
});

test('notes without url show pages, never an empty href', () => {
  const t = textOf(main(html));
  assert.ok(t.includes('Module 1 notes · pages 42–52'));
  assert.ok(!/href=""/.test(html));
  assert.ok(!/href="null"/.test(html));
  assert.ok(!/href="undefined"/.test(html));
});

test('notes with an allowed url are links', () => {
  assert.match(html, /<a [^>]*href="https:\/\/drive\.google\.com\/file\/d\/1KFG-kXaxXvJYJ0vgzvVAal3wOGJRZ2gu\/view"/);
});

test('only allowed hrefs in main', () => {
  const ok = (u: string) => {
    const x = new URL(u);
    return x.protocol === 'https:' && (x.hostname === 'drive.google.com' || x.hostname === 'ktunotes.in' || x.hostname === 'ktunotes.live' || x.hostname.endsWith('.ktunotes.live') || x.hostname === 'docs.google.com');
  };
  for (const page of [html, xss]) {
    for (const m of main(page).matchAll(/href="(https?:[^"]+)"/g)) assert.ok(ok(m[1]), m[1]);
  }
});

test('xss text is escaped', () => {
  assert.ok(!xss.includes('<script>alert(1)</script>'));
  assert.ok(xss.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(!/<img[^>]+onerror/.test(xss));
  assert.ok(!xss.includes('<script>alert(2)</script>'));
  assert.ok(!xss.includes('<script>alert(3)</script>'));
  assert.ok(!xss.includes('evil.example'));
  assert.ok(xss.includes('{{7*7}}'));
  assert.ok(xss.includes('A'.repeat(2000)));
});

test('long words wrap', () => {
  assert.ok(/overflow-wrap:\s*anywhere/.test(readCss()));
});

test('no answers section', () => {
  assert.ok(!/worked answer/i.test(text));
});

test('study plan copy', () => {
  assert.ok(text.includes('Pick one Part B question in each module and get solid on it: that covers 36 marks.'));
});

test('how sure are we is collapsed', () => {
  assert.match(html, /<details[^>]*id="confidence"/);
  assert.doesNotMatch(html, /ktu\.py|prepare/);
  assert.match(textOf(html), /Built from \d+ papers and \d+ questions/);
  assert.match(text, /How sure are we\?/);
});

test('not-ready course not shown as live', () => {
  const nr = readPage('PCCST501');
  assert.ok(!/passed quality check/i.test(nr));
});

import fs from 'node:fs';
import path from 'node:path';
function readCss(): string {
  const dir = path.resolve('dist-test/_astro');
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.css')).map((f) => fs.readFileSync(path.join(dir, f), 'utf8')) : [];
  return [...files, readPage('PCCST502')].join('\n');
}
