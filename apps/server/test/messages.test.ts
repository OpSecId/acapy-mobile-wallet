import {randomBytes, randomUUID} from 'node:crypto';
import {afterEach, describe, expect, test} from 'vitest';
import {tenantWebhookKey} from '../src/events/webhooks';
import {createClient, ORIGIN, PUSH_HOST, RP_ID, startServer, WEBHOOK_SECRET} from './support/harness';
import {DOCS, register, WALLET_EVENTS} from './support/flows';
import {SoftAuthenticator} from './support/softAuthenticator';

const MESSAGE_FIELDS = 'id connectionId direction content status createdAt sentAt';
const MESSAGES = `query Messages($connectionId: ID!, $limit: Int, $before: ID) { messages(connectionId: $connectionId, ` +
  `limit: $limit, before: $before) { ${MESSAGE_FIELDS} } }`;
const CONVERSATIONS = 'query Conversations { conversations { connectionId preview lastMessageId lastDirection ' +
  'lastStatus lastMessageAt unreadCount } }';
const SEND = `mutation SendMessage($connectionId: ID!, $content: String!) { sendMessage(connectionId: $connectionId, ` +
  `content: $content) { ${MESSAGE_FIELDS} } }`;
const RETRY = `mutation RetryMessage($id: ID!) { retryMessage(id: $id) { ${MESSAGE_FIELDS} } }`;
const MARK_READ = 'mutation MarkRead($connectionId: ID!) { markConversationRead(connectionId: $connectionId) }';
const REMOVE = 'mutation RemoveConnection($id: ID!) { removeConnection(id: $id) }';
const LOG = 'query WebhookLog { webhookLog { topic outcome payload } }';
const ADD_PUSH = 'mutation AddPushSubscription($subscription: PushSubscriptionInput!) { ' +
  'addPushSubscription(subscription: $subscription) }';
const MESSAGE_DOCS = [...DOCS, MESSAGES, CONVERSATIONS, SEND, RETRY, MARK_READ, REMOVE, LOG, ADD_PUSH];

type Message = {id: string; connectionId: string; direction: string; content: string; status: string;
  createdAt: string; sentAt: string | null};
type Conversation = {connectionId: string; preview: string; lastMessageId: string; lastDirection: string;
  lastStatus: string; lastMessageAt: string; unreadCount: number};

let cleanup: Array<() => unknown> = [];
afterEach(async () => {
  for(const fn of cleanup.reverse()) {
    await fn();
  }
  cleanup = [];
});

async function setup(retryDelaysMs = [20, 20]) {
  const server = await startServer(MESSAGE_DOCS, {messageSender: {retryDelaysMs}});
  cleanup.push(async () => {
    server.app.sender.stop();
    await server.app.sender.drain();
    await server.store.close();
  });
  return server;
}

type Server = Awaited<ReturnType<typeof setup>>;

