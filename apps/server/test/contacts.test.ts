import {afterEach, describe, expect, test, vi} from 'vitest';
import {createClient, ORIGIN, RP_ID, startServer} from './support/harness';
import {DOCS, register} from './support/flows';
import {SoftAuthenticator} from './support/softAuthenticator';

const CREATE = 'mutation CreateInvitation { createInvitation { url invitationUrl invitationId expiresAt } }';
const ACCEPT = 'mutation AcceptInvitation($invitation: String!) { acceptInvitation(invitation: $invitation) { id label invitationId } }';
const RENAME = 'mutation RenameAccount($displayName: String!) { renameAccount(displayName: $displayName) { account { displayName } } }';

type Invitation = {url: string; invitationUrl: string; invitationId: string; expiresAt: string};

let close: (() => Promise<unknown>) | undefined;
afterEach(async () => {
  vi.useRealTimers();
  await close?.();
  close = undefined;
});

async function setup(options: Parameters<typeof startServer>[1] = {}) {
  const server = await startServer([...DOCS, CREATE, ACCEPT, RENAME], options);
  close = () => server.store.close();
  const client = createClient(server.app.handler);
  await register(client, new SoftAuthenticator(ORIGIN, RP_ID), 'Alex');
  return {...server, client};
}

async function create(client: ReturnType<typeof createClient>): Promise<Invitation> {
  const result = await client.call(CREATE);
  expect(result.errors).toBeUndefined();
  return result.data!.createInvitation as Invitation;
}

const open = (handler: (r: Request, c: {remoteAddress?: string}) => Promise<Response> | Response,
  url: string, init: RequestInit = {}, remoteAddress = '198.51.100.7') =>
  Promise.resolve(handler(new Request(url, init), {remoteAddress}));

describe('createInvitation', () => {
  test('creates a single-use DID Exchange invitation with the wallet\'s name, and a short link to it', async () => {
    const {client, acapy} = await setup();
    const invitation = await create(client);
    const wallet = [...acapy.wallets.values()][0]!;
    expect(wallet.created).toHaveLength(1);
    expect(wallet.created[0]!.query).toEqual({auto_accept: 'true'});
    expect(wallet.created[0]!.body).toEqual({
      handshake_protocols: ['https://didcomm.org/didexchange/1.1', 'https://didcomm.org/didexchange/1.0'],
      my_label: 'Alex'
    });
    expect(invitation.url).toMatch(new RegExp(`^${ORIGIN}/oob/[A-Za-z0-9_-]{11}$`));
    expect(invitation.invitationUrl).toMatch(/\?oob=/);
    expect(Date.parse(invitation.expiresAt) - Date.now()).toBeGreaterThan(23 * 60 * 60 * 1000);
  });

  test('gives a different link each time', async () => {
    const {client} = await setup();
    const [a, b] = [await create(client), await create(client)];
    expect(a.url).not.toBe(b.url);
    expect(a.invitationId).not.toBe(b.invitationId);
  });

  test('needs a signed-in wallet', async () => {
    const {app} = await setup();
    const result = await createClient(app.handler).call(CREATE);
    expect(result.errors?.[0]?.extensions?.code).toBe('UNAUTHENTICATED');
  });

  test('is rate limited per wallet', async () => {
    const {client} = await setup({registration: {rateLimits: {createInvitation: {limit: 2, windowMs: 60_000}}}});
    await create(client);
    await create(client);
    const result = await client.call(CREATE);
    expect(result.errors?.[0]?.extensions?.code).toBe('RATE_LIMITED');
  });
});

