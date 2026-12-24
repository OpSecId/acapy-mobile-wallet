import {randomBytes} from 'node:crypto';
import {Writable} from 'node:stream';
import {afterEach, describe, expect, test} from 'vitest';
import {tenantWebhookKey} from '../src/events/webhooks';
import {createLogger, type Logger} from '../src/log';
import {ACAPY_TOPICS, recordIdOf} from '../src/webhooks/topics';
import {WebhookHandler, type HandlerResult, type WebhookEvent} from '../src/webhooks/WebhookHandler';
import {createClient, ORIGIN, PUSH_HOST, RP_ID, startServer, WEBHOOK_SECRET} from './support/harness';
import {DOCS, register} from './support/flows';
import {SoftAuthenticator} from './support/softAuthenticator';

const LOG = 'query WebhookLog($limit: Int, $before: ID) { webhookLog(limit: $limit, before: $before) { ' +
  'id receivedAt topic state recordId handler outcome summary error durationMs payload payloadTruncated } }';
const TOPICS = 'query WebhookTopics { webhookTopics { topic handler implemented } }';
const CLEAR = 'mutation ClearWebhookLog { clearWebhookLog }';
const ADD_PUSH = 'mutation AddPushSubscription($subscription: PushSubscriptionInput!) { ' +
  'addPushSubscription(subscription: $subscription) }';
const HOOK_DOCS = [...DOCS, LOG, TOPICS, CLEAR, ADD_PUSH];

let cleanup: Array<() => unknown> = [];
afterEach(async () => {
  for(const fn of cleanup.reverse()) {
    await fn();
  }
  cleanup = [];
});

async function setup(options: Parameters<typeof startServer>[1] = {}) {
  const server = await startServer(HOOK_DOCS, options);
  cleanup.push(() => server.store.close());
  return server;
}

type Server = Awaited<ReturnType<typeof setup>>;

async function user(server: Server, name: string) {
  const client = createClient(server.app.handler);
  const result = await register(client, new SoftAuthenticator(ORIGIN, RP_ID), name);
  const {id} = result.data!.finishRegistration as {id: string};
  const tenant = await server.app.tenants.forAccount(id);
  return {client, walletId: tenant!.walletId};
}

async function webhook(server: Server, walletId: string, topic: string, body: unknown) {
  const response = await server.app.handler(new Request(`http://localhost/webhooks/topic/${topic}/`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-wallet-id': walletId,
      'x-api-key': tenantWebhookKey(WEBHOOK_SECRET, walletId)
    },
    body: JSON.stringify(body)
  }));
  await server.app.dispatcher.drain();
  await server.app.push.drain();
  return response;
}

type Entry = {
  id: string; topic: string; state: string | null; recordId: string | null; handler: string | null; outcome: string;
  summary: string | null; error: string | null; durationMs: number; payload: unknown; payloadTruncated: boolean;
};

async function logOf(client: ReturnType<typeof createClient>, variables: Record<string, unknown> = {}) {
  const result = await client.call(LOG, variables);
  expect(result.errors).toBeUndefined();
  return result.data!.webhookLog as Entry[];
}

function pushSubscription() {
  return {
    endpoint: `https://${PUSH_HOST}/${randomBytes(8).toString('hex')}`,
    p256dh: Buffer.concat([Buffer.from([0x04]), randomBytes(64)]).toString('base64url'),
    auth: randomBytes(16).toString('base64url')
  };
}

/** A logger whose JSON lines are collected. */
function capturedLogger(level = 'debug'): {logger: Logger; lines: Array<Record<string, unknown>>} {
  const lines: Array<Record<string, unknown>> = [];
  const stream = new Writable({
    write(chunk, _encoding, done) {
      for(const line of String(chunk).split('\n').filter(Boolean)) {
        lines.push(JSON.parse(line));
      }
      done();
    }
  });
  return {logger: createLogger({level, pretty: false}, stream), lines};
}

