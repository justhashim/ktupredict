import fs from 'node:fs';
import type { PastOrders } from '../scripts/progress.ts';

const ordersFile = (): string => process.env.TOPIC_ORDERS ?? 'data/topic-orders.json';

/** Every topic order a course's page has shipped except `current` (see scripts/topic_orders.ts), newest first, so
 * ticks a stale tab saved by rank can still be placed after a re-export reorders topics. */
export const pastOrders = (code: string, current: string | undefined): PastOrders => {
  const file = ordersFile();
  const all: unknown = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  const mine: unknown = all && typeof all === 'object' ? (all as Record<string, unknown>)[code] : undefined;
  if (!Array.isArray(mine)) return [];
  return mine.filter((pair): pair is [string, string[]] => Array.isArray(pair) && typeof pair[0] === 'string'
    && pair[0] !== current && Array.isArray(pair[1]) && pair[1].every((id: unknown) => typeof id === 'string'));
};
