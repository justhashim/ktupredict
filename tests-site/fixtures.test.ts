import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const dirs = ['site-fixtures/courses', 'courses'].filter((d) => fs.existsSync(d));

test('every topic was asked in at most as many papers as were used', () => {
  assert.ok(dirs.length > 0);
  for (const dir of dirs) {
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json'))) {
      const c = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
      for (const t of c.topics ?? []) {
        assert.ok(t.asked <= t.papers, `${dir}/${f}: "${t.name}" asked ${t.asked} > papers ${t.papers}`);
      }
    }
  }
});
