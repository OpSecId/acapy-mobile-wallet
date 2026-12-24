import {createECDH, randomBytes} from 'node:crypto';
import {createServer} from 'node:http';
import type {AddressInfo} from 'node:net';
import {createServerAdapter} from '@whatwg-node/server';
import {afterEach, describe, expect, test} from 'vitest';
import {getVapidHeaders} from 'web-push';
import {CSRF_HEADER} from '../src/app';
import {tenantWebhookKey} from '../src/events/webhooks';
import {DEFAULT_PUSH_HOSTS} from '../src/push/PushService';
import {shouldNotify} from '../src/push/rules';
import {deriveVapidKeys, vapidSubject} from '../src/push/vapid';
import {createClient, ORIGIN, PUSH_HOST, RP_ID, sha256Hex, startServer, WEBHOOK_SECRET} from './support/harness';
import {DOCS, register, SIGN_OUT, WALLET_EVENTS} from './support/flows';
import {SoftAuthenticator} from './support/softAuthenticator';

const PUSH_KEY = 'query PushPublicKey { pushPublicKey }';
const ADD_PUSH = 'mutation AddPushSubscription($subscription: PushSubscriptionInput!) { ' +
  'addPushSubscription(subscription: $subscription) }';
const REMOVE_PUSH = 'mutation RemovePushSubscription($endpoint: String!) { removePushSubscription(endpoint: $endpoint) }';
const PUSH_DOCS = [...DOCS, PUSH_KEY, ADD_PUSH, REMOVE_PUSH];

let cleanup: Array<() => unknown> = [];
afterEach(async () => {
  for(const fn of cleanup.reverse()) {
    await fn();
  }
  cleanup = [];
});

async function setup(options: Parameters<typeof startServer>[1] = {}) {
  const server = await startServer(PUSH_DOCS, options);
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

/** A browser subscription as PushSubscription.toJSON() gives it, flattened. */
function subscription(endpoint = `https://${PUSH_HOST}/${randomBytes(8).toString('hex')}`) {
  return {
    endpoint,
    p256dh: Buffer.concat([Buffer.from([0x04]), randomBytes(64)]).toString('base64url'),
    auth: randomBytes(16).toString('base64url')
  };
}

function webhook(server: Server, walletId: string, topic: string, body: unknown) {
  return server.app.handler(new Request(`http://localhost/webhooks/topic/${topic}/`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-wallet-id': walletId,
      'x-api-key': tenantWebhookKey(WEBHOOK_SECRET, walletId)
    },
    body: JSON.stringify(body)
  }));
}

const ACTIVE = {connection_id: 'conn-1', state: 'active', their_label: 'Example University'};

describe('VAPID keys', () => {
  test('the same secret always gives the same key pair', () => {
    expect(deriveVapidKeys('secret-a')).toEqual(deriveVapidKeys('secret-a'));
    expect(deriveVapidKeys('secret-a').privateKey).not.toBe(deriveVapidKeys('secret-b').privateKey);
  });

  test('the public key belongs to the private key, and web-push accepts both', () => {
    const keys = deriveVapidKeys('secret-a');
    const ecdh = createECDH('prime256v1');
    ecdh.setPrivateKey(Buffer.from(keys.privateKey, 'base64url'));
    expect(ecdh.getPublicKey().toString('base64url')).toBe(keys.publicKey);
    expect(Buffer.from(keys.publicKey, 'base64url')).toHaveLength(65);
    const headers = getVapidHeaders('https://push.test', 'mailto:test@example.org', keys.publicKey,
      keys.privateKey, 'aes128gcm');
    expect(headers.Authorization).toMatch(/^vapid t=.+, k=/);
  });

  test('the private key is not the webhook secret or its webhook key', () => {
    const {privateKey} = deriveVapidKeys(WEBHOOK_SECRET);
    expect(privateKey).not.toBe(Buffer.from(WEBHOOK_SECRET).toString('base64url'));
    expect(privateKey).not.toBe(tenantWebhookKey(WEBHOOK_SECRET, 'wallet'));
  });

  test('the subject is the setting, else a public https origin, else a placeholder', () => {
    expect(vapidSubject('mailto:ops@example.com', 'https://wallet.example')).toBe('mailto:ops@example.com');
    expect(vapidSubject(undefined, 'https://wallet.example/app')).toBe('https://wallet.example');
    expect(vapidSubject(undefined, 'http://localhost:5173')).toBe('mailto:wallet-admin@example.org');
    expect(vapidSubject(undefined, 'https://localhost:5173')).toBe('mailto:wallet-admin@example.org');
  });
});

