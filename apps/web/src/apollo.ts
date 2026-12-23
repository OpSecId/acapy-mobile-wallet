import {ApolloClient, ApolloLink, HttpLink, InMemoryCache} from '@apollo/client';
import {PersistedQueryLink} from '@apollo/client/link/persisted-queries';
import {getMainDefinition} from '@apollo/client/utilities';
import type {DocumentNode} from 'graphql';
import {createClient} from 'graphql-sse';
import {Observable} from 'rxjs';

/**
 * The build-time hash GraphQL Code Generator puts on each document. The
 * server runs only operations in its manifest, so a document without a hash
 * would be rejected anyway: fail here, before any request is sent.
 */
export function trustedHash(document: DocumentNode): string {
  const hash = (document as DocumentNode & {__meta__?: {hash?: unknown}}).__meta__?.hash;
  if(typeof hash !== 'string') {
    const definition = getMainDefinition(document);
    const name = 'name' in definition ? definition.name?.value : undefined;
    throw new Error(
      `Operation ${name ?? '(anonymous)'} is not a trusted document. Write operations with the ` +
      'generated graphql() function and run "pnpm codegen".');
  }
  return hash;
}

function isSubscription(document: DocumentNode): boolean {
  const definition = getMainDefinition(document);
  return definition.kind === 'OperationDefinition' && definition.operation === 'subscription';
}

/** Sent on every request; the server's CSRF protection requires it. */
export const CSRF_HEADERS = {'x-mobile-wallet-csrf': '1'};

export interface ClientOptions {
  /** The GraphQL endpoint. Absolute outside a browser. */
  uri?: string;
  /** For tests: a fetch implementation, such as the server's in-process fetch. */
  fetch?: typeof fetch;
}

export function createApolloClient({uri = '/graphql', fetch: fetchFn}: ClientOptions = {}) {
  // Queries and mutations: POST with only the hash, never the query text.
  const persisted = new PersistedQueryLink({
    generateHash: trustedHash,
    // Apollo would otherwise retry an unknown hash with the full query text,
    // which the server rejects. Fail straight away instead.
    retry: () => false,
    disable: () => false
  });
  const http = new HttpLink({uri, fetch: fetchFn, headers: CSRF_HEADERS, credentials: 'same-origin'});

  // Subscriptions: server-sent events (graphql-sse, one connection per
  // subscription), also identified by hash only.
  const sse = createClient({url: uri, fetchFn, headers: CSRF_HEADERS, credentials: 'same-origin', singleConnection: false});
  const sseLink = new ApolloLink(operation => new Observable(observer => sse.subscribe(
    {
      // graphql-sse requires a query field; an empty one tells the server to
      // look the operation up by its hash.
      query: '',
      operationName: operation.operationName,
      variables: operation.variables,
      extensions: {persistedQuery: {version: 1, sha256Hash: trustedHash(operation.query)}}
    },
    {
      next: result => observer.next(result as ApolloLink.Result),
      error: error => observer.error(error),
      complete: () => observer.complete()
    }
  )));

  return new ApolloClient({
    link: ApolloLink.split(({query}) => isSubscription(query), sseLink, persisted.concat(http)),
    cache: new InMemoryCache()
  });
}
