import test from 'node:test';
import assert from 'node:assert/strict';
import { hide, isStale, migrate, readAll, recent, save, orderKey, topicIds, type CourseProgress, type PageTopic } from '../src/scripts/progress.ts';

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

const raw = [{ name: 'USART', module: 3 }, { name: 'Bus', module: 1 }, { name: 'LED', module: 2 }];
const page = (list: readonly { name: string; module: number }[]): PageTopic[] => {
  const ids = topicIds(list);
  return list.map((t, i) => ({ rank: i + 1, name: t.name, id: ids[i] }));
};

test('topic IDs follow name and module, not rank, and stay unique for repeated names', () => {
  const [usart] = topicIds(raw);
  assert.equal(topicIds([raw[2], raw[0]])[1], usart);
  assert.notEqual(topicIds([{ name: 'USART', module: 4 }])[0], usart);
  const dup = topicIds([{ name: 'X', module: 2 }, { name: 'X', module: 2 }]);
  assert.equal(new Set(dup).size, 2);
  assert.equal(dup[1], `${dup[0]}-2`);
});

test('ticks keep their topics when a re-export reorders them (#109)', () => {
  const before = page(raw);
  const usart = before[0].id;
  const saved: CourseProgress = { name: 'MC', total: 3, done: [usart], doneAt: { [usart]: 5 }, at: 9 };
  const after = page([raw[1], raw[2], raw[0]]);   // USART drops from #1 to #3
  const { doneAt, cleared } = migrate(saved, after, orderKey(after.map((t) => t.name)));
  assert.equal(cleared, false);
  assert.deepEqual([...doneAt], [[usart, 5]]);
  assert.equal(after.find((t) => t.id === usart)?.rank, 3);
});

test('ticks on topics a re-export removed are dropped', () => {
  const ids = page(raw).map((t) => t.id);
  const { doneAt } = migrate({ name: 'MC', total: 3, done: ids, at: 9 }, page(raw.slice(0, 2)), undefined);
  assert.deepEqual([...doneAt.keys()], ids.slice(0, 2));
  assert.deepEqual([...doneAt.values()], [9, 9]);   // no review times saved: count from the last visit
});

test('rank-based ticks move onto IDs when saved against the same order', () => {
  const topics = page(raw);
  const order = orderKey(topics.map((t) => t.name));
  const { doneAt, cleared } = migrate({ name: 'MC', total: 3, done: [1, 3], doneAt: { 3: 7 }, at: 9, order }, topics, order);
  assert.equal(cleared, false);
  assert.deepEqual([...doneAt], [[topics[0].id, 9], [topics[2].id, 7]]);
});

test('rank-based ticks saved against another order are cleared once, not misplaced', () => {
  const topics = page(raw);
  const old = orderKey(['Bus', 'USART', 'LED']);
  const { doneAt, cleared } = migrate({ name: 'MC', total: 3, done: [1], at: 9, order: old }, topics, orderKey(topics.map((t) => t.name)));
  assert.equal(cleared, true);
  assert.equal(doneAt.size, 0);
  assert.deepEqual(migrate(undefined, topics, undefined), { doneAt: new Map(), cleared: false });
});

test('rank-based ticks saved against a past order land on the topics they were made on (#118)', () => {
  const now = page(raw);                                   // USART, Bus, LED
  const before = page([raw[1], raw[2], raw[0]]);           // Bus, LED, USART
  const past = [[orderKey(before.map((t) => t.name)), before.map((t) => t.id)]] as const;
  const order = orderKey(now.map((t) => t.name));
  const { doneAt, cleared } = migrate({ name: 'MC', total: 3, done: [1, 3], at: 9, order: orderKey(before.map((t) => t.name)) }, now, order, past);
  assert.equal(cleared, false);
  assert.deepEqual(new Set(doneAt.keys()), new Set([before[0].id, before[2].id]));   // Bus and USART, not USART and LED
});

test('entries saved before order keys find their past order through the saved next topic', () => {
  const now = page(raw);
  const before = page([raw[1], raw[2], raw[0]]);
  const past = [['x', before.map((t) => t.id)]] as const;
  const order = orderKey(now.map((t) => t.name));
  const { doneAt, cleared } = migrate({ name: 'MC', total: 3, done: [1], at: 9, next: { rank: 2, name: 'LED' } }, now, order, past);
  assert.equal(cleared, false);
  assert.deepEqual([...doneAt.keys()], [before[0].id]);                                // Bus
  assert.equal(migrate({ name: 'MC', total: 3, done: [1], at: 9, next: { rank: 2, name: 'Modes' } }, now, order, past).cleared, true);
});

test('past orders that fit the saved next topic but disagree on the ticked topics clear the ticks', () => {
  const now = page([raw[2], raw[0], raw[1]]);              // LED, USART, Bus: LED is not at 3 any more
  const a = page([raw[1], raw[0], raw[2]]);                // Bus, USART, LED
  const b = page([raw[0], raw[1], raw[2]]);                // USART, Bus, LED: LED at 3 in both
  const order = orderKey(now.map((t) => t.name));
  const both = [['a', a.map((t) => t.id)], ['b', b.map((t) => t.id)]] as const;
  const legacy = (done: number[]): CourseProgress => ({ name: 'MC', total: 3, done, at: 9, next: { rank: 3, name: 'LED' } });
  assert.equal(migrate(legacy([1]), now, order, both).cleared, true);           // Bus or USART?
  const agree = migrate(legacy([1, 2]), now, order, both);                       // Bus and USART either way
  assert.equal(agree.cleared, false);
  assert.deepEqual(new Set(agree.doneAt.keys()), new Set([a[0].id, a[1].id]));
});

test('hide takes a course off recent() but keeps its ticks; saving it again shows it', () => {
  const mem = new Map<string, string>();
  const ls = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); } };
  Object.defineProperty(globalThis, 'localStorage', { value: ls, configurable: true });
  try {
    save('PCCST503', { ...base, done: ['a', 'b'], at: 2 });
    save('PCCST502', { ...base, done: ['c'], at: 1 });
    hide('PCCST503');
    hide('NOPE999');
    assert.deepEqual(recent(4).map((c) => c.code), ['PCCST502']);
    assert.deepEqual(readAll().PCCST503?.done, ['a', 'b']);
    assert.equal(readAll().NOPE999, undefined);
    save('PCCST503', { ...base, done: ['a', 'b'], at: 3 });
    assert.deepEqual(recent(4).map((c) => c.code), ['PCCST503', 'PCCST502']);
  } finally {
    delete (globalThis as { localStorage?: unknown }).localStorage;
  }
});
