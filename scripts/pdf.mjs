// Prints Set 1 / Set 2 for every live course into public/pdf/ with headless Chromium.
// First run needs: pnpm exec playwright install chromium
import { build, preview } from 'astro';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { chromium } from 'playwright';

const coursesDir = process.env.COURSES_DIR ?? 'courses';
const outDir = 'public/pdf';

const live = fs.readdirSync(coursesDir).filter((f) => f.endsWith('.json'))
  .map((f) => JSON.parse(fs.readFileSync(path.join(coursesDir, f), 'utf8')))
  .filter((c) => c.status === 'live' || c.status === 'archive');

const wanted = new Map();
const NOT_AFFILIATED = 'Not affiliated with APJ Abdul Kalam Technological University';
const footer = (code) => `<div style="font:8px system-ui,sans-serif;color:#333;width:100%;padding:0 16mm;display:flex;justify-content:space-between;gap:12px"><span>ktupredict.vercel.app/${code} · topics and notes pages for every question</span><span>${NOT_AFFILIATED}</span></div>`;
for (const c of live) for (const set of ['set1', 'set2']) if (c.pdf?.[set] && /^[A-Za-z0-9]+$/.test(c.code)) wanted.set(`${c.code}-${set}.pdf`, { code: c.code, set });

fs.mkdirSync(outDir, { recursive: true });
for (const f of fs.readdirSync(outDir)) {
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
    for (const [file, { code, set }] of wanted) {
      await page.goto(`${base}/print/${code}/${set}/`, { waitUntil: 'load' });
      await page.pdf({
        path: path.join(outDir, file), format: 'A4', printBackground: true, preferCSSPageSize: true,
        displayHeaderFooter: true, headerTemplate: '<span></span>', footerTemplate: footer(code),
      });
      console.log(`wrote ${outDir}/${file}`);
    }
  } finally {
    await browser.close();
  }
} finally {
  await server.stop();
}
