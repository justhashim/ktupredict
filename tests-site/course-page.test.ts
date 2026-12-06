import test from 'node:test';
import assert from 'node:assert/strict';
import { CHANNELS } from '../src/site.config.ts';
import { loadFixture, main, readPage, textOf } from './helpers.ts';

const daa = loadFixture('PCCST502');
const pceot = loadFixture('PCEOT501');
const html = readPage('PCCST502');
const text = textOf(main(html));
const xss = readPage('XSS999');

const section = (h: string, id: string, next: string): string => {
  const a = h.indexOf(`id="${id}"`);
  const b = h.indexOf(`id="${next}"`, a + 1);
  return h.slice(a, b === -1 ? undefined : b);
};

test('title and headline', () => {
  assert.match(html, /<title>PCCST502 Design and Analysis of Algorithms: important topics and predicted paper \| KTUPredict<\/title>/);
  assert.match(html, /<link rel="canonical" href="https:\/\/ktupredict\.live\/PCCST502\/"/);
  const h = daa.headline;
  assert.ok(text.includes(`Study the top ${h.n} topics about ${h.score}/60 on past papers Random picks: ${h.random}/60`), text.slice(0, 600));
  assert.ok(!/on the model paper|on the last paper/.test(text));
});

test('holdout line sits under the headline, with optimistic wording only when marked', () => {
  assert.ok(text.includes('On the official model paper (not a real exam; not used to rank): 80% of marks vs 71% for random picks, when studying 60% of the syllabus.'), text.slice(0, 900));
  assert.match(text, /probably a little optimistic/);
  const t = textOf(main(readPage('PCEOT501')));
  assert.ok(t.includes('On the Nov 2026 (newest paper, not used to rank): 83% of marks vs 70% for random picks, when studying 60% of the syllabus.'));
  assert.doesNotMatch(t, /probably a little optimistic/);
});

test('even-with-random caveat only when the holdout gain is below 5 points', () => {
  const caveat = 'On the newest paper this ranking is about even with random picks. Cover every module.';
  assert.ok(textOf(main(readPage('BTK101'))).includes(caveat));
  assert.ok(!text.includes(caveat));
  assert.ok(!textOf(main(readPage('PCEOT501'))).includes(caveat));
});

test('no holdout line without a holdout', () => {
  const t = textOf(main(xss));
  assert.ok(!/newest paper/.test(t));
  assert.match(t, /on past papers Random picks/);
});

