import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import type { AddressInfo } from 'node:net';

export const DIST = path.resolve('dist-test');

/** Pages come from `pnpm run build:test`, which `pnpm run test:site` runs once before the tests. */
export function readPage(route: string): string {
  const file = path.join(DIST, route, 'index.html');
  if (!fs.existsSync(file)) throw new Error(`${file} missing: run pnpm run build:test (pnpm run test:site does)`);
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

const TYPES: Record<string, string> = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.xml': 'application/xml' };

/** Serves dist-test on a free local port, for browser tests. */
export async function serveDist(dist: string = DIST): Promise<{ base: string; server: http.Server }> {
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent((req.url ?? '/').split('?')[0]);
    let file = path.join(dist, url);
    if (!file.startsWith(dist)) { res.writeHead(403).end(); return; }
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
    if (!fs.existsSync(file)) { res.writeHead(404).end('nf'); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
    res.end(fs.readFileSync(file));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  return { base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, server };
}