describe('push rules', () => {
  test('a connection that becomes usable is worth a notification', () => {
    expect(shouldNotify({topic: 'connections', state: 'active'})).toBe(true);
    expect(shouldNotify({topic: 'connections', state: 'completed'})).toBe(true);
  });

  test('intermediate states and other topics are not', () => {
    expect(shouldNotify({topic: 'connections', state: 'request'})).toBe(false);
    expect(shouldNotify({topic: 'connections', state: null})).toBe(false);
    expect(shouldNotify({topic: 'out_of_band', state: 'done'})).toBe(false);
  });
});

describe('push subscriptions', () => {
  test('the VAPID public key is served', async () => {
    const server = await setup();
    const result = await createClient(server.app.handler).call(PUSH_KEY);
    expect(result.data!.pushPublicKey).toBe(server.app.push.publicKey);
  });

  test('saving or removing a subscription needs a signed-in user', async () => {
    const server = await setup();
    const client = createClient(server.app.handler);
    const added = await client.call(ADD_PUSH, {subscription: subscription()});
    expect(added.errors![0]!.extensions!.code).toBe('UNAUTHENTICATED');
    const removed = await client.call(REMOVE_PUSH, {endpoint: `https://${PUSH_HOST}/x`});
    expect(removed.errors![0]!.extensions!.code).toBe('UNAUTHENTICATED');
  });

  test.each([
    ['an http endpoint', {endpoint: `http://${PUSH_HOST}/a`}],
    ['an endpoint that is not a URL', {endpoint: 'not a url'}],
    ['an endpoint at an unknown host', {endpoint: 'https://internal.example/a'}],
    ['an endpoint with credentials', {endpoint: `https://user:pass@${PUSH_HOST}/a`}],
    ['a short public key', {p256dh: randomBytes(33).toString('base64url')}],
    ['a compressed public key', {p256dh: Buffer.concat([Buffer.from([0x02]), randomBytes(64)]).toString('base64url')}],
    ['a short auth secret', {auth: randomBytes(8).toString('base64url')}]
  ])('rejects %s', async (_name, change) => {
    const server = await setup();
    const alex = await user(server, 'Alex');
    const result = await alex.client.call(ADD_PUSH, {subscription: {...subscription(), ...change}});
    expect(result.errors![0]!.extensions!.code).toBe('BAD_USER_INPUT');
    expect(await server.app.push.forWallet(alex.walletId)).toEqual([]);
  });

  test('the default hosts are the major browsers\' push services', () => {
    expect(DEFAULT_PUSH_HOSTS).toEqual(
      ['fcm.googleapis.com', '.push.services.mozilla.com', '.push.apple.com', '.notify.windows.com']);
  });

  test('a browser\'s endpoint belongs to the last account that saved it', async () => {
    const server = await setup();
    const alex = await user(server, 'Alex');
    const sam = await user(server, 'Sam');
    const sub = subscription();
    await alex.client.call(ADD_PUSH, {subscription: sub});
    await sam.client.call(ADD_PUSH, {subscription: sub});
    expect(await server.app.push.forWallet(alex.walletId)).toEqual([]);
    expect(await server.app.push.forWallet(sam.walletId)).toMatchObject([{endpoint: sub.endpoint}]);
  });

  test('an account removes only its own subscriptions', async () => {
    const server = await setup();
    const alex = await user(server, 'Alex');
    const sam = await user(server, 'Sam');
    const sub = subscription();
    await alex.client.call(ADD_PUSH, {subscription: sub});

    const bySam = await sam.client.call(REMOVE_PUSH, {endpoint: sub.endpoint});
    expect(bySam.data!.removePushSubscription).toBe(false);
    expect(await server.app.push.forWallet(alex.walletId)).toHaveLength(1);

    const byAlex = await alex.client.call(REMOVE_PUSH, {endpoint: sub.endpoint});
    expect(byAlex.data!.removePushSubscription).toBe(true);
    expect(await server.app.push.forWallet(alex.walletId)).toEqual([]);
  });

  test('subscriptions stay after sign-out until the app removes them', async () => {
    const server = await setup();
    const alex = await user(server, 'Alex');
    await alex.client.call(ADD_PUSH, {subscription: subscription()});
    await alex.client.call(SIGN_OUT);
    expect(await server.app.push.forWallet(alex.walletId)).toHaveLength(1);
  });
});

