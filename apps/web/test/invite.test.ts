import {describe, expect, test} from 'vitest';
import {captureInvite, clearInvite, parseInviteHash, saveInvite} from '../src/invite';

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

function fakeHistory() {
  const urls: string[] = [];
  return {urls, replaceState: (_data: unknown, _unused: string, url?: string | URL | null) => void urls.push(String(url))};
}

describe('invite links', () => {
  test('reads the code from #/invite/<code>, in upper case', () => {
    expect(parseInviteHash('#/invite/K7QM-2HZD')).toBe('K7QM-2HZD');
    expect(parseInviteHash('#/invite/k7qm-2hzd')).toBe('K7QM-2HZD');
    expect(parseInviteHash('#/invite/K7QM%202HZD')).toBe('K7QM 2HZD');
  });

  test('ignores other hashes and malformed links', () => {
    expect(parseInviteHash('')).toBeNull();
    expect(parseInviteHash('#/settings')).toBeNull();
    expect(parseInviteHash('#/invite/')).toBeNull();
    expect(parseInviteHash('#/invite/A/B')).toBeNull();
    expect(parseInviteHash('#/invite/%E0%A4%A')).toBeNull();
    expect(parseInviteHash(`#/invite/${'A'.repeat(33)}`)).toBeNull();
  });

  test('a link stores the code and clears the hash, keeping the path and query', () => {
    const store = memoryStorage();
    const history = fakeHistory();
    const code = captureInvite({hash: '#/invite/K7QM-2HZD', pathname: '/', search: '?a=1'}, history, store);
    expect(code).toBe('K7QM-2HZD');
    expect(history.urls).toEqual(['/?a=1']);
    expect(store.items.get('cw-invite')).toBe('K7QM-2HZD');
  });

  test('after a reload the stored code is used, and the hash is left alone', () => {
    const store = memoryStorage();
    saveInvite('K7QM-2HZD', store);
    const history = fakeHistory();
    expect(captureInvite({hash: '#/settings', pathname: '/', search: ''}, history, store)).toBe('K7QM-2HZD');
    expect(history.urls).toEqual([]);
    clearInvite(store);
    expect(captureInvite({hash: '', pathname: '/', search: ''}, history, store)).toBeNull();
  });

  test('works without storage, for the page\'s lifetime only', () => {
    const history = fakeHistory();
    expect(captureInvite({hash: '#/invite/K7QM-2HZD', pathname: '/', search: ''}, history, blocked))
      .toBe('K7QM-2HZD');
    expect(captureInvite({hash: '', pathname: '/', search: ''}, history, blocked)).toBeNull();
    expect(() => clearInvite(blocked)).not.toThrow();
  });
});
