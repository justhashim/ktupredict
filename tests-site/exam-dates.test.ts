import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { chromium } from 'playwright';
import {
  examStatusKind,
  formatExamCountdown,
  formatExamDateTime,
  formatExamFullDateTime,
  getCountdownBreakdown,
  getExamSlot,
} from '../src/lib/countdown.ts';
import { main, readPage, serveDist, textOf } from './helpers.ts';

test('formatExamCountdown formats short and long countdowns and past states', () => {
  const target = '2026-12-03T13:30:00+05:30';
  const targetMs = Date.parse(target);

  assert.equal(formatExamCountdown(target, 'short', 'In ', targetMs - (15 * 86400 + 3 * 3600) * 1000), 'In 15d');
  assert.equal(formatExamCountdown(target, 'long', 'Exam in ', targetMs - (15 * 86400 + 3 * 3600) * 1000), 'Exam in 15 days');

  assert.equal(formatExamCountdown(target, 'short', 'In ', targetMs - (4 * 86400 + 5 * 3600) * 1000), 'In 4d 5h');
  assert.equal(formatExamCountdown(target, 'long', 'Exam in ', targetMs - (1 * 86400 + 1 * 3600) * 1000), 'Exam in 1 day, 1 hour');

  assert.equal(formatExamCountdown(target, 'short', 'In ', targetMs - (20 * 3600 + 15 * 60) * 1000), 'In 20h 15m');
  assert.equal(formatExamCountdown(target, 'long', 'Exam in ', targetMs - (2 * 3600 + 5 * 60) * 1000), 'Exam in 2 hours, 5 minutes');

  assert.equal(formatExamCountdown(target, 'short', 'In ', targetMs - 45 * 60_000), 'In 45m');
  assert.equal(formatExamCountdown(target, 'long', 'Exam in ', targetMs - 60_000), 'Exam in 1 minute');
  assert.equal(formatExamCountdown(target, 'long', 'Exam in ', targetMs - 20_000), 'Starting now');

  assert.equal(formatExamCountdown(target, 'short', 'In ', targetMs + 60 * 60_000), 'Exam in progress');
  assert.equal(formatExamCountdown(target, 'short', 'In ', targetMs + 3 * 3600_000), 'Exam over');

  assert.equal(examStatusKind(target, targetMs - 72 * 3600_000), 'upcoming');
  assert.equal(examStatusKind(target, targetMs - 12 * 3600_000), 'soon');
  assert.equal(examStatusKind(target, targetMs + 3 * 3600_000), 'past');
  assert.match(formatExamDateTime(target), /3 Dec 2026.*1:30 PM/);
  assert.match(formatExamFullDateTime('2026-12-05T13:30:00+05:30'), /Saturday, 5 December at 1:30 pm/);
  assert.equal(getExamSlot('GNEST305'), 'Slot F');
  assert.equal(getExamSlot('PBCST504'), 'Slot D');
  assert.equal(getExamSlot('PECST522'), 'Slot E');
  assert.equal(getExamSlot('MAT102'), 'Slot A');
  assert.equal(getExamSlot('HUN102'), 'Slot E');
  assert.equal(getExamSlot('CST204'), 'Slot C');
  assert.equal(getExamSlot('CST206'), 'Slot D');
  assert.equal(getExamSlot('ECT302'), 'Slot A');
  assert.equal(getExamSlot('CST312'), 'Slot D');
  assert.equal(getExamSlot('CET308'), 'Slot F');
  assert.equal(getExamSlot('ECT401'), 'Slot A');
  assert.equal(getExamSlot('CST413'), 'Slot B');
  assert.equal(getExamSlot('MET415'), 'Slot C');
  assert.equal(getExamSlot('MCN401'), 'Slot D');

  const parts = getCountdownBreakdown('2026-12-05T13:30:00+05:30', Date.parse('2026-12-02T17:18:17+05:30'));
  assert.deepEqual(parts, { state: 'upcoming', days: 2, hours: 20, minutes: 11, seconds: 43 });
});

test('data/catalogue.json excludes lab and workshop courses', () => {
  const cat = JSON.parse(fs.readFileSync('data/catalogue.json', 'utf8')) as { code: string; name: string }[];
  assert.ok(cat.length > 300);
  for (const entry of cat) {
    assert.ok(!/^[A-Z]{2,}L\d{3}$/.test(entry.code), `lab code in catalogue: ${entry.code}`);
    assert.ok(!/\b(lab|laboratory|workshop)\b/i.test(entry.name), `lab name in catalogue: ${entry.code} ${entry.name}`);
  }
});

