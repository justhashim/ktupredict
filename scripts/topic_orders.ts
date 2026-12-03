// Writes data/topic-orders.json: every topic order each course's page has shipped, from the git history of
// courses/<CODE>.json, newest first, as [order fingerprint, topic IDs in rank order]. Revised ticks saved by rank (by a tab
// still running the script from before ticks were saved by topic ID) are placed through it after a re-export
// reorders topics, instead of being cleared (see migrate in src/scripts/progress.ts).
// Run after every export, before committing: node scripts/topic_orders.ts
import { execFileSync } from 'node:child_process';
import { readdirSync, writeFileSync } from 'node:fs';
import { orderKey, topicIds } from '../src/scripts/progress.ts';

interface Topic { readonly rank: number; readonly name: string; readonly module: number }
type Order = readonly [string, readonly string[]];

const BYTES_PER_MIB = 1_048_576;
const GIT_OUTPUT_MIB = 256;   // a course JSON is well under this
const GIT_OUTPUT_BYTES = GIT_OUTPUT_MIB * BYTES_PER_MIB;
const git = (...args: readonly string[]): string => execFileSync('git', args, { encoding: 'utf8', maxBuffer: GIT_OUTPUT_BYTES });

const orderOf = (json: string): Order | undefined => {
  const topics = (JSON.parse(json) as { readonly topics?: readonly Topic[] }).topics;
  if (!topics?.length) return undefined;
  const sorted = [...topics].sort((a, b) => a.rank - b.rank);
  return [orderKey(sorted.map((t) => t.name)), topicIds(sorted)];
};

/** The course's orders: the staged file first, then every committed version, newest first (commits that
 * deleted the file are skipped). The first version with a given order wins. */
const ordersOf = (path: string): readonly Order[] => {
  const shas = git('log', '--format=%H', '--diff-filter=d', '--', path).split('\n').filter(Boolean);
  const versions = [git('show', `:${path}`), ...shas.map((sha) => git('show', `${sha}:${path}`))];
  return versions
    .map(orderOf)
    .filter((o): o is Order => o !== undefined)
    .filter((o, i, all) => all.findIndex(([key]) => key === o[0]) === i);
};

const out = Object.fromEntries(
  readdirSync('courses')
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => [f.slice(0, -'.json'.length), ordersOf(`courses/${f}`)] as const)
    .filter(([, orders]) => orders.length > 0),
);
writeFileSync('data/topic-orders.json', `${JSON.stringify(out)}\n`);
const total = Object.values(out).reduce((n, o) => n + o.length, 0);
console.log(`data/topic-orders.json: ${Object.keys(out).length} courses, ${total} orders`);
