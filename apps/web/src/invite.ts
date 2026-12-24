/**
 * An invite code from an invite link (#/invite/K7QM-2HZD). The link's hash is
 * cleared once read, so the code does not linger in the address bar or in
 * history. The code is kept in sessionStorage until a wallet is created, so a
 * reload in between keeps it; closing the tab forgets it.
 */
const KEY = 'cw-invite';
const INVITE_HASH = /^#\/invite\/([^/?#]+)$/;

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem' | 'removeItem'>;

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage;
  } catch {
    return null; // blocked, as in some private windows
  }
}

/** The code in an invite link's hash, or null. Not checked here: the server checks it. */
export function parseInviteHash(hash: string): string | null {
  const match = INVITE_HASH.exec(hash);
  if(!match) {
    return null;
  }
  let code: string;
  try {
    code = decodeURIComponent(match[1]!);
  } catch {
    return null;
  }
  code = code.trim().toUpperCase();
  return code.length > 0 && code.length <= 32 ? code : null;
}

/**
 * Reads an invite link: stores its code and clears the hash. Returns the
 * code from the link, or the one stored earlier in this tab, or null.
 */
export function captureInvite(
  location: Pick<Location, 'hash' | 'pathname' | 'search'> | null = typeof window === 'undefined' ? null : window.location,
  history: Pick<History, 'replaceState'> | null = typeof window === 'undefined' ? null : window.history,
  store: Storage | null = storage()
): string | null {
  const fromLink = location ? parseInviteHash(location.hash) : null;
  if(fromLink) {
    saveInvite(fromLink, store);
    history?.replaceState(null, '', location!.pathname + location!.search);
    return fromLink;
  }
  try {
    return store?.getItem(KEY) ?? null;
  } catch {
    return null;
  }
}

export function saveInvite(code: string, store: Storage | null = storage()): void {
  try {
    store?.setItem(KEY, code);
  } catch {
    // storage blocked: the code lasts until the page is reloaded
  }
}

/** After a wallet is created, or when the server says the code is no good. */
export function clearInvite(store: Storage | null = storage()): void {
  try {
    store?.removeItem(KEY);
  } catch {
    // storage blocked
  }
}
