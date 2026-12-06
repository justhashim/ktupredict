self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : '' };
  }

  const title = typeof data.title === 'string' && data.title ? data.title : 'New course on KTUPredict';
  const body = typeof data.body === 'string' && data.body ? data.body : 'Important topics and study priorities are now live.';
  const url = typeof data.url === 'string' && data.url.startsWith('/') ? data.url : '/news/';
  const tag = typeof data.tag === 'string' && data.tag ? data.tag : 'ktupredict-course';

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: '/apple-touch-icon.png',
      badge: '/favicon-32.png',
      tag,
      renotify: true,
      data: { url },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const rawUrl = event.notification.data?.url;
  const targetUrl = new URL(typeof rawUrl === 'string' && rawUrl.startsWith('/') ? rawUrl : '/news/', self.location.origin).href;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if (client.url === targetUrl && 'focus' in client) return client.focus();
      }
      for (const client of clients) {
        if (client.url.startsWith(self.location.origin) && 'navigate' in client && 'focus' in client) {
          return client.navigate(targetUrl).then((c) => (c ? c.focus() : undefined));
        }
      }
      return self.clients.openWindow ? self.clients.openWindow(targetUrl) : undefined;
    }),
  );
});