async function user(server: Server, name: string) {
  const client = createClient(server.app.handler);
  const result = await register(client, new SoftAuthenticator(ORIGIN, RP_ID), name);
  const {id} = result.data!.finishRegistration as {id: string};
  const tenant = await server.app.tenants.forAccount(id);
  const walletId = tenant!.walletId;
  const wallet = server.acapy.wallets.get(walletId)!;
  /** Adds a connection in the fake agent. */
  const connect = (state = 'active') => {
    const connectionId = randomUUID();
    wallet.connections.set(connectionId, {connection_id: connectionId, state, their_label: 'Example University'});
    return connectionId;
  };
  return {client, walletId, wallet, connect};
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

const incoming = (connectionId: string, content: string, messageId: string = randomUUID()) => ({
  connection_id: connectionId, message_id: messageId, content, state: 'received', sent_time: '2026-12-23T20:00:00Z'
});

async function messagesOf(client: ReturnType<typeof createClient>, connectionId: string,
  page: {limit?: number; before?: string} = {}) {
  const result = await client.call(MESSAGES, {connectionId, ...page});
  expect(result.errors).toBeUndefined();
  return result.data!.messages as Message[];
}

async function conversationsOf(client: ReturnType<typeof createClient>) {
  const result = await client.call(CONVERSATIONS);
  expect(result.errors).toBeUndefined();
  return result.data!.conversations as Conversation[];
}

async function send(client: ReturnType<typeof createClient>, connectionId: string, content: string) {
  const result = await client.call(SEND, {connectionId, content});
  expect(result.errors).toBeUndefined();
  return result.data!.sendMessage as Message;
}

/** Waits until `check` passes: for retries, which drain() does not wait for. */
async function until(check: () => unknown | Promise<unknown>, timeoutMs = 2000) {
  const deadline = Date.now() + timeoutMs;
  for(;;) {
    try {
      await check();
      return;
    } catch(error) {
      if(Date.now() > deadline) {
        throw error;
      }
      await new Promise(resolve => setTimeout(resolve, 10));
    }
  }
}

const code = (result: {errors?: Array<{extensions?: {code?: string}}>}) => result.errors?.[0]?.extensions?.code;

describe('receiving basic messages', () => {
  test('a message is stored, counted as unread and reaches the open app live', async () => {
    const server = await setup();
    const alex = await user(server, 'Alex');
    const connectionId = alex.connect();
    const events = await alex.client.subscribe(WALLET_EVENTS);
    cleanup.push(events.close);
    await webhook(server, alex.walletId, 'basicmessages', incoming(connectionId, 'Your transcript is ready.', 'm-1'));

    expect((await events.next())!.data!.walletEvents).toMatchObject({topic: 'basicmessages', recordId: 'm-1'});
    const [message] = await messagesOf(alex.client, connectionId);
    expect(message).toMatchObject({
      id: 'r:m-1', connectionId, direction: 'RECEIVED', content: 'Your transcript is ready.', status: 'RECEIVED',
      sentAt: '2026-12-23T20:00:00.000Z'
    });
    expect(await conversationsOf(alex.client)).toEqual([expect.objectContaining({
      connectionId, preview: 'Your transcript is ready.', lastMessageId: 'r:m-1', lastDirection: 'RECEIVED',
      unreadCount: 1
    })]);
    expect(server.pushes).toEqual([]); // the app is open
  });

  test('with no app open, the push says a message came, never what it says', async () => {
    const server = await setup();
    const alex = await user(server, 'Alex');
    const connectionId = alex.connect();
    const subscription = {
      endpoint: `https://${PUSH_HOST}/${randomBytes(8).toString('hex')}`,
      p256dh: Buffer.concat([Buffer.from([0x04]), randomBytes(64)]).toString('base64url'),
      auth: randomBytes(16).toString('base64url')
    };
    await alex.client.call(ADD_PUSH, {subscription});
    await webhook(server, alex.walletId, 'basicmessages', incoming(connectionId, 'secret words', 'm-1'));
    expect(server.pushes.map(push => push.payload)).toEqual([{topic: 'basicmessages', state: 'received', recordId: 'm-1'}]);
    expect(JSON.stringify(server.pushes)).not.toContain('secret words');
  });

  test('a webhook sent again is stored once', async () => {
    const server = await setup();
    const alex = await user(server, 'Alex');
    const connectionId = alex.connect();
    await webhook(server, alex.walletId, 'basicmessages', incoming(connectionId, 'Hello', 'm-1'));
    await webhook(server, alex.walletId, 'basicmessages', incoming(connectionId, 'Hello', 'm-1'));
    expect(await messagesOf(alex.client, connectionId)).toHaveLength(1);
    expect((await conversationsOf(alex.client))[0]!.unreadCount).toBe(1);
    const log = (await alex.client.call(LOG)).data!.webhookLog as Array<{outcome: string}>;
    expect(log.map(entry => entry.outcome)).toEqual(['IGNORED', 'HANDLED']);
  });

  test('the webhook log never keeps the message text', async () => {
    const server = await setup();
    const alex = await user(server, 'Alex');
    await webhook(server, alex.walletId, 'basicmessages', incoming(alex.connect(), 'secret words', 'm-1'));
    const [entry] = (await alex.client.call(LOG)).data!.webhookLog as Array<{payload: Record<string, unknown>}>;
    expect(entry!.payload).toMatchObject({message_id: 'm-1', content: '[redacted]'});
  });

  test('payloads that are not a received message are ignored', async () => {
    const server = await setup();
    const alex = await user(server, 'Alex');
    const connectionId = alex.connect();
    await webhook(server, alex.walletId, 'basicmessages', {...incoming(connectionId, 'x'), state: 'sent'});
    await webhook(server, alex.walletId, 'basicmessages', {message_id: 'm-2', content: 'no connection'});
    expect(await conversationsOf(alex.client)).toEqual([]);
  });

  test('pages newest first, and marking read clears the unread count', async () => {
    const server = await setup();
    const alex = await user(server, 'Alex');
    const connectionId = alex.connect();
    for(const n of [1, 2, 3, 4, 5]) {
      await webhook(server, alex.walletId, 'basicmessages', incoming(connectionId, `message ${n}`, `m-${n}`));
    }
    const first = await messagesOf(alex.client, connectionId, {limit: 2});
    expect(first.map(m => m.content)).toEqual(['message 5', 'message 4']);
    const next = await messagesOf(alex.client, connectionId, {limit: 2, before: first[1]!.id});
    expect(next.map(m => m.content)).toEqual(['message 3', 'message 2']);
    expect((await conversationsOf(alex.client))[0]).toMatchObject({preview: 'message 5', unreadCount: 5});
    expect((await alex.client.call(MARK_READ, {connectionId})).data!.markConversationRead).toBe(true);
    expect((await conversationsOf(alex.client))[0]!.unreadCount).toBe(0);
    expect((await alex.client.call(MARK_READ, {connectionId: 'nope'})).data!.markConversationRead).toBe(false);
  });

  test('conversations come most recent first, with long messages cut short in the preview', async () => {
    const server = await setup();
    const alex = await user(server, 'Alex');
    const older = alex.connect();
    const newer = alex.connect();
    await webhook(server, alex.walletId, 'basicmessages', incoming(older, 'first'));
    await webhook(server, alex.walletId, 'basicmessages', incoming(newer, 'y'.repeat(500)));
    const conversations = await conversationsOf(alex.client);
    expect(conversations.map(c => c.connectionId)).toEqual([newer, older]);
    expect(conversations[0]!.preview).toHaveLength(140);
    expect(conversations[0]!.preview.endsWith('…')).toBe(true);
  });
});

describe('sending basic messages', () => {
  test('a message is pending at once, then sent, and the app hears about it', async () => {
    const server = await setup();
    const alex = await user(server, 'Alex');
    const connectionId = alex.connect();
    const events = await alex.client.subscribe(WALLET_EVENTS);
    cleanup.push(events.close);
    const message = await send(alex.client, connectionId, 'Thanks!');
    expect(message).toMatchObject({direction: 'SENT', content: 'Thanks!', status: 'PENDING', sentAt: null});
    await server.app.sender.drain();
    expect(alex.wallet.sent).toEqual([{connectionId, content: 'Thanks!'}]);
    expect((await events.next())!.data!.walletEvents).toMatchObject({
      topic: 'basicmessages', state: 'sent', recordId: message.id
    });
    const [stored] = await messagesOf(alex.client, connectionId);
    expect(stored).toMatchObject({id: message.id, status: 'SENT'});
    expect(stored!.sentAt).not.toBeNull();
    expect((await conversationsOf(alex.client))[0]).toMatchObject({
      lastMessageId: message.id, lastDirection: 'SENT', lastStatus: 'SENT', unreadCount: 0
    });
  });

  test('messages to one connection go out in the order they were written', async () => {
    const server = await setup();
    const alex = await user(server, 'Alex');
    const connectionId = alex.connect();
    for(const n of [1, 2, 3, 4]) {
      await send(alex.client, connectionId, `message ${n}`);
    }
    await server.app.sender.drain();
    expect(alex.wallet.sent.map(s => s.content)).toEqual(['message 1', 'message 2', 'message 3', 'message 4']);
  });

  test('a connection that is not ready yet is retried, and later messages wait behind it', async () => {
    const server = await setup([30, 30, 30]);
    const alex = await user(server, 'Alex');
    const connectionId = alex.connect('request');
    const other = alex.connect();
    await send(alex.client, connectionId, 'first');
    await send(alex.client, connectionId, 'second');
    await send(alex.client, other, 'elsewhere');
    await server.app.sender.drain();
    // ACA-Py would have dropped it silently: nothing was handed over yet, except to the ready connection.
    expect(alex.wallet.sent.map(s => s.content)).toEqual(['elsewhere']);
    alex.wallet.connections.get(connectionId)!.state = 'active';
    await until(() => expect(alex.wallet.sent.map(s => s.content)).toEqual(['elsewhere', 'first', 'second']));
  });

  test('after its retries, a message fails; retrying sends it', async () => {
    const server = await setup([10, 10]);
    const alex = await user(server, 'Alex');
    const connectionId = alex.connect();
    server.acapy.failing.add(`POST /connections/${connectionId}/send-message`);
    const message = await send(alex.client, connectionId, 'Hello');
    await until(async () => expect((await messagesOf(alex.client, connectionId))[0]!.status).toBe('FAILED'));
    expect((await conversationsOf(alex.client))[0]!.lastStatus).toBe('FAILED');

    server.acapy.failing.clear();
    const retried = await alex.client.call(RETRY, {id: message.id});
    expect(retried.data!.retryMessage).toMatchObject({status: 'PENDING'});
    await server.app.sender.drain();
    expect((await messagesOf(alex.client, connectionId))[0]!.status).toBe('SENT');
    expect(alex.wallet.sent).toEqual([{connectionId, content: 'Hello'}]);
    expect(code(await alex.client.call(RETRY, {id: message.id}))).toBe('BAD_USER_INPUT');
  });

  test('a connection deleted in the agent fails the message at once, without retries', async () => {
    const server = await setup([60_000]);
    const alex = await user(server, 'Alex');
    const connectionId = alex.connect();
    await server.app.sender.drain();
    const message = await server.app.messages.compose(alex.walletId, connectionId, 'Hello');
    alex.wallet.connections.delete(connectionId);
    server.app.sender.enqueue(message);
    await server.app.sender.drain();
    expect(await server.app.messages.get(alex.walletId, message.id)).toMatchObject({status: 'failed', attempts: 1});
  });

  test('pending messages are sent again after a restart', async () => {
    const server = await setup();
    const alex = await user(server, 'Alex');
    const connectionId = alex.connect();
    // Written, but the server stopped before sending it.
    await server.app.messages.compose(alex.walletId, connectionId, 'before the restart');
    expect(await server.app.sender.resume()).toBe(1);
    await server.app.sender.drain();
    expect(alex.wallet.sent).toEqual([{connectionId, content: 'before the restart'}]);
    expect(await server.app.sender.resume()).toBe(0);
  });

  test('a message queued twice, as by a second resume, is sent once', async () => {
    const server = await setup([60_000]);
    const alex = await user(server, 'Alex');
    const connectionId = alex.connect('request');
    await send(alex.client, connectionId, 'once');
    await server.app.sender.drain();
    expect(await server.app.sender.resume()).toBe(1); // still pending, waiting for its retry
    alex.wallet.connections.get(connectionId)!.state = 'active';
    server.app.sender.forget(alex.walletId, connectionId);
    await server.app.sender.resume();
    await server.app.sender.resume();
    await server.app.sender.drain();
    expect(alex.wallet.sent).toEqual([{connectionId, content: 'once'}]);
  });

  test('empty, too long, unknown connection and signed out are refused', async () => {
    const server = await setup();
    const alex = await user(server, 'Alex');
    const connectionId = alex.connect();
    expect(code(await alex.client.call(SEND, {connectionId, content: '   '}))).toBe('BAD_USER_INPUT');
    expect(code(await alex.client.call(SEND, {connectionId, content: 'x'.repeat(2001)}))).toBe('BAD_USER_INPUT');
    expect(code(await alex.client.call(SEND, {connectionId, content: 'x'.repeat(2000)}))).toBeUndefined();
    expect(code(await alex.client.call(SEND, {connectionId: randomUUID(), content: 'Hi'}))).toBe('NOT_FOUND');
    const anonymous = createClient(server.app.handler);
    expect(code(await anonymous.call(SEND, {connectionId, content: 'Hi'}))).toBe('UNAUTHENTICATED');
    expect(code(await anonymous.call(CONVERSATIONS))).toBe('UNAUTHENTICATED');
  });
});

describe('tenants and deleting connections', () => {
  test('a wallet sees and sends only on its own connections', async () => {
    const server = await setup();
    const alex = await user(server, 'Alex');
    const sam = await user(server, 'Sam');
    const connectionId = alex.connect();
    await webhook(server, alex.walletId, 'basicmessages', incoming(connectionId, 'for Alex', 'm-1'));
    const sent = await send(alex.client, connectionId, 'from Alex');
    await server.app.sender.drain();

    expect(await conversationsOf(sam.client)).toEqual([]);
    expect(await messagesOf(sam.client, connectionId)).toEqual([]);
    expect(code(await sam.client.call(SEND, {connectionId, content: 'Hi'}))).toBe('NOT_FOUND');
    expect(code(await sam.client.call(RETRY, {id: sent.id}))).toBe('NOT_FOUND');
    expect(await sam.client.call(MARK_READ, {connectionId})).toMatchObject({data: {markConversationRead: false}});
    // The same message ID in another wallet is another message.
    const samConnection = sam.connect();
    await webhook(server, sam.walletId, 'basicmessages', incoming(samConnection, 'for Sam', 'm-1'));
    expect(await messagesOf(sam.client, samConnection)).toHaveLength(1);
  });

  test('removing a connection deletes its messages and stops its queue', async () => {
    const server = await setup([60_000]);
    const alex = await user(server, 'Alex');
    const connectionId = alex.connect('request');
    const kept = alex.connect();
    await webhook(server, alex.walletId, 'basicmessages', incoming(connectionId, 'bye'));
    await webhook(server, alex.walletId, 'basicmessages', incoming(kept, 'stays'));
    await send(alex.client, connectionId, 'waiting for a retry');
    await server.app.sender.drain();

    expect((await alex.client.call(REMOVE, {id: connectionId})).data!.removeConnection).toBe(true);
    expect(await messagesOf(alex.client, connectionId)).toEqual([]);
    expect((await conversationsOf(alex.client)).map(c => c.connectionId)).toEqual([kept]);
    expect(await server.app.messages.pending()).toEqual([]);
  });

  test('a connection deleted in the agent, by its webhook, takes its messages too', async () => {
    const server = await setup();
    const alex = await user(server, 'Alex');
    const connectionId = alex.connect();
    await webhook(server, alex.walletId, 'basicmessages', incoming(connectionId, 'bye'));
    await webhook(server, alex.walletId, 'connections', {connection_id: connectionId, state: 'deleted'});
    expect(await conversationsOf(alex.client)).toEqual([]);
    expect(await messagesOf(alex.client, connectionId)).toEqual([]);
  });
});