describe('topic registry', () => {
  test('every topic ACA-Py sends has a handler; connections and basic messages are implemented', async () => {
    const server = await setup();
    const alex = await user(server, 'Alex');
    const result = await alex.client.call(TOPICS);
    const topics = result.data!.webhookTopics as Array<{topic: string; handler: string; implemented: boolean}>;
    expect(topics.map(t => t.topic).sort()).toEqual(Object.keys(ACAPY_TOPICS).sort());
    expect(topics).toHaveLength(26);
    expect(topics.filter(t => t.implemented)).toEqual([
      {topic: 'basicmessages', handler: 'BasicMessagesHandler', implemented: true},
      {topic: 'connections', handler: 'ConnectionsHandler', implemented: true}
    ]);
    expect(topics.find(t => t.topic === 'present_proof_v2_0')).toMatchObject({handler: 'NotImplementedHandler'});
  });

  test('listing topics needs a signed-in user', async () => {
    const server = await setup();
    const result = await createClient(server.app.handler).call(TOPICS);
    expect(result.errors![0]!.extensions!.code).toBe('UNAUTHENTICATED');
  });

  test('each topic\'s own record ID is used', () => {
    expect(recordIdOf('out_of_band', {oob_id: 'oob-1', connection_id: 'conn-1'})).toBe('oob-1');
    expect(recordIdOf('issue_credential_v2_0_ld_proof', {cred_ex_ld_proof_id: 'ld-1', cred_ex_id: 'cx-1'})).toBe('ld-1');
    expect(recordIdOf('something_new', {thread_id: 'th-1'})).toBe('th-1');
    expect(recordIdOf('ping', {})).toBeNull();
  });
});

describe('dispatch', () => {
  test('a topic without a feature is accepted and recorded as not implemented', async () => {
    const server = await setup();
    const alex = await user(server, 'Alex');
    const response = await webhook(server, alex.walletId, 'present_proof_v2_0',
      {pres_ex_id: 'px-1', state: 'request-received'});
    expect(response.status).toBe(204);
    expect(await logOf(alex.client)).toMatchObject([{
      topic: 'present_proof_v2_0', state: 'request-received', recordId: 'px-1',
      handler: 'NotImplementedHandler', outcome: 'NOT_IMPLEMENTED', error: null
    }]);
  });

  test('hyphenated topics reach their handler', async () => {
    const server = await setup();
    const alex = await user(server, 'Alex');
    const response = await webhook(server, alex.walletId, 'revocation-notification', {thread_id: 'th-1'});
    expect(response.status).toBe(204);
    expect(await logOf(alex.client)).toMatchObject([{topic: 'revocation-notification', outcome: 'NOT_IMPLEMENTED'}]);
  });

  test('an unknown topic is still accepted, recorded and logged', async () => {
    const {logger, lines} = capturedLogger();
    const server = await setup({logger});
    const alex = await user(server, 'Alex');
    expect((await webhook(server, alex.walletId, 'brand_new_topic', {state: 'x'})).status).toBe(204);
    expect(await logOf(alex.client)).toMatchObject([{topic: 'brand_new_topic', handler: null, outcome: 'UNKNOWN_TOPIC'}]);
    expect(lines).toContainEqual(expect.objectContaining({level: 40, topic: 'brand_new_topic', module: 'webhooks'}));
  });

  test('every webhook still reaches the wallet\'s open apps live', async () => {
    const server = await setup();
    const alex = await user(server, 'Alex');
    const sub = await alex.client.subscribe(DOCS.find(doc => doc.startsWith('subscription'))!);
    cleanup.push(sub.close);
    await webhook(server, alex.walletId, 'basicmessages', {message_id: 'm-1', content: 'hi'});
    expect((await sub.next())!.data!.walletEvents).toMatchObject({topic: 'basicmessages', recordId: 'm-1'});
  });

  test('a failing handler is recorded as an error; ACA-Py still gets 204', async () => {
    const server = await setup();
    const alex = await user(server, 'Alex');
    class Broken extends WebhookHandler {
      readonly topics = ['ping'];
      async handle(): Promise<HandlerResult> {
        throw new Error('handler exploded');
      }
    }
    server.app.dispatcher.register(new Broken({} as never));
    expect((await webhook(server, alex.walletId, 'ping', {})).status).toBe(204);
    expect(await logOf(alex.client)).toMatchObject([{topic: 'ping', handler: 'Broken', outcome: 'ERROR',
      error: 'handler exploded'}]);
  });

  test('a handler can act in the wallet\'s ACA-Py tenant without a session', async () => {
    const server = await setup();
    const alex = await user(server, 'Alex');
    const seen: unknown[] = [];
    const deps = {tenants: server.app.tenants} as ConstructorParameters<typeof WebhookHandler>[0];
    class Looker extends WebhookHandler {
      readonly topics = ['ping'];
      async handle(event: WebhookEvent): Promise<HandlerResult> {
        seen.push(await this.acapy(event.walletId)('GET', '/connections'));
        return {outcome: 'handled', summary: 'looked'};
      }
    }
    server.app.dispatcher.register(new Looker(deps));
    await webhook(server, alex.walletId, 'ping', {});
    expect(seen).toEqual([{results: []}]);
    expect(await logOf(alex.client)).toMatchObject([{outcome: 'HANDLED', summary: 'looked'}]);
  });
});

