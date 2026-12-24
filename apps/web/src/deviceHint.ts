/**
 * Whether this browser was used with a wallet before. It only decides which
 * option the sign-in screen leads with; both are always shown. It holds no
 * identity: no name, account or credential, only that and when.
 */
const KEY = 'cw-device-hint';

export type LeadingAction = 'signIn' | 'create';

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem' | 'removeItem'>;

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null; // blocked, as in some private windows
  }
}

export function hasDeviceHint(store: Storage | null = storage()): boolean {
  try {
    const value = JSON.parse(store?.getItem(KEY) ?? 'null') as {v?: unknown} | null;
    return value?.v === 1;
  } catch {
    return false;
  }
}

/** After a sign-in or a new wallet on this browser. */
export function setDeviceHint(store: Storage | null = storage(), at = new Date()): void {
  try {
    store?.setItem(KEY, JSON.stringify({v: 1, at: at.toISOString()}));
  } catch {
    // storage blocked or full: the screen behaves as on a new device
  }
}

/** When the hint is proven wrong: the passkey this browser offered is not registered. */
export function clearDeviceHint(store: Storage | null = storage()): void {
  try {
    store?.removeItem(KEY);
  } catch {
    // storage blocked
  }
}

export const leadingAction = (hint: boolean): LeadingAction => (hint ? 'signIn' : 'create');
