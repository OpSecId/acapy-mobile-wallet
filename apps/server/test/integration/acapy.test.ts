/**
 * Against the real dev agent ("pnpm acapy:up"): creates a tenant through
 * registration, uses its token, and checks that the agent's webhook reaches
 * that tenant's subscription through a real HTTP server.
 */
import {createServer, type Server} from 'node:http';
import type {AddressInfo} from 'node:net';
import {createServerAdapter} from '@whatwg-node/server';
import {afterAll, beforeAll, expect, test} from 'vitest';
import {createApp} from '../../src/app';
import {generateStoreKey, openStore, type Store} from '../../src/store';
import {DOCS, register} from '../support/flows';
import {createClient, ORIGIN, RP_ID, sha256Hex} from '../support/harness';
import {SoftAuthenticator} from '../support/softAuthenticator';

function env(name: string): string {
  const value = process.env[name];
  if(!value) {
    throw new Error(`${name} is not set. Run "pnpm setup:env" and "pnpm acapy:up" first.`);
  }
  return value;
}

/** How the agent's container reaches this machine. */
const WEBHOOK_HOST = process.env.CLOUD_WALLET_TEST_WEBHOOK_HOST ?? 'host.docker.internal';

let server: Server;
let store: Store;
let app: ReturnType<typeof createApp>;
const created: Array<{walletId: string; walletKey: string}> = [];

beforeAll(async () => {
  // Listen first: the webhook URL needs the port.
  let handler: (request: Request) => Promise<Response> | Response = () => new Response(null, {status: 503});
  server = createServer(createServerAdapter((request: Request) => handler(request)));
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const {port} = server.address() as AddressInfo;

  store = await openStore({uri: 'sqlite://:memory:', key: generateStoreKey()});
  app = createApp({
    persistedDocuments: Object.fromEntries(DOCS.map(doc => [sha256Hex(doc), doc])),
    store,
    auth: {rpId: RP_ID, rpName: 'Integration', origin: ORIGIN, sessionTtlMs: 60_000, ceremonyTtlMs: 60_000},
    acapy: {
      adminUrl: process.env.CLOUD_WALLET_ACAPY_ADMIN_URL ?? 'http://127.0.0.1:8020',
      adminApiKey: env('CLOUD_WALLET_ACAPY_ADMIN_API_KEY'),
      walletLabel: 'Integration Test'
    },
    webhooks: {secret: env('CLOUD_WALLET_WEBHOOK_SECRET'), baseUrl: `http://${WEBHOOK_HOST}:${port}`},
    secureCookies: false,
    logging: false
  });
  handler = app.handler;
});

afterAll(async () => {
  for(const {walletId, walletKey} of created) {
    const adminUrl = process.env.CLOUD_WALLET_ACAPY_ADMIN_URL ?? 'http://127.0.0.1:8020';
    await fetch(new URL(`/multitenancy/wallet/${walletId}/remove`, adminUrl), {
      method: 'POST',
      headers: {'x-api-key': env('CLOUD_WALLET_ACAPY_ADMIN_API_KEY'), 'content-type': 'application/json'},
      body: JSON.stringify({wallet_key: walletKey})
    });
  }
  await new Promise(resolve => server?.close(resolve));
  await store?.close();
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
