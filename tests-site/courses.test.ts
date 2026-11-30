import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getCourses } from '../src/lib/courses.ts';

test('getCourses never returns a preview course', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'courses-'));
  fs.writeFileSync(path.join(dir, 'LIVE1.json'), JSON.stringify({ code: 'LIVE1', status: 'live' }));
  fs.writeFileSync(path.join(dir, 'PREV1.json'), JSON.stringify({ code: 'PREV1', status: 'preview' }));
  const before = process.env.COURSES_DIR;
  process.env.COURSES_DIR = dir;
  try {
    assert.deepEqual(getCourses().map((c) => c.code), ['LIVE1', 'PCEOT503']);
    fs.writeFileSync(path.join(dir, 'PCEOT503.json'), JSON.stringify({ code: 'PCEOT503', status: 'preview' }));
    assert.ok(getCourses().find((c) => c.code === 'PCEOT503')?.practice_forecast);
    fs.writeFileSync(path.join(dir, 'PCEOT503.json'), JSON.stringify({ code: 'PCEOT503', status: 'archive' }));
    assert.equal(getCourses().find((c) => c.code === 'PCEOT503')?.status, 'archive');
  } finally {
    if (before === undefined) delete process.env.COURSES_DIR; else process.env.COURSES_DIR = before;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
