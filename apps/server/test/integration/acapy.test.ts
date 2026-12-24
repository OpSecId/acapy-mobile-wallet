/**
 * Against the real dev agent ("pnpm acapy:up"): creates a tenant through
 * registration, uses its token, and checks that the agent's webhook reaches
 * that tenant's subscription through a real HTTP server, or its push
 * subscriptions (through a fake push service) when no app is open.
 */
import {createServer, type Server} from 'node:http';
import type {AddressInfo} from 'node:net';
import {createServerAdapter} from '@whatwg-node/server';
import {afterAll, beforeAll, expect, test} from 'vitest';
import {randomBytes} from 'node:crypto';
import {AcapyAdmin} from '../../src/acapy/AcapyAdmin';
import {createApp} from '../../src/app';
import {deriveVapidKeys} from '../../src/push/vapid';
import {generateStoreKey, openStore, type Store} from '../../src/store';
import {DOCS, register} from '../support/flows';
import {createClient, ORIGIN, RP_ID, sha256Hex, UNLIMITED} from '../support/harness';
import {SoftAuthenticator} from '../support/softAuthenticator';

function env(name: string): string {
  const value = process.env[name];
  if(!value) {
    throw new Error(`${name} is not set. Run "pnpm setup:env" and "pnpm acapy:up" first.`);
  }
  return value;
}

/** How the agent's container reaches this machine. */
const WEBHOOK_HOST = process.env.MOBILE_WALLET_TEST_WEBHOOK_HOST ?? 'host.docker.internal';

let server: Server;
let store: Store;
let app: ReturnType<typeof createApp>;
let admin: AcapyAdmin;

const ACCEPT = 'mutation AcceptInvitation($invitation: String!) { acceptInvitation(invitation: $invitation) { id label state } }';
const CONNECTIONS = 'query Connections { connections { id label state } }';
const ADD_PUSH = 'mutation AddPushSubscription($subscription: PushSubscriptionInput!) { ' +
  'addPushSubscription(subscription: $subscription) }';
const SEND = 'mutation SendMessage($connectionId: ID!, $content: String!) { ' +
  'sendMessage(connectionId: $connectionId, content: $content) { id status } }';
const MESSAGES = 'query Messages($connectionId: ID!) { messages(connectionId: $connectionId) { ' +
  'id direction content status } }';
const CREATE = 'mutation CreateInvitation { createInvitation { url invitationId } }';
const CONTACTS = 'query Contacts { connections { id label state invitationId } }';
const PUSH_ENDPOINT = 'https://push.test/integration';
const pushes: Array<{endpoint: string; payload: unknown}> = [];
const WALLET_EVENTS = DOCS.find(doc => doc.startsWith('subscription'))!;
const created: Array<{walletId: string; walletKey: string}> = [];

beforeAll(async () => {
  // Listen first: the webhook URL needs the port.
  let handler: (request: Request) => Promise<Response> | Response = () => new Response(null, {status: 503});
  server = createServer(createServerAdapter((request: Request) => handler(request)));
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const {port} = server.address() as AddressInfo;

  store = await openStore({uri: 'sqlite://:memory:', key: generateStoreKey()});
  app = createApp({
    persistedDocuments: Object.fromEntries([...DOCS, ACCEPT, CONNECTIONS, ADD_PUSH, SEND, MESSAGES, CREATE, CONTACTS]
      .map(doc => [sha256Hex(doc), doc])),
    store,
    auth: {rpId: RP_ID, rpName: 'Integration', origin: ORIGIN, sessionTtlMs: 60_000, ceremonyTtlMs: 60_000},
    registration: {rateLimits: UNLIMITED},
    acapy: {
      adminUrl: process.env.MOBILE_WALLET_ACAPY_ADMIN_URL ?? 'http://127.0.0.1:8020',
      adminApiKey: env('MOBILE_WALLET_ACAPY_ADMIN_API_KEY'),
      walletLabel: 'Integration Test'
    },
    webhooks: {secret: env('MOBILE_WALLET_WEBHOOK_SECRET'), baseUrl: `http://${WEBHOOK_HOST}:${port}`},
    push: {
      ...deriveVapidKeys(env('MOBILE_WALLET_WEBHOOK_SECRET')), subject: 'mailto:test@example.org', allowedHosts: ['push.test'],
      send: async ({endpoint}, payload) => {
        pushes.push({endpoint, payload: JSON.parse(payload)});
      }
    },
    secureCookies: false,
    // Short links are served by this server, and opened through the real fetcher.
    shortLinks: {baseUrl: `http://127.0.0.1:${port}`},
    links: {allowLocalhost: true}
  });
  handler = app.handler;
  admin = new AcapyAdmin({
    adminUrl: process.env.MOBILE_WALLET_ACAPY_ADMIN_URL ?? 'http://127.0.0.1:8020',
    apiKey: env('MOBILE_WALLET_ACAPY_ADMIN_API_KEY')
  });
});

