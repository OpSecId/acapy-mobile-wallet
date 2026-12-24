import {useSyncExternalStore} from 'react';

export type Route = 'credentials' | 'connections' | 'settings' | 'webhooks';

const ROUTES: Record<string, Route> = {
  '#/connections': 'connections',
  '#/settings': 'settings',
  '#/settings/webhooks': 'webhooks'
};

const subscribe = (onChange: () => void) => {
  window.addEventListener('hashchange', onChange);
  return () => window.removeEventListener('hashchange', onChange);
};

/** The current section, from the URL hash, so that links and Back work without a router. */
export function useHashRoute(): Route {
  return useSyncExternalStore(subscribe, () => ROUTES[window.location.hash] ?? 'credentials');
}
