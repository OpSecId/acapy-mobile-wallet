import {afterEach, describe, expect, test} from 'vitest';
import {tenantWebhookKey} from '../src/events/webhooks';
import {createClient, ORIGIN, RP_ID, startServer, WEBHOOK_SECRET} from './support/harness';
import {DOCS, register, WALLET_EVENTS} from './support/flows';
import {SoftAuthenticator} from './support/softAuthenticator';

let cleanup: Array<() => unknown> = [];
afterEach(async () => {
  for(const fn of cleanup.reverse()) {
    await fn();
  }
  cleanup = [];
});

async function setup() {
  const server = await startServer(DOCS);
  cleanup.push(() => server.store.close());
  return server;
}

/** Registers a user and returns their client and wallet ID. */
async function user(server: Awaited<ReturnType<typeof setup>>, name: string) {
  const client = createClient(server.app.handler);
  const result = await register(client, new SoftAuthenticator(ORIGIN, RP_ID), name);
  const {id} = result.data!.finishRegistration as {id: string};
  const tenant = await server.app.tenants.forAccount(id);
  return {client, walletId: tenant!.walletId};
}

function webhook(server: Awaited<ReturnType<typeof setup>>, topic: string, body: unknown,
  headers: Record<string, string>, method = 'POST') {
  return server.app.handler(new Request(`http://localhost/webhooks/topic/${topic}/`, {
    method,
    headers: {'content-type': 'application/json', ...headers},
    body: method === 'GET' ? undefined : typeof body === 'string' ? body : JSON.stringify(body)
  }));
}

const signed = (walletId: string) => ({'x-wallet-id': walletId, 'x-api-key': tenantWebhookKey(WEBHOOK_SECRET, walletId)});

const CONNECTION = {
  connection_id: '3fa85f64-5717-4562-b3fc-2c963f66afa6', state: 'request', their_label: 'Alice', invitation_key: 'secret'
};

