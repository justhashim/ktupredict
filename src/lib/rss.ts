import { SITE } from '../site.config.ts';
import { getCatalogue, getCourses, getExamDate } from './courses.ts';
import { branchLabel, courseInfoMap, getNews, type CourseInfo, type NewsItem } from './news.ts';

const xmlEscape = (s: string): string =>
  s.replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');

const rfc822 = (isoDate: string): string => {
  const parsed = Date.parse(`${isoDate}T09:00:00+05:30`);
  return Number.isNaN(parsed) ? new Date(0).toUTCString() : new Date(parsed).toUTCString();
};

/** Render RSS 2.0 XML for all news items (newest first). */
export function buildRssXml(
  items: NewsItem[],
  info: (code: string) => CourseInfo | undefined,
  examDate: (code: string) => string | null,
  siteUrl: string = SITE.url,
): string {
  const base = siteUrl.endsWith('/') ? siteUrl.slice(0, -1) : siteUrl;
  const sorted = [...items]
    .map((item, idx) => ({ item, idx }))
    .sort((a, b) => b.item.date.localeCompare(a.item.date) || a.idx - b.idx)
    .map((x) => x.item);
  const lastBuild = sorted[0]?.date ? rfc822(sorted[0].date) : new Date().toUTCString();

  const entries = sorted.map((item) => {
    const c = item.code ? info(item.code) : undefined;
    const name = c?.name || item.name || item.code || '';
    const title = item.kind === 'course' && item.code ? `${item.code} ${name}` : item.text;
    const link = item.url.startsWith('http') ? item.url : `${base}${item.url.startsWith('/') ? '' : '/'}${item.url}`;
    const meta = item.kind === 'course' && c
      ? [c.semester, branchLabel(c.branches)].filter(Boolean).join(' · ')
      : '';
    const exam = item.code ? examDate(item.code) : null;
    const examNote = exam
      ? ` Exam on ${new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(new Date(exam))}.`
      : '';
    const desc = item.kind === 'course'
      ? `${meta ? `${meta}: ` : ''}${item.text}.${examNote}`
      : item.text;
    const categories = item.kind === 'course'
      ? [...(c?.branches ?? []).map((b) => b.toUpperCase()), ...(c?.semester ? [c.semester] : [])]
      : ['Update'];

    return [
      '    <item>',
      `      <title>${xmlEscape(title)}</title>`,
      `      <link>${xmlEscape(link)}</link>`,
      `      <guid isPermaLink="false">${xmlEscape(item.id)}</guid>`,
      `      <pubDate>${rfc822(item.date)}</pubDate>`,
      `      <description>${xmlEscape(desc)}</description>`,
      ...categories.map((cat) => `      <category>${xmlEscape(cat)}</category>`),
      '    </item>',
    ].join('\n');
  });

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    '  <channel>',
    `    <title>${xmlEscape(`${SITE.name} — New Courses & Updates`)}</title>`,
    `    <link>${xmlEscape(`${base}/news/`)}</link>`,
    `    <description>${xmlEscape('New KTU course forecasts, important topics, and practice papers published on KTUPredict.')}</description>`,
    '    <language>en-IN</language>',
    `    <lastBuildDate>${lastBuild}</lastBuildDate>`,
    `    <atom:link href="${xmlEscape(`${base}/rss.xml`)}" rel="self" type="application/rss+xml" />`,
    ...entries,
    '  </channel>',
    '</rss>',
    '',
  ].join('\n');
}

export function siteRssXml(): string {
  const map = courseInfoMap(getCatalogue(), getCourses());
  return buildRssXml(getNews(), (code) => map.get(code), getExamDate);
}
