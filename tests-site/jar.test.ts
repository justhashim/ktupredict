import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatRupees,
  jarCompactText,
  jarPreviewText,
  jarSummaryText,
  jarView,
  normalizeJar,
} from '../src/lib/jar.ts';
import { applyJarPatch, DEFAULT_JAR, parseJarCommand } from '../worker/jar.js';

test('jarView computes chaya counts, visibility, previews, and handles edge cases', () => {
  const zero = jarView({ raised: 0, goal: 500, supporters: 0, period: 'Dec 2026 exams' });
  assert.equal(zero.pct, 0);
  assert.equal(zero.chayas, 0);
  assert.equal(zero.goalChayas, 25);
  assert.equal(zero.reached, false);
  assert.equal(zero.visibleOnCards, false);
  assert.match(jarSummaryText(zero), /0 of 25 chayas so far/);
  assert.equal(jarCompactText(zero), 'Exam-week chaya jar: 0 / 25 chayas (₹0 of ₹500)');

  const mid = jarView({ raised: 280, goal: 500, supporters: 11, period: 'Dec 2026 exams' });
  assert.equal(mid.pct, 56);
  assert.equal(mid.chayas, 14);
  assert.equal(mid.remaining, 220);
  assert.equal(mid.visibleOnCards, true);
  assert.match(jarSummaryText(mid), /14 of 25 chayas in the jar \(11 supporters, 11 chayas left for Dec 2026 exams\)/);
  assert.equal(jarCompactText(mid), 'Exam-week chaya jar: 14 / 25 chayas (₹280 of ₹500)');
  assert.equal(jarPreviewText(mid, 20), 'Your ₹20 adds +1 chaya → 15/25 chayas (60%)');
  assert.equal(jarPreviewText(mid, 40), 'Your ₹40 adds +2 chayas → 16/25 chayas (64%)');
  assert.equal(jarPreviewText(mid, null), 'Any amount nudges the jar closer to 25 chayas.');

  const over = jarView({ raised: 620, goal: 500, supporters: 24, period: 'Dec 2026 exams' });
  assert.equal(over.pct, 100);
  assert.equal(over.rawPct, 124);
  assert.equal(over.reached, true);
  assert.equal(over.remaining, 0);
  assert.match(jarSummaryText(over), /31 of 25 chayas \(₹620\) — goal covered/);
  assert.equal(jarCompactText(over), 'Exam-week chaya jar: 31 / 25 chayas (₹620) · Goal covered');

  const sanitized = normalizeJar(
    { raised: -50, goal: 0, label: '   ', supporters: 'bad' },
    { label: 'Exam-week chaya jar', period: 'Dec 2026 exams', raised: 0, goal: 500, supporters: 0, updatedAt: '' },
  );
  assert.equal(sanitized.raised, 0);
  assert.equal(sanitized.goal, 1);
  assert.equal(sanitized.label, 'Exam-week chaya jar');
  assert.equal(formatRupees(12500), '₹12,500');
});

test('parseJarCommand and applyJarPatch handle add, set, goal, supporters, period, and reset', () => {
  assert.deepEqual(parseJarCommand(''), { action: 'show' });
  assert.deepEqual(parseJarCommand('+20'), { action: 'patch', patch: { add: 20, supporters: 1 } });
  assert.deepEqual(parseJarCommand('40 2'), { action: 'patch', patch: { add: 40, supporters: 2 } });
  assert.deepEqual(parseJarCommand('set 500'), { action: 'patch', patch: { raised: 500 } });
  assert.deepEqual(parseJarCommand('goal 1000'), { action: 'patch', patch: { goal: 1000 } });
  assert.deepEqual(parseJarCommand('supporters 9'), { action: 'patch', patch: { supporters: 9 } });
  assert.deepEqual(parseJarCommand('period Jan 2027'), { action: 'patch', patch: { period: 'Jan 2027' } });
  assert.deepEqual(parseJarCommand('reset'), { action: 'patch', patch: { reset: true } });
  assert.equal(parseJarCommand('0'), null);
  assert.equal(parseJarCommand('goal 0'), null);
  assert.equal(parseJarCommand('unknown'), null);

  let state = applyJarPatch(DEFAULT_JAR, { add: 20 });
  assert.equal(state.raised, 135);
  assert.equal(state.supporters, 6);

  state = applyJarPatch(state, { add: 40, supporters: 2 });
  assert.equal(state.raised, 175);
  assert.equal(state.supporters, 8);

  state = applyJarPatch(state, { reset: true, goal: 1000 });
  assert.equal(state.raised, 0);
  assert.equal(state.supporters, 0);
  assert.equal(state.goal, 1000);
});