test('data/exam-dates.json covers S1, S3, S5 timetable subjects with valid IST timestamps', () => {
  const dates = JSON.parse(fs.readFileSync('data/exam-dates.json', 'utf8')) as Record<string, string>;
  const cat = JSON.parse(fs.readFileSync('data/catalogue.json', 'utf8')) as { code: string; semester: string; scheme: string }[];

  for (const [code, iso] of Object.entries(dates)) {
    assert.match(iso, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+05:30$/, `${code}: ${iso}`);
    assert.ok(!Number.isNaN(Date.parse(iso)), `${code}: unparseable ${iso}`);
  }

  for (const e of cat) {
    if (e.semester === 'S5' && e.scheme === '2024') {
      assert.ok(dates[e.code], `missing S5 2024 exam date for ${e.code}`);
    }
  }
  for (const expected of [
    'GAMAT101', 'UCEST105', 'GAMAT301', 'GNEST305', 'PBCST304', 'PCEOT303', 'PCCST501', 'PBCST504', 'PECST522',
    'MAT101', 'MAT102', 'HUN102', 'MAT201', 'CST201', 'CST204', 'CST206', 'MCN202',
    'CST301', 'ECT302', 'CST302', 'CST312', 'CET308', 'CST401', 'CST413', 'CST415', 'MCN401',
  ]) {
    assert.ok(dates[expected], `missing expected exam date for ${expected}`);
  }
  assert.equal(dates.MAT102, '2026-12-17T09:30:00+05:30');
  assert.equal(dates.HUN102, '2027-01-14T09:30:00+05:30');
  assert.equal(dates.CST206, '2027-02-15T13:30:00+05:30');
  assert.equal(dates.ECT302, '2026-12-11T13:30:00+05:30');
  assert.equal(dates.MCN401, '2026-12-02T09:30:00+05:30');
  const eeeS3 = cat.filter((e: any) => e.semester === 'S3' && e.scheme === '2024' && e.branches.includes('Electrical and Electronics Engineering'));
  assert.ok(eeeS3.some((e: any) => e.code === 'GNEST305'), 'EEE S3 includes GNEST305');

  const s1ByBranch: Record<string, string[]> = {
    'Computer Science and Engineering': ['GAMAT101', 'GMEST103', 'GXEST104', 'UCEST105'],
    'Electronics and Communication Engineering': ['GYMAT101', 'GBPHT121', 'GMEST103', 'GXEST104', 'UCEST105'],
    'Electrical and Electronics Engineering': ['GYMAT101', 'GBPHT121', 'GMEST103', 'GXEST104', 'UCEST105'],
    'Electrical and Computer Engineering': ['GYMAT101', 'GBPHT121', 'GMEST103', 'GXEST104', 'UCEST105'],
    'Mechanical Engineering': ['GYMAT101', 'GCCYT122', 'GCEST103', 'GCEST104', 'UCEST105'],
    'Civil Engineering': ['GYMAT101', 'GCCYT122', 'GCEST103', 'GCEST104', 'UCEST105'],
  };
  const byCode = new Map(cat.map((e: any) => [e.code, e]));
  for (const [branch, codes] of Object.entries(s1ByBranch)) {
    for (const code of codes) {
      const entry = byCode.get(code) as any;
      assert.ok(entry, `missing S1 catalogue entry ${code}`);
      assert.equal(entry.semester, 'S1', `${code} should be S1`);
      assert.ok(entry.branches.includes(branch), `${code} missing branch ${branch}`);
      assert.ok(dates[code], `missing S1 exam date for ${code}`);
    }
  }
});

test('built pages render time till exam on course pages and semester cards', () => {
  const mc = main(readPage('PBCST504'));
  assert.match(mc, /data-exam-at="2026-12-03T13:30:00\+05:30"/);
  assert.match(textOf(mc), /3 Dec 2026, 1:30 PM/);

  const notReady = main(readPage('PCCST501'));
  assert.match(notReady, /data-exam-at="2026-11-23T13:30:00\+05:30"/);
  assert.match(textOf(notReady), /23 Nov 2026, 1:30 PM/);

  const sem = readPage('branch/cse/2024/s5');
  assert.match(sem, /href="\/PBCST504\/"[\s\S]*?data-exam-countdown="short"/);
});

