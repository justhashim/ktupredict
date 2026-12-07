import test from 'node:test';
import assert from 'node:assert/strict';
import { safeHref, sessionLabels, weightOf } from '../src/lib/links.ts';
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

test('trendingEntries keeps rank order, drops unknown, unready, archived or finished courses, and needs three', async () => {
  const { trendingEntries } = await import('../src/scripts/trending.ts');
  const now = Date.parse('2026-12-07T12:00:00+05:30');
  const e = (code: string, live: boolean, archive?: boolean, exam_date?: string) => ({
    code, name: code, old_codes: [], branches: [], semester: 'S5', live, ...(archive ? { archive } : {}), ...(exam_date ? { exam_date } : {}),
  });
  const index = [
    e('A', true, false, '2026-12-08T13:30:00+05:30'),
    e('B', true),
    e('C', true),
    e('D', false),
    e('E', true, true),
    e('F', true, false, '2026-12-05T13:30:00+05:30'),
    e('G', true),
    e('H', true),
  ];
  assert.deepEqual(trendingEntries(index, ['C', 'D', 'A', 'X', 'E', 'F', 'B'], now).map((x) => x.code), ['C', 'A', 'B']);
  assert.deepEqual(trendingEntries(index, ['A', 'D', 'E', 'F', 'B'], now), []);
  assert.deepEqual(trendingEntries(index, ['H', 'G', 'F', 'C', 'B', 'A'], now).map((x) => x.code), ['H', 'G', 'C', 'B', 'A']);
  assert.deepEqual(trendingEntries(index, ['A', 'A', 'B'], now), []);
  assert.deepEqual(trendingEntries(index, [], now), []);
});

test('buildSharePayload builds tailored WhatsApp copy for live, archive, practice, and not-ready courses', async () => {
  const { buildSharePayload } = await import('../src/lib/share.ts');
  const url = 'https://ktupredict.live/PCCST502/';
  const baseCourse: any = {
    code: 'PCCST502',
    name: 'Design and Analysis of Algorithms',
    status: 'live',
    headline: { n: 12, of: 25, score: 48, random: 30, total: 60, basis: 'backtest', share: '48%', holdout: null },
    pdf: { set1: '/pdf/PCCST502-set1.pdf', set2: '/pdf/PCCST502-set2.pdf' },
  };
  const live = buildSharePayload({ code: 'PCCST502', name: 'Design and Analysis of Algorithms', course: baseCourse, pageUrl: url });
  assert.equal(new URL(live.waHref).searchParams.get('text'), 'PCCST502 Design and Analysis of Algorithms — Top 12 topics (~48/60 on past papers) + 2 practice PDFs: https://ktupredict.live/PCCST502/');

  const arch = buildSharePayload({
    code: 'ARC502',
    name: 'Archive Course',
    course: { ...baseCourse, status: 'archive', archive: { exam: 'May 2026', n: 10, score: 44, total: 60 } },
    pageUrl: 'https://ktupredict.live/ARC502/',
  });
  assert.equal(new URL(arch.waHref).searchParams.get('text'), 'ARC502 Archive Course — Top 10 topics covered 44/60 on May 2026: https://ktupredict.live/ARC502/');

  const nr = buildSharePayload({ code: 'PCCST501', name: 'DBMS <script>', course: null, pageUrl: 'https://ktupredict.live/PCCST501/' });
  assert.equal(new URL(nr.waHref).searchParams.get('text'), 'Request PCCST501 DBMS script on KTUPredict so it gets forecast next: https://ktupredict.live/PCCST501/');
});

test('safeHref permits local paths and https URLs while rejecting unsafe schemes', () => {
  assert.equal(safeHref('/pdf/PCCST502-set1.pdf'), '/pdf/PCCST502-set1.pdf');
  assert.equal(safeHref('/study/PCEOT503/'), '/study/PCEOT503/');
  assert.equal(safeHref('https://ktunotes.live/notes'), 'https://ktunotes.live/notes');
  assert.equal(safeHref('javascript:alert(1)'), null);
  assert.equal(safeHref('data:text/html,<script>alert(1)</script>'), null);
  assert.equal(safeHref('http://example.com'), null);
  assert.equal(safeHref('//evil.example/x'), null);
  assert.equal(safeHref('https://user:pass@example.com'), null);
  assert.equal(safeHref(''), null);
});
