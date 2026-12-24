import {describe, expect, test} from 'vitest';
import {clearDeviceHint, hasDeviceHint, leadingAction, setDeviceHint} from '../src/deviceHint';

function memoryStorage() {
  const items = new Map<string, string>();
  return {
    items,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key)
  };
}

const blocked = {
  getItem: () => {
    throw new DOMException('denied', 'SecurityError');
  },
  setItem: () => {
    throw new DOMException('denied', 'SecurityError');
  },
  removeItem: () => {
    throw new DOMException('denied', 'SecurityError');
  }
};

describe('device hint', () => {
  test('a new device has none, and leads with creating a wallet', () => {
    const store = memoryStorage();
    expect(hasDeviceHint(store)).toBe(false);
    expect(leadingAction(hasDeviceHint(store))).toBe('create');
  });

  test('after a sign-in or a new wallet it leads with signing in', () => {
    const store = memoryStorage();
    setDeviceHint(store);
    expect(hasDeviceHint(store)).toBe(true);
    expect(leadingAction(hasDeviceHint(store))).toBe('signIn');
  });

  test('it holds no identity: only a version and a date', () => {
    const store = memoryStorage();
    setDeviceHint(store, new Date('2026-12-23T12:00:00Z'));
    expect([...store.items.values()]).toEqual(['{"v":1,"at":"2026-12-23T12:00:00.000Z"}']);
  });

  test('it is cleared when proven wrong', () => {
    const store = memoryStorage();
    setDeviceHint(store);
    clearDeviceHint(store);
    expect(hasDeviceHint(store)).toBe(false);
  });

  test('blocked or missing storage behaves as a new device and never throws', () => {
    expect(() => setDeviceHint(blocked)).not.toThrow();
    expect(() => clearDeviceHint(blocked)).not.toThrow();
    expect(hasDeviceHint(blocked)).toBe(false);
    expect(hasDeviceHint(null)).toBe(false);
  });

  test('a corrupt or foreign value is not a hint', () => {
    const store = memoryStorage();
    store.setItem('cw-device-hint', 'not json');
    expect(hasDeviceHint(store)).toBe(false);
    store.setItem('cw-device-hint', '{"v":2}');
    expect(hasDeviceHint(store)).toBe(false);
  });
});
