// Renders public/og.png (1200x630), favicon-32.png and apple-touch-icon.png with headless Chromium.
// Run: node scripts/build_brand.mjs   (logo paths come from scripts/build_logo.py)
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const fonts = path.resolve('node_modules/@fontsource');
const fam = pathToFileURL(`${fonts}/familjen-grotesk/files/familjen-grotesk-latin-700-normal.woff2`).href;
const atk = pathToFileURL(`${fonts}/atkinson-hyperlegible/files/atkinson-hyperlegible-latin-400-normal.woff2`).href;
const logo = fs.readFileSync('src/assets/logo.svg', 'utf8').replace(/<style>[\s\S]*?<\/style>/, '<style>.a,.b{fill:#1F2D6E}</style>').replace(/ width="\d+" height="\d+"/, ' width="640" height="auto"');
const mark = fs.readFileSync('src/assets/mark.svg', 'utf8');

const og = `<!doctype html><meta charset="utf-8"><style>
@font-face{font-family:F;src:url(${fam});font-weight:700}
@font-face{font-family:A;src:url(${atk})}
*{box-sizing:border-box}body{margin:0;width:1200px;height:630px;background:#F8FAFF;color:#1F2D6E;position:relative;overflow:hidden;font-family:A}
.margin{position:absolute;left:96px;top:0;bottom:0;width:3px;background:#E04A5F}
.rules{position:absolute;inset:0;background:repeating-linear-gradient(to bottom,transparent 0 55px,#DCE3F7 55px 56px)}
.in{position:absolute;left:150px;right:80px;top:96px}
svg.l{display:block;width:560px;height:auto}
h1{font:700 76px/1.08 F;margin:72px 0 0;max-width:900px}
h1 span{background:linear-gradient(transparent 58%,#FFE14D 58% 94%,transparent 94%);padding:0 6px;margin:0 -6px}
p{font-size:30px;margin:28px 0 0;color:#5A6378}
.m{position:absolute;right:72px;bottom:64px;width:112px;height:112px}.m svg{width:100%;height:100%}
</style><div class="rules"></div><div class="margin"></div><div class="in">${logo.replace('<svg ', '<svg class="l" ')}
<h1>See what to study for your <span>KTU exam</span></h1><p>ktupredict.vercel.app</p></div><div class="m">${mark}</div>`;

const icon = (px, bleed) => `<!doctype html><style>body{margin:0;width:${px}px;height:${px}px;background:#FFE14D}svg{width:100%;height:100%;display:block}${bleed ? '' : ''}</style>${mark.replace(/<rect[^>]*\/>/, '')}`;

const b = await chromium.launch();
try {
  const p = await b.newPage({ viewport: { width: 1200, height: 630 } });
  const tpl = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'og-')), 'og.html');
  fs.writeFileSync(tpl, og);
  await p.goto(pathToFileURL(tpl).href); await p.evaluate(() => document.fonts.ready);
  await p.screenshot({ path: 'public/og.png' });
  for (const [px, file] of [[32, 'public/favicon-32.png'], [180, 'public/apple-touch-icon.png']]) {
    const q = await b.newPage({ viewport: { width: px, height: px } });
    await q.setContent(icon(px)); await q.screenshot({ path: file });
  }
} finally { await b.close(); }
