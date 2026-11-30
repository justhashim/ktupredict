import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import { getCourses } from './src/lib/courses.ts';

// The sitemap lists the main pages, the branch pages (only those with courses are built) and live and archive courses: not print routes, not not-ready course pages.
const liveCodes = new Set(getCourses().map((c) => c.code));
const MAIN = new Set(['/', '/about/']);

export default defineConfig({
  devToolbar: { enabled: false },
  site: 'https://www.ktupredict.live',
  integrations: [sitemap({
    filter: (page) => {
      const p = new URL(page).pathname;
      if (MAIN.has(p) || p.startsWith('/branch/')) return true;
      const m = p.match(/^\/([A-Za-z0-9]+)\/$/);
      return !!m && liveCodes.has(m[1]);
    },
  })],
});
