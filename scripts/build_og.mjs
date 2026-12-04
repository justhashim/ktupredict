// Renders public/og/<CODE>.png (1200x630) for every live or archived course using headless Chromium,
// in the course cover's dark-ink look so WhatsApp and social previews stand out per course.
// Run: node scripts/build_og.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const geist = pathToFileURL(path.resolve('node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2')).href;
const archivo = pathToFileURL(path.resolve('node_modules/@fontsource-variable/archivo/files/archivo-latin-wght-normal.woff2')).href;
const faces = `
  @font-face{font-family:Geist;src:url(${geist}) format("woff2");font-weight:100 900}
  @font-face{font-family:Archivo;src:url(${archivo}) format("woff2");font-weight:100 900}
`;
const K = 'M4 4h6v24H4z M10 15.2 18.6 6.6 22.8 10.8 10 23.6z M15.2 4H28v12.8z M14.6 20.4l4.2-4.2L28 28h-8.4z';
const MARK = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><path fill="currentColor" d="${K}"/></svg>`;

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function summaryFor(c) {
  const pdfCount = (c.pdf?.set1 ? 1 : 0) + (c.pdf?.set2 ? 1 : 0);
  const papers = pdfCount === 2 ? '2 practice PDFs' : pdfCount === 1 ? '1 practice PDF' : '';
  if (c.status === 'archive' && c.archive) {
    return [`Top ${c.archive.n} topics`, `${c.archive.score}/${c.archive.total} on ${c.archive.exam}`, papers].filter(Boolean);
  }
  if (c.headline) {
    return [`Top ${c.headline.n} topics`, `~${c.headline.score}/${c.headline.total} on past papers`, papers].filter(Boolean);
  }
  return ['Ranked syllabus topics', c.practice_forecast ? 'Syllabus-led practice' : c.first_exam ? 'First exam forecast' : 'Notes pages', papers].filter(Boolean);
}

function cardHtml(c) {
  const pills = summaryFor(c);
  const sem = c.semester ? `Semester ${String(c.semester).replace(/^S/, '')}` : '';
  const branches = (c.branches ?? []).slice(0, 2).join(' · ');
  const nameLen = String(c.name ?? '').length;
  const titleSize = nameLen > 52 ? 52 : nameLen > 34 ? 62 : 72;
  return `<!doctype html><meta charset="utf-8"><style>${faces}
*{box-sizing:border-box}
body{margin:0;width:1200px;height:630px;overflow:hidden;font-family:Geist,system-ui,sans-serif;color:#f3f6fb;background:#15233a;position:relative}
body::before{content:"";position:absolute;inset:0;background-image:linear-gradient(rgb(255 255 255/.05) 1px,transparent 1px),linear-gradient(90deg,rgb(255 255 255/.05) 1px,transparent 1px);background-size:44px 44px;-webkit-mask-image:radial-gradient(85% 95% at 70% 35%,#000,transparent)}
.in{position:relative;z-index:1;height:100%;padding:64px 80px;display:flex;flex-direction:column;justify-content:space-between}
.top{display:flex;align-items:center;justify-content:space-between;gap:24px}
.logo{display:flex;align-items:center;gap:14px;font-weight:700;font-size:28px;letter-spacing:-.03em;color:#f3f6fb}
.logo svg{width:32px;height:32px;color:#ffd84d}
.meta{display:flex;align-items:center;gap:14px;font-size:24px;font-weight:600;color:#aebbd0}
.code{font-family:ui-monospace,Consolas,monospace;color:#f3f6fb;background:#1d2e4a;border:1px solid #2c3d58;padding:6px 14px;border-radius:8px}
.mid{display:grid;gap:18px;max-width:1040px}
h1{margin:0;font-family:Archivo,Geist,sans-serif;font-weight:800;font-size:${titleSize}px;line-height:1.06;letter-spacing:-.035em;color:#f3f6fb}
.branches{margin:0;font-size:24px;color:#aebbd0;font-weight:500}
.bot{display:flex;flex-wrap:wrap;gap:14px;align-items:center}
.pill{padding:12px 20px;border-radius:10px;background:#1d2e4a;border:1px solid #2c3d58;font-size:24px;font-weight:650;color:#f3f6fb}
.pill.hl{background:#ffd84d;border-color:#ffd84d;color:#1e1a05}
</style>
<div class="in">
  <div class="top">
    <div class="logo">${MARK}<span>KTUPredict</span></div>
    <div class="meta"><span class="code">${esc(c.code)}</span>${sem ? `<span>${esc(sem)}</span>` : ''}</div>
  </div>
  <div class="mid">
    <h1>${esc(c.name)}</h1>
    ${branches ? `<p class="branches">${esc(branches)}</p>` : ''}
  </div>
  <div class="bot">
    ${pills.map((p, i) => `<span class="pill${i === 0 ? ' hl' : ''}">${esc(p)}</span>`).join('')}
  </div>
</div>`;
}

const coursesDir = path.resolve('courses');
const outDir = path.resolve('public', 'og');
fs.mkdirSync(outDir, { recursive: true });

const courses = fs.readdirSync(coursesDir)
  .filter((f) => f.endsWith('.json'))
  .map((f) => JSON.parse(fs.readFileSync(path.join(coursesDir, f), 'utf8')))
  .filter((c) => c.status === 'live' || c.status === 'archive');

const b = await chromium.launch();
try {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'og-'));
  const page = await b.newPage({ viewport: { width: 1200, height: 630 } });
  for (const c of courses) {
    const file = path.join(dir, `${c.code}.html`);
    fs.writeFileSync(file, cardHtml(c));
    await page.goto(pathToFileURL(file).href);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: path.join(outDir, `${c.code}.png`) });
  }
  await page.close();
  console.log(`Generated ${courses.length} OG cards in public/og/`);
} finally {
  await b.close();
}
