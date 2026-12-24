/**
 * Builds the app into a temporary folder and checks the offline shell: the web
 * app manifest, and a service worker that precaches the shell and nothing
 * else.
 */
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'vite';
import {afterAll, beforeAll, expect, test} from 'vitest';

const root = fileURLToPath(new URL('..', import.meta.url));
let outDir: string;

beforeAll(async () => {
  outDir = mkdtempSync(join(tmpdir(), 'wallet-build-'));
  await build({root, logLevel: 'silent', build: {outDir, emptyOutDir: true}});
}, 120_000);

afterAll(() => rmSync(outDir, {recursive: true, force: true}));

test('the page links a manifest that makes the app installable', () => {
  const html = readFileSync(join(outDir, 'index.html'), 'utf8');
  expect(html).toContain('<link rel="manifest" href="/manifest.webmanifest">');
  expect(html).toContain('rel="apple-touch-icon"');
  const manifest = JSON.parse(readFileSync(join(outDir, 'manifest.webmanifest'), 'utf8'));
  expect(manifest).toMatchObject({name: 'ACA-Py Mobile Wallet', display: 'standalone', start_url: '/'});
  expect(manifest.icons).toEqual(expect.arrayContaining([
    expect.objectContaining({sizes: '192x192'}),
    expect.objectContaining({sizes: '512x512', purpose: 'maskable'})
  ]));
});

test('the service worker precaches the shell and never wallet data', () => {
  const sw = readFileSync(join(outDir, 'sw.js'), 'utf8');
  expect(sw).not.toContain('self.__WB_MANIFEST');
  const urls = [...sw.matchAll(/"url":"([^"]+)"/g)].map(match => match[1]);
  expect(urls).toContain('index.html');
  expect(urls.some(url => /^assets\/index-.+\.js$/.test(url!))).toBe(true);
  expect(urls.some(url => url!.endsWith('.wasm'))).toBe(true);
  expect(urls.some(url => /graphql|webhooks/.test(url!))).toBe(false);
});

test('the service worker source names the precache placeholder once, in code', () => {
  // vite-plugin-pwa replaces only the first occurrence; in a comment, the
  // development service worker would be left without its file list.
  const source = readFileSync(join(root, 'src/sw/sw.ts'), 'utf8');
  expect(source.match(/self\.__WB_MANIFEST/g)).toHaveLength(1);
  expect(source).toMatch(/^const MANIFEST = self\.__WB_MANIFEST;$/m);
});