describe('short links', () => {
  test('answer JSON with the invitation to clients that ask for it', async () => {
    const {client, app} = await setup();
    const invitation = await create(client);
    const response = await open(app.handler, invitation.url, {headers: {accept: 'application/json'}});
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const body = await response.json() as Record<string, unknown>;
    expect(body).toMatchObject({'@id': invitation.invitationId, label: 'Alex'});
  });

  test('redirect other clients to the long invitation URL', async () => {
    const {client, app} = await setup();
    const invitation = await create(client);
    const response = await open(app.handler, invitation.url, {headers: {accept: 'text/html'}});
    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe(invitation.invitationUrl);
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  test('answer 404 for an unknown link and 405 for other methods', async () => {
    const {client, app} = await setup();
    expect((await open(app.handler, `${ORIGIN}/oob/AAAAAAAAAAA`)).status).toBe(404);
    const invitation = await create(client);
    const response = await open(app.handler, invitation.url, {method: 'POST'});
    expect(response.status).toBe(405);
    expect(response.headers.get('allow')).toBe('GET, HEAD');
  });

  test('stop working when they expire, even before the store removes them', async () => {
    const {client, app} = await setup({shortLinks: {ttlMs: 60 * 60 * 1000}});
    const invitation = await create(client);
    vi.useFakeTimers({toFake: ['Date'], now: Date.now() + 61 * 60 * 1000});
    expect((await open(app.handler, invitation.url)).status).toBe(404);
  });

  test('are rate limited per client address', async () => {
    const {client, app} = await setup({registration: {rateLimits: {shortLink: {limit: 2, windowMs: 60_000}}}});
    const invitation = await create(client);
    expect((await open(app.handler, invitation.url)).status).toBe(302);
    expect((await open(app.handler, invitation.url)).status).toBe(302);
    const limited = await open(app.handler, invitation.url);
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get('retry-after'))).toBeGreaterThan(0);
    expect((await open(app.handler, invitation.url, {}, '198.51.100.8')).status).toBe(302);
  });
});

describe('adding a contact from a code', () => {
  test('another wallet accepts the short link and connects as an invitation of this wallet', async () => {
    const {client, app, acapy} = await setup();
    const invitation = await create(client);
    const other = createClient(app.handler, {remoteAddress: '192.0.2.2'});
    await register(other, new SoftAuthenticator(ORIGIN, RP_ID), 'Sam');

    const accepted = await other.call(ACCEPT, {invitation: invitation.url});
    expect(accepted.errors).toBeUndefined();
    expect(accepted.data!.acceptInvitation).toMatchObject({label: 'Alex', invitationId: invitation.invitationId});
    const sam = [...acapy.wallets.values()][1]!;
    expect(sam.received).toHaveLength(1);
    expect(sam.received[0]).toMatchObject({'@id': invitation.invitationId});
  });

  test('an expired short link says so', async () => {
    const {client, app} = await setup();
    const other = createClient(app.handler, {remoteAddress: '192.0.2.2'});
    await register(other, new SoftAuthenticator(ORIGIN, RP_ID), 'Sam');
    await create(client);
    const result = await other.call(ACCEPT, {invitation: `${ORIGIN}/oob/AAAAAAAAAAA`});
    expect(result.errors?.[0]).toMatchObject({
      message: 'This invitation link has expired or does not exist.', extensions: {code: 'BAD_USER_INPUT'}
    });
  });
});

describe('the name contacts see', () => {
  test('a new wallet\'s label is the account name, and renaming the account renames the wallet', async () => {
    const {client, acapy} = await setup();
    const wallet = [...acapy.wallets.values()][0]!;
    expect(wallet.label).toBe('Alex');
    const renamed = await client.call(RENAME, {displayName: 'Alex M.'});
    expect(renamed.errors).toBeUndefined();
    expect(wallet.label).toBe('Alex M.');
  });

  test('a failed label update does not fail the rename', async () => {
    const {client, acapy} = await setup();
    acapy.failing.add('PUT /multitenancy/wallet/');
    const renamed = await client.call(RENAME, {displayName: 'Alex M.'});
    expect(renamed.errors).toBeUndefined();
    expect(renamed.data!.renameAccount).toMatchObject({account: {displayName: 'Alex M.'}});
  });
});
