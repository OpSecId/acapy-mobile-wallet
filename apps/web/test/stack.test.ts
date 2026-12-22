/**
 * End to end: the app's Apollo client against the real server, in process.
 * Proves that the hashes GraphQL Code Generator embeds are the ones Apollo
 * sends, that no request carries query text, and that subscriptions work
 * over server-sent events with trusted documents.
 */
import {gql} from '@apollo/client';
import {createApp} from '@acapy-cloud-wallet/server';
import {afterEach, describe, expect, test} from 'vitest';
import {createApolloClient} from '../src/apollo';
import manifest from '../src/gql/persisted-documents.json';
import {EventsSubscription, SendTestEventMutation, StatusQuery} from '../src/operations';

interface SentRequest {
  query?: string;
  extensions?: {persistedQuery?: {version: number; sha256Hash: string}};
}

function setup() {
  const app = createApp({persistedDocuments: manifest, logging: false});
  const sent: SentRequest[] = [];
  const recordingFetch: typeof fetch = async (input, init) => {
    if(typeof init?.body === 'string') {
      sent.push(JSON.parse(init.body));
    }
    return app.fetch(new Request(input, init));
  };
  const client = createApolloClient({uri: 'http://localhost/graphql', fetch: recordingFetch});
  return {client, sent};
}

let cleanup: (() => void) | undefined;
afterEach(() => cleanup?.());

describe('trusted documents through Apollo Client', () => {
  test('a query is sent by hash only and succeeds', async () => {
    const {client, sent} = setup();
    const {data, error} = await client.query({query: StatusQuery});
    expect(error).toBeUndefined();
    expect(data?.status.name).toBe('ACA-Py Cloud Wallet');
    expect(sent).toHaveLength(1);
    expect(sent[0]?.query).toBeUndefined();
    expect(Object.keys(manifest)).toContain(sent[0]?.extensions?.persistedQuery?.sha256Hash);
  });

  test('a mutation is sent by hash only and succeeds', async () => {
    const {client, sent} = setup();
    const {data} = await client.mutate({mutation: SendTestEventMutation, variables: {message: 'hi'}});
    expect(data?.sendTestEvent.message).toBe('hi');
    expect(sent.every(body => body.query === undefined)).toBe(true);
  });

  test('a subscription over server-sent events receives a published event', async () => {
    const {client, sent} = setup();
    const received = new Promise<string>((resolve, reject) => {
      const sub = client.subscribe({query: EventsSubscription}).subscribe({
        next: ({data}) => data && resolve(data.events.message),
        error: reject
      });
      cleanup = () => sub.unsubscribe();
    });
    // Give the event stream a moment to open before publishing.
    await new Promise(resolve => setTimeout(resolve, 100));
    await client.mutate({mutation: SendTestEventMutation, variables: {message: 'live'}});
    await expect(received).resolves.toBe('live');
    // The subscription request sends an empty query and the hash.
    const subscribe = sent.find(body => body.extensions?.persistedQuery?.sha256Hash ===
      (EventsSubscription as unknown as {__meta__: {hash: string}}).__meta__.hash);
    expect(subscribe?.query).toBe('');
  });

  test('an operation that is not a trusted document fails before any request', async () => {
    const {client, sent} = setup();
    const untrusted = gql`query Sneaky { status { name } }`;
    await expect(client.query({query: untrusted})).rejects.toThrow(/not a trusted document/);
    expect(sent).toHaveLength(0);
  });
});
