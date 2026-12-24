/** A server in process with an in-memory store, and a client with a cookie jar. */
import {createHash} from 'node:crypto';
import {CSRF_HEADER, createApp, type AppOptions} from '../../src/app';
import {PublicFetchError, type PublicFetcher} from '../../src/invitations/publicFetch';
import {DEFAULT_RATE_LIMITS, type RateLimitSettings} from '../../src/limits/RateLimiter';
import type {Logger} from '../../src/log';
import type {PushSender} from '../../src/push/PushService';
import {deriveVapidKeys} from '../../src/push/vapid';
import type {WebhookLogSettings} from '../../src/webhooks/WebhookLog';
import {generateStoreKey, openStore} from '../../src/store';
import {createFakeAcapy, FAKE_ADMIN_KEY, FAKE_ADMIN_URL} from './fakeAcapy';

export const ORIGIN = 'http://localhost:5173';
export const RP_ID = 'localhost';

export const WEBHOOK_SECRET = 'test-webhook-secret';
export const WEBHOOK_BASE_URL = 'http://wallet.test';

export const PUSH_HOST = 'push.test';
const VAPID = deriveVapidKeys(WEBHOOK_SECRET);

/** A notification the fake push service received. */
export interface SentPush {
  endpoint: string;
  payload: unknown;
}

// High enough that tests not about rate limits never reach them.
export const UNLIMITED: RateLimitSettings = Object.fromEntries(Object.entries(DEFAULT_RATE_LIMITS)
  .map(([name, rule]) => [name, {...rule, limit: 10_000}])) as unknown as RateLimitSettings;

/** A verification message the fake senders kept. */
export interface SentMessage {
  kind: 'email' | 'phone';
  to: string;
  text: string;
}

/** The code in the last message sent to an address. */
export function lastCode(outbox: SentMessage[], to: string): string {
  const message = outbox.findLast(m => m.to === to);
  const code = message?.text.match(/\b(\d{6})\b/)?.[1];
  if(!code) {
    throw new Error(`No code was sent to ${to}.`);
  }
  return code;
}

export const sha256Hex = (text: string) => 'sha256:' + createHash('sha256').update(text).digest('hex');

/**
 * Starts the app with a fake push service. `pushStatus` answers each push
 * by endpoint: a status of 400 or more fails it, as a real push service does.
 */
export async function startServer(documents: string[], {
  secureCookies = false, sessionTtlMs = 60_000, pushStatus = () => 201, logger, webhookLog, registration = {},
  messageSender, fetcher, shortLinks, accountVerification
}: {
  secureCookies?: boolean;
  sessionTtlMs?: number;
  pushStatus?: (endpoint: string) => number;
  logger?: Logger;
  webhookLog?: Partial<WebhookLogSettings>;
  /** Rate limits not given are effectively off. */
  registration?: AppOptions['registration'];
  messageSender?: AppOptions['messageSender'];
  /** Opens scanned links. Default: this app's own short links, and nothing else. */
  fetcher?: PublicFetcher;
  shortLinks?: AppOptions['shortLinks'];
  /** Default: email and SMS senders that keep each message in `outbox`. */
  accountVerification?: AppOptions['accountVerification'];
} = {}) {
  const store = await openStore({uri: 'sqlite://:memory:', key: generateStoreKey()});
  const manifest = Object.fromEntries(documents.map(doc => [sha256Hex(doc), doc]));
  const acapy = createFakeAcapy();
  const pushes: SentPush[] = [];
  const outbox: SentMessage[] = [];
  const send: PushSender = async ({endpoint}, payload) => {
    const statusCode = pushStatus(endpoint);
    if(statusCode >= 400) {
      throw Object.assign(new Error(`Push failed with ${statusCode}`), {statusCode});
    }
    pushes.push({endpoint, payload: JSON.parse(payload)});
    return {statusCode};
  };
  const app = createApp({
    persistedDocuments: manifest,
    store,
    auth: {rpId: RP_ID, rpName: 'Test Wallet', origin: ORIGIN, sessionTtlMs, ceremonyTtlMs: 60_000},
    acapy: {adminUrl: FAKE_ADMIN_URL, adminApiKey: FAKE_ADMIN_KEY, walletLabel: 'Test Wallet', fetch: acapy.fetch},
    webhooks: {secret: WEBHOOK_SECRET, baseUrl: WEBHOOK_BASE_URL},
    push: {...VAPID, subject: 'mailto:test@example.org', allowedHosts: [PUSH_HOST], send},
    secureCookies,
    logger,
    webhookLog,
    registration: {...registration, rateLimits: {...UNLIMITED, ...registration.rateLimits}},
    messageSender,
    shortLinks,
    accountVerification: accountVerification ?? {
      email: async ({to, subject, text}) => {
        outbox.push({kind: 'email', to, text: `${subject}\n${text}`});
      },
      sms: async ({to, body}) => {
        outbox.push({kind: 'phone', to, text: body});
      }
    },
    links: {fetcher: fetcher ?? ((url, accept) => ownLinks(app.handler, url, accept))}
  });
  return {app, store, acapy, pushes, outbox};
}