describe('webhooks', () => {
  test('an accepted event reaches the tenant\'s subscription with topic, state and record ID only', async () => {
    const server = await setup();
    const alex = await user(server, 'Alex');
    const sub = await alex.client.subscribe(WALLET_EVENTS);
    cleanup.push(sub.close);
    expect(sub.status).toBe(200);

    const response = await webhook(server, 'connections', CONNECTION, signed(alex.walletId));
    expect(response.status).toBe(204);

    const event = await sub.next();
    expect(event!.data!.walletEvents).toEqual({
      topic: 'connections', state: 'request', recordId: CONNECTION.connection_id, receivedAt: expect.any(String)
    });
    expect(JSON.stringify(event)).not.toMatch(/Alice|secret/);
  });

  test('an event for one tenant does not reach another tenant', async () => {
    const server = await setup();
    const alex = await user(server, 'Alex');
    const sam = await user(server, 'Sam');
    const samSub = await sam.client.subscribe(WALLET_EVENTS);
    cleanup.push(samSub.close);

    await webhook(server, 'connections', CONNECTION, signed(alex.walletId));
    await webhook(server, 'out_of_band', {oob_id: 'oob-1', state: 'initial'}, signed(sam.walletId));

    const event = await samSub.next();
    expect(event!.data!.walletEvents).toMatchObject({topic: 'out_of_band', recordId: 'oob-1'});
  });

  test('uses each topic\'s own record ID when a payload carries several', async () => {
    const server = await setup();
    const alex = await user(server, 'Alex');
    const sub = await alex.client.subscribe(WALLET_EVENTS);
    cleanup.push(sub.close);
    await webhook(server, 'out_of_band', {oob_id: 'oob-1', connection_id: 'conn-1', state: 'initial'},
      signed(alex.walletId));
    await webhook(server, 'issue_credential_v2_0', {cred_ex_id: 'cred-1', connection_id: 'conn-1'},
      signed(alex.walletId));
    expect((await sub.next())!.data!.walletEvents).toMatchObject({topic: 'out_of_band', recordId: 'oob-1'});
    expect((await sub.next())!.data!.walletEvents).toMatchObject({recordId: 'cred-1'});
  });

  test('one wallet\'s events reach it in the order they came, while other wallets go on', async () => {
    const server = await setup();
    const alex = await user(server, 'Alex');
    const sam = await user(server, 'Sam');
    const alexEvents = await alex.client.subscribe(WALLET_EVENTS);
    const samEvents = await sam.client.subscribe(WALLET_EVENTS);
    cleanup.push(alexEvents.close, samEvents.close);
    // Hold back the log write of Alex's first event, so his second would overtake it.
    const log = server.app.webhookLog;
    const record = log.record.bind(log);
    let release!: () => void;
    const held = new Promise<void>(resolve => release = resolve);
    let first = true;
    log.record = async entry => {
      if(first && entry.walletId === alex.walletId) {
        first = false;
        await held;
      }
      return record(entry);
    };

    await webhook(server, 'connections', {...CONNECTION, state: 'request'}, signed(alex.walletId));
    await webhook(server, 'connections', {...CONNECTION, state: 'active'}, signed(alex.walletId));
    await webhook(server, 'out_of_band', {oob_id: 'oob-1', state: 'initial'}, signed(sam.walletId));
    expect((await samEvents.next())!.data!.walletEvents).toMatchObject({topic: 'out_of_band'});

    release();
    expect((await alexEvents.next())!.data!.walletEvents).toMatchObject({state: 'request'});
    expect((await alexEvents.next())!.data!.walletEvents).toMatchObject({state: 'active'});
    await server.app.dispatcher.drain();
  });

  test('rejects a missing or wrong key, and one tenant\'s key used for another tenant', async () => {
    const server = await setup();
    const alex = await user(server, 'Alex');
    const sam = await user(server, 'Sam');
    const sub = await alex.client.subscribe(WALLET_EVENTS);
    cleanup.push(sub.close);

    expect((await webhook(server, 'connections', CONNECTION, {'x-wallet-id': alex.walletId})).status).toBe(401);
    expect((await webhook(server, 'connections', CONNECTION, {'x-api-key': signed(alex.walletId)['x-api-key']}))
      .status).toBe(401);
    expect((await webhook(server, 'connections', CONNECTION,
      {'x-wallet-id': alex.walletId, 'x-api-key': 'wrong'})).status).toBe(401);
    expect((await webhook(server, 'connections', CONNECTION,
      {'x-wallet-id': alex.walletId, 'x-api-key': signed(sam.walletId)['x-api-key']})).status).toBe(401);

    // Nothing was delivered: the next event Alex sees is this one.
    await webhook(server, 'out_of_band', {oob_id: 'oob-2'}, signed(alex.walletId));
    expect((await sub.next())!.data!.walletEvents).toMatchObject({recordId: 'oob-2'});
  });

  test('rejects other methods, bad JSON, oversized bodies and unknown paths', async () => {
    const server = await setup();
    const alex = await user(server, 'Alex');
    expect((await webhook(server, 'connections', null, signed(alex.walletId), 'GET')).status).toBe(405);
    expect((await webhook(server, 'connections', '{nope', signed(alex.walletId))).status).toBe(400);
    expect((await webhook(server, 'connections', '"text"', signed(alex.walletId))).status).toBe(400);
    const big = JSON.stringify({padding: 'x'.repeat(1024 * 1024)});
    expect((await webhook(server, 'connections', big, signed(alex.walletId))).status).toBe(413);
    const unknown = await server.app.handler(new Request('http://localhost/webhooks/topic/Bad-Topic/', {method: 'POST'}));
    expect(unknown.status).toBe(404);
  });

  test('walletEvents requires a session', async () => {
    const server = await setup();
    const sub = await createClient(server.app.handler).subscribe(WALLET_EVENTS);
    cleanup.push(sub.close);
    const result = await sub.next();
    expect(result!.errors?.[0]?.extensions?.code).toBe('UNAUTHENTICATED');
  });
});
