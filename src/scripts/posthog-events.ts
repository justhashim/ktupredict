import { FORM, SUPPORT } from '../site.config.ts';

type PostHogLike = {
  capture?: (event: string, properties?: Record<string, unknown>) => void;
};

function capture(event: string, properties?: Record<string, unknown>): void {
  const ph = (window as Window & { posthog?: PostHogLike }).posthog;
  ph?.capture?.(event, properties);
}

function currentCourse(): string {
  const trimmed = location.pathname.replace(/^\/|\/$/g, '');
  if (!trimmed) return 'home';
  const parts = trimmed.split('/');
  if (parts[0] === 'study' && parts[1]) return parts[1];
  if (parts[0] === 'print' && parts[1]) return parts[1];
  return /^[A-Z0-9]{2,16}$/.test(parts[0]) ? parts[0] : parts[0];
}

export function trackPostHogEvents(): void {
  if (navigator.doNotTrack === '1' || (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl) return;

  const path = location.pathname;
  const course = currentCourse();

  document.addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) return;
    const button = event.target.closest<HTMLButtonElement>('button#copy-upi');
    if (button) {
      const amount = document.querySelector<HTMLInputElement>('input[name="tip-amount"]:checked')?.value || 'any';
      capture('upi_copied', { path, amount });
      return;
    }

    const link = event.target.closest<HTMLAnchorElement>('a');
    if (!link) return;

    if (link.href.split('?')[0] === FORM.url) {
      let requested = course;
      try { requested = new URL(link.href).searchParams.get(FORM.code) || course; } catch {}
      capture('course_requested', { course: requested, path });
    } else if (link.matches('#pay-link')) {
      const amount = document.querySelector<HTMLInputElement>('input[name="tip-amount"]:checked')?.value || 'any';
      capture('upi_opened', { path, amount });
    } else if (link.matches('[data-channel]')) {
      capture('channel_clicked', {
        channel: link.dataset.channel || '',
        surface: link.dataset.channelSurface || '',
        course,
        path,
      });
    } else if (link.matches('[data-share]')) {
      capture('course_shared', { course, path });
    } else if (link.origin === location.origin && link.pathname === SUPPORT.url) {
      capture('support_clicked', { source_page: course, path });
    } else if (link.matches('.topic a')) {
      capture('course_notes_clicked', {
        course,
        path,
        label: (link.textContent ?? '').trim().slice(0, 60),
      });
    } else if (link.matches('.paper-link[data-set]')) {
      capture('practice_pdf_clicked', {
        course,
        set: link.dataset.set || '',
        path,
      });
    } else if (link.matches('[role=option]') && link.origin === location.origin) {
      capture('search_result_opened', {
        target: link.pathname.replace(/^\/|\/$/g, '') || 'home',
        path,
      });
    }
  }, true);

  window.addEventListener('ktu:topic-filter', (event: Event) => {
    const module = (event as CustomEvent<{ module?: unknown }>).detail?.module;
    if (module === 'all' || (typeof module === 'string' && /^\d+$/.test(module))) {
      capture('topic_filter_selected', { course, module, path });
    }
  });

  window.addEventListener('ktu:theme-change', (event: Event) => {
    const theme = (event as CustomEvent<{ theme?: unknown }>).detail?.theme;
    if (theme === 'system' || theme === 'light' || theme === 'dark' || theme === 'blue') {
      capture('theme_changed', { theme, path });
    }
  });

  window.addEventListener('ktu:christmas-change', (event: Event) => {
    const enabled = (event as CustomEvent<{ enabled?: unknown }>).detail?.enabled;
    if (typeof enabled === 'boolean') {
      capture('christmas_theme_toggled', { enabled, path });
    }
  });

  let lastQuery = '';
  window.addEventListener('ktu:search', (event: Event) => {
    const detail = (event as CustomEvent<{ query?: string; hits?: number }>).detail;
    const query = typeof detail?.query === 'string' ? detail.query.trim().toLowerCase().slice(0, 60) : '';
    const hits = typeof detail?.hits === 'number' && Number.isSafeInteger(detail.hits) ? detail.hits : -1;
    if (query.length < 2 || query === lastQuery) return;
    lastQuery = query;
    capture('search_performed', {
      query,
      query_length: query.length,
      hits,
      zero_results: hits === 0,
      path,
    });
  });
}
