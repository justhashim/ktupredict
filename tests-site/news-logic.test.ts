import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { branchLabel, courseInfoMap, forCourse, freshRows, freshUpdates, getNews, type CourseInfo, type NewsItem } from '../src/lib/news.ts';
import type { CatalogueEntry, Course } from '../src/lib/courses.ts';

const CSE = 'cse';
const INFO: Record<string, CourseInfo> = {
  PBCST504: { name: 'Microcontrollers', branches: [CSE], semester: 'S5', scheme: '2024' },
  YNG305: { name: 'Young Course Fixture', branches: [CSE], semester: 'S5', scheme: '2024' },
  ECE501: { name: 'Signals', branches: ['ece'], semester: 'S5', scheme: '2024' },
  S3X: { name: 'Third Sem', branches: [CSE], semester: 'S3', scheme: '2024' },
};
const info = (code: string) => INFO[code];
const noExam = () => null;
const course = (code: string, date: string, text = 'important topics'): NewsItem =>
  ({ id: `${date}-${code.toLowerCase()}`, date, kind: 'course', code, name: INFO[code]?.name ?? `${code} name`, text, url: `/${code}/` });
const general = (id: string, date: string, text: string): NewsItem => ({ id, date, kind: 'update', text, url: '/results/' });

test('fresh window is 14 days', () => {
  const ups = freshUpdates([course('PBCST504', '2026-12-01'), course('YNG305', '2026-11-30')], '2026-12-15', info, noExam);
  assert.deepEqual(ups.map((u) => u.codes), [['PBCST504']]);
});

test('a single course update names the course and what it has', () => {
  const [u] = freshUpdates([course('PBCST504', '2026-12-03', 'important topics and 2 practice papers')], '2026-12-03', info, noExam);
  assert.equal(u.message, 'Microcontrollers: important topics and 2 practice papers.');
  assert.equal(u.url, '/PBCST504/');
  assert.equal(u.id, '2026-12-03-pbcst504');
  assert.deepEqual(u.branches, [CSE]);
  assert.deepEqual(u.semesters, ['S5']);
  assert.equal(u.general, false);
});

test('same-day course items group', () => {
  const ups = freshUpdates([course('YNG305', '2026-12-03'), course('ECE501', '2026-12-03'), course('PBCST504', '2026-12-03')], '2026-12-03', info, noExam);
  assert.equal(ups.length, 1);
  assert.equal(ups[0].message, 'Signals, plus 2 more subjects');
  assert.equal(ups[0].url, '/news/');
  assert.equal(ups[0].id, '2026-12-03-group-ece501-pbcst504-yng305');
  assert.deepEqual([...ups[0].branches].sort(), [CSE, 'ece']);
  assert.equal(ups[0].general, false);
});

test('general updates stay separate and are general, newest first', () => {
  const ups = freshUpdates([general('g1', '2026-12-02', 'Results page updated'), course('PBCST504', '2026-12-03'), course('YNG305', '2026-12-02')], '2026-12-03', info, noExam);
  assert.deepEqual(ups.map((u) => u.id), ['2026-12-03-pbcst504', 'g1', '2026-12-02-yng305']);
  assert.equal(ups[1].message, 'Results page updated');
  assert.equal(ups[1].general, true);
  assert.equal(ups[1].url, '/results/');
});

test('exam suffix only within 7 days and not past', () => {
  const exam = (code: string) => (code === 'PBCST504' ? '2026-12-05T13:30:00+05:30' : null);
  const msg = (today: string) => freshUpdates([course('PBCST504', '2026-11-25')], today, info, exam)[0]?.message;
  assert.equal(msg('2026-12-03'), 'Microcontrollers: important topics. Exam Sat 5 Dec');
  assert.equal(msg('2026-12-05'), 'Microcontrollers: important topics. Exam Sat 5 Dec');
  assert.equal(msg('2026-11-27'), 'Microcontrollers: important topics.');
  assert.equal(msg('2026-12-06'), 'Microcontrollers: important topics.');
});

