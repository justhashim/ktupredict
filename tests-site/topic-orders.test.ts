import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { orderKey, topicIds } from '../src/scripts/progress.ts';
import { pastOrders } from '../src/lib/topic-orders.ts';

interface Topic { readonly rank: number; readonly name: string; readonly module: number }
const orders = JSON.parse(fs.readFileSync('data/topic-orders.json', 'utf8')) as Record<string, [string, string[]][]>;

test('data/topic-orders.json holds every live course order (run node scripts/topic_orders.ts after an export)', () => {
  fs.readdirSync('courses').filter((f) => f.endsWith('.json')).forEach((f) => {
    const code = f.slice(0, -'.json'.length);
    const topics = [...(JSON.parse(fs.readFileSync(`courses/${f}`, 'utf8')) as { topics: Topic[] }).topics].sort((a, b) => a.rank - b.rank);
    const key = orderKey(topics.map((t) => t.name));
    assert.deepEqual(orders[code]?.[0], [key, [...topicIds(topics)]], `${code}: current order is not first in data/topic-orders.json`);
  });
});

test('pastOrders leaves out the current order, keeps newest first, and knows no other courses', () => {
  const [code, mine] = Object.entries(orders).find(([, o]) => o.length > 1)!;
  assert.deepEqual(pastOrders(code, mine[0][0]), mine.slice(1));
  assert.deepEqual(pastOrders('NOPE999', undefined), []);
});
