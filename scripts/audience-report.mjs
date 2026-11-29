import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'astro';

if (process.env.VERCEL || process.env.CI) {
  throw new Error('Generate this private report on your own computer.');
}
if (!process.env.UPSTASH_REDIS_REST_URL || !process.env.AUDIENCE_READ_TOKEN) {
  throw new Error('Set UPSTASH_REDIS_REST_URL and AUDIENCE_READ_TOKEN in .env.analytics.');
}

const outDir = mkdtempSync(join(tmpdir(), 'ktupredict-audience-'));
process.env.ASTRO_TELEMETRY_DISABLED = '1';
await build({
  configFile: false,
  srcDir: './private/audience',
  publicDir: './private/audience/public',
  outDir,
  build: { inlineStylesheets: 'always' },
});
console.log(`Open this private report: ${pathToFileURL(join(outDir, 'index.html'))}`);
