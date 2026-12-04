/** Same allowlist as the exporter. Used again at render time so a bad URL can never become an href. */
export function isAllowedUrl(url: unknown): url is string {
  if (typeof url !== 'string' || !url) return false;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol !== 'https:' || u.username || u.password) return false;
  if (u.hostname === 'drive.google.com') return /^\/file\/d\/[A-Za-z0-9_-]{10,}\/view$/.test(u.pathname) && !u.search && !u.hash;
  return u.hostname === 'ktunotes.in' || u.hostname === 'ktunotes.live' || u.hostname.endsWith('.ktunotes.live');
}

/** Allow relative site paths (/...) or credential-free https: URLs so untrusted JSON cannot inject javascript: or data: hrefs. */
export function safeHref(url: unknown): string | null {
  if (typeof url !== 'string' || !url) return null;
  if (url.startsWith('/') && !url.startsWith('//')) return url;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && !u.username && !u.password ? url : null;
  } catch {
    return null;
  }
}

export function pagesText(pages: string): string {
  const [a, b] = pages.split('-');
  return b && b !== a ? `p. ${a}–${b}` : `p. ${a}`;
}

export const TIER_LABEL = { must: 'Study first', high: 'High', quick: 'Quick revise' } as const;

/** Share of past papers a topic appeared in, 0.08 to 1: the width of its highlighter swatch. */
export function weightOf(asked: number, papers: number): number {
  const w = papers > 0 ? asked / papers : 0;
  return Math.min(1, Math.max(0.08, Math.round(w * 1000) / 1000));
}

/** "Dec 2022 AMT305" -> "Dec 2022": the paper's course code is noise on a page about one course. */
export function sessionLabel(seen: string): string {
  return seen.replace(/\s+[A-Z]{2,}\d{2,}[A-Z]*$/, '').trim();
}

export function sessionLabels(seen: string[]): string[] {
  return [...new Set(seen.map(sessionLabel))];
}