test('forCourse shows only same-semester, shared-branch course news, never the page itself', () => {
  const items = [course('PBCST504', '2026-12-03'), course('YNG305', '2026-12-03'), general('g1', '2026-12-03', 'Results')];
  const pb = { code: 'PBCST504', semester: 'S5', branches: [CSE] };
  assert.equal(forCourse(items, '2026-12-03', info, noExam, pb)?.message, 'Young Course Fixture: important topics.');
  assert.equal(forCourse(items, '2026-12-03', info, noExam, { ...pb, code: 'OTHER' })?.message, 'Microcontrollers, plus 1 more subject');
  assert.equal(forCourse(items, '2026-12-03', info, noExam, { ...pb, code: 'OTHER', semester: 'S3' }), null);
  assert.equal(forCourse(items, '2026-12-03', info, noExam, { ...pb, code: 'OTHER', branches: ['ece'] }), null);
  assert.equal(forCourse(items, '2026-12-03', info, noExam, { ...pb, code: 'OTHER', branches: [] }), null);
  assert.equal(forCourse([general('g1', '2026-12-03', 'Results')], '2026-12-03', info, noExam, pb), null);
});

test('unknown course still renders from stored name, never on course pages', () => {
  const gone: NewsItem = { id: 'x', date: '2026-12-03', kind: 'course', code: 'GONE1', name: 'Removed Course', text: 'important topics', url: '/GONE1/' };
  const [u] = freshUpdates([gone], '2026-12-03', () => undefined, noExam);
  assert.equal(u.message, 'Removed Course: important topics.');
  assert.deepEqual(u.branches, []);
  assert.equal(forCourse([gone], '2026-12-03', () => undefined, noExam, { code: 'A', semester: 'S5', branches: [CSE] }), null);
});

