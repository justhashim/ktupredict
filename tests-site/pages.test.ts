import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { main, pageExists, readPage, textOf, DIST } from './helpers.ts';
import { requestUrl } from '../src/lib/form.ts';
import { AUTHOR, REPO_URL, SITE, SUPPORT } from '../src/site.config.ts';
import { filterIndex } from '../src/scripts/search.ts';

const catalogue = JSON.parse(fs.readFileSync('site-fixtures/catalogue.json', 'utf8'));
const idx = JSON.parse(fs.readFileSync(path.join(DIST, 'search-index.json'), 'utf8'));
const unescape = (s: string) => s.replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"');

test('not-ready page', () => {
  const entry = catalogue.find((e: any) => e.code === 'PCCST501');
  const html = readPage('PCCST501');
  assert.ok(textOf(main(html)).includes('Forecast not available yet'));
  const href = [...html.matchAll(/<a [^>]*href="([^"]+)"/g)].map((m) => unescape(m[1])).find((h) => h.startsWith('https://docs.google.com/forms'));
  assert.equal(href, requestUrl(entry));
  assert.match(html, /<meta name="robots" content="noindex"/);
  assert.match(html, /<title>PCCST501 Computer Networks: important topics and predicted paper \| KTUPredict<\/title>/);
});

