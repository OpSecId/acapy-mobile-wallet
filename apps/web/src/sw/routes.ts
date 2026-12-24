/**
 * How the service worker answers requests. Pure, so it can be tested without
 * a service worker.
 */

/** One file of the build, as vite-plugin-pwa lists it in the service worker. */
export interface PrecacheEntry {
  url: string;
  revision: string | null;
}

/**
 * - `network`: not handled; the browser goes to the network as usual. Wallet
 *   data (/graphql), webhooks and invitation short links (/oob/) are never
 *   cached, and a short link opened as a page reaches the server.
 * - `page`: a page load; the network first, else the cached shell.
 * - `precache`: a file of the build; from the cache, else the network.
 */
export type Strategy = 'network' | 'page' | 'precache';

const NEVER_CACHED = ['/graphql', '/webhooks', '/oob'];

/** A precache entry's URL as a path on this origin. */
export const toPath = (url: string) => new URL(url, 'https://wallet.invalid/').pathname;

export function strategyFor(
  request: {method: string; url: string; mode: string}, origin: string, precached: ReadonlySet<string>
): Strategy {
  const url = new URL(request.url);
  if(request.method !== 'GET' || url.origin !== origin ||
    NEVER_CACHED.some(path => url.pathname === path || url.pathname.startsWith(`${path}/`))) {
    return 'network';
  }
  if(request.mode === 'navigate') {
    return 'page';
  }
  return precached.has(url.pathname) ? 'precache' : 'network';
}

/**
 * The cache for one build: named from its file list and revisions, so a new
 * build fills a new cache and the old one is deleted when it activates.
 */
export const SHELL_CACHE_PREFIX = 'shell-';

export function shellCacheName(entries: readonly PrecacheEntry[]): string {
  // FNV-1a: a stable name, not a security measure.
  let hash = 0x811c9dc5;
  for(const {url, revision} of entries) {
    for(const char of `${url}\n${revision ?? ''}\n`) {
      hash = Math.imul(hash ^ char.charCodeAt(0), 0x01000193) >>> 0;
    }
  }
  return `${SHELL_CACHE_PREFIX}${hash.toString(16).padStart(8, '0')}`;
}