/** Registers a wallet user and returns their client and session. */
async function walletUser(name: string) {
  const client = createClient(app.handler);
  const result = await register(client, new SoftAuthenticator(ORIGIN, RP_ID), name);
  expect(result.errors).toBeUndefined();
  const sessionToken = client.jar.get('cw_session')!;
  const session = (await app.auth.resolveSession(sessionToken))!;
  created.push({walletId: session.tenant.walletId, walletKey: session.tenant.walletKey});
  return {client, sessionToken, session};
}

/** Another subwallet on the same agent, standing in for an issuer. */
async function issuer(label: string) {
  const walletKey = randomBytes(32).toString('base64url');
  const {walletId, token} = await admin.createWallet({
    walletName: `integration-issuer-${randomBytes(6).toString('hex')}`, walletKey, label
  });
  created.push({walletId, walletKey});
  return {call: <T>(method: string, path: string, body?: unknown) => admin.tenant<T>(token, method, path, body)};
}

/** Reads events until one matches, or fails after the test timeout. */
async function waitFor(sub: Awaited<ReturnType<ReturnType<typeof createClient>['subscribe']>>,
  match: (event: {topic: string; state: string | null; recordId: string | null}) => boolean) {
  for(;;) {
    const event = (await sub.next())?.data?.walletEvents as {topic: string; state: string | null; recordId: string | null};
    if(!event) {
      throw new Error('The event stream ended.');
    }
    if(match(event)) {
      return event;
    }
  }
}

afterAll(async () => {
  for(const {walletId, walletKey} of created) {
    const adminUrl = process.env.MOBILE_WALLET_ACAPY_ADMIN_URL ?? 'http://127.0.0.1:8020';
    await fetch(new URL(`/multitenancy/wallet/${walletId}/remove`, adminUrl), {
      method: 'POST',
      headers: {'x-api-key': env('MOBILE_WALLET_ACAPY_ADMIN_API_KEY'), 'content-type': 'application/json'},
      body: JSON.stringify({wallet_key: walletKey})
    });
  }
  await new Promise(resolve => server?.close(resolve));
  await store?.close();
});

test('accepting an issuer\'s invitation link connects the wallet', async () => {
  const holder = await walletUser('Holder');
  const university = await issuer('Example University');
  const sub = await holder.client.subscribe(WALLET_EVENTS);
  try {
    const {invitation_url: url} = await university.call<{invitation_url: string}>('POST',
      '/out-of-band/create-invitation?auto_accept=true',
      {handshake_protocols: ['https://didcomm.org/didexchange/1.1']});

    const accepted = await holder.client.call(ACCEPT, {invitation: url});
    expect(accepted.errors).toBeUndefined();
    const connection = accepted.data!.acceptInvitation as {id: string; label: string};
    expect(connection.label).toBe('Example University');

    await waitFor(sub, event => event.topic === 'connections' && event.recordId === connection.id &&
      (event.state === 'active' || event.state === 'completed'));
    const list = await holder.client.call(CONNECTIONS);
    expect(list.data!.connections).toEqual([{id: connection.id, label: 'Example University', state: 'ACTIVE'}]);
  } finally {
    sub.close();
  }
});

test('a new tenant\'s invitation webhook reaches only that tenant\'s subscription', async () => {
  const client = createClient(app.handler);
  const result = await register(client, new SoftAuthenticator(ORIGIN, RP_ID), 'Integration');
  expect(result.errors).toBeUndefined();

  const sessionToken = client.jar.get('cw_session')!;
  const session = (await app.auth.resolveSession(sessionToken))!;
  created.push({walletId: session.tenant.walletId, walletKey: session.tenant.walletKey});

  const other = createClient(app.handler);
  await register(other, new SoftAuthenticator(ORIGIN, RP_ID), 'Other');
  const otherSession = (await app.auth.resolveSession(other.jar.get('cw_session')))!;
  created.push({walletId: otherSession.tenant.walletId, walletKey: otherSession.tenant.walletKey});

  const sub = await client.subscribe(DOCS.find(doc => doc.startsWith('subscription'))!);
  const otherSub = await other.subscribe(DOCS.find(doc => doc.startsWith('subscription'))!);
  try {
    const invitation = await app.tenants.call<{oob_id: string}>(session.tenant, session.tenantToken,
      token => app.auth.saveTenantToken(sessionToken, token),
      'POST', '/out-of-band/create-invitation', {handshake_protocols: ['https://didcomm.org/didexchange/1.1']});
    expect(invitation.oob_id).toBeTruthy();

    let event;
    do {
      event = (await sub.next())?.data?.walletEvents as {topic: string; recordId: string | null} | undefined;
    } while(event && event.topic !== 'out_of_band');
    expect(event).toMatchObject({topic: 'out_of_band', recordId: invitation.oob_id});

    // The other tenant's stream gets nothing: race it against a short wait.
    const nothing = await Promise.race([
      otherSub.next().then(() => 'event'),
      new Promise(resolve => setTimeout(() => resolve('quiet'), 1500))
    ]);
    expect(nothing).toBe('quiet');
  } finally {
    sub.close();
    otherSub.close();
  }
});

