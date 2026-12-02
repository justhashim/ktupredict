import test from 'node:test';
import assert from 'node:assert/strict';
import { main, readPage, textOf } from './helpers.ts';

const PROXY = 'https://sac-pdf-proxy.ksucetsac2024.workers.dev?url=';
const LINK_OPEN = '<a class="doc-link"';
/** Syllabus, model paper, and the first two series papers of the fixture's three. */
const SHOWN_DOCS = 4;
/** The four documents plus the source credit. */
const NEW_TAB_LINKS = SHOWN_DOCS + 1;

const docsBlock = (html: string): string => {
  const id = html.indexOf('id="course-docs"');
  if (id === -1) return '';
  const start = html.lastIndexOf('<aside', id);
  return html.slice(start, html.indexOf('</aside>', start));
};
/** The href of each document link, in page order, with &amp; decoded. */
const hrefs = (block: string): readonly string[] =>
  block.split(LINK_OPEN).slice(1).map((tag) => {
    const from = tag.indexOf('href="') + 'href="'.length;
    return tag.slice(from, tag.indexOf('"', from)).replaceAll('&amp;', '&');
  });
const count = (haystack: string, needle: string): number => haystack.split(needle).length - 1;

test('a course with documents lists syllabus, model paper and two series papers', () => {
  const block = docsBlock(main(readPage('PBCST504')));
  assert.ok(block, 'docs block missing');
  const text = textOf(block);
  assert.ok(text.startsWith('Syllabus and papers'), text);
  assert.ok(text.includes('Syllabus PDF (opens in a new tab) Official KTU, from page 16'), text);
  // The model paper is KTU's sample for the scheme, not a sitting: no year.
  assert.ok(text.includes('Model paper PDF (opens in a new tab) Official KTU Series'), text);
  // A series paper shows the month it was held, or its batch when the date is missing or malformed.
  assert.ok(text.includes('Series test 1 PDF (opens in a new tab) CET internal exam, February 2025'), text);
  assert.ok(text.includes('Series test 2 PDF (opens in a new tab) CET internal exam, 2024 batch'), text);
  assert.ok(!text.includes('Feb 2025'), text);
  assert.ok(text.includes('From KSU Student Assist Cell, CET'), text);
  const links = hrefs(block);
  assert.equal(links.length, SHOWN_DOCS);
  assert.ok(links.every((h) => h.startsWith(PROXY)), links.join('\n'));
  assert.ok(links[0].endsWith('#page=16'));
  assert.ok(!block.includes('series-3'));
  assert.equal(count(block, 'target="_blank" rel="noopener noreferrer"'), NEW_TAB_LINKS);
});

test('links outside the allowlist are dropped, and an empty list renders no block', () => {
  const html = readPage('PCCST502');
  assert.equal(docsBlock(html), '');
  assert.ok(!html.includes('evil.example'));
  assert.ok(!html.includes('javascript:alert'));
});

test('a course not listed has no block', () => {
  assert.equal(docsBlock(readPage('PCCST503')), '');
});

test('a not-ready course still shows the papers it has', () => {
  const block = docsBlock(main(readPage('PCEOT503')));
  assert.ok(block, 'docs block missing on the not-ready page');
  assert.ok(textOf(block).includes('Official KTU, whole semester'));
  assert.equal(hrefs(block).length, 1);
});
