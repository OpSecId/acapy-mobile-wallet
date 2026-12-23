import {afterEach, describe, expect, test} from 'vitest';
import {createClient, ORIGIN, RP_ID, startServer} from './support/harness';
import {DOCS, register} from './support/flows';
import {SoftAuthenticator} from './support/softAuthenticator';

const CONNECTIONS = 'query Connections { connections { id label state createdAt } }';
const CONNECTION = 'query Connection($id: ID!) { connection(id: $id) { id label state } }';
const ACCEPT = 'mutation AcceptInvitation($invitation: String!) { acceptInvitation(invitation: $invitation) { id label state } }';
const REMOVE = 'mutation RemoveConnection($id: ID!) { removeConnection(id: $id) }';

const INVITATION = {
  '@type': 'https://didcomm.org/out-of-band/1.1/invitation',
  '@id': 'a8c9c1f6-7d1e-4c55-9a52-6a1f1f2c3b4d',
  label: 'Example Issuer',
  handshake_protocols: ['https://didcomm.org/didexchange/1.1'],
  services: ['did:peer:2.Ez6LS']
};
const LINK = `https://issuer.example/connect?oob=${Buffer.from(JSON.stringify(INVITATION)).toString('base64url')}`;

let close: (() => Promise<unknown>) | undefined;
afterEach(async () => {
  await close?.();
  close = undefined;
});

async function setup() {
  const server = await startServer([...DOCS, CONNECTIONS, CONNECTION, ACCEPT, REMOVE]);
  close = () => server.store.close();
  const client = createClient(server.app.handler);
  await register(client, new SoftAuthenticator(ORIGIN, RP_ID));
  const wallet = [...server.acapy.wallets.values()][0]!;
  return {...server, client, wallet};
}

type Connection = {id: string; label: string | null; state: string; createdAt: string};

describe('connections', () => {
  test('accepting an invitation link connects in this tenant and lists the connection', async () => {
    const {client, wallet, acapy} = await setup();
    const accepted = await client.call(ACCEPT, {invitation: LINK});
    expect(accepted.errors).toBeUndefined();
    expect(accepted.data!.acceptInvitation).toMatchObject({label: 'Example Issuer', state: 'PENDING'});
    expect(wallet.received).toEqual([INVITATION]);
    expect(acapy.calls).toContainEqual({method: 'POST', path: '/out-of-band/receive-invitation'});

    const list = await client.call(CONNECTIONS);
    expect(list.data!.connections).toEqual([
      {id: (accepted.data!.acceptInvitation as Connection).id, label: 'Example Issuer', state: 'PENDING',
        createdAt: '2026-12-22T21:18:57.123Z'}
    ]);
  });

  test('state follows the agent, and connection(id) returns null for an unknown ID', async () => {
    const {client, wallet} = await setup();
    const {id} = (await client.call(ACCEPT, {invitation: LINK})).data!.acceptInvitation as Connection;
    wallet.connections.get(id)!.state = 'completed';
    expect((await client.call(CONNECTION, {id})).data!.connection).toMatchObject({state: 'ACTIVE'});
    expect((await client.call(CONNECTION, {id: 'nope'})).data!.connection).toBeNull();
  });

  test('an invitation without a handshake returns no connection', async () => {
    const {client} = await setup();
    const connectionless: Partial<typeof INVITATION> = {...INVITATION};
    delete connectionless.handshake_protocols;
    const accepted = await client.call(ACCEPT, {invitation: JSON.stringify(connectionless)});
    expect(accepted.errors).toBeUndefined();
    expect(accepted.data!.acceptInvitation).toBeNull();
  });

  test('a bad invitation is a user error and reaches no agent', async () => {
    const {client, acapy} = await setup();
    const before = acapy.calls.length;
    const result = await client.call(ACCEPT, {invitation: 'https://issuer.example/?c_i=abc'});
    expect(result.errors?.[0]).toMatchObject({
      message: expect.stringMatching(/older protocol/), extensions: {code: 'BAD_USER_INPUT'}
    });
    expect(acapy.calls.length).toBe(before);
  });

  test('removing a connection deletes it; an unknown one is NOT_FOUND', async () => {
    const {client, wallet} = await setup();
    const {id} = (await client.call(ACCEPT, {invitation: LINK})).data!.acceptInvitation as Connection;
    expect((await client.call(REMOVE, {id})).data!.removeConnection).toBe(true);
    expect(wallet.connections.size).toBe(0);
    expect((await client.call(REMOVE, {id})).errors?.[0]?.extensions?.code).toBe('NOT_FOUND');
  });

  test('connections stay within the tenant', async () => {
    const {app, client} = await setup();
    const {id} = (await client.call(ACCEPT, {invitation: LINK})).data!.acceptInvitation as Connection;
    const other = createClient(app.handler);
    await register(other, new SoftAuthenticator(ORIGIN, RP_ID), 'Sam');
    expect((await other.call(CONNECTIONS)).data!.connections).toEqual([]);
    expect((await other.call(CONNECTION, {id})).data!.connection).toBeNull();
    expect((await other.call(REMOVE, {id})).errors?.[0]?.extensions?.code).toBe('NOT_FOUND');
  });

  test('every connection field requires a session', async () => {
    const {app} = await setup();
    const anonymous = createClient(app.handler);
    for(const [doc, variables] of [[CONNECTIONS], [CONNECTION, {id: 'x'}], [ACCEPT, {invitation: LINK}],
      [REMOVE, {id: 'x'}]] as const) {
      const result = await anonymous.call(doc, variables);
      expect(result.errors?.[0]?.extensions?.code).toBe('UNAUTHENTICATED');
    }
  });
});