describe('ConnectionsHandler', () => {
  test('an active connection notifies a wallet with no open app, by name in its own log only', async () => {
    const server = await setup();
    const alex = await user(server, 'Alex');
    await alex.client.call(ADD_PUSH, {subscription: pushSubscription()});
    await webhook(server, alex.walletId, 'connections',
      {connection_id: 'c-1', state: 'active', their_label: 'Example University'});
    expect(server.pushes.map(push => push.payload)).toEqual([{topic: 'connections', state: 'active', recordId: 'c-1'}]);
    expect(await logOf(alex.client)).toMatchObject([{handler: 'ConnectionsHandler', outcome: 'HANDLED',
      summary: 'Connected to Example University'}]);
  });

  test('completed counts as active', async () => {
    const server = await setup();
    const alex = await user(server, 'Alex');
    await alex.client.call(ADD_PUSH, {subscription: pushSubscription()});
    await webhook(server, alex.walletId, 'connections', {connection_id: 'c-1', state: 'completed'});
    expect(server.pushes).toHaveLength(1);
    expect(await logOf(alex.client)).toMatchObject([{summary: 'Connection established'}]);
  });

  test('intermediate states are ignored and notify no one', async () => {
    const server = await setup();
    const alex = await user(server, 'Alex');
    await alex.client.call(ADD_PUSH, {subscription: pushSubscription()});
    await webhook(server, alex.walletId, 'connections', {connection_id: 'c-1', state: 'request'});
    expect(server.pushes).toEqual([]);
    expect(await logOf(alex.client)).toMatchObject([{outcome: 'IGNORED', summary: null}]);
  });

  test('a failed connection is logged as a warning, with its reason', async () => {
    const {logger, lines} = capturedLogger();
    const server = await setup({logger});
    const alex = await user(server, 'Alex');
    await webhook(server, alex.walletId, 'connections',
      {connection_id: 'c-1', state: 'abandoned', their_label: 'Acme', error_msg: 'Invitation expired'});
    expect(await logOf(alex.client)).toMatchObject([{outcome: 'HANDLED',
      summary: 'Connection to Acme failed: Invitation expired'}]);
    expect(lines).toContainEqual(expect.objectContaining({
      level: 40, msg: 'connection failed', connectionId: 'c-1', reason: 'Invitation expired'
    }));
  });
});

