import test from 'node:test';
import assert from 'node:assert/strict';
import { readPage, textOf } from './helpers.ts';

test('home excerpt never shows a keyword-bag topic name', () => {
  const h = readPage('');
  const sec = h.slice(h.indexOf('class="excerpt'), h.indexOf('id="ready"'));
  const names = [...sec.matchAll(/<span class="topic[^"]*"[^>]*>([\s\S]*?)<\/span>/g)].map((m) => textOf(m[1]));
  assert.equal(names.length, 5);
  for (const n of names) assert.ok(!/^Module \d+: \w+, \w+/.test(n), n);
});
