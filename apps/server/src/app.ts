import {Logger as YogaLogger} from '@graphql-hive/logger';
import {PinoLogWriter} from '@graphql-hive/logger/writers/pino';
import {useCSRFPrevention} from '@graphql-yoga/plugin-csrf-prevention';
import {usePersistedOperations} from '@graphql-yoga/plugin-persisted-operations';
import {createServerAdapter} from '@whatwg-node/server';
import {hkdfSync} from 'node:crypto';
import {createYoga} from 'graphql-yoga';
import {AcapyAdmin} from './acapy/AcapyAdmin';
import {TenantService} from './acapy/TenantService';
import {AuthService, type AuthSettings, type RegistrationMode} from './auth/AuthService';
import {InviteService} from './auth/InviteService';
import {createEventBus} from './events/bus';
import {createPresence} from './events/presence';
import {createWebhookHandler} from './events/webhooks';
import {ContactStore} from './contacts/ContactStore';
import {readCookie, ResponseCookies} from './http/cookies';
import {createPublicFetcher, type PublicFetcher} from './invitations/publicFetch';
import {SHORT_LINK_PATH, ShortLinks} from './invitations/ShortLinks';
import {clientAddress} from './limits/clientAddress';
import {DEFAULT_RATE_LIMITS, RateLimiter, type RateLimitSettings} from './limits/RateLimiter';
import {silentLogger, type Logger} from './log';
import {MessageSender, type MessageSenderSettings} from './messages/MessageSender';
import {MessageStore} from './messages/MessageStore';
import {Notifier} from './notifications/Notifier';
import {PushService, type PushSettings} from './push/PushService';
import {schema, type Context, type CookieSettings, type TenantApi} from './schema';
import type {Store} from './store';
import type {EmailSender, SmsSender} from './accountVerification/senders';
import {AccountVerificationService} from './accountVerification/AccountVerificationService';
import {WebhookDispatcher} from './webhooks/WebhookDispatcher';
import {WebhookLog, type WebhookLogSettings} from './webhooks/WebhookLog';

/** The header the web app sends on every GraphQL request (CSRF protection). */
export const CSRF_HEADER = 'x-mobile-wallet-csrf';

export interface AppOptions {
  /** Trusted documents: hash to operation text, built by the web app. */
  persistedDocuments: Record<string, string>;
  store: Store;
  auth: AuthSettings;
  acapy: {
    adminUrl: string;
    adminApiKey: string;
    /** Label for new subwallets. */
    walletLabel: string;
    /** Test hook: the fetch used for ACA-Py calls. */
    fetch?: typeof fetch;
  };
  webhooks: {
    /** Master secret each tenant's webhook key derives from. */
    secret: string;
    /** This server's base URL as the agent reaches it. */
    baseUrl: string;
  };
  /** Web Push: VAPID keys and contact. */
  push: PushSettings;
  /** Send cookies with Secure and the __Host- prefix. Off only for local http. */
  secureCookies: boolean;
  /** The server's logger. Defaults to one that writes nothing. */
  logger?: Logger;
  /** Retention and size limits of each wallet's webhook log. */
  webhookLog?: Partial<WebhookLogSettings>;
  /** Retries of basic messages that could not be sent. */
  messageSender?: Partial<MessageSenderSettings>;
  /** Short invitation links: served from `baseUrl` (default: the web app's origin) for `ttlMs` (default: 24 hours). */
  shortLinks?: {baseUrl?: string; ttlMs?: number};
  /**
   * Opening links users scan or paste (interaction URLs, short links).
   * `allowLocalhost` permits http:// to localhost, for development.
   * `fetcher` replaces the network, for tests.
   */
  links?: {allowLocalhost?: boolean; fetcher?: PublicFetcher};
  /** How codes reach the email addresses and phone numbers that verify accounts. Without a sender, that kind is off. */
  accountVerification?: {email?: EmailSender; sms?: SmsSender; codeTtlMs?: number};
  /** Who can create a wallet, and the rate limits on creating wallets and signing in. */
  registration?: {
    /** Defaults to open. */
    mode?: RegistrationMode;
    /**
     * How many proxies in front of the server append to X-Forwarded-For.
     * Defaults to 0: the header is ignored and the socket's peer is the client.
     */
    trustedProxies?: number;
    rateLimits?: Partial<RateLimitSettings>;
  };
}