test('headline never says last paper', () => {
  for (const code of ['PCEOT501', 'BTK101']) {
    const t = textOf(main(readPage(code)));
    assert.match(t, /Study the top \d+ topics about \d+\/60 on past papers Random picks: \d+\/60/);
    assert.ok(!/on the last paper/.test(t));
  }
  assert.ok(!/href="\/pdf\/BTK101/.test(readPage('BTK101')));
});

test('header and badge', () => {
  assert.match(text, /PCCST502/);
  assert.match(text, /Computer Science and Engineering/);
  assert.match(text, /passed quality check/i);
  assert.match(text, /Earlier codes: CST306, CS302/);
});

test('practice papers are PDF links, not duplicated on the course page', () => {
  const s = section(html, 'papers', 'topics');
  assert.match(s, /<a id="predicted"[^>]*href="\/pdf\/PCCST502-set1\.pdf"/);
  assert.match(s, /<a id="backup"[^>]*href="\/pdf\/PCCST502-set2\.pdf"/);
  assert.doesNotMatch(html, /data-part=|data-module-group=/);
  assert.match(textOf(s), /Exam-format practice\. Unofficial\./);
});

test('backup paper present with set 2 and absent without', () => {
  assert.ok(html.includes('id="backup"'));
  assert.match(text, /More practice questions/);
  assert.doesNotMatch(text, /most likely one of these/);
  const p = readPage('PCEOT501');
  assert.ok(!p.includes('id="backup"'));
  assert.ok(!p.includes('/pdf/PCEOT501-set2.pdf'));
  assert.ok(p.includes('/pdf/PCEOT501-set1.pdf'));
});

test('downloads', () => {
  assert.ok(html.includes('href="/pdf/PCCST502-set1.pdf"'));
  assert.ok(html.includes('href="/pdf/PCCST502-set2.pdf"'));
});

test('topic rows', () => {
  const rows = html.match(/<li[^>]*class="[^"]*\btopic\b[^"]*"[^>]*>/g) ?? [];
  assert.equal(rows.length, daa.topics.length);
  assert.ok(html.includes('id="t1"') && html.includes('data-module="1"'));
  assert.match(text, /Study first/);
  assert.match(text, /Quick revise/);
  assert.match(text, /asked in \d+ of 8 papers/);
});

test('notes without url show pages, never an empty href', () => {
  const t = textOf(main(html));
  assert.ok(t.includes('Notes p. 42–52'));
  assert.ok(!/href=""/.test(html));
  assert.ok(!/href="null"/.test(html));
  assert.ok(!/href="undefined"/.test(html));
});

test('notes with an allowed url are links', () => {
  assert.match(html, /<a [^>]*href="https:\/\/drive\.google\.com\/file\/d\/1KFG-kXaxXvJYJ0vgzvVAal3wOGJRZ2gu\/view"/);
});

test('only allowed hrefs in main', () => {
  const ok = (u: string) => {
    if (u === 'https://github.com/justhashim/ktupredict' || u === CHANNELS.whatsapp || u === CHANNELS.telegram) return true;
    const x = new URL(u);
    return x.protocol === 'https:' && (x.hostname === 'drive.google.com' || x.hostname === 'ktunotes.in' || x.hostname === 'ktunotes.live' || x.hostname.endsWith('.ktunotes.live') || x.hostname === 'docs.google.com' || (x.hostname === 'wa.me' && x.pathname === '/'));
  };
  for (const page of [html, xss]) {
    for (const m of main(page).matchAll(/href="(https?:[^"]+)"/g)) assert.ok(ok(m[1].replace(/&amp;/g, '&')), m[1]);
  }
});

test('every course page has WhatsApp share links with https wa.me/?text=... and icon', () => {
  for (const [page, code, expectedCount, hasPdfs] of [[html, 'PCCST502', 4, true], [xss, 'XSS999', 3, false]] as const) {
    const links = [...main(page).matchAll(/href="(https?:\/\/wa\.me[^"]*)"/g)].map((m) => m[1].replace(/&amp;/g, '&'));
    assert.equal(links.length, expectedCount);
    for (const raw of links) {
      const u = new URL(raw);
      assert.deepEqual([u.protocol, u.hostname, u.pathname, [...u.searchParams.keys()]], ['https:', 'wa.me', '/', ['text']]);
      const txt = u.searchParams.get('text')!;
      assert.ok(txt.startsWith(`${code} `), txt);
      assert.ok(txt.includes('Top '), txt);
      if (hasPdfs) assert.ok(txt.includes('2 practice PDFs'), txt);
      assert.ok(txt.endsWith(`: https://ktupredict.live/${code}/`), txt);
    }
    const topStart = page.indexOf('<header class="top"');
    const header = page.slice(topStart, page.indexOf('</header>', topStart));
    assert.match(header, /class="share[^"]*"[^>]*href="https:\/\/wa\.me\//);
    assert.match(header, /<svg[^>]*class="wa-icon/);
    assert.match(textOf(header), /Share with your friends/);
  }
  const notReady = main(readPage('PCCST501'));
  const nrLinks = [...notReady.matchAll(/href="(https?:\/\/wa\.me[^"]*)"/g)].map((m) => m[1].replace(/&amp;/g, '&'));
  assert.equal(nrLinks.length, 1);
  const nrUrl = new URL(nrLinks[0]);
  assert.deepEqual([nrUrl.protocol, nrUrl.hostname, nrUrl.pathname, [...nrUrl.searchParams.keys()]], ['https:', 'wa.me', '/', ['text']]);
  assert.match(nrUrl.searchParams.get('text')!, /^Request PCCST501 .*https:\/\/ktupredict\.live\/PCCST501\/$/);
  assert.match(textOf(notReady), /Share with your friends/);
});

test('xss text is escaped', () => {
  assert.ok(!xss.includes('<script>alert(1)</script>'));
  assert.ok(xss.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(!/<img[^>]+onerror/.test(xss));
  assert.ok(!xss.includes('<script>alert(2)</script>'));
  assert.ok(!xss.includes('<script>alert(3)</script>'));
  assert.ok(!xss.includes('evil.example'));
  assert.ok(xss.includes('{{7*7}}'));
  assert.ok(xss.includes('A'.repeat(2000)));
});

test('long words wrap', () => {
  assert.ok(/overflow-wrap:\s*anywhere/.test(readCss()));
});

test('no answers section', () => {
  assert.ok(!/worked answer/i.test(text));
});

test('study plan copy', () => {
  assert.ok(text.includes('Pick one Part B question in each module and get solid on it: that covers 36 marks.'));
});

test('how sure are we is collapsed', () => {
  assert.match(html, /<details[^>]*id="confidence"/);
  assert.doesNotMatch(html, /ktu\.py|prepare/);
  assert.match(textOf(html), /Built from \d+ papers and \d+ questions/);
  assert.match(text, /How sure are we\?/);
});

test('how sure are we states the rule and the newest-paper check', () => {
  const t = textOf(html);
  assert.match(t, /average of predicting each past paper from the papers before it/);
  assert.match(t, /beat random picks by at least 10 points on average at 30%, 40%, 50% and 60%/);
  assert.match(t, /Model paper\) was kept apart and not used to rank topics/);
  assert.match(t, /at least as good as random picks on it/);
  assert.match(t, /probably a little optimistic/);
  assert.doesNotMatch(t, /track record/i);
  assert.match(textOf(xss), /No separate newest-paper check was available/);
});

test('not-ready course not shown as live', () => {
  const nr = readPage('PCCST501');
  assert.ok(!/passed quality check/i.test(nr));
});

import fs from 'node:fs';
import path from 'node:path';
function readCss(): string {
  const dir = path.resolve('dist-test/_astro');
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.css')).map((f) => fs.readFileSync(path.join(dir, f), 'utf8')) : [];
  return [...files, readPage('PCCST502')].join('\n');
}

test('below-the-bar notice shows for an overridden course only, under the headline', () => {
  const h = main(readPage('PCCST503'));
  const t = textOf(h);
  const notice = "How to use this forecast: Released early by the site owner ahead of the Dec 2026 exam. The topic order isn't as sharp as usual, so mainly study from the top topics across every module first, and do the practice question paper only after you finish revising.";
  assert.ok(t.includes(notice), t.slice(0, 900));
  assert.ok(t.indexOf(notice) > t.indexOf('Random picks:'));
  assert.ok(t.indexOf(notice) < t.indexOf('newest paper, not used to rank'));
  assert.ok(t.includes('On the Nov 2026 (newest paper, not used to rank)'));
  assert.ok(t.includes('about even with random picks. Cover every module.'));
  for (const c of ['PCCST502', 'PCEOT501', 'BTK101']) assert.doesNotMatch(textOf(main(readPage(c))), /How to use this forecast/);
  // the badge must not claim a pass right above the warning
  assert.ok(t.includes('Released early, below our usual bar'));
  assert.doesNotMatch(t, /Passed quality check/);
});

test('PDF rail comes before topics in reading order; cut line; revision toggles hidden until JS; no third-party scripts', () => {
  const h = readPage('PCCST503');
  assert.ok(h.indexOf('class="rail"') > h.indexOf('class="jump"'));
  assert.ok(h.indexOf('class="rail"') < h.indexOf('id="topics"'));
  const hl = loadFixture('PCCST503').headline;
  assert.ok(textOf(main(h)).includes(`Your ${hl.n} topics end here: about ${hl.score}/60 on past papers`));
  // Revision progress is opt-in per topic: one toggle per ranked topic, hidden until the script can save it.
  const toggles = h.match(/<button[^>]*class="done-toggle"[^>]*>/g) ?? [];
  assert.equal(toggles.length, loadFixture('PCCST503').topics.length);
  assert.ok(toggles.every((b) => /\bhidden\b/.test(b) && /aria-pressed="false"/.test(b)));
  // Ticks are saved by a stable topic ID (#109), one per toggle and never shared.
  // The ID is 8 hex digits, with -2, -3… for a name repeated in one module: matches 'data-topic="0a1b2c3d"'
  // and 'data-topic="0a1b2c3d-2"', rejects 'data-topic="12"'.
  // https://regex101.com/?regex=data-topic%3D%22%28%5B0-9a-f%5D%7B8%7D%28%3F%3A-%5Cd%2B%29%3F%29%22&testString=data-topic%3D%220a1b2c3d-2%22
  const ids = toggles.map((b) => /data-topic="([0-9a-f]{8}(?:-\d+)?)"/.exec(b)?.[1]);
  assert.ok(ids.every(Boolean));
  assert.equal(new Set(ids).size, ids.length);
  assert.match(h, /<div class="revise"[^>]*hidden/);
  // The AdSense loader is the one allowed third-party script.
  assert.ok(!/<script[^>]+src="https?:(?!\/\/pagead2\.googlesyndication\.com\/pagead\/js\/adsbygoogle\.js)/.test(h));
  assert.match(h, /rel="preload"[^>]+as="font"/);
  const t = textOf(main(readPage('PCCST503')));
  assert.match(t, /Request another course/);
  const rows = readPage('PCCST503').match(/<li[^>]*class="topic[^"]*"[^>]*>/g) ?? [];
  assert.equal(rows.filter((r) => /\bafter\b/.test(r)).length, rows.length - loadFixture('PCCST503').headline.n);
  // expandable past questions use <details> so they work without JavaScript
  assert.match(h, /<details class="past"[\s\S]*?2 of 3 past questions \(others unreadable\)/);
  // a topic whose tagged questions are all readable keeps the plain count
  assert.match(h, /<summary><span>1 past question<\/span>/);
  assert.equal((textOf(h).match(/others unreadable/g) ?? []).length, 1);
});

test('confidence section on an overridden course says it missed the bar', () => {
  const line = 'This course did not meet that bar; see the notice at the top.';
  const conf = (code: string) => { const h = readPage(code); return textOf(h.slice(h.indexOf('id="confidence"'))); };
  assert.ok(conf('PCCST503').includes(line));
  assert.ok(!conf('PCCST502').includes(line));
});

test('course header uses the catalogue branch even for an older export', () => {
  const header = (route: string) => readPage(route).match(/<header class="top"[^>]*>/)![0];
  assert.doesNotMatch(header('BTK101'), /data-b=/);
  assert.match(header('PCEOT501'), /data-b="el"/);
  assert.match(textOf(main(readPage('PCEOT501'))), /Electrical and Computer Engineering/);
  assert.match(header('PCCST502'), /data-b="cse"/);
});

test('module filter controls sit inside the topics section, before the list, and not in the rail', () => {
  const a = daaHtmlSection();
  const iTools = a.indexOf('data-tools'), iBoard = a.indexOf('class="board"');
  assert.ok(iTools > 0 && iBoard > iTools, 'controls before list');
  assert.ok(a.indexOf('id="topics-h"') < iTools);
  assert.match(a, /By module[\s\S]*data-filter="all"[\s\S]*data-filter="4"/);
  assert.ok(!/data-sort|By rank|By marks/.test(a), 'no order control');
  const rail = html.slice(html.indexOf('<aside class="rail"'), html.indexOf('</aside>'));
  assert.ok(!/data-filter|data-sort|Show module/.test(rail));
});

function daaHtmlSection(): string {
  const a = html.indexOf('<section id="topics"');
  return html.slice(a, html.indexOf('</section>', a));
}

test('rows carry marks and rank order is the document order (no JavaScript needed)', () => {
  const sec = daaHtmlSection();
  const ranks = [...sec.matchAll(/data-rank="(\d+)"/g)].map((m) => Number(m[1]));
  assert.deepEqual(ranks, [...ranks].sort((x, y) => x - y));
  assert.equal([...sec.matchAll(/data-marks="\d+"/g)].length, daa.topics.length);
});

test('every row shows a tier pill', () => {
  const sec = daaHtmlSection();
  assert.equal([...sec.matchAll(/class="tier (must|high|quick)"/g)].length, daa.topics.length);
});

test('short note: collapsed details with points and a notes link, only where the topic has short notes', () => {
  const sec = daaHtmlSection();
  const withShort = daa.topics.filter((t: any) => t.short);
  assert.ok(withShort.length >= 2);
  assert.equal([...sec.matchAll(/<details class="short"/g)].length, withShort.length);
  assert.ok(!/<details class="short"[^>]*open/.test(sec));
  const first = sec.slice(sec.indexOf('<details class="short"'), sec.indexOf('</details>', sec.indexOf('<details class="short"')));
  assert.match(first, /<summary>Short note<\/summary>/);
  for (const p of withShort[0].short) assert.ok(first.includes(p));
  assert.match(textOf(first), /For detail: Notes pages \d+–\d+/);
  const linked = sec.slice(sec.indexOf('<details class="short"', sec.indexOf('<details class="short"') + 10));
  assert.match(linked, /<p class="more">For detail: <a href="https:\/\/drive\.google\.com\/[^"]+"[^>]*>(Module 2 notes|Notes) pages 15–17/);
});

test('short note text is escaped, never markup', () => {
  const h = readPage('XSS999');
  assert.ok(!/<img src=x/.test(h));
  assert.ok(h.includes('&lt;img src=x onerror=alert(1)&gt;'));
  assert.ok(!/<script>alert\(2\)/.test(h));
});

test('print pages are unchanged by short notes', () => {
  const h = readPage('print/PCCST502/set1');
  assert.ok(!/Short note/.test(h));
});

test('no order control, and no marks number is ever shown', () => {
  assert.ok(!/data-sorts/.test(html));
  const rows = daaHtmlSection().replace(/<details class="past"[\s\S]*?<\/details>/g, '');
  assert.ok(!/\d+ marks?\b/.test(textOf(rows)), 'marks number shown on a row');
});

test('a single page reads "page", a range "pages"', () => {
  const sec = daaHtmlSection();
  const row = sec.slice(sec.indexOf('id="t5"'), sec.indexOf('id="t6"'));
  const more = textOf(row.slice(row.indexOf('class="more"')));
  assert.match(more, /pages 10–12/);
  assert.match(more, /page 29(?!\d)/);
  assert.doesNotMatch(more, /pages 29(?!\d)/);
});

test('young course: badge explains the paper count, no accuracy claim, no pass badge', () => {
  const t = textOf(main(readPage('YNG305')));
  assert.ok(t.includes('New course: only 2 past papers so far'), t.slice(0, 900));
  assert.ok(t.includes('This course has sat only twice (Nov 2025 and May 2026).'));
  assert.ok(t.includes('We normally need 4 past papers to test the topic order, so this forecast has no accuracy score.'));
  assert.ok(t.includes('This course has been examined only 2 times, so there are too few past papers to test the topic order (we normally need 4).'));
  assert.doesNotMatch(t, /Passed quality check|Released early|Study the top \d+ topics about/);
  for (const c of ['PCCST502', 'PCEOT501', 'PCCST503']) assert.doesNotMatch(textOf(main(readPage(c))), /New course: only/);
});

test('old_syllabus_off course: hides past-paper accuracy and frequency stats while keeping practice sources', () => {
  const t = textOf(main(readPage('OFF522')));
  assert.ok(t.includes('Old syllabus shifted: past-paper stats hidden'), t.slice(0, 900));
  assert.ok(t.includes('Old papers include off-syllabus Module 5 topics.'));
  assert.ok(t.includes('KTUNOTES Module 4 Notes'));
  assert.doesNotMatch(t, /Passed quality check|Released early|Study the top \d+ topics about|asked in \d+ of \d+ papers|Built from \d+ papers|Share of marks caught/);
  const res = textOf(main(readPage('results')));
  const unscored = res.slice(res.indexOf('Unscored forecasts'));
  assert.ok(unscored.includes('OFF522'));
  assert.ok(unscored.includes('Syllabus shifted'));
  assert.ok(!res.slice(0, res.indexOf('Unscored forecasts')).includes('OFF522'));
});
