// Renders public/og.png (1200x630), favicon-32.png and apple-touch-icon.png with headless Chromium,
// in the site's own look: off-white page, fine grid, ink type in Archivo, one blue, coloured module dots.
// Run: node scripts/build_brand.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const archivo = pathToFileURL(path.resolve('node_modules/@fontsource-variable/archivo/files/archivo-latin-wdth-normal.woff2')).href;
const face = `@font-face{font-family:A;src:url(${archivo}) format("woff2");font-weight:100 900;font-stretch:62% 125%}`;

const rows = [
  ['1', 'OSI vs TCP/IP, layering', '#1f4fc9', 1],
  ['2', 'TCP: connection, congestion', '#0b7268', 1],
  ['3', 'Ethernet frame, MAC addresses', '#5a37c8', 0.67],
  ['4', 'Guided and unguided media', '#9a5a00', 0.78],
].map(([n, t, c, w]) => `<div class="r"><span class="n">${n}</span><div><div class="t">${t}</div><div class="b"><i style="width:${w * 100}%;background:${c}"></i></div></div></div>`).join('');

const og = `<!doctype html><meta charset="utf-8"><style>${face}
*{box-sizing:border-box}
body{margin:0;width:1200px;height:630px;overflow:hidden;font-family:A;color:#111a2e;background:#f7f9fc;position:relative}
body::before{content:"";position:absolute;inset:0;background-image:linear-gradient(rgb(36 86 214/.07) 1px,transparent 1px),linear-gradient(90deg,rgb(36 86 214/.07) 1px,transparent 1px);background-size:32px 32px}
body::after{content:"";position:absolute;inset:0;background:radial-gradient(60% 80% at 80% 45%,#eaf1ff,transparent 70%)}
.in{position:relative;z-index:1;display:grid;grid-template-columns:1fr 430px;gap:56px;height:100%;padding:72px 80px;align-items:center}
.logo{font-weight:800;font-stretch:85%;font-size:40px;letter-spacing:-.02em}.logo b{color:#2456d6;font-weight:800}
h1{font-weight:750;font-stretch:82%;font-size:84px;line-height:1;letter-spacing:-.01em;margin:40px 0 0}
p{font-size:28px;color:#5a6781;margin:26px 0 0}
.card{background:#fff;border:1px solid #dfe5ef;border-radius:16px;padding:26px 28px;display:grid;gap:18px}
.r{display:grid;grid-template-columns:34px 1fr;gap:8px;align-items:start}
.n{font-weight:650;font-size:24px;color:#5a6781}
.t{font-weight:650;font-size:22px;line-height:1.25}
.b{height:6px;width:200px;background:#eff3f9;border-radius:3px;margin-top:10px;overflow:hidden}.b i{display:block;height:100%;border-radius:3px}
</style><div class="in"><div><div class="logo">KTU<b>Predict</b></div><h1>See what to study for your KTU exam</h1><p>Ranked topics, notes pages and predicted papers</p></div><div class="card">${rows}</div></div>`;

const icon = (px) => `<!doctype html><meta charset="utf-8"><style>${face}
body{margin:0;width:${px}px;height:${px}px;display:grid;place-items:center;background:#2456d6;border-radius:${Math.round(px * 0.2)}px;color:#fff;font-family:A;font-weight:800;font-stretch:80%;font-size:${Math.round(px * 0.5)}px;letter-spacing:-.03em}
</style>KP`;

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
  await render(icon(32), 32, 32, 'public/favicon-32.png');
  await render(icon(180), 180, 180, 'public/apple-touch-icon.png');
} finally { await b.close(); }