describe('push delivery', () => {
  test('with no app open, a notifying event goes to every subscription, naming the event only', async () => {
    const server = await setup();
    const alex = await user(server, 'Alex');
    const phone = subscription();
    const laptop = subscription();
    await alex.client.call(ADD_PUSH, {subscription: phone});
    await alex.client.call(ADD_PUSH, {subscription: laptop});

    expect((await webhook(server, alex.walletId, 'connections', ACTIVE)).status).toBe(204);
    await server.app.push.drain();

    const payload = {topic: 'connections', state: 'active', recordId: 'conn-1'};
    expect(server.pushes).toHaveLength(2);
    expect(server.pushes).toEqual(expect.arrayContaining([
      {endpoint: phone.endpoint, payload}, {endpoint: laptop.endpoint, payload}
    ]));
    expect(JSON.stringify(server.pushes)).not.toMatch(/Example University/);
  });

  test('other events are not pushed', async () => {
    const server = await setup();
    const alex = await user(server, 'Alex');
    await alex.client.call(ADD_PUSH, {subscription: subscription()});
    await webhook(server, alex.walletId, 'connections', {...ACTIVE, state: 'request'});
    await webhook(server, alex.walletId, 'out_of_band', {oob_id: 'oob-1', state: 'done'});
    await server.app.push.drain();
    expect(server.pushes).toEqual([]);
  });

  test('nothing is pushed while an app is open; once it closes, pushes resume', async () => {
    const server = await setup();
    const alex = await user(server, 'Alex');
    await alex.client.call(ADD_PUSH, {subscription: subscription()});

    const open = await alex.client.subscribe(WALLET_EVENTS);
    await webhook(server, alex.walletId, 'connections', ACTIVE);
    expect((await open.next())!.data!.walletEvents).toMatchObject({topic: 'connections', state: 'active'});
    await server.app.push.drain();
    expect(server.pushes).toEqual([]);

    open.close();
    await expect.poll(async () => {
      await webhook(server, alex.walletId, 'connections', {...ACTIVE, connection_id: 'conn-2'});
      await server.app.push.drain();
      return server.pushes.length;
    }).toBeGreaterThan(0);
  });

  test('an app whose HTTP connection drops counts as closed', async () => {
    const server = await setup();
    const alex = await user(server, 'Alex');
    await alex.client.call(ADD_PUSH, {subscription: subscription()});
    const http = createServer(createServerAdapter(server.app.handler));
    await new Promise<void>(resolve => http.listen(0, '127.0.0.1', resolve));
    cleanup.push(() => new Promise(resolve => http.close(resolve)));
    const {port} = http.address() as AddressInfo;

    const abort = new AbortController();
    const response = await fetch(`http://127.0.0.1:${port}/graphql`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json', accept: 'text/event-stream', [CSRF_HEADER]: '1',
        cookie: [...alex.client.jar].map(([k, v]) => `${k}=${v}`).join('; ')
      },
      body: JSON.stringify({extensions: {persistedQuery: {version: 1, sha256Hash: sha256Hex(WALLET_EVENTS)}}}),
      signal: abort.signal
    });
    expect(response.status).toBe(200);
    await webhook(server, alex.walletId, 'connections', ACTIVE);
    await server.app.push.drain();
    expect(server.pushes).toEqual([]);

    abort.abort();
    await expect.poll(async () => {
      await webhook(server, alex.walletId, 'connections', {...ACTIVE, connection_id: 'conn-2'});
      await server.app.push.drain();
      return server.pushes.length;
    }).toBeGreaterThan(0);
  });

  test('another tenant\'s open app does not hold back this wallet\'s pushes', async () => {
    const server = await setup();
    const alex = await user(server, 'Alex');
    const sam = await user(server, 'Sam');
    await alex.client.call(ADD_PUSH, {subscription: subscription()});
    const samOpen = await sam.client.subscribe(WALLET_EVENTS);
    cleanup.push(samOpen.close);

    await webhook(server, alex.walletId, 'connections', ACTIVE);
    await server.app.push.drain();
    expect(server.pushes).toHaveLength(1);
  });

  test.each([404, 410])('a subscription the push service reports gone (%i) is removed', async status => {
    const gone = `https://${PUSH_HOST}/gone`;
    const server = await setup({pushStatus: endpoint => endpoint === gone ? status : 201});
    const alex = await user(server, 'Alex');
    await alex.client.call(ADD_PUSH, {subscription: subscription(gone)});
    await alex.client.call(ADD_PUSH, {subscription: subscription()});

    await webhook(server, alex.walletId, 'connections', ACTIVE);
    await server.app.push.drain();
    expect(server.pushes).toHaveLength(1);
    expect((await server.app.push.forWallet(alex.walletId)).map(s => s.endpoint)).not.toContain(gone);
  });

  test('a subscription that fails for another reason is kept', async () => {
    const server = await setup({pushStatus: () => 500});
    const alex = await user(server, 'Alex');
    await alex.client.call(ADD_PUSH, {subscription: subscription()});

    await webhook(server, alex.walletId, 'connections', ACTIVE);
    await server.app.push.drain();
    expect(await server.app.push.forWallet(alex.walletId)).toHaveLength(1);
  });
});
