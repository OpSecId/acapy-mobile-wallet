import {useSyncExternalStore} from 'react';

export type Route = 'credentials' | 'connections' | 'contact' | 'settings' | 'webhooks';

/** Where the app is: a section, and for a contact's page, which contact. */
export interface Location {
  route: Route;
  /** The contact's connection ID, for the contact route. */
  id: string | null;
}

const ROUTES: Record<string, Route> = {
  '#/connections': 'connections',
  '#/settings': 'settings',
  '#/settings/webhooks': 'webhooks'
};

const CONTACT = /^#\/connections\/([^/?#]+)$/;

/** The section for a URL hash. Unknown hashes show the credentials. */
export function parseHash(hash: string): Location {
  const contact = CONTACT.exec(hash);
  if(contact) {
    try {
      return {route: 'contact', id: decodeURIComponent(contact[1]!)};
    } catch {
      return {route: 'connections', id: null};
    }
  }
  return {route: ROUTES[hash] ?? 'credentials', id: null};
}

/** The link to a contact's page. */
export const contactHref = (id: string) => `#/connections/${encodeURIComponent(id)}`;

const subscribe = (onChange: () => void) => {
  window.addEventListener('hashchange', onChange);
  return () => window.removeEventListener('hashchange', onChange);
};

/** The current section, from the URL hash, so that links and Back work without a router. */
export function useHashRoute(): Location {
  return parseHash(useSyncExternalStore(subscribe, () => window.location.hash, () => ''));
}
