import test from 'node:test';
import assert from 'node:assert/strict';
import { doneKey, parseDone, safeStorage, serializeDone, toggleDone } from '../src/lib/storage.ts';

test('throwing storage falls back to memory', () => {
  const s = safeStorage(() => { throw new Error('denied'); });
  s.write('k', '1');
  assert.equal(s.read('k'), '1');
});

test('undefined storage falls back to memory', () => {
  const s = safeStorage(() => undefined);
  assert.equal(s.read('k'), null);
  s.write('k', 'v');
  assert.equal(s.read('k'), 'v');
});

test('storage whose methods throw', () => {
  const bad = { getItem() { throw new Error(); }, setItem() { throw new Error(); } } as unknown as Storage;
  const s = safeStorage(() => bad);
  s.write('k', 'v');
  assert.equal(s.read('k'), 'v');
});

test('working storage is used and read back', () => {
  const m = new Map<string, string>();
  const ok = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } } as unknown as Storage;
  const s = safeStorage(() => ok);
  s.write('k', 'v');
  assert.equal(m.get('k'), 'v');
  assert.equal(s.read('k'), 'v');
});

test('corrupt saved value ignored', () => {
  assert.deepEqual(parseDone('not json'), []);
  assert.deepEqual(parseDone(null), []);
  assert.deepEqual(parseDone('{"a":1}'), []);
  assert.deepEqual(parseDone('[1,"x",2.5,null,3]'), [1, 3]);
});

test('done set round trip and toggle', () => {
  assert.equal(doneKey('PCCST502'), 'ktupredict:done:PCCST502');
  assert.equal(serializeDone(new Set([3, 1, 2])), '[1,2,3]');
  const s = toggleDone(new Set([1]), 2, true);
  assert.deepEqual([...s].sort(), [1, 2]);
  assert.deepEqual([...toggleDone(s, 1, false)], [2]);
});
