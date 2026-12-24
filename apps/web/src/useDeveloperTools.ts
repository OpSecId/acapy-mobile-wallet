import {useCallback, useSyncExternalStore} from 'react';

const KEY = 'cw-developer-tools';
const listeners = new Set<() => void>();

const read = () => {
  try {
    return window.localStorage.getItem(KEY) === 'on';
  } catch {
    return false; // storage blocked
  }
};

const subscribe = (onChange: () => void) => {
  listeners.add(onChange);
  window.addEventListener('storage', onChange);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener('storage', onChange);
  };
};

/**
 * Whether this device shows the developer tools (the webhook log). Off by
 * default; kept on this device only, not with the account.
 */
export function useDeveloperTools(): [boolean, (on: boolean) => void] {
  const enabled = useSyncExternalStore(subscribe, read, () => false);
  const set = useCallback((on: boolean) => {
    try {
      if(on) {
        window.localStorage.setItem(KEY, 'on');
      } else {
        window.localStorage.removeItem(KEY);
      }
    } catch {
      // storage blocked: the setting lasts until reload
    }
    listeners.forEach(listener => listener());
  }, []);
  return [enabled, set];
}
