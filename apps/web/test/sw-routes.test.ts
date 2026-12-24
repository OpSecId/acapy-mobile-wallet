import {describe, expect, test} from 'vitest';
import {shellCacheName, SHELL_CACHE_PREFIX, strategyFor, toPath} from '../src/sw/routes';

const ORIGIN = 'https://wallet.example';
const PRECACHED = new Set(['/index.html', '/assets/index-abc.js', '/assets/zxing_reader-def.wasm']);
const get = (path: string, mode = 'cors') => ({method: 'GET', url: `${ORIGIN}${path}`, mode});

describe('service worker routes', () => {
  test('wallet data and webhooks always go to the network', () => {
    expect(strategyFor(get('/graphql'), ORIGIN, PRECACHED)).toBe('network');
    expect(strategyFor(get('/graphql?x=1'), ORIGIN, PRECACHED)).toBe('network');
    expect(strategyFor({...get('/graphql'), method: 'POST'}, ORIGIN, PRECACHED)).toBe('network');
    expect(strategyFor(get('/webhooks/topic/connections/'), ORIGIN, PRECACHED)).toBe('network');
  });

  test('even a page load of a data path is not cached', () => {
    expect(strategyFor(get('/graphql', 'navigate'), ORIGIN, PRECACHED)).toBe('network');
  });

  test('invitation short links reach the server, even as a page load', () => {
    expect(strategyFor(get('/oob/AbCdEfGhIjK', 'navigate'), ORIGIN, PRECACHED)).toBe('network');
    expect(strategyFor(get('/oob/AbCdEfGhIjK'), ORIGIN, PRECACHED)).toBe('network');
  });

  test('page loads try the network, then the cached shell', () => {
    expect(strategyFor(get('/', 'navigate'), ORIGIN, PRECACHED)).toBe('page');
    expect(strategyFor(get('/#/connections', 'navigate'), ORIGIN, PRECACHED)).toBe('page');
  });

  test('built files come from the precache', () => {
    expect(strategyFor(get('/assets/index-abc.js'), ORIGIN, PRECACHED)).toBe('precache');
    expect(strategyFor(get('/assets/zxing_reader-def.wasm'), ORIGIN, PRECACHED)).toBe('precache');
  });

  test('other files, other origins and other methods are left alone', () => {
    expect(strategyFor(get('/assets/unknown.js'), ORIGIN, PRECACHED)).toBe('network');
    expect(strategyFor({method: 'GET', url: 'https://cdn.example/assets/index-abc.js', mode: 'cors'}, ORIGIN,
      PRECACHED)).toBe('network');
    expect(strategyFor({...get('/assets/index-abc.js'), method: 'HEAD'}, ORIGIN, PRECACHED)).toBe('network');
  });

  test('precache entries become paths', () => {
    expect(toPath('index.html')).toBe('/index.html');
    expect(toPath('assets/index-abc.js')).toBe('/assets/index-abc.js');
    expect(toPath('/icon.svg')).toBe('/icon.svg');
  });

  test('each build gets its own cache, and the same build the same one', () => {
    const build = [{url: 'index.html', revision: 'r1'}, {url: 'assets/index-abc.js', revision: null}];
    expect(shellCacheName(build)).toBe(shellCacheName([...build]));
    expect(shellCacheName(build)).toMatch(new RegExp(`^${SHELL_CACHE_PREFIX}[0-9a-f]{8}$`));
    expect(shellCacheName([{url: 'index.html', revision: 'r2'}, build[1]!])).not.toBe(shellCacheName(build));
  });
});