test('missing or invalid news file gives []', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'news-'));
  const saved = process.env.NEWS;
  try {
    process.env.NEWS = path.join(dir, 'missing.json');
    assert.deepEqual(getNews(), []);
    fs.writeFileSync(path.join(dir, 'obj.json'), '{}');
    process.env.NEWS = path.join(dir, 'obj.json');
    assert.deepEqual(getNews(), []);
    fs.writeFileSync(path.join(dir, 'bad.json'), '[{"id": 1}, {"id": "a", "date": "2026-12-03", "kind": "update", "text": "t", "url": "/"}]');
    process.env.NEWS = path.join(dir, 'bad.json');
    assert.deepEqual(getNews().map((i) => i.id), ['a']);
  } finally {
    if (saved === undefined) delete process.env.NEWS; else process.env.NEWS = saved;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('forCourse never shows another scheme\'s courses', () => {
  const items = [course('YNG305', '2026-12-03')];
  const place = { code: 'CST305', semester: 'S5', branches: [CSE] };
  assert.equal(forCourse(items, '2026-12-03', info, noExam, { ...place, scheme: '2019' }), null);
  assert.equal(forCourse(items, '2026-12-03', info, noExam, { ...place, scheme: '2024' })?.codes[0], 'YNG305');
  assert.equal(forCourse(items, '2026-12-03', info, noExam, place)?.codes[0], 'YNG305', 'unknown scheme does not block');
});

test('course info takes branches from the catalogue and semester from the course, like the course page', () => {
  const cat = [
    { code: 'A', name: 'Cat A', branches: ['Electrical and Computer Engineering'], semester: 'S5', scheme: '2024' },
    { code: 'Y', name: 'Cat Y', branches: ['Computer Science and Engineering'], semester: 'S3', scheme: '2024' },
    { code: 'C', name: 'Cat only', branches: ['Civil Engineering'], semester: 'S5', scheme: '2019' },
  ] as CatalogueEntry[];
  const courses = [
    { code: 'A', name: 'Course A', branches: [], semester: null, scheme: '2024' },
    { code: 'Y', name: 'Course Y', branches: [], semester: 'S5', scheme: '2024' },
    { code: 'B', name: 'Course B', branches: ['Computer Science and Engineering'], semester: 'S5', scheme: '2024' },
  ] as unknown as Course[];
  const map = courseInfoMap(cat, courses);
  assert.deepEqual(map.get('A'), { name: 'Course A', branches: ['el'], semester: 'S5', scheme: '2024' });
  assert.deepEqual(map.get('Y'), { name: 'Course Y', branches: [CSE], semester: 'S5', scheme: '2024' });
  assert.deepEqual(map.get('B'), { name: 'Course B', branches: [CSE], semester: 'S5', scheme: '2024' });
  assert.deepEqual(map.get('C'), { name: 'Cat only', branches: ['ce'], semester: 'S5', scheme: '2019' });
});

test('updates carry their item ids, a short phone message and when they stop being true', () => {
  const exam = (code: string) => (code === 'PBCST504' ? '2026-12-05T13:30:00+05:30' : null);
  const [single] = freshUpdates([course('PBCST504', '2026-12-03', 'important topics and 2 practice papers')], '2026-12-03', info, exam);
  assert.deepEqual(single.items, ['2026-12-03-pbcst504']);
  assert.equal(single.short, 'Microcontrollers is ready. Exam Sat 5 Dec');
  assert.equal(single.until, '2026-12-17');
  assert.equal(single.exam, '2026-12-05');
  const [two] = freshUpdates([course('PBCST504', '2026-12-03'), course('YNG305', '2026-12-03')], '2026-12-03', info, exam);
  assert.deepEqual(two.items, ['2026-12-03-pbcst504', '2026-12-03-yng305']);
  assert.equal(two.short, two.message);
  assert.equal(two.exam, null);
  const [three] = freshUpdates([course('PBCST504', '2026-12-03'), course('YNG305', '2026-12-03'), course('ECE501', '2026-12-03')], '2026-12-03', info, exam);
  assert.equal(three.short, three.message);
  const [g] = freshUpdates([general('g1', '2026-12-03', 'Results page updated')], '2026-12-03', info, exam);
  assert.deepEqual(g.items, ['g1']);
  assert.equal(g.short, 'Results page updated');
});

test('branchLabel lists one or two branches, counts more, and says all six', () => {
  assert.equal(branchLabel([]), '');
  assert.equal(branchLabel(['cse']), 'CSE');
  assert.equal(branchLabel(['cse', 'ece']), 'CSE, ECE');
  assert.equal(branchLabel(['cse', 'ece', 'me']), '3 branches');
  assert.equal(branchLabel(['cse', 'ece', 'eee', 'me', 'ce', 'el']), 'All branches');
});

test('freshRows names courses with semester and branch, never codes', () => {
  const exam = (code: string) => (code === 'PBCST504' ? '2026-12-05T13:30:00+05:30' : null);
  const items = [course('PBCST504', '2026-12-03'), course('YNG305', '2026-12-03'), general('g1', '2026-12-02', 'Results page updated')];
  const rows = freshRows(items, '2026-12-03', info, exam);
  assert.deepEqual(rows.map((r) => r.title), ['Microcontrollers', 'Young Course Fixture', 'Results page updated']);
  assert.deepEqual(rows.map((r) => r.meta), ['S5 · CSE', 'S5 · CSE', 'Update']);
  assert.equal(rows[0].examText, 'Exam Sat 5 Dec');
  assert.equal(rows[0].exam, '2026-12-05');
  assert.equal(rows[0].until, '2026-12-17');
  assert.equal(rows[0].url, '/PBCST504/');
  assert.deepEqual(rows[0].branches, [CSE]);
  assert.equal(rows[2].general, true);
  assert.equal(rows[1].examText, '');
});

test('freshRows drops stale items', () => {
  const rows = freshRows([course('PBCST504', '2026-12-06'), course('YNG305', '2026-12-05')], '2026-12-20', info, noExam);
  assert.deepEqual(rows.map((r) => r.id), ['2026-12-06-pbcst504']);
});

test('a row for a removed course uses the stored name and empty meta', () => {
  const gone: NewsItem = { id: 'x', date: '2026-12-03', kind: 'course', code: 'GONE1', name: 'Removed Course', text: 'important topics', url: '/GONE1/' };
  const [row] = freshRows([gone], '2026-12-03', () => undefined, noExam);
  assert.equal(row.title, 'Removed Course');
  assert.equal(row.meta, '');
});

test('a mixed-branch group carries a message per branch, naming only that branch\'s courses', () => {
  const [g] = freshUpdates([course('PBCST504', '2026-12-03'), course('ECE501', '2026-12-03'), course('YNG305', '2026-12-03')], '2026-12-03', info, noExam);
  assert.equal(g.message, 'Signals, plus 2 more subjects');
  assert.deepEqual(Object.keys(g.variants).sort(), [CSE, 'ece']);
  assert.equal(g.variants.ece.message, 'Signals: important topics.');
  assert.equal(g.variants.ece.url, '/ECE501/');
  assert.equal(g.variants[CSE].message, 'Microcontrollers, plus 1 more subject');
  assert.equal(g.variants[CSE].url, '/news/');
  const [same] = freshUpdates([course('PBCST504', '2026-12-03'), course('YNG305', '2026-12-03')], '2026-12-03', info, noExam);
  assert.deepEqual(same.variants, {}, 'no variant when every course shares the branch');
});
