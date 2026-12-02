import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DIST, readPage } from './helpers.ts';
import { adsConfig, adsTxt } from '../src/lib/ads.ts';

test('adsConfig rejects anything that is not a full ca-pub ID', () => {
  for (const bad of [undefined, '', 'off', 'pub-1234567890123456', 'ca-pub-123', 'ca-pub-', 'ca-pub-12345678901234567']) {
    assert.equal(adsConfig(bad), null, String(bad));
  }
  assert.deepEqual(adsConfig(' ca-pub-1234567890123456 '), { client: 'ca-pub-1234567890123456', pubId: 'pub-1234567890123456' });
});

test('adsTxt is empty without a config and one Google line with one', () => {
  assert.equal(adsTxt(null), '');
  assert.equal(adsTxt(adsConfig('ca-pub-1234567890123456')), 'google.com, pub-1234567890123456, DIRECT, f08c47fec0942fa0\n');
});

test('built ads.txt carries the configured publisher', () => {
  assert.equal(fs.readFileSync(path.join(DIST, 'ads.txt'), 'utf8'), 'google.com, pub-0000000000000000, DIRECT, f08c47fec0942fa0\n');
});

const META = '<meta name="google-adsense-account" content="ca-pub-0000000000000000">';
const SCRIPT = 'adsbygoogle.js?client=ca-pub-0000000000000000';

test('AdSense loads on indexable pages', () => {
  for (const r of ['', 'about', 'PCCST502']) {
    const html = readPage(r);
    assert.ok(html.includes(META), `${r} meta`);
    assert.ok(html.includes(SCRIPT), `${r} script`);
  }
});

test('no AdSense on support, not-ready, 404, or print pages', () => {
  const pages: [string, string][] = [
    ['support', readPage('support')],
    ['PCCST501', readPage('PCCST501')],
    ['404', fs.readFileSync(path.join(DIST, '404.html'), 'utf8')],
  ];
  for (const f of fs.readdirSync(path.join(DIST, 'print'), { recursive: true }) as string[]) {
    if (f.endsWith('.html')) pages.push([`print/${f}`, fs.readFileSync(path.join(DIST, 'print', f), 'utf8')]);
  }
  assert.ok(pages.length > 3, 'print pages built');
  for (const [r, html] of pages) {
    assert.ok(!html.includes('adsbygoogle') && !html.includes('google-adsense-account'), r);
  }
});
