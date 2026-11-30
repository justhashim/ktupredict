import { FORM, SUPPORT } from '../site.config.ts';

export function measure() {
  if (navigator.doNotTrack === '1' || (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl) return;

  const page = location.pathname.replace(/^\/|\/$/g, '');
  const device = matchMedia('(max-width: 767px)').matches ? 'narrow' : 'wide';
  const referrer = document.referrer ? new URL(document.referrer).hostname : '';
  const source = !referrer ? 'direct' : referrer === location.hostname ? 'internal' :
    /(^|\.)(google\.[a-z.]+|bing\.com|duckduckgo\.com)$/.test(referrer) ? 'search' : 'other';
  const send = (event: string, value = 1) => {
    void fetch('/api/measure', {
      method: 'POST', credentials: 'omit', referrerPolicy: 'origin', keepalive: true,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ page: page.startsWith('branch/') ? 'branch' : page || 'home', device, event, value }),
    }).catch(() => {});
  };
  send(`view_${source}`);
  let total = 0;
  let reported = 0;
  let since: number | null = null;
  const active = () => total + (since === null ? 0 : performance.now() - since);
  const update = () => {
    total = active();
    since = !document.hidden && document.hasFocus() ? performance.now() : null;
  };
  const flush = () => {
    const seconds = Math.floor(active() / 1000);
    if (seconds > reported) send('focus_seconds', Math.min(seconds - reported, 86400));
    reported = seconds;
  };
  update();
  window.addEventListener('focus', update);
  window.addEventListener('blur', () => { update(); flush(); });
  document.addEventListener('visibilitychange', () => { update(); if (document.hidden) flush(); });
  window.addEventListener('pagehide', () => {
    total = active();
    since = null;
    flush();
  });
  window.addEventListener('pageshow', update);
  const first = new AbortController();
  const interaction = (event: Event) => {
    if (!event.isTrusted) return;
    send('first_action_ms', Math.min(Math.round(active()), 86400000));
    first.abort();
  };
  for (const type of ['pointerdown', 'keydown', 'wheel', 'touchstart']) {
    window.addEventListener(type, interaction, { passive: true, capture: true, signal: first.signal });
  }
  if (window.PerformanceObserver?.supportedEntryTypes.includes('paint')) {
    const paints = new PerformanceObserver(list => {
      const paint = list.getEntriesByName('first-contentful-paint')[0];
      if (paint) { send('paint_ms', Math.min(Math.round(paint.startTime), 86400000)); paints.disconnect(); }
    });
    paints.observe({ type: 'paint', buffered: true });
  }
  const seen = new Set<string>();
  const once = (action: string) => {
    if (seen.has(action)) return;
    seen.add(action);
    send(action);
  };
  window.addEventListener('scroll', () => {
    const distance = document.documentElement.scrollHeight - window.innerHeight;
    if (distance <= 0) return;
    if (window.scrollY / distance >= 0.5) once('scroll_50');
    if (window.scrollY / distance >= 0.9) once('scroll_90');
  }, { passive: true });
  document.addEventListener('click', event => {
    if (!(event.target instanceof Element)) return;
    const link = event.target.closest<HTMLAnchorElement>('a');
    if (!link) return;
    if (link.href.split('?')[0] === FORM.url) once('request');
    else if (link.origin === location.origin && link.pathname === SUPPORT.url) once('support');
    else if (link.matches('.topic a')) once('notes');
    else if (link.matches('.paper-link[data-set]')) once('pdf');
    else if (link.matches('[role=option]') && link.origin === location.origin) once('search_result');
  }, true);
}
