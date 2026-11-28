import fs from 'node:fs';
import path from 'node:path';

export const DIST = path.resolve('dist-test');

/** Pages come from `npm run build:test`, which `npm run test:site` runs once before the tests. */
export function readPage(route: string): string {
  const file = path.join(DIST, route, 'index.html');
  if (!fs.existsSync(file)) throw new Error(`${file} missing: run npm run build:test (npm run test:site does)`);
  return fs.readFileSync(file, 'utf8');
}

export function pageExists(route: string): boolean {
  return fs.existsSync(path.join(DIST, route, 'index.html'));
}

export function main(html: string): string {
  const m = html.match(/<main[\s\S]*?<\/main>/);
  return m ? m[0] : html;
}

const ENT: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ' };

/** Visible text of a page, tags and scripts removed. */
export function textOf(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/g, ' ')
    .replace(/<style[\s\S]*?<\/style>/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (m) => ENT[m] ?? m)
    .replace(/\s+/g, ' ')
    .trim();
}

export function loadFixture<T = any>(name: string): T {
  return JSON.parse(fs.readFileSync(path.resolve('site-fixtures/courses', `${name}.json`), 'utf8'));
}