type Handler = (request: Request, context: {remoteAddress?: string}) => Promise<Response> | Response;

/** Opens a link to this app, as the public fetcher would over the network. */
async function ownLinks(handler: Handler, url: URL, accept: string) {
  if(url.origin !== ORIGIN) {
    throw new PublicFetchError('This link could not be opened.');
  }
  const response = await handler(new Request(url, {headers: {accept}}), {remoteAddress: '192.0.2.9'});
  return {
    status: response.status,
    location: response.headers.get('location'),
    contentType: response.headers.get('content-type'),
    body: await response.text()
  };
}

/**
 * A browser-like client: keeps cookies, sends the CSRF header, calls by hash.
 * Its requests come from `remoteAddress`, plus `headers` on every request.
 */
export function createClient(handler: Handler, {remoteAddress = '192.0.2.1', headers = {}}: {
  remoteAddress?: string;
  headers?: Record<string, string>;
} = {}) {
  const jar = new Map<string, string>();
  const setCookies: string[] = [];

  async function call(doc: string, variables?: Record<string, unknown>) {
    const response = await handler(new Request('http://localhost/graphql', {
      method: 'POST',
      headers: {
        ...headers,
        'content-type': 'application/json',
        [CSRF_HEADER]: '1',
        cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ')
      },
      body: JSON.stringify({variables, extensions: {persistedQuery: {version: 1, sha256Hash: sha256Hex(doc)}}})
    }), {remoteAddress});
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
    return response.json() as Promise<{data?: Record<string, unknown> | null; errors?: Array<{message: string; extensions?: {code?: string; retryAfterSeconds?: number}}>}>;
  }

  /** Opens a subscription over SSE, as the web app does. */
  async function subscribe(doc: string, variables?: Record<string, unknown>) {
    const abort = new AbortController();
    const response = await handler(new Request('http://localhost/graphql', {
      method: 'POST',
      headers: {
        ...headers,
        'content-type': 'application/json',
        accept: 'text/event-stream',
        [CSRF_HEADER]: '1',
        cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ')
      },
      body: JSON.stringify({variables, extensions: {persistedQuery: {version: 1, sha256Hash: sha256Hex(doc)}}}),
      signal: abort.signal
    }), {remoteAddress});
    const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = '';
    type Payload = {data?: Record<string, unknown> | null; errors?: Array<{message: string; extensions?: {code?: string; retryAfterSeconds?: number}}>};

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

    // Cancelling the body, as a closed connection does, ends the server-side stream.
    const close = () => {
      abort.abort();
      void reader.cancel().catch(() => {});
    };
    return {status: response.status, next, close};
  }

  return {call, subscribe, jar, setCookies};
}
