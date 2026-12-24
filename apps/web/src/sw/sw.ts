/// <reference lib="webworker" />
/*
 * The wallet's service worker.
 *
 * Offline: caches the built app shell, whose files vite-plugin-pwa lists
 * below at build time, so the app opens without a network. Wallet data is
 * never cached. In development nothing is cached, so Vite's hot reload works.
 *
 * Notifications: shows Web Push notifications for agent events and opens the
 * app when one is tapped. A push names an event only ({topic, state,
 * recordId}): no labels or credential data pass through the browser vendor's
 * push service, so the notification text is generic.
 */
import {shellCacheName, SHELL_CACHE_PREFIX, strategyFor, toPath, type PrecacheEntry} from './routes';

declare const self: ServiceWorkerGlobalScope & {__WB_MANIFEST: PrecacheEntry[]};

// The plugin replaces the first occurrence of its placeholder: keep this the only one.
const MANIFEST = self.__WB_MANIFEST;
const CACHING = !import.meta.env.DEV;
const SHELL = shellCacheName(MANIFEST);
const PRECACHED = new Set(MANIFEST.map(entry => toPath(entry.url)));

self.addEventListener('install', event => {
  void self.skipWaiting();
  if(CACHING) {
    // cache: 'reload' skips the HTTP cache, so the shell matches this build.
    event.waitUntil(caches.open(SHELL).then(cache =>
      cache.addAll([...PRECACHED].map(path => new Request(path, {cache: 'reload'})))));
  }
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name.startsWith(SHELL_CACHE_PREFIX) && name !== SHELL)
      .map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  if(!CACHING) {
    return;
  }
  const {request} = event;
  const strategy = strategyFor(request, self.location.origin, PRECACHED);
  if(strategy === 'page') {
    event.respondWith(fetch(request).catch(async () =>
      (await caches.match('/index.html', {cacheName: SHELL})) ?? Response.error()));
  } else if(strategy === 'precache') {
    const path = new URL(request.url).pathname;
    event.respondWith(caches.match(path, {cacheName: SHELL}).then(cached => cached ?? fetch(request)));
  }
});

const MESSAGES: Record<string, {title: string; body: string; path: string}> = {
  connections: {title: 'New connection', body: 'A new connection is ready in your wallet.', path: '#/connections'},
  basicmessages: {title: 'New message', body: 'You have a new message in your wallet.', path: '#/connections'}
};
const FALLBACK = {title: 'Wallet update', body: 'Something changed in your wallet.', path: '#/'};

self.addEventListener('push', event => {
  let data: {topic?: unknown; recordId?: unknown} = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    // Not JSON: show the generic message.
  }
  const message = (typeof data.topic === 'string' && MESSAGES[data.topic]) || FALLBACK;
  // Browsers require every push to show a notification. The tag replaces an
  // earlier notification for the same record instead of stacking another.
  event.waitUntil(self.registration.showNotification(message.title, {
    body: message.body,
    tag: typeof data.recordId === 'string' ? `${String(data.topic)}:${data.recordId}` : undefined,
    icon: '/pwa-192x192.png',
    data: {path: message.path}
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const path = (event.notification.data as {path?: string} | null)?.path ?? '#/';
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({type: 'window', includeUncontrolled: true});
    const open = windows.find(client => new URL(client.url).origin === self.location.origin);
    if(open) {
      // The app moves to the section itself; navigating would reload it.
      open.postMessage({type: 'navigate', path});
      await open.focus();
      return;
    }
    await self.clients.openWindow(new URL(`/${path}`, self.location.origin).href);
  })());
});
