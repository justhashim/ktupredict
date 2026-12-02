import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DIST, main, readPage, textOf } from './helpers.ts';
import { CONTACT_EMAIL } from '../src/site.config.ts';

test('privacy policy covers AdSense cookies, opt-outs, and how to reach us', () => {
  const html = readPage('privacy');
  const t = textOf(main(html));
  assert.match(html, /<title>Privacy policy \| KTUPredict<\/title>/);
  assert.doesNotMatch(html, /name="robots" content="noindex"/);
  for (const s of ['Google AdSense', 'cookies', CONTACT_EMAIL]) assert.ok(t.includes(s), s);
  assert.ok(html.includes('href="https://policies.google.com/technologies/partner-sites"'));
  assert.ok(html.includes('href="https://adssettings.google.com"'));
  assert.ok(html.includes(`href="mailto:${CONTACT_EMAIL}"`));
});

test('contact page has email, course request form, and GitHub', () => {
  const html = readPage('contact');
  assert.match(html, /<title>Contact \| KTUPredict<\/title>/);
  const m = main(html);
  assert.ok(m.includes(`href="mailto:${CONTACT_EMAIL}"`));
  assert.ok(m.includes('https://docs.google.com/forms/'));
  assert.ok(m.includes('https://github.com/justhashim'));
});

test('footer links privacy and contact on every kind of page', () => {
  for (const r of ['', 'about', 'PCCST502', 'PCCST501']) {
    const footer = readPage(r).match(/<footer[\s\S]*?<\/footer>/)![0];
    assert.ok(footer.includes('href="/privacy/"'), r);
    assert.ok(footer.includes('href="/contact/"'), r);
  }
});

test('privacy and contact are in the sitemap', () => {
  const xml = fs.readFileSync(path.join(DIST, 'sitemap-0.xml'), 'utf8');
  assert.ok(xml.includes('https://ktupredict.live/privacy/'));
  assert.ok(xml.includes('https://ktupredict.live/contact/'));
});

test('about points to the privacy policy instead of making cookie claims', () => {
  const html = main(readPage('about'));
  assert.ok(html.includes('href="/privacy/"'));
  assert.doesNotMatch(textOf(html), /analytics cookies/);
});