test('home browse: one tile per core branch, each opening its branch page', () => {
  const html = readPage('');
  const t = textOf(main(html));
  const branches = [
    ['Computer Science and Engineering', 'Computer Science', 'cse'],
    ['Electronics and Communication Engineering', 'Electronics & Communication', 'ece'],
    ['Electrical and Electronics Engineering', 'Electrical & Electronics', 'eee'],
    ['Mechanical Engineering', 'Mechanical', 'me'],
    ['Civil Engineering', 'Civil', 'ce'],
    ['Electrical and Computer Engineering', 'Electrical & Computer', 'el'],
  ] as const;
  for (const [b, short, slug] of branches) {
    assert.ok(t.includes(short), short);
    assert.match(html, new RegExp(`<a class="btile" href="/branch/${slug}/(2024|2019)/" data-branch="${b}"`));
    assert.ok(pageExists(`branch/${slug}`), slug);
  }
  assert.ok(!t.includes('Which scheme are you on?'));
  assert.ok(pageExists('branch/cse/2024') && pageExists('branch/ce/2019'));
  assert.ok(html.slice(html.indexOf('data-tiles="2024"'), html.indexOf('data-tiles="2019"')).includes('/branch/cse/2024/'));
  assert.match(html, /<input type="radio" name="scheme" value="2024"[^>]*checked/);
  assert.match(html, /<h1 id="hero-h"[^>]*>Important topics for KTU exams<\/h1>/);
  // The news card (its own section inside the hero) is the one allowed set of links there.
  const heroFull = html.match(/<section class="hero"[\s\S]*?<\/section>\s*<\/div>\s*<\/section>/)?.[0] ?? html.match(/<section class="hero"[\s\S]*?<\/section>/)?.[0] ?? '';
  const hero = heroFull.replace(/<section class="news-card"[\s\S]*?<\/section>/, '');
  assert.match(hero, /id="search"/);
  assert.doesNotMatch(hero, /<a\b|request-search/);
  assert.doesNotMatch(html, /Sample forecast|exam-proof|\/PCCST503\/results\//);
});

test('branch page asks the scheme; scheme page lists semesters; semester page lists that scheme only', () => {
  const pick = readPage('branch/cse');
  assert.ok(pick.includes('href="/branch/cse/2024/"') && textOf(main(pick)).includes('Which scheme are you on?'));
  const br = readPage('branch/cse/2024');
  assert.match(br, /href="\/branch\/cse\/2024\/s5\/"[^>]*data-semester="S5"/);
  const sem = readPage('branch/cse/2024/s5');
  const row = (code: string) => sem.match(new RegExp(`<a href="/${code}/"[\\s\\S]*?</a>`))?.[0] ?? '';
  assert.ok(/Forecast ready|Released early|Exam over/.test(textOf(row('PCCST502'))), row('PCCST502'));
  assert.ok(textOf(row('PCCST501')).includes('Not ready yet'), row('PCCST501'));
  assert.ok(sem.includes('aria-label="Breadcrumb"'));
});

test('EL S5 lists Microcontrollers and the Power Systems practice forecast', () => {
  assert.ok(pageExists('branch/el/2024/s5'));
  assert.ok(!pageExists('branch/el/2019'));
  const sem = readPage('branch/el/2024/s5');
  const row = (code: string) => sem.match(new RegExp(`<a href="/${code}/"[\\s\\S]*?</a>`))?.[0] ?? '';
  assert.match(textOf(row('PCEOT501')), /Microcontrollers and Embedded Systems.*Forecast ready/);
  assert.match(textOf(row('PCEOT503')), /Power Systems.*Practice forecast/);
  assert.ok(!readPage('branch/cse/2024/s5').includes('/PCEOT501/'));
  assert.deepEqual(filterIndex(idx, 'pceot').map(({ code, live, branches }) => [code, live, branches]), [
    ['PCEOT501', true, ['Electrical and Computer Engineering']],
    ['PCEOT503', true, ['Electrical and Computer Engineering']],
  ]);
  const practice = readPage('PCEOT503');
  assert.match(practice, /href="\/study\/PCEOT503\/"[^>]*>Worked answers and study priorities/);
  assert.match(practice, /this forecast has no accuracy score/);
  assert.match(practice, /asc\.sficet\.in\/academics[^"]*"[^>]*>Module slides \(M1–M4\)/);
  assert.doesNotMatch(practice, /Passed quality check|Not ready yet|asked in \d+ of \d+ papers/);
  assert.ok(!readPage('PCEOT501').includes('/study/PCEOT503/'));
});

test('search index', () => {
  const daa = idx.find((e: any) => e.code === 'PCCST502');
  assert.equal(daa.live, true);
  assert.deepEqual(daa.old_codes, ['CST306', 'CS302']);
  assert.equal(idx.find((e: any) => e.code === 'PCCST501').live, false);
  assert.ok(idx.some((e: any) => e.code === 'ITT201' && e.live === false));
  assert.deepEqual(Object.keys(daa).sort(), ['branches', 'code', 'exam_date', 'live', 'name', 'old_codes', 'semester']);
  assert.equal(daa.exam_date, '2026-11-27T13:30:00+05:30');
});

test('filterIndex', () => {
  assert.equal(filterIndex(idx, 'cst306')[0].code, 'PCCST502');
  assert.equal(filterIndex(idx, 'design ana')[0].code, 'PCCST502');
  assert.equal(filterIndex(idx, 'COMPUTER NET')[0].code, 'PCCST501');
  assert.deepEqual(filterIndex(idx, ''), []);
  assert.deepEqual(filterIndex(idx, '   '), []);
  assert.deepEqual(filterIndex(idx, 'zzzzqq'), []);
  const live = filterIndex([{ code: 'A1', name: 'Networks', old_codes: [], branches: [], semester: 'S1', live: false }, { code: 'B1', name: 'Networks', old_codes: [], branches: [], semester: 'S1', live: true }], 'networks');
  assert.deepEqual(live.map((e) => e.code), ['B1', 'A1']);
  const many = Array.from({ length: 40 }, (_, i) => ({ code: `X${i}`, name: 'Same', old_codes: [], branches: [], semester: 'S1', live: false }));
  assert.equal(filterIndex(many, 'same').length, 20);
});

test('sitemap lists main pages, public exam results, and published courses', () => {
  const xml = fs.readFileSync(path.join(DIST, 'sitemap-0.xml'), 'utf8');
  assert.ok(xml.includes('https://ktupredict.live/PCCST502/'));
  assert.ok(xml.includes('https://ktupredict.live/PCEOT501/'));
  assert.ok(xml.includes('<loc>https://ktupredict.live/</loc>'));
  assert.ok(xml.includes('https://ktupredict.live/about/'));
  assert.ok(xml.includes('<loc>https://ktupredict.live/results/</loc>'));
  assert.ok(xml.includes('<loc>https://ktupredict.live/PCCST503/results/</loc>'));
  assert.ok(xml.includes('<loc>https://ktupredict.live/PBCST504/results/</loc>'));
  // PCCST501 is a not-ready page in the fixtures: it exists but is not advertised
  assert.ok(!xml.includes('/PCCST501/'));
  assert.ok(xml.includes('https://ktupredict.live/PCEOT503/'));
  assert.ok(!xml.includes('/study/'));
  assert.ok(!xml.includes('/print/'));
  assert.ok(!xml.includes('/404'));
});

test('every page has canonical, Open Graph, Twitter and theme-color metadata', () => {
  for (const r of ['', 'about', 'PCCST502', 'PCCST501', 'PCCST503/results', 'PBCST504/results']) {
    const h = readPage(r);
    const url = `https://ktupredict.live/${r ? r + '/' : ''}`;
    const expectedOg = r === 'PCCST502' ? 'https://ktupredict.live/og/PCCST502.png' : 'https://ktupredict.live/og.png';
    assert.ok(h.includes(`<link rel="canonical" href="${url}"`), r);
    assert.ok(h.includes(`<meta property="og:url" content="${url}"`), r);
    assert.match(h, /<meta property="og:title" content="[^"]+"/);
    assert.match(h, /<meta property="og:description" content="[^"]+"/);
    assert.ok(h.includes(`<meta property="og:image" content="${expectedOg}"`), r);
    assert.ok(h.includes('<meta name="twitter:card" content="summary_large_image"'));
    assert.match(h, /<meta name="color-scheme" content="light dark"/, r);
    assert.match(h, /<meta property="og:type" content="(website|article)"/, r);
    assert.ok(h.includes(`<meta name="twitter:image" content="${expectedOg}"`), r);
    assert.match(h, /<meta name="twitter:image:alt" content="[^"]+"/, r);
    assert.match(h, /<meta name="theme-color" content="#f7f8fa"[^>]*light/);
    assert.match(h, /<meta name="theme-color" content="#0b0d11"[^>]*dark/);
    assert.ok(h.includes('href="/favicon.svg"') && h.includes('href="/apple-touch-icon.png"') && h.includes('href="/site.webmanifest"'));
  }
  assert.equal(SITE.url, 'https://ktupredict.live');
  assert.match(readPage(''), /<meta property="og:type" content="website"/);
  assert.match(readPage('PCCST503/results'), /<meta property="og:type" content="article"/);
  assert.match(readPage(''), /<search class="search"/);
});

test('course descriptions come from the data and say two or one predicted papers', () => {
  assert.ok(readPage('PCCST502').includes('<meta name="description" content="Design and Analysis of Algorithms (PCCST502): ranked topics, notes pages and two predicted papers for the KTU exam."'));
  assert.ok(readPage('PCEOT501').includes('ranked topics, notes pages and a predicted paper for the KTU exam."'));
});

test('no runtime font or third-party requests', () => {
  for (const r of ['', 'about', 'PCCST502']) assert.doesNotMatch(readPage(r), /fonts\.googleapis|fonts\.gstatic/);
});

test('brand files exist at the sizes promised', () => {
  const png = (f: string) => { const b = fs.readFileSync(path.join(DIST, f)); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };
  assert.deepEqual(png('og.png'), [1200, 630]);
  for (const f of fs.readdirSync(path.resolve('courses')).filter((x) => x.endsWith('.json'))) {
    const c = JSON.parse(fs.readFileSync(path.resolve('courses', f), 'utf8'));
    if (c.status === 'live' || c.status === 'archive') {
      assert.deepEqual(png(path.join('og', `${c.code}.png`)), [1200, 630], c.code);
    }
  }
  assert.deepEqual(png('favicon-32.png'), [32, 32]);
  assert.deepEqual(png('apple-touch-icon.png'), [180, 180]);
  assert.deepEqual(png('icon-192.png'), [192, 192]);
  assert.deepEqual(png('icon-512.png'), [512, 512]);
  const m = JSON.parse(fs.readFileSync(path.join(DIST, 'site.webmanifest'), 'utf8'));
  assert.equal(m.theme_color, '#f7f8fa');
  assert.equal(m.background_color, '#f7f8fa');
  const robots = fs.readFileSync(path.join(DIST, 'robots.txt'), 'utf8');
  assert.match(robots, /User-agent: OAI-SearchBot\nAllow: \//);
  assert.match(robots, /Sitemap: https:\/\/ktupredict\.live\/sitemap-index\.xml/);
});

test('about page', () => {
  const t = textOf(main(readPage('about')));
  assert.match(t, /quality (gate|check)/i);
  assert.match(t, /Not affiliated/i);
  assert.match(t, /ktunotes/i);
  assert.match(t, /headline/i);
  assert.match(t, /rolling test on past papers/i);
  assert.match(t, /average of at least 10 points .* 30%, 40%, 50% and 60%/i);
  assert.match(t, /newest paper .* not worse than random/i);
  assert.match(t, /at least four usable past papers/i);
  assert.match(t, /at most a fifth/i);
  assert.doesNotMatch(t, /track record/i);
  assert.doesNotMatch(t, /worst test result|worst case/i);
});

test('404 has search and a way home, and is noindex; live and archive pages are not', () => {
  const html = fs.readFileSync(path.join(DIST, '404.html'), 'utf8');
  assert.match(html, /<meta name="robots" content="noindex"/);
  for (const code of ['PCCST502', 'ARC502']) assert.doesNotMatch(readPage(code), /noindex/);
  assert.ok(html.includes('id="search"'));
  assert.ok(html.includes('href="/"'));
});

test('footer on every kind of page', () => {
  for (const r of ['', 'about', 'PCCST502', 'PCCST501']) {
    assert.match(textOf(readPage(r)), /Not affiliated with APJ Abdul Kalam Technological University/);
  }
});

test('about page says an owner can release a course below the bar', () => {
  assert.match(textOf(main(readPage('about'))), /owner can release a course that misses the second check, and its page then says so/);
});

test('home scheme grids: each has a heading, each radio has a non-empty grid, and the script can hide the unselected one', () => {
  const html = readPage('');
  const radios = [...html.matchAll(/<input type="radio" name="scheme" value="(\d+)"/g)].map((m) => m[1]);
  assert.ok(radios.length >= 1);
  for (const id of radios) {
    assert.match(html, new RegExp(`<h3[^>]*id="th-${id}"[^>]*>${id} scheme</h3>`));
    const ul = html.match(new RegExp(`<ul[^>]*data-tiles="${id}"[^>]*>([\\s\\S]*?)</ul>`));
    assert.ok(ul && /class="btile[ "]/.test(ul[1]), `grid ${id} has tiles`);
  }
  assert.equal((html.match(/data-tiles="/g) ?? []).length, radios.length);
  // the :has() hiding sits inside @supports, so browsers without it show both grids under their headings
  const css = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n');
  assert.match(css, /@supports selector\(:has\(\*\)\)/);
});

test('no built branch page shows "0 courses", and branch pages link only to schemes that have courses', () => {
  const root = path.join(DIST, 'branch');
  const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : e.name === 'index.html' ? [path.join(d, e.name)] : []);
  const files = walk(root);
  assert.ok(files.length > 5);
  for (const f of files) {
    const h = fs.readFileSync(f, 'utf8');
    assert.ok(!/\b0 courses?\b/.test(textOf(h)), f);
    for (const m of h.matchAll(/href="(\/branch\/[^"]+)"/g)) assert.ok(pageExists(m[1].slice(1, -1)), `${f} links to missing ${m[1]}`);
  }
});

test('breadcrumb separator is silent to screen readers', () => {
  assert.match(readPage('branch/cse/2024/s5'), /content:\s*"\/"\s*\/\s*""/);
});

test('chai links point to the local UPI support page and stay in the same tab', () => {
  const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith('.html') ? [path.join(d, e.name)] : []);
  let seen = 0;
  for (const f of walk(DIST)) {
    const h = fs.readFileSync(f, 'utf8');
    assert.doesNotMatch(h, /buymeachai\.in/, f);
    for (const [tag] of h.matchAll(/<a\b[^>]*href="\/support\/"[^>]*>/g)) {
      seen++;
      assert.doesNotMatch(tag, /\btarget=/, `${f}: ${tag}`);
    }
  }
  assert.ok(seen > 5);
  const home = readPage('');
  const header = home.slice(home.indexOf('<header'), home.indexOf('</header>'));
  assert.ok(header.includes(SUPPORT.url));
  assert.match(textOf(header), /Buy me a chaya/);
  assert.ok(readPage('about').includes('class="support about"'));
  assert.ok(readPage('study/PCEOT503').includes('class="support guide"'));
  assert.match(textOf(readPage('PCCST502')), /digging through \d+ past papers/);
  assert.doesNotMatch(textOf(readPage('PBCST504')), /digging through \d+ past papers/);
  assert.doesNotMatch(textOf(readPage('PCEOT503')), /digging through \d+ past papers/);
  for (const route of ['about', 'PCCST502', 'study/PCEOT503', 'ARC502']) {
    assert.doesNotMatch(textOf(readPage(route)), /\bno ads\b|without ads/i, route);
  }
  const support = readPage('support');
  assert.match(support, /value="20\.00"[^>]*checked/);
  assert.match(support, /am=20\.00/);
  assert.match(support, /tn=KTUPredict%20Chaya/);
  assert.equal((support.match(/name="tip-amount"/g) ?? []).length, 3);
  assert.match(support, /id="tip-note"[^>]*value="KTUPredict Chaya"/);
  assert.doesNotMatch(support, /class="desktop-payment"[\s\S]*id="copy-upi"/);
  assert.match(support, /data-jar-widget="full"/);
  assert.match(support, /role="progressbar"/);
  assert.match(support, /data-jar-liquid-rect/);
  assert.match(support, /data-jar-coins/);
  assert.ok(support.indexOf('class="payment"') < support.indexOf('data-jar-widget="full"'));
  assert.match(readPage('PCCST502'), /data-jar-widget="compact"/);
  assert.match(readPage('PCCST502'), /data-jar-figure="card"/);
  assert.match(readPage('about'), /data-jar-widget="compact"/);
});

test('request and share links that open a new tab say so to screen readers', () => {
  const NOTICE = /<span class="sr-only"[^>]*> \(opens in a new tab\)<\/span>/;
  for (const route of ['PCCST503', 'PCCST501']) {
    const h = readPage(route);
    const links = [...h.matchAll(/<a\b[^>]*target="_blank"[^>]*>[\s\S]*?<\/a>/g)].map((m) => m[0])
      .filter((a) => /forms\/d\/e|wa\.me/.test(a));
    assert.ok(links.length > 0, route);
    for (const a of links) assert.match(a, NOTICE, `${route}: ${a.slice(0, 120)}`);
  }
});

test('author SEO metadata, structured data, rel=me links and footer credit', () => {
  const parseLd = (html: string) => {
    const m = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
    assert.ok(m, 'missing JSON-LD');
    return JSON.parse(m[1]);
  };

  for (const route of ['', 'about', 'PCCST502']) {
    const html = readPage(route);
    assert.ok(html.includes(`<meta name="author" content="${AUTHOR.fullName}"`), route);
    assert.ok(html.includes('<link rel="author" href="https://ktupredict.live/about/#creator"'), route);
    for (const p of AUTHOR.profiles) assert.ok(html.includes(`<link rel="me" href="${p.url}"`), `${route}: ${p.url}`);
    assert.match(textOf(html), /Built by Hashim Mohamed \(Hashim Mohamed T A\)/);

    const ld = parseLd(html);
    const person = ld['@graph'].find((n: any) => n['@type'] === 'Person');
    const site = ld['@graph'].find((n: any) => n['@type'] === 'WebSite');
    assert.equal(person.name, AUTHOR.fullName);
    assert.ok(person.alternateName.includes(AUTHOR.name));
    assert.deepEqual(person.sameAs, AUTHOR.profiles.map((p) => p.url));
    assert.equal(site.author['@id'], person['@id']);
  }

  const about = readPage('about');
  assert.match(about, /<title>About KTUPredict by Hashim Mohamed \(Hashim Mohamed T A\)<\/title>/);
  const aboutPage = parseLd(about)['@graph'].find((n: any) => n['@type'] === 'AboutPage');
  assert.ok(aboutPage?.mainEntity?.['@id'] === 'https://ktupredict.live/about/#creator');
  for (const p of AUTHOR.profiles) {
    assert.match(main(about), new RegExp(`<a[^>]*href="${p.url.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*rel="me noopener noreferrer"`));
  }

  // noindex pages omit JSON-LD
  assert.doesNotMatch(readPage('PCCST501'), /application\/ld\+json/);
  assert.doesNotMatch(fs.readFileSync(path.join(DIST, '404.html'), 'utf8'), /application\/ld\+json/);
});

test('branch scheme page omits scheme switcher when only one scheme exists in fixtures and header shows main links', () => {
  const cse2024 = readPage('branch/cse/2024');
  assert.doesNotMatch(cse2024, /aria-label="Scheme"|Change scheme/);
  assert.doesNotMatch(readPage('branch/el/2024'), /aria-label="Scheme"|Change scheme/);
  const home = readPage('');
  const header = home.slice(home.indexOf('<header'), home.indexOf('</header>'));
  for (const label of ['Results', 'Branches', "What's new", 'About']) {
    assert.ok(textOf(header).includes(label), `missing ${label} in header`);
  }
  assert.equal((home.match(/id="request"/g) ?? []).length, 1);
});

test('Star on GitHub links point to the repository in footer, support card, support, and about pages', () => {
  const escaped = REPO_URL.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const linkRe = new RegExp(`<a\\b[^>]*href="${escaped}"[^>]*target="_blank"[^>]*>[\\s\\S]*?Star on GitHub[\\s\\S]*?\\(opens in a new tab\\)[\\s\\S]*?<\\/a>`, 'g');
  for (const route of ['', 'about', 'support', 'PCCST502']) {
    const html = readPage(route);
    const matches = html.match(linkRe) ?? [];
    assert.ok(matches.length >= (route === '' ? 1 : 2), `${route}: expected star links, found ${matches.length}`);
    for (const tag of matches) assert.match(tag, /rel="noopener noreferrer"/, `${route}: ${tag}`);
  }
});
