import {useCSRFPrevention} from '@graphql-yoga/plugin-csrf-prevention';
import {usePersistedOperations} from '@graphql-yoga/plugin-persisted-operations';
import {createServerAdapter} from '@whatwg-node/server';
import {createYoga} from 'graphql-yoga';
import {AcapyAdmin} from './acapy/AcapyAdmin';
import {TenantService} from './acapy/TenantService';
import {AuthService, type AuthSettings} from './auth/AuthService';
import {createEventBus} from './events/bus';
import {createPresence} from './events/presence';
import {createWebhookHandler} from './events/webhooks';
import {readCookie, ResponseCookies} from './http/cookies';
import {PushService, type PushSettings} from './push/PushService';
import {shouldNotify} from './push/rules';
import {schema, type Context, type CookieSettings, type TenantApi} from './schema';
import type {Store} from './store';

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
  /** Yoga's request logging. Defaults to on; tests turn it off. */
  logging?: boolean;
}

const WEBHOOK_PATH = /^\/webhooks\/topic\/([a-z0-9_]+)\/?$/;

/**
 * The HTTP handler: GraphQL at /graphql, running only trusted documents, and
 * ACA-Py webhooks at /webhooks/topic/{topic}/. Webhook events reach the
 * wallet's open apps live, or its push subscriptions when none is open.
 */
export function createApp({
  persistedDocuments, store, auth: authSettings, acapy: acapySettings, webhooks, push: pushSettings, secureCookies,
  logging = true
}: AppOptions) {
  const acapy = new AcapyAdmin({
    adminUrl: acapySettings.adminUrl, apiKey: acapySettings.adminApiKey, fetch: acapySettings.fetch
  });
  const tenants = new TenantService(store, acapy, {
    label: acapySettings.walletLabel, webhookBaseUrl: webhooks.baseUrl, webhookSecret: webhooks.secret
  });
  const auth = new AuthService(store, authSettings, tenants);
  const events = createEventBus();
  const presence = createPresence();
  const push = new PushService(store, pushSettings);
  // Open apps get every event live; otherwise the ones worth it go by Web Push.
  const handleWebhook = createWebhookHandler({
    secret: webhooks.secret,
    deliver: (walletId, event) => {
      events.publish('wallet-event', walletId, event);
      if(shouldNotify(event) && !presence.isOpen(walletId)) {
        push.notify(walletId, event);
      }
    }
  });
  const prefix = secureCookies ? '__Host-' : '';
  const cookieSettings: CookieSettings = {
    sessionName: `${prefix}cw_session`,
    ceremonyName: `${prefix}cw_ceremony`,
    secure: secureCookies,
    sessionMaxAgeSeconds: Math.floor(authSettings.sessionTtlMs / 1000),
    ceremonyMaxAgeSeconds: Math.floor(authSettings.ceremonyTtlMs / 1000)
  };

  const yoga = createYoga<{cookies: ResponseCookies}, Context>({
    schema,
    graphiql: false,
    landingPage: false,
    logging,
    context: async ({request, cookies}) => {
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
        sessionToken,
        ceremonyToken: readCookie(request, cookieSettings.ceremonyName),
        cookies,
        cookieSettings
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

  const handler = createServerAdapter(async (request: Request) => {
    const {pathname} = new URL(request.url);
    if(pathname === yoga.graphqlEndpoint) {
      const cookies = new ResponseCookies();
      const response = await yoga.fetch(request, {cookies});
      cookies.applyTo(response.headers);
      return response;
    }
    const webhook = WEBHOOK_PATH.exec(pathname);
    if(webhook) {
      return handleWebhook(request, webhook[1]!);
    }
    return new Response('Not found', {status: 404});
  });

  return {handler, auth, tenants, events, push};
}

export type App = ReturnType<typeof createApp>;
