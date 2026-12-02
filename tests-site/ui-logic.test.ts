import test from 'node:test';
import assert from 'node:assert/strict';
import { sessionLabels, weightOf } from '../src/lib/links.ts';
import { builtBeforeExam } from '../src/lib/courses.ts';
import { isUpcomingWithinWindow } from '../src/lib/countdown.ts';
import { groupBySession, selectUpcomingExams, sessionDayLabel, type UpcomingExamItem } from '../src/lib/upcoming.ts';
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

test('an archive counts as predicted only when its snapshot is older than the exam date', () => {
  const c = (generated: string | null, exam_date?: string) => ({ generated, archive: { exam_date } }) as any;
  assert.equal(builtBeforeExam(c('2026-11-20', '2026-12-05')), true);
  assert.equal(builtBeforeExam(c('2026-12-05', '2026-12-05')), false);
  assert.equal(builtBeforeExam(c('2026-11-29', '2026-11-20')), false);
  assert.equal(builtBeforeExam(c('2026-11-29')), false);
  assert.equal(builtBeforeExam(c(null, '2026-12-05')), false);
});

test('selectUpcomingExams enforces strict 7-day future window and drops started exams', () => {
  const now = Date.parse('2026-12-02T13:30:00+05:30');
  const item = (code: string, examAt: string, st: string | null = null): UpcomingExamItem => ({
    code,
    name: code,
    examAt,
    semester: 'S5',
    scheme: '2024',
    slot: null,
    branchSlugs: ['cse'],
    branchLabels: ['CSE'],
    st,
    stKind: st ? 'ok' : 'none',
  });
  const list = [
    item('PAST', '2026-12-02T13:29:59+05:30'),
    item('STARTED_NOW', '2026-12-02T13:30:00+05:30'),
    item('SOON_NO_FORECAST', '2026-12-03T13:30:00+05:30'),
    item('SOON_READY', '2026-12-03T13:30:00+05:30', 'First exam'),
    item('AT_7_DAYS', '2026-12-09T13:30:00+05:30'),
    item('OVER_7_DAYS', '2026-12-09T13:30:01+05:30'),
  ];
  assert.equal(isUpcomingWithinWindow('2026-12-02T13:30:00+05:30', now), false);
  assert.equal(isUpcomingWithinWindow('2026-12-09T13:30:00+05:30', now), true);
  assert.equal(isUpcomingWithinWindow('2026-12-09T13:30:01+05:30', now), false);
  assert.deepEqual(
    selectUpcomingExams(list, now).map((x) => x.code),
    ['SOON_READY', 'SOON_NO_FORECAST', 'AT_7_DAYS'],
  );
});

test('upcoming exams group into one sitting per start time, keeping order', () => {
  const at = (code: string, examAt: string, slot: string | null = null): UpcomingExamItem => ({
    code, name: code, examAt, semester: 'S5', scheme: '2024', slot, branchSlugs: [], branchLabels: [], st: null, stKind: 'none',
  });
  const thu = '2026-12-03T13:30:00+05:30';
  const sat = '2026-12-05T13:30:00+05:30';
  const groups = groupBySession([at('A', thu), at('B', thu, 'Slot D'), at('C', sat, 'Slot E')]);
  assert.deepEqual(groups.map((g) => [g.examAt, g.slot, g.items.map((i) => i.code)]), [
    [thu, 'Slot D', ['A', 'B']],
    [sat, 'Slot E', ['C']],
  ]);
});

test('sitting day labels follow the IST calendar', () => {
  const now = Date.parse('2026-12-02T23:30:00+05:30');
  assert.equal(sessionDayLabel('2026-12-02T23:45:00+05:30', now), 'Today');
  assert.equal(sessionDayLabel('2026-12-03T09:30:00+05:30', now), 'Tomorrow');
  assert.equal(sessionDayLabel('2026-12-05T13:30:00+05:30', now), 'Sat 5 Dec');
});

test('trendingEntries keeps rank order, drops unknown, unready or past courses, and needs three', async () => {
  const { trendingEntries } = await import('../src/scripts/trending.ts');
  const e = (code: string, live: boolean, archive?: boolean) => ({ code, name: code, old_codes: [], branches: [], semester: 'S5', live, ...(archive ? { archive } : {}) });
  const index = [e('A', true), e('B', true), e('C', true), e('D', false), e('E', true, true), e('F', true), e('G', true), e('H', true)];
  assert.deepEqual(trendingEntries(index, ['C', 'D', 'A', 'X', 'E', 'B']).map((x) => x.code), ['C', 'A', 'B']);
  assert.deepEqual(trendingEntries(index, ['A', 'D', 'E', 'B']), []);
  assert.deepEqual(trendingEntries(index, ['H', 'G', 'F', 'C', 'B', 'A']).map((x) => x.code), ['H', 'G', 'F', 'C', 'B']);
  assert.deepEqual(trendingEntries(index, ['A', 'A', 'B']), []);
  assert.deepEqual(trendingEntries(index, []), []);
});
