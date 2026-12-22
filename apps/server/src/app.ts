import {usePersistedOperations} from '@graphql-yoga/plugin-persisted-operations';
import {createYoga} from 'graphql-yoga';
import {createEventBus, type EventBus} from './events';
import {schema, type Context} from './schema';

export interface AppOptions {
  /** Trusted documents: SHA-256 hash to operation text, built by the web app. */
  persistedDocuments: Record<string, string>;
  events?: EventBus;
  /** Yoga's request logging. Defaults to on; tests turn it off. */
  logging?: boolean;
}

/**
 * The GraphQL server. It runs only the operations in `persistedDocuments`:
 * any request carrying query text is rejected, so the API surface is exactly
 * what the web app was built with.
 */
export function createApp({persistedDocuments, events = createEventBus(), logging = true}: AppOptions) {
  return createYoga<Record<string, never>, Context>({
    schema,
    context: () => ({events}),
    graphiql: false,
    landingPage: false,
    logging,
    plugins: [
      usePersistedOperations({
        getPersistedOperation: key => persistedDocuments[key] ?? null,
        // The manifest is built from the same schema, so its documents are valid.
        skipDocumentValidation: true
      })
    ]
  });
}

export type App = ReturnType<typeof createApp>;