describe('webhook log', () => {
  test('each wallet sees only its own calls', async () => {
    const server = await setup();
    const alex = await user(server, 'Alex');
    const sam = await user(server, 'Sam');
    await webhook(server, alex.walletId, 'ping', {});
    await webhook(server, sam.walletId, 'keylist', {});
    expect((await logOf(alex.client)).map(e => e.topic)).toEqual(['ping']);
    expect((await logOf(sam.client)).map(e => e.topic)).toEqual(['keylist']);
  });

  test('reading the log needs a signed-in user', async () => {
    const server = await setup();
    const result = await createClient(server.app.handler).call(LOG);
    expect(result.errors![0]!.extensions!.code).toBe('UNAUTHENTICATED');
  });

  test('secret-looking fields are redacted from stored payloads; the rest is kept', async () => {
    const server = await setup();
    const alex = await user(server, 'Alex');
    await webhook(server, alex.walletId, 'connections', {
      connection_id: 'c-1', state: 'invitation', their_label: 'Acme', invitation_key: 'k1',
      invitation: {recipientKeys: ['k2'], routing_keys: ['k3'], label: 'Acme'},
      nested: [{jwt: 'eyJ', seed: 's', token: 't', ok: 1}]
    });
    const [entry] = await logOf(alex.client);
    expect(entry!.payload).toEqual({
      connection_id: 'c-1', state: 'invitation', their_label: 'Acme', invitation_key: '[redacted]',
      invitation: {recipientKeys: '[redacted]', routing_keys: '[redacted]', label: 'Acme'},
      nested: [{jwt: '[redacted]', seed: '[redacted]', token: '[redacted]', ok: 1}]
    });
    expect(JSON.stringify(entry)).not.toMatch(/"k1"|"k2"|eyJ/);
  });

  test('a large payload is cut short and marked', async () => {
    const server = await setup({webhookLog: {maxPayloadBytes: 100}});
    const alex = await user(server, 'Alex');
    await webhook(server, alex.walletId, 'present_proof_v2_0', {pres_ex_id: 'p-1', comment: 'x'.repeat(500)});
    const [entry] = await logOf(alex.client);
    expect(entry!.payloadTruncated).toBe(true);
    expect(typeof entry!.payload).toBe('string');
    expect((entry!.payload as string).length).toBeLessThanOrEqual(100);
  });

  test('newest first, with paging by entry ID', async () => {
    const server = await setup();
    const alex = await user(server, 'Alex');
    for(const id of ['m-1', 'm-2', 'm-3']) {
      await webhook(server, alex.walletId, 'basicmessages', {message_id: id});
    }
    const first = await logOf(alex.client, {limit: 2});
    expect(first.map(e => e.recordId)).toEqual(['m-3', 'm-2']);
    const next = await logOf(alex.client, {limit: 2, before: first.at(-1)!.id});
    expect(next.map(e => e.recordId)).toEqual(['m-1']);
  });

  test('old entries are pruned past the per-wallet limit', async () => {
    const server = await setup({webhookLog: {maxEntries: 3}});
    const alex = await user(server, 'Alex');
    for(let i = 1; i <= 56; i++) {
      await webhook(server, alex.walletId, 'basicmessages', {message_id: `m-${i}`});
    }
    const entries = await logOf(alex.client, {limit: 200});
    // Pruning runs once a wallet is 50 over, then trims back to the limit.
    expect(entries.length).toBeLessThanOrEqual(3 + 50);
    expect(entries[0]!.recordId).toBe('m-56');
    expect(entries.map(e => e.recordId)).not.toContain('m-1');
  });

  test('entries past retention are not returned', async () => {
    const server = await setup({webhookLog: {retentionMs: 50}});
    const alex = await user(server, 'Alex');
    await webhook(server, alex.walletId, 'ping', {});
    await new Promise(resolve => setTimeout(resolve, 120));
    expect(await logOf(alex.client)).toEqual([]);
  });

  test('clearing empties only the signed-in wallet\'s log', async () => {
    const server = await setup();
    const alex = await user(server, 'Alex');
    const sam = await user(server, 'Sam');
    await webhook(server, alex.walletId, 'ping', {});
    await webhook(server, sam.walletId, 'ping', {});
    expect((await alex.client.call(CLEAR)).data!.clearWebhookLog).toBe(true);
    expect(await logOf(alex.client)).toEqual([]);
    expect(await logOf(sam.client)).toHaveLength(1);
  });
});

describe('logger', () => {
  test('credentials and capability URLs are redacted, at the top level and one down', () => {
    const {logger, lines} = capturedLogger();
    logger.info({token: 't', walletKey: 'w', endpoint: 'https://push', nested: {privateKey: 'p', 'x-api-key': 'k'},
      walletId: 'wallet-1'}, 'test');
    expect(lines[0]).toMatchObject({token: '[redacted]', walletKey: '[redacted]', endpoint: '[redacted]',
      nested: {privateKey: '[redacted]', 'x-api-key': '[redacted]'}, walletId: 'wallet-1', msg: 'test'});
  });

  test('a rejected webhook is logged without its key', async () => {
    const {logger, lines} = capturedLogger();
    const server = await setup({logger});
    const response = await server.app.handler(new Request('http://localhost/webhooks/topic/connections/', {
      method: 'POST', headers: {'x-wallet-id': 'w-1', 'x-api-key': 'wrong-key'}, body: '{}'
    }));
    expect(response.status).toBe(401);
    expect(lines).toContainEqual(expect.objectContaining({level: 40, walletId: 'w-1', topic: 'connections'}));
    expect(JSON.stringify(lines)).not.toContain('wrong-key');
  });

  test('each handled webhook gets one info line with its outcome and duration, not its payload', async () => {
    const {logger, lines} = capturedLogger('info');
    const server = await setup({logger});
    const alex = await user(server, 'Alex');
    await webhook(server, alex.walletId, 'connections', {connection_id: 'c-1', state: 'request', their_label: 'Acme'});
    const line = lines.find(l => l.msg === 'webhook');
    expect(line).toMatchObject({walletId: alex.walletId, topic: 'connections', recordId: 'c-1', outcome: 'ignored',
      handler: 'ConnectionsHandler', state: 'request', durationMs: expect.any(Number)});
    expect(JSON.stringify(lines)).not.toContain('Acme');
  });
});
