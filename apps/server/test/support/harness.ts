/** A server in process with an in-memory store, and a client with a cookie jar. */
import {createHash} from 'node:crypto';
import {CSRF_HEADER, createApp} from '../../src/app';
import {generateStoreKey, openStore} from '../../src/store';

export const ORIGIN = 'http://localhost:5173';
export const RP_ID = 'localhost';

export const sha256Hex = (text: string) => 'sha256:' + createHash('sha256').update(text).digest('hex');

export async function startServer(documents: string[], {secureCookies = false, sessionTtlMs = 60_000} = {}) {
  const store = await openStore({uri: 'sqlite://:memory:', key: generateStoreKey()});
  const manifest = Object.fromEntries(documents.map(doc => [sha256Hex(doc), doc]));
  const app = createApp({
    persistedDocuments: manifest,
    store,
    auth: {rpId: RP_ID, rpName: 'Test Wallet', origin: ORIGIN, sessionTtlMs, ceremonyTtlMs: 60_000},
    secureCookies,
    logging: false
  });
  return {app, store};
}

/** A browser-like client: keeps cookies, sends the CSRF header, calls by hash. */
export function createClient(handler: (request: Request) => Promise<Response> | Response) {
  const jar = new Map<string, string>();
  const setCookies: string[] = [];

  async function call(doc: string, variables?: Record<string, unknown>) {
    const response = await handler(new Request('http://localhost/graphql', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        [CSRF_HEADER]: '1',
        cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ')
      },
      body: JSON.stringify({variables, extensions: {persistedQuery: {version: 1, sha256Hash: sha256Hex(doc)}}})
    }));
    for(const header of response.headers.getSetCookie()) {
      setCookies.push(header);
      const [pair] = header.split(';');
      const index = pair!.indexOf('=');
      const name = pair!.slice(0, index);
      const value = pair!.slice(index + 1);
      if(/Max-Age=0/.test(header)) {
        jar.delete(name);
      } else {
        jar.set(name, value);
      }
    }
    return response.json() as Promise<{data?: Record<string, unknown> | null; errors?: Array<{message: string; extensions?: {code?: string}}>}>;
  }

  return {call, jar, setCookies};
}
