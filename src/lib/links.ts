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

export function pagesText(pages: string): string {
  const [a, b] = pages.split('-');
  return b && b !== a ? `pages ${a}–${b}` : `page ${a}`;
}

export const TIER_LABEL = { must: 'Must do', high: 'High', quick: 'Quick revise' } as const;