test('client countdown updates live against system clock and semester next-exam card is clickable', async () => {
  const { base, server } = await serveDist();
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 375, height: 800 } });
    await page.clock.install({ time: new Date('2026-12-01T13:30:00+05:30') });
    await page.clock.pauseAt(new Date('2026-12-01T13:30:00+05:30'));
    await page.goto(`${base}/PBCST504/`);
    assert.equal(await page.locator('[data-exam-countdown]').textContent(), 'Exam in 2 days');

    await page.goto(`${base}/branch/cse/2024/s5/`);
    const cardCd = await page.locator('.cgrid a[href="/PBCST504/"] [data-exam-countdown]').textContent();
    assert.equal(cardCd, 'In 2d');

    // Next exam card picks PCCST503 while it is still in progress at 13:30 on Dec 1, then advances to PBCST504 at Dec 2
    assert.equal(await page.locator('.next-exam').getAttribute('href'), '/PCCST503/');
    await page.clock.pauseAt(new Date('2026-12-02T17:00:00+05:30'));
    await page.reload();
    const nextLink = page.locator('.next-exam');
    assert.equal(await nextLink.getAttribute('href'), '/PBCST504/');
    assert.match((await nextLink.locator('.next-pos').textContent()) ?? '', /Next exam, 4 of 4/);
    assert.equal(await nextLink.locator('.next-slot').textContent(), 'Slot D');
    assert.equal(await nextLink.locator('[data-unit="days"]').textContent(), '0');
    assert.equal(await nextLink.locator('[data-unit="hours"]').textContent(), '20');
    assert.equal(await nextLink.locator('[data-unit="minutes"]').textContent(), '30');
    assert.equal(await nextLink.locator('[data-unit="seconds"]').textContent(), '00');

    // Verify the 1-second timer ticks live
    await page.clock.runFor(1000);
    assert.equal(await nextLink.locator('[data-unit="minutes"]').textContent(), '29');
    assert.equal(await nextLink.locator('[data-unit="seconds"]').textContent(), '59');

    const w = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
    assert.ok(w[0] <= w[1], `scrollWidth ${w[0]} > ${w[1]}`);

    await nextLink.click();
    await page.waitForURL('**/PBCST504/');

    // When all exams in the semester are finished, the next-exam banner hides
    await page.clock.pauseAt(new Date('2026-12-20T10:00:00+05:30'));
    await page.goto(`${base}/branch/cse/2024/s5/`);
    assert.equal(await page.locator('.next-wrap').isVisible(), false);
    await page.close();
  } finally {
    await browser.close();
    server.close();
  }
});

test('home upcoming exams section shows only next 7 days and removes exams once they start', async () => {
  const { base, server } = await serveDist();
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    // 1 second before PBCST504 starts: PBCST504 is visible; HUT300 (Jan 19) is outside 7 days
    await page.clock.install({ time: new Date('2026-12-03T13:29:59+05:30') });
    await page.clock.pauseAt(new Date('2026-12-03T13:29:59+05:30'));
    await page.goto(`${base}/`);
    assert.equal(await page.locator('#upcoming').isVisible(), true);
    assert.deepEqual(
      await page.locator('#upcoming .up-item').evaluateAll((els) => els.map((el) => el.getAttribute('data-code'))),
      ['PBCST504'],
    );
    assert.equal(await page.locator('#upcoming [data-up-cd]').textContent(), 'In 0m 01s');

    // Cross the exact exam start timestamp: PBCST504 is automatically removed and section hides
    await page.clock.runFor(1000);
    assert.equal(await page.locator('#upcoming .up-item').count(), 0);
    assert.equal(await page.locator('#upcoming').isVisible(), false);

    // More than 7 days before HUT300 (Jan 19 13:30 IST): still hidden
    await page.clock.pauseAt(new Date('2027-01-12T13:29:59+05:30'));
    await page.goto(`${base}/`);
    assert.equal(await page.locator('#upcoming').isVisible(), false);

    // Exactly inside 7 days before HUT300: section appears with HUT300
    await page.clock.pauseAt(new Date('2027-01-12T13:30:01+05:30'));
    await page.goto(`${base}/`);
    assert.equal(await page.locator('#upcoming').isVisible(), true);
    assert.deepEqual(
      await page.locator('#upcoming .up-item').evaluateAll((els) => els.map((el) => el.getAttribute('data-code'))),
      ['HUT300'],
    );
    await page.close();
  } finally {
    await browser.close();
    server.close();
  }
});
