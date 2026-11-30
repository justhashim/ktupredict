// Prints Set 1 / Set 2 for every live course into public/pdf/ with headless Chromium.
// First run needs: pnpm exec playwright install chromium
import { build, preview } from 'astro';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { chromium } from 'playwright';
import { getCourses } from '../src/lib/courses.ts';

const outDir = 'public/pdf';
const requested = new Set(process.argv.slice(2).map((code) => code.toUpperCase()));
const live = getCourses().filter((c) => !requested.size || requested.has(c.code));

const wanted = new Map();
const NOT_AFFILIATED = 'Not affiliated with APJ Abdul Kalam Technological University';
const footer = (code, practice) => `<div style="font:8px system-ui,sans-serif;color:#333;width:100%;padding:0 16mm;display:flex;justify-content:space-between;gap:12px"><span>ktupredict.live/${code} · ${practice ? 'topics and worked checks' : 'topics and notes pages for every question'}</span><span>${NOT_AFFILIATED}</span></div>`;
for (const c of live) for (const set of ['set1', 'set2']) if (c.pdf?.[set] && /^[A-Za-z0-9]+$/.test(c.code)) wanted.set(`${c.code}-${set}.pdf`, { code: c.code, set, practice: !!c.practice_forecast });

fs.mkdirSync(outDir, { recursive: true });
for (const f of requested.size ? [] : fs.readdirSync(outDir)) {
  if (f.endsWith('.pdf') && !wanted.has(f)) {
    fs.unlinkSync(path.join(outDir, f));
    console.log(`removed stale ${f}`);
  }
}

const freePort = () => new Promise((resolve, reject) => {
  const s = net.createServer();
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
  s.on('error', reject);
});

await build({ root: process.cwd() });
const port = await freePort();
const server = await preview({ root: process.cwd(), server: { host: '127.0.0.1', port } });
try {
  const base = `http://127.0.0.1:${port}`;
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    for (const [file, { code, set, practice }] of wanted) {
      await page.goto(`${base}/print/${code}/${set}/`, { waitUntil: 'load' });
      await page.pdf({
        path: path.join(outDir, file), format: 'A4', printBackground: true, preferCSSPageSize: true,
        displayHeaderFooter: true, headerTemplate: '<span></span>', footerTemplate: footer(code, practice),
      });
      console.log(`wrote ${outDir}/${file}`);
    }
  } finally {
    await browser.close();
  }
} finally {
  await server.stop();
}