/** What the HTTP server passes with each request. */
interface ServerContext {
  /** Node's request, when served by node:http. */
  req?: {socket?: {remoteAddress?: string}};
  /** The client's address, for callers without a socket, such as tests. */
  remoteAddress?: string;
}

// ACA-Py topics use letters, digits, underscores and hyphens (revocation-notification).
const WEBHOOK_PATH = /^\/webhooks\/topic\/([a-z0-9_-]+)\/?$/;

/**
 * The HTTP handler: GraphQL at /graphql, running only trusted documents, and
 * ACA-Py webhooks at /webhooks/topic/{topic}/. Webhook events reach the
 * wallet's open apps live, or its push subscriptions when none is open.
 */
export function createApp({
  persistedDocuments, store, auth: authSettings, acapy: acapySettings, webhooks, push: pushSettings, secureCookies,
  logger = silentLogger(), webhookLog: webhookLogSettings, registration = {}, messageSender: messageSenderSettings,
  shortLinks: shortLinkSettings = {}, links = {}, accountVerification: accountVerificationSettings = {}
}: AppOptions) {
  const acapy = new AcapyAdmin({
    adminUrl: acapySettings.adminUrl, apiKey: acapySettings.adminApiKey, fetch: acapySettings.fetch
  });
  const tenants = new TenantService(store, acapy, {
    label: acapySettings.walletLabel, webhookBaseUrl: webhooks.baseUrl, webhookSecret: webhooks.secret
  });
  const limiter = new RateLimiter({...DEFAULT_RATE_LIMITS, ...registration.rateLimits});
  const invites = new InviteService(store);
  const auth = new AuthService(store, authSettings, tenants, {
    mode: registration.mode ?? 'open', invites, limiter
  });
  const trustedProxies = registration.trustedProxies ?? 0;
  const events = createEventBus();
  const presence = createPresence();
  const push = new PushService(store, pushSettings, logger.child({module: 'push'}));
  const notifier = new Notifier(presence, push, logger.child({module: 'notifications'}));
  const webhookLog = new WebhookLog(store, webhookLogSettings);
  const webhookLogger = logger.child({module: 'webhooks'});
  const shortLinks = new ShortLinks(store, {
    baseUrl: shortLinkSettings.baseUrl ?? authSettings.origin, ttlMs: shortLinkSettings.ttlMs ?? 24 * 60 * 60 * 1000
  });
  const fetcher = links.fetcher ?? createPublicFetcher({allowLocalhost: links.allowLocalhost});
  const messages = new MessageStore(store);
  const contacts = new ContactStore(store);
  const accountVerification = new AccountVerificationService(store, limiter,
    logger.child({module: 'account-verification'}), {
      ...accountVerificationSettings,
      // Its own key, derived from the master secret like the VAPID keys.
      secret: Buffer.from(hkdfSync('sha256', webhooks.secret, '', 'acapy-mobile-wallet/account-verification', 32))
        .toString('base64url'),
      appName: authSettings.rpName
    });
  const sender = new MessageSender({
    messages, tenants, events, logger: logger.child({module: 'messages'})
  }, messageSenderSettings);
  const dispatcher = new WebhookDispatcher({
    tenants, notifier, logger: webhookLogger, events, webhookLog, messages, sender, contacts
  });
  const handleWebhook = createWebhookHandler({
    secret: webhooks.secret,
    log: webhookLogger,
    deliver: (walletId, topic, payload) => dispatcher.dispatch(walletId, topic, payload)
  });
  // Yoga logs through @graphql-hive/logger; this sends it to the server's logger.
  const graphqlLogger = logger.child({module: 'graphql'});
  const yogaLevel = graphqlLogger.level === 'silent' ? false :
    graphqlLogger.level === 'fatal' ? 'error' : graphqlLogger.level as 'trace' | 'debug' | 'info' | 'warn' | 'error';
  const prefix = secureCookies ? '__Host-' : '';
  const cookieSettings: CookieSettings = {
    sessionName: `${prefix}cw_session`,
    ceremonyName: `${prefix}cw_ceremony`,
    secure: secureCookies,
    sessionMaxAgeSeconds: Math.floor(authSettings.sessionTtlMs / 1000),
    ceremonyMaxAgeSeconds: Math.floor(authSettings.ceremonyTtlMs / 1000)
  };

  const yoga = createYoga<{cookies: ResponseCookies; clientAddress: string}, Context>({
    schema,
    graphiql: false,
    landingPage: false,
    logging: new YogaLogger({level: yogaLevel, writers: [new PinoLogWriter(graphqlLogger)]}),
    context: async ({request, cookies, clientAddress}) => {
      const sessionToken = readCookie(request, cookieSettings.sessionName);
      const session = await auth.resolveSession(sessionToken);
      const tenant: TenantApi | null = session && sessionToken ?
        (method, path, body) => tenants.call(session.tenant, session.tenantToken, async token => {
          session.tenantToken = token; // later calls in this request use it too
          await auth.saveTenantToken(sessionToken, token);
        }, method, path, body) :
        null;
      return {
        auth,
        account: session?.account ?? null,
        session,
        tenant,
        events,
        presence,
        push,
        webhookLog,
        dispatcher,
        sessionToken,
        ceremonyToken: readCookie(request, cookieSettings.ceremonyName),
        cookies,
        cookieSettings,
        clientAddress,
        limiter,
        messages,
        sender,
        shortLinks,
        fetcher,
        contacts,
        accountVerification
      };
    },
    plugins: [
      usePersistedOperations({
        getPersistedOperation: key => persistedDocuments[key] ?? null,
        // The manifest is built from the same schema, so its documents are valid.
        skipDocumentValidation: true
      }),
      useCSRFPrevention({requestHeaders: [CSRF_HEADER]})
    ]
  });

  const handler = createServerAdapter<ServerContext>(async (request, serverContext) => {
    const {pathname} = new URL(request.url);
    const address = clientAddress(
      serverContext.req?.socket?.remoteAddress ?? serverContext.remoteAddress,
      request.headers.get('x-forwarded-for'), trustedProxies);
    if(pathname === yoga.graphqlEndpoint) {
      const cookies = new ResponseCookies();
      const response = await yoga.fetch(request, {cookies, clientAddress: address});
      cookies.applyTo(response.headers);
      return response;
    }
    const webhook = WEBHOOK_PATH.exec(pathname);
    if(webhook) {
      return handleWebhook(request, webhook[1]!);
    }
    const shortLink = SHORT_LINK_PATH.exec(pathname);
    if(shortLink) {
      return serveShortLink(request, shortLink[1]!, address);
    }
    return new Response('Not found', {status: 404});
  });

  /**
   * An invitation's short link (Aries RFC 0434): its invitation as JSON for
   * clients that ask for it, else a redirect to the long invitation URL.
   */
  async function serveShortLink(request: Request, id: string, address: string): Promise<Response> {
    const noStore = {'cache-control': 'no-store'};
    if(request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method not allowed', {status: 405, headers: {...noStore, allow: 'GET, HEAD'}});
    }
    const waitMs = limiter.take('shortLink', address);
    if(waitMs > 0) {
      return new Response('Too many requests', {
        status: 429, headers: {...noStore, 'retry-after': String(Math.ceil(waitMs / 1000))}
      });
    }
    const record = await shortLinks.get(id);
    if(!record) {
      return new Response('This invitation has expired or does not exist.', {status: 404, headers: noStore});
    }
    if((request.headers.get('accept') ?? '').includes('application/json')) {
      return Response.json(record.invitation, {headers: noStore});
    }
    return new Response(null, {status: 302, headers: {...noStore, location: record.invitationUrl}});
  }

  return {handler, auth, tenants, events, push, dispatcher, webhookLog, invites, limiter, messages, sender, shortLinks, contacts,
    accountVerification};
}

export type App = ReturnType<typeof createApp>;
