import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import { getCourses } from './src/lib/courses.ts';
import { resultsPath } from './src/lib/pccst503-results.ts';
import { RESULTS_URL } from './src/site.config.ts';

// Include public forecast results as well as main, branch, and live or archived course pages.
const liveCodes = new Set(getCourses().map((c) => c.code));
const MAIN = new Set(['/', '/about/', '/privacy/', '/contact/', RESULTS_URL, resultsPath]);

export default defineConfig({
  devToolbar: { enabled: false },
  site: 'https://ktupredict.live',
  integrations: [sitemap({
    filter: (page) => {
      const p = new URL(page).pathname;
      if (MAIN.has(p) || p.startsWith('/branch/')) return true;
      const m = p.match(/^\/([A-Za-z0-9]+)\/$/);
      return !!m && liveCodes.has(m[1]);
    },
  })],
});
