// Renders public/og.png (1200x630), favicon-32.png, apple-touch-icon.png, icon-192.png, icon-512.png and favicon.svg with headless Chromium,
// in the site's own look: black page, fine grid, white type in Geist, the K-arrow mark.
// Run: node scripts/build_brand.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const geist = pathToFileURL(path.resolve('node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2')).href;
const face = `@font-face{font-family:A;src:url(${geist}) format("woff2");font-weight:100 900}`;
const K = 'M4 4h6v24H4z M10 15.2 18.6 6.6 22.8 10.8 10 23.6z M15.2 4H28v12.8z M14.6 20.4l4.2-4.2L28 28h-8.4z';
const MARK = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><path fill="currentColor" d="${K}"/></svg>`;

const og = `<!doctype html><meta charset="utf-8"><style>${face}
*{box-sizing:border-box}
body{margin:0;width:1200px;height:630px;overflow:hidden;font-family:A;color:#ededed;background:#000;position:relative}
body::before{content:"";position:absolute;inset:0;background-image:linear-gradient(rgb(255 255 255/.07) 1px,transparent 1px),linear-gradient(90deg,rgb(255 255 255/.07) 1px,transparent 1px);background-size:40px 40px;-webkit-mask-image:radial-gradient(75% 95% at 50% 40%,#000,transparent)}
.in{position:relative;z-index:1;height:100%;padding:80px 96px;display:flex;flex-direction:column;justify-content:center}
.logo{display:flex;align-items:center;gap:18px;font-weight:650;font-size:40px;letter-spacing:-.04em;color:#fff}.logo svg{width:44px;height:44px;color:#fff}
h1{font-weight:650;font-size:92px;line-height:1;letter-spacing:-.045em;margin:56px 0 0;max-width:980px;color:#fff}
p{font-size:30px;color:#a1a1a1;margin:28px 0 0;letter-spacing:-.01em}
</style><div class="in"><div class="logo">${MARK}<span>KTUPredict</span></div><h1>See what to study for your KTU exam</h1><p>Ranked topics, notes pages and predicted papers</p></div>`;

const icon = (px, square) => `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;width:${px}px;height:${px}px}body{background:#000;color:#fff;display:grid;place-items:center;border-radius:${square ? 0 : Math.round(px * 0.22)}px}svg{width:62%;height:62%}</style>${MARK}`;

const b = await chromium.launch();
try {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'brand-'));
  const render = async (html, w, h, out) => {
    const file = path.join(dir, `${path.basename(out)}.html`);
    fs.writeFileSync(file, html);
    const p = await b.newPage({ viewport: { width: w, height: h } });
    await p.goto(pathToFileURL(file).href);
    await p.evaluate(() => document.fonts.ready);
    await p.screenshot({ path: out, omitBackground: true });
    await p.close();
  };
  await render(og, 1200, 630, 'public/og.png');
  await render(icon(32, false), 32, 32, 'public/favicon-32.png');
  await render(icon(180, true), 180, 180, 'public/apple-touch-icon.png');
  await render(icon(192, true), 192, 192, 'public/icon-192.png');
  await render(icon(512, true), 512, 512, 'public/icon-512.png');
  fs.writeFileSync('public/favicon.svg', `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#000"/><g transform="translate(6 6) scale(.625)"><path fill="#fff" d="${K}"/></g></svg>`);
} finally { await b.close(); }
