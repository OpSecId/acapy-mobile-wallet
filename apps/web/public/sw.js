/*
 * The wallet's service worker. It shows Web Push notifications for agent
 * events and opens the app when one is tapped. It caches nothing yet.
 *
 * A push names an event only ({topic, state, recordId}): no labels or
 * credential data pass through the browser vendor's push service, so the
 * notification text is generic.
 */
const MESSAGES = {
  connections: {title: 'New connection', body: 'A new connection is ready in your wallet.', path: '#/connections'}
};
const FALLBACK = {title: 'Wallet update', body: 'Something changed in your wallet.', path: '#/'};

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

self.addEventListener('push', event => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    // Not JSON: show the generic message.
  }
  const message = MESSAGES[data.topic] ?? FALLBACK;
  // Browsers require every push to show a notification. The tag replaces an
  // earlier notification for the same record instead of stacking another.
  event.waitUntil(self.registration.showNotification(message.title, {
    body: message.body,
    tag: data.recordId ? `${data.topic}:${data.recordId}` : undefined,
    data: {path: message.path}
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const path = event.notification.data?.path ?? '#/';
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({type: 'window', includeUncontrolled: true});
    const open = windows.find(client => new URL(client.url).origin === self.location.origin);
    if(open) {
      // The app moves to the section itself; navigating would reload it.
      open.postMessage({type: 'navigate', path});
      return open.focus();
    }
    return self.clients.openWindow(new URL(`/${path}`, self.location.origin).href);
  })());
});
