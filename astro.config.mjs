import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import fs from 'node:fs';
import path from 'node:path';

// The sitemap lists the main pages, the branch pages (only those with courses are built) and live and archive courses: not print routes, not not-ready course pages.
const coursesDir = path.resolve(process.env.COURSES_DIR ?? 'courses');
const liveCodes = new Set(
  fs.existsSync(coursesDir)
    ? fs.readdirSync(coursesDir).filter((f) => f.endsWith('.json'))
      .map((f) => JSON.parse(fs.readFileSync(path.join(coursesDir, f), 'utf8')))
      .filter((c) => c.status === 'live' || c.status === 'archive').map((c) => c.code)
    : [],
);
const MAIN = new Set(['/', '/about/']);

export default defineConfig({
  devToolbar: { enabled: false },
  site: 'https://ktupredict.vercel.app',
  integrations: [sitemap({
    filter: (page) => {
      const p = new URL(page).pathname;
      if (MAIN.has(p) || p.startsWith('/branch/')) return true;
      const m = p.match(/^\/([A-Za-z0-9]+)\/$/);
      return !!m && liveCodes.has(m[1]);
    },
  })],
});
