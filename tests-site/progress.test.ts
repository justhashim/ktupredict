import test from 'node:test';
import assert from 'node:assert/strict';
import { isStale, orderKey, type CourseProgress } from '../src/scripts/progress.ts';

const base: CourseProgress = { name: 'MC', total: 3, done: [1, 2], at: 0 };
const names = ['USART', 'Bus', 'LED'];
const nameAt = (r: number): string | undefined => names[r - 1];

test('orderKey changes when the topic order changes and is stable otherwise', () => {
  assert.equal(orderKey(names), orderKey([...names]));
  assert.notEqual(orderKey(names), orderKey(['Bus', 'USART', 'LED']));
  assert.match(orderKey(names), /^[0-9a-f]{8}$/);
});

test('ticks saved against another order are stale; the same order keeps them', () => {
  const order = orderKey(names);
  assert.equal(isStale({ ...base, order }, order, nameAt), false);
  assert.equal(isStale({ ...base, order: orderKey(['Bus', 'USART', 'LED']) }, order, nameAt), true);
});

test('entries saved before the order key are checked through their saved next topic', () => {
  const order = orderKey(names);
  assert.equal(isStale({ ...base, next: { rank: 3, name: 'LED' } }, order, nameAt), false);
  assert.equal(isStale({ ...base, next: { rank: 3, name: 'Modes' } }, order, nameAt), true);
  assert.equal(isStale({ ...base }, order, nameAt), false);   // nothing to compare: keep
});

test('nothing to clear without ticks, saved progress or a page order', () => {
  assert.equal(isStale(undefined, 'x', nameAt), false);
  assert.equal(isStale({ ...base, done: [], order: 'y' }, 'x', nameAt), false);
  assert.equal(isStale({ ...base, order: 'y' }, undefined, nameAt), false);
});
