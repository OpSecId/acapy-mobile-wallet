import {useCSRFPrevention} from '@graphql-yoga/plugin-csrf-prevention';
import {usePersistedOperations} from '@graphql-yoga/plugin-persisted-operations';
import {createServerAdapter} from '@whatwg-node/server';
import {createYoga} from 'graphql-yoga';
import {AuthService, type AuthSettings} from './auth/AuthService';
import {readCookie, ResponseCookies} from './http/cookies';
import {schema, type Context, type CookieSettings} from './schema';
import type {Store} from './store';

/** The header the web app sends on every GraphQL request (CSRF protection). */
export const CSRF_HEADER = 'x-cloud-wallet-csrf';

export interface AppOptions {
  /** Trusted documents: hash to operation text, built by the web app. */
  persistedDocuments: Record<string, string>;
  store: Store;
  auth: AuthSettings;
  /** Send cookies with Secure and the __Host- prefix. Off only for local http. */
  secureCookies: boolean;
  /** Yoga's request logging. Defaults to on; tests turn it off. */
  logging?: boolean;
}

/**
 * The HTTP handler: GraphQL at /graphql, running only trusted documents.
 * Webhooks from ACA-Py will be served next to it.
 */
export function createApp({persistedDocuments, store, auth: authSettings, secureCookies, logging = true}: AppOptions) {
  const auth = new AuthService(store, authSettings);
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
      return {
        auth,
        account: await auth.resolveSession(sessionToken),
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
    return new Response('Not found', {status: 404});
  });

  return {handler, auth};
}

export type App = ReturnType<typeof createApp>;
