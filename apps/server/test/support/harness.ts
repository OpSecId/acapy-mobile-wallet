/** A server in process with an in-memory store, and a client with a cookie jar. */
import {createHash} from 'node:crypto';
import {CSRF_HEADER, createApp} from '../../src/app';
import {generateStoreKey, openStore} from '../../src/store';
import {createFakeAcapy, FAKE_ADMIN_KEY, FAKE_ADMIN_URL} from './fakeAcapy';

export const ORIGIN = 'http://localhost:5173';
export const RP_ID = 'localhost';

export const WEBHOOK_SECRET = 'test-webhook-secret';
export const WEBHOOK_BASE_URL = 'http://wallet.test';

export const sha256Hex = (text: string) => 'sha256:' + createHash('sha256').update(text).digest('hex');

export async function startServer(documents: string[], {secureCookies = false, sessionTtlMs = 60_000} = {}) {
  const store = await openStore({uri: 'sqlite://:memory:', key: generateStoreKey()});
  const manifest = Object.fromEntries(documents.map(doc => [sha256Hex(doc), doc]));
  const acapy = createFakeAcapy();
  const app = createApp({
    persistedDocuments: manifest,
    store,
    auth: {rpId: RP_ID, rpName: 'Test Wallet', origin: ORIGIN, sessionTtlMs, ceremonyTtlMs: 60_000},
    acapy: {adminUrl: FAKE_ADMIN_URL, adminApiKey: FAKE_ADMIN_KEY, walletLabel: 'Test Wallet', fetch: acapy.fetch},
    webhooks: {secret: WEBHOOK_SECRET, baseUrl: WEBHOOK_BASE_URL},
    secureCookies,
    logging: false
  });
  return {app, store, acapy};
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

  /** Opens a subscription over SSE, as the web app does. */
  async function subscribe(doc: string, variables?: Record<string, unknown>) {
    const abort = new AbortController();
    const response = await handler(new Request('http://localhost/graphql', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'text/event-stream',
        [CSRF_HEADER]: '1',
        cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ')
      },
      body: JSON.stringify({variables, extensions: {persistedQuery: {version: 1, sha256Hash: sha256Hex(doc)}}}),
      signal: abort.signal
    }));
    const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = '';
    type Payload = {data?: Record<string, unknown> | null; errors?: Array<{message: string; extensions?: {code?: string}}>};

    /** The next `next` event's payload, or null when the stream ends. */
    async function next(): Promise<Payload | null> {
      for(;;) {
        const end = buffer.indexOf('\n\n');
        if(end >= 0) {
          const block = buffer.slice(0, end);
          buffer = buffer.slice(end + 2);
          const lines = block.split('\n');
          const event = lines.find(l => l.startsWith('event:'))?.slice(6).trim();
          const data = lines.filter(l => l.startsWith('data:')).map(l => l.slice(5).trim()).join('\n');
          if(event === 'complete') {
            return null;
          }
          if(event === 'next' && data) {
            return JSON.parse(data) as Payload;
          }
          continue;
        }
        const {value, done} = await reader.read();
        if(done) {
          return null;
        }
        buffer += value;
      }
    }

    return {status: response.status, next, close: () => abort.abort()};
  }

  return {call, subscribe, jar, setCookies};
}
