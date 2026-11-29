import test from 'node:test';
import assert from 'node:assert/strict';
import { sessionLabels, weightOf } from '../src/lib/links.ts';
import { groupHits } from '../src/scripts/search.ts';

test('weightOf clamps to 8%..100%', () => {
  assert.equal(weightOf(9, 9), 1);
  assert.equal(weightOf(0, 9), 0.08);
  assert.equal(weightOf(1, 40), 0.08);
  assert.equal(weightOf(3, 5), 0.6);
  assert.equal(weightOf(1, 0), 0.08);
});

test('session labels drop course codes and repeats', () => {
  assert.deepEqual(sessionLabels(['Dec 2022 AMT305', '2025 AMT305', '2025 CST413', 'May 2025 AMT305']), ['Dec 2022', '2025', 'May 2025']);
  assert.deepEqual(sessionLabels(['Model paper']), ['Model paper']);
});

test('groupHits splits ready (live or archive) from the rest', () => {
  const e = (code: string, live: boolean, archive?: boolean) => ({ code, name: 'Networks', old_codes: [], branches: [], semester: 'S1', live, ...(archive ? { archive } : {}) });
  const g = groupHits([e('A', false), e('B', true), e('C', false, true)], 'networks');
  assert.deepEqual(g.ready.map((x) => x.code), ['B', 'C']);
  assert.deepEqual(g.rest.map((x) => x.code), ['A']);
  assert.equal(groupHits([e('A', false)], 'zzz').ready.length, 0);
});
