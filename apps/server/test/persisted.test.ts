import {createHash} from 'node:crypto';
import {describe, expect, test} from 'vitest';
import {createApp} from '../src/app';

const STATUS = 'query Status { status { name version } }';
const SEND = 'mutation Send($message: String!) { sendTestEvent(message: $message) { id message } }';
const EVENTS = 'subscription Events { events { message } }';

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');
const manifest = Object.fromEntries([STATUS, SEND, EVENTS].map(doc => [sha256(doc), doc]));

function post(app: ReturnType<typeof createApp>, body: unknown, accept = 'application/json') {
  return app.fetch('http://localhost/graphql', {
    method: 'POST',
    headers: {'content-type': 'application/json', accept},
    body: JSON.stringify(body)
  });
}

const persisted = (doc: string) => ({extensions: {persistedQuery: {version: 1, sha256Hash: sha256(doc)}}});

describe('trusted documents', () => {
  const app = createApp({persistedDocuments: manifest, logging: false});

  test('runs a persisted operation sent by hash', async () => {
    const res = await post(app, {operationName: 'Status', ...persisted(STATUS)});
    const json = await res.json();
    expect(json.errors).toBeUndefined();
    expect(json.data.status).toEqual({name: 'ACA-Py Cloud Wallet', version: '0.0.0'});
  });

  test('rejects an unknown hash', async () => {
    const json = await (await post(app, persisted('query Other { status { name } }'))).json();
    expect(json.errors[0].message).toBe('PersistedQueryNotFound');
  });

  test('rejects query text, even for a persisted operation', async () => {
    const json = await (await post(app, {query: STATUS})).json();
    expect(json.errors[0].message).toBe('PersistedQueryOnly');
  });

  test('rejects a request with neither a hash nor query text', async () => {
    const json = await (await post(app, {})).json();
    expect(json.errors[0].message).toBe('PersistedQueryKeyNotFound');
  });

  test('validates mutation input', async () => {
    const json = await (await post(app, {variables: {message: ''}, ...persisted(SEND)})).json();
    expect(json.errors[0].extensions.code).toBe('BAD_USER_INPUT');
  });
});

describe('subscriptions over server-sent events', () => {
  test('delivers a published event to a persisted subscription', async () => {
    const app = createApp({persistedDocuments: manifest, logging: false});
    const res = await post(app, persisted(EVENTS), 'text/event-stream');
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();

    // The subscription is registered once the response starts streaming.
    await new Promise(resolve => setTimeout(resolve, 50));
    await post(app, {variables: {message: 'hello'}, ...persisted(SEND)});

    let received = '';
    while(!received.includes('hello')) {
      const {value, done} = await reader.read();
      if(done) {
        break;
      }
      received += value;
    }
    await reader.cancel();
    expect(received).toContain('"events":{"message":"hello"}');
  });
});