test('with no app open, a new connection reaches the wallet\'s push subscription', async () => {
  const holder = await walletUser('Push Holder');
  const university = await issuer('Push University');
  const added = await holder.client.call(ADD_PUSH, {subscription: {
    endpoint: PUSH_ENDPOINT,
    p256dh: Buffer.concat([Buffer.from([4]), randomBytes(64)]).toString('base64url'),
    auth: randomBytes(16).toString('base64url')
  }});
  expect(added.errors).toBeUndefined();

  const {invitation_url: url} = await university.call<{invitation_url: string}>('POST',
    '/out-of-band/create-invitation?auto_accept=true',
    {handshake_protocols: ['https://didcomm.org/didexchange/1.1']});
  const accepted = await holder.client.call(ACCEPT, {invitation: url});
  const connection = accepted.data!.acceptInvitation as {id: string};

  await expect.poll(() => pushes.filter(push => push.endpoint === PUSH_ENDPOINT), {timeout: 10_000})
    .toContainEqual({endpoint: PUSH_ENDPOINT, payload: {
      topic: 'connections', state: expect.stringMatching(/^(active|completed)$/), recordId: connection.id
    }});
});

test('two wallets on this server exchange basic messages through the agent', async () => {
  const alex = await walletUser('Alex Messages');
  const sam = await walletUser('Sam Messages');
  const alexEvents = await alex.client.subscribe(WALLET_EVENTS);
  const samEvents = await sam.client.subscribe(WALLET_EVENTS);
  try {
    const {invitation_url: url} = await app.tenants.call<{invitation_url: string}>(alex.session.tenant,
      alex.session.tenantToken, token => app.auth.saveTenantToken(alex.sessionToken, token),
      'POST', '/out-of-band/create-invitation?auto_accept=true',
      {handshake_protocols: ['https://didcomm.org/didexchange/1.1']});
    const accepted = await sam.client.call(ACCEPT, {invitation: url});
    expect(accepted.errors).toBeUndefined();
    const samConnection = (accepted.data!.acceptInvitation as {id: string}).id;
    const ready = (event: {topic: string; state: string | null}) =>
      event.topic === 'connections' && (event.state === 'active' || event.state === 'completed');
    await waitFor(samEvents, event => ready(event) && event.recordId === samConnection);
    const alexConnection = (await waitFor(alexEvents, ready)).recordId!;

    const sent = await sam.client.call(SEND, {connectionId: samConnection, content: 'Hello from Sam'});
    expect(sent.data!.sendMessage).toMatchObject({status: 'PENDING'});
    await waitFor(alexEvents, event => event.topic === 'basicmessages' && event.state === 'received');
    const alexMessages = await alex.client.call(MESSAGES, {connectionId: alexConnection});
    expect(alexMessages.data!.messages).toEqual([expect.objectContaining({
      direction: 'RECEIVED', content: 'Hello from Sam', status: 'RECEIVED'
    })]);

    await alex.client.call(SEND, {connectionId: alexConnection, content: 'Hi Sam'});
    await waitFor(samEvents, event => event.topic === 'basicmessages' && event.state === 'received');
    const samMessages = await sam.client.call(MESSAGES, {connectionId: samConnection});
    expect((samMessages.data!.messages as Array<{direction: string; content: string; status: string}>)
      .map(({direction, content, status}) => ({direction, content, status}))).toEqual([
      {direction: 'RECEIVED', content: 'Hi Sam', status: 'RECEIVED'},
      {direction: 'SENT', content: 'Hello from Sam', status: 'SENT'}
    ]);
  } finally {
    alexEvents.close();
    samEvents.close();
  }
});

test('a wallet scans another wallet\'s code: its short link connects them under their account names', async () => {
  const alex = await walletUser('Alex Contacts');
  const sam = await walletUser('Sam Contacts');
  const alexEvents = await alex.client.subscribe(WALLET_EVENTS);
  const samEvents = await sam.client.subscribe(WALLET_EVENTS);
  try {
    const created = await alex.client.call(CREATE);
    expect(created.errors).toBeUndefined();
    const code = created.data!.createInvitation as {url: string; invitationId: string};
    expect(code.url).toMatch(/\/oob\/[A-Za-z0-9_-]+$/);

    const accepted = await sam.client.call(ACCEPT, {invitation: code.url});
    expect(accepted.errors).toBeUndefined();
    const samConnection = (accepted.data!.acceptInvitation as {id: string}).id;
    const ready = (event: {topic: string; state: string | null}) =>
      event.topic === 'connections' && (event.state === 'active' || event.state === 'completed');
    await waitFor(samEvents, event => ready(event) && event.recordId === samConnection);
    const alexConnection = (await waitFor(alexEvents, ready)).recordId!;

    const alexContacts = (await alex.client.call(CONTACTS)).data!.connections as Array<Record<string, unknown>>;
    expect(alexContacts).toEqual([expect.objectContaining({
      id: alexConnection, label: 'Sam Contacts', invitationId: code.invitationId
    })]);
    const samContacts = (await sam.client.call(CONTACTS)).data!.connections as Array<Record<string, unknown>>;
    expect(samContacts).toEqual([expect.objectContaining({id: samConnection, label: 'Alex Contacts'})]);
  } finally {
    alexEvents.close();
    samEvents.close();
  }
});
