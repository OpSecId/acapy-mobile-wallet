import {afterEach, describe, expect, test} from 'vitest';
import {tenantWebhookKey} from '../src/events/webhooks';
import {createClient, ORIGIN, RP_ID, startServer, WEBHOOK_BASE_URL, WEBHOOK_SECRET} from './support/harness';
import {DOCS, ME, register, signIn} from './support/flows';
import {SoftAuthenticator} from './support/softAuthenticator';

let close: (() => Promise<unknown>) | undefined;
afterEach(async () => {
  await close?.();
  close = undefined;
});

async function setup() {
  const server = await startServer(DOCS);
  close = () => server.store.close();
  return {...server, client: createClient(server.app.handler), authenticator: new SoftAuthenticator(ORIGIN, RP_ID)};
}

describe('tenant setup at registration', () => {
  test('creates a subwallet named for the account, with its own webhook key, and saves it with the account', async () => {
    const {app, acapy, client, authenticator} = await setup();
    const result = await register(client, authenticator);
    expect(result.errors).toBeUndefined();
    const account = result.data!.finishRegistration as {id: string};

    expect(acapy.wallets.size).toBe(1);
    const [wallet] = acapy.wallets.values();
    expect(wallet!.walletName).toBe(`mobile-wallet-${account.id}`);
    expect(wallet!.label).toBe('Alex');
    expect(wallet!.walletKey.length).toBeGreaterThanOrEqual(43);
    expect(wallet!.webhookUrls).toEqual([
      `${WEBHOOK_BASE_URL}/webhooks#${tenantWebhookKey(WEBHOOK_SECRET, wallet!.walletId)}`
    ]);
    expect(wallet!.dispatchType).toBe('default');

    const tenant = await app.tenants.forAccount(account.id);
    expect(tenant).toMatchObject({accountId: account.id, walletId: wallet!.walletId, walletKey: wallet!.walletKey});
  });

  test('each tenant gets a different webhook key', async () => {
    const {acapy, authenticator, app} = await setup();
    await register(createClient(app.handler), authenticator, 'Alex');
    await register(createClient(app.handler), new SoftAuthenticator(ORIGIN, RP_ID), 'Sam');
    const [a, b] = [...acapy.wallets.values()].map(w => w.webhookUrls[0]!.split('#')[1]);
    expect(a).not.toBe(b);
  });

  test('a failed subwallet creation leaves no account and no ACA-Py detail in the error', async () => {
    const {acapy, client, authenticator} = await setup();
    acapy.failing.add('POST /multitenancy/wallet');
    const result = await register(client, authenticator);
    expect(result.errors?.[0]?.message).not.toMatch(/ACA-Py|Simulated/);
    expect((await client.call(ME)).data!.me).toBeNull();
    expect(acapy.wallets.size).toBe(0);
  });

  test('a failed webhook setup removes the new subwallet and leaves no account', async () => {
    const {acapy, client, authenticator} = await setup();
    acapy.failing.add('PUT /multitenancy/wallet/');
    const result = await register(client, authenticator);
    expect(result.errors).toBeDefined();
    expect((await client.call(ME)).data!.me).toBeNull();
    expect(acapy.wallets.size).toBe(0);
    expect(acapy.calls.map(c => `${c.method} ${c.path.replace(/[0-9a-f-]{36}/, '{id}')}`)).toEqual([
      'POST /multitenancy/wallet',
      'PUT /multitenancy/wallet/{id}',
      'POST /multitenancy/wallet/{id}/remove'
    ]);
  });
});

describe('tenant tokens', () => {
  test('sign-in fetches a fresh token and keeps it in the session only', async () => {
    const {app, acapy, client, authenticator} = await setup();
    await register(client, authenticator);
    const signedIn = createClient(app.handler);
    const result = await signIn(signedIn, authenticator);
    expect(result.errors).toBeUndefined();

    const [wallet] = acapy.wallets.values();
    expect(wallet!.tokens).toHaveLength(2);
    const session = await app.auth.resolveSession(signedIn.jar.get('cw_session'));
    expect(session!.tenantToken).toBe(wallet!.tokens[1]);
    expect(JSON.stringify(result)).not.toContain(wallet!.tokens[1]);
  });

  test('a rejected token is refreshed once and saved', async () => {
    const {app, acapy, client, authenticator} = await setup();
    await register(client, authenticator);
    const sessionToken = client.jar.get('cw_session')!;
    const session = (await app.auth.resolveSession(sessionToken))!;
    acapy.revoked.add(session.tenantToken);

    const result = await app.tenants.call<{wallet_id: string}>(session.tenant, session.tenantToken,
      token => app.auth.saveTenantToken(sessionToken, token), 'GET', '/echo');
    expect(result.wallet_id).toBe(session.tenant.walletId);

    const refreshed = (await app.auth.resolveSession(sessionToken))!;
    expect(refreshed.tenantToken).not.toBe(session.tenantToken);
    expect(acapy.wallets.get(session.tenant.walletId)!.tokens).toContain(refreshed.tenantToken);
  });
});
