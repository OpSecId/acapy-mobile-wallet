import {randomUUID} from 'node:crypto';
import {afterEach, describe, expect, test} from 'vitest';
import {MAX_NICKNAME_LENGTH, MAX_NOTES_LENGTH} from '../src/contacts/ContactStore';
import {tenantWebhookKey} from '../src/events/webhooks';
import {createClient, ORIGIN, RP_ID, startServer, WEBHOOK_SECRET} from './support/harness';
import {DOCS, register} from './support/flows';
import {SoftAuthenticator} from './support/softAuthenticator';

const FIELDS = 'id label nickname notes';
const CONNECTIONS = `query Connections { connections { ${FIELDS} } }`;
const CONNECTION = `query Connection($id: ID!) { connection(id: $id) { ${FIELDS} } }`;
const UPDATE = 'mutation UpdateContact($connectionId: ID!, $nickname: String, $notes: String) { ' +
  `updateContact(connectionId: $connectionId, nickname: $nickname, notes: $notes) { ${FIELDS} } }`;
const REMOVE = 'mutation RemoveConnection($id: ID!) { removeConnection(id: $id) }';

type Contact = {id: string; label: string | null; nickname: string | null; notes: string | null};

let close: (() => Promise<unknown>) | undefined;
afterEach(async () => {
  await close?.();
  close = undefined;
});

async function setup() {
  const server = await startServer([...DOCS, CONNECTIONS, CONNECTION, UPDATE, REMOVE]);
  close = () => server.store.close();
  return server;
}

type Server = Awaited<ReturnType<typeof setup>>;

async function user(server: Server, name: string) {
  const client = createClient(server.app.handler);
  const result = await register(client, new SoftAuthenticator(ORIGIN, RP_ID), name);
  const {id} = result.data!.finishRegistration as {id: string};
  const {walletId} = (await server.app.tenants.forAccount(id))!;
  const wallet = server.acapy.wallets.get(walletId)!;
  const connect = (label = 'Example University') => {
    const connectionId = randomUUID();
    wallet.connections.set(connectionId, {connection_id: connectionId, state: 'active', their_label: label});
    return connectionId;
  };
  const update = async (variables: Record<string, unknown>) => client.call(UPDATE, variables);
  return {client, walletId, connect, update};
}

const contactsOf = async (client: ReturnType<typeof createClient>) =>
  (await client.call(CONNECTIONS)).data!.connections as Contact[];

describe('contact details', () => {
  test('a nickname and notes show on the connection, beside the name they gave', async () => {
    const alex = await user(await setup(), 'Alex');
    const id = alex.connect();
    const updated = await alex.update({connectionId: id, nickname: '  Uni  ', notes: 'Diploma office.\nAsk for Kim. '});
    expect(updated.errors).toBeUndefined();
    expect(updated.data!.updateContact).toEqual(
      {id, label: 'Example University', nickname: 'Uni', notes: 'Diploma office.\nAsk for Kim.'});
    expect(await contactsOf(alex.client)).toEqual([updated.data!.updateContact]);
    expect((await alex.client.call(CONNECTION, {id})).data!.connection).toEqual(updated.data!.updateContact);
  });

  test('a field left out stays, and null or an empty string clears it', async () => {
    const server = await setup();
    const alex = await user(server, 'Alex');
    const id = alex.connect();
    await alex.update({connectionId: id, nickname: 'Uni', notes: 'Notes'});
    expect((await alex.update({connectionId: id, notes: 'New notes'})).data!.updateContact)
      .toMatchObject({nickname: 'Uni', notes: 'New notes'});
    expect((await alex.update({connectionId: id, nickname: null})).data!.updateContact)
      .toMatchObject({nickname: null, notes: 'New notes'});
    expect((await alex.update({connectionId: id, notes: '   '})).data!.updateContact)
      .toMatchObject({nickname: null, notes: null});
    // No details left: no record left.
    expect((await server.app.contacts.list(alex.walletId)).size).toBe(0);
  });

  test('a nickname is one line, and both fields have a length limit', async () => {
    const alex = await user(await setup(), 'Alex');
    const id = alex.connect();
    expect((await alex.update({connectionId: id, nickname: 'Example\n  Uni'})).data!.updateContact)
      .toMatchObject({nickname: 'Example Uni'});
    // Counted in characters, not UTF-16 units.
    expect((await alex.update({connectionId: id, nickname: '🎓'.repeat(MAX_NICKNAME_LENGTH)})).errors).toBeUndefined();

    const long = await alex.update({connectionId: id, nickname: 'x'.repeat(MAX_NICKNAME_LENGTH + 1)});
    expect(long.errors?.[0]).toMatchObject({
      message: `A nickname can be at most ${MAX_NICKNAME_LENGTH} characters.`, extensions: {code: 'BAD_USER_INPUT'}
    });
    const notes = await alex.update({connectionId: id, notes: 'x'.repeat(MAX_NOTES_LENGTH + 1)});
    expect(notes.errors?.[0]?.extensions?.code).toBe('BAD_USER_INPUT');
    expect((await contactsOf(alex.client))[0]).toMatchObject({nickname: '🎓'.repeat(MAX_NICKNAME_LENGTH), notes: null});
  });

  test('only connections of this wallet, for a signed-in user', async () => {
    const server = await setup();
    const alex = await user(server, 'Alex');
    const sam = await user(server, 'Sam');
    const samsConnection = sam.connect();
    const result = await alex.update({connectionId: samsConnection, nickname: 'Mine now'});
    expect(result.errors?.[0]?.extensions?.code).toBe('NOT_FOUND');
    expect((await contactsOf(sam.client))[0]).toMatchObject({nickname: null});

    const anonymous = await createClient(server.app.handler).call(UPDATE, {connectionId: samsConnection, nickname: 'x'});
    expect(anonymous.errors?.[0]?.extensions?.code).toBe('UNAUTHENTICATED');
  });

  test('each wallet keeps its own details for the same connection ID', async () => {
    const server = await setup();
    const alex = await user(server, 'Alex');
    const sam = await user(server, 'Sam');
    const id = alex.connect();
    server.acapy.wallets.get(sam.walletId)!.connections.set(id, {connection_id: id, state: 'active', their_label: 'X'});
    await alex.update({connectionId: id, nickname: 'For Alex'});
    expect((await contactsOf(sam.client))[0]).toMatchObject({nickname: null});
  });

  test('removing a connection forgets its details', async () => {
    const server = await setup();
    const alex = await user(server, 'Alex');
    const id = alex.connect();
    await alex.update({connectionId: id, nickname: 'Uni'});
    expect((await alex.client.call(REMOVE, {id})).data!.removeConnection).toBe(true);
    expect((await server.app.contacts.list(alex.walletId)).size).toBe(0);
  });

  test('a connection deleted in the agent, by its webhook, forgets its details', async () => {
    const server = await setup();
    const alex = await user(server, 'Alex');
    const id = alex.connect();
    await alex.update({connectionId: id, notes: 'Notes'});
    await server.app.handler(new Request('http://localhost/webhooks/topic/connections/', {
      method: 'POST',
      headers: {
        'content-type': 'application/json', 'x-wallet-id': alex.walletId,
        'x-api-key': tenantWebhookKey(WEBHOOK_SECRET, alex.walletId)
      },
      body: JSON.stringify({connection_id: id, state: 'deleted'})
    }));
    await server.app.dispatcher.drain();
    expect((await server.app.contacts.list(alex.walletId)).size).toBe(0);
  });
});
