import type {
  PublicKeyCredentialCreationOptionsJSON, PublicKeyCredentialRequestOptionsJSON
} from '@simplewebauthn/server';
import {afterEach, describe, expect, test, vi} from 'vitest';
import {STEP_UP_TTL_MS} from '../src/auth/AuthService';
import {createClient, lastCode, ORIGIN, RP_ID, startServer} from './support/harness';
import {DOCS, register, signIn} from './support/flows';
import {SoftAuthenticator} from './support/softAuthenticator';

const PASSKEY = 'id name createdAt lastUsedAt synced';
const PASSKEYS = `query Passkeys { passkeys { ${PASSKEY} } }`;
const BEGIN_STEP_UP = 'mutation BeginStepUp { beginStepUp }';
const FINISH_STEP_UP = 'mutation FinishStepUp($response: JSON!) { finishStepUp(response: $response) }';
const BEGIN_ADD = 'mutation BeginAddPasskey($name: String) { beginAddPasskey(name: $name) }';
const FINISH_ADD = `mutation FinishAddPasskey($response: JSON!) { finishAddPasskey(response: $response) { ${PASSKEY} } }`;
const REMOVE = `mutation RemovePasskey($id: ID!) { removePasskey(id: $id) { passkeys { ${PASSKEY} } rpId userId } }`;
const START_EMAIL = 'mutation StartEmail($email: String!) { startEmailVerification(email: $email) { sentTo } }';
const CONFIRM_EMAIL = 'mutation ConfirmEmail($code: String!) { confirmEmail(code: $code) { verified } }';
const PASSKEY_DOCS = [...DOCS, PASSKEYS, BEGIN_STEP_UP, FINISH_STEP_UP, BEGIN_ADD, FINISH_ADD, REMOVE, START_EMAIL,
  CONFIRM_EMAIL];

type Passkey = {id: string; name: string; createdAt: string; lastUsedAt: string | null; synced: boolean};
type Client = ReturnType<typeof createClient>;

let close: (() => Promise<unknown>) | undefined;
afterEach(async () => {
  vi.useRealTimers();
  await close?.();
  close = undefined;
});

async function setup() {
  const server = await startServer(PASSKEY_DOCS);
  close = () => server.store.close();
  return server;
}

type Server = Awaited<ReturnType<typeof setup>>;

/** A signed-in user, verified unless asked not to be. */
async function user(server: Server, {verified = true, synced = false} = {}) {
  const client = createClient(server.app.handler);
  const phone = new SoftAuthenticator(ORIGIN, RP_ID, {synced});
  await register(client, phone, 'Alex');
  if(verified) {
    await client.call(START_EMAIL, {email: 'alex@example.org'});
    await client.call(CONFIRM_EMAIL, {code: lastCode(server.outbox, 'alex@example.org')});
  }
  return {client, phone};
}

async function stepUp(client: Client, authenticator: SoftAuthenticator) {
  const begin = await client.call(BEGIN_STEP_UP);
  const options = begin.data!.beginStepUp as PublicKeyCredentialRequestOptionsJSON;
  return client.call(FINISH_STEP_UP, {response: authenticator.authenticate(options)});
}

async function addPasskey(client: Client, authenticator: SoftAuthenticator, name?: string) {
  const begin = await client.call(BEGIN_ADD, {name});
  if(begin.errors) {
    return begin;
  }
  const options = begin.data!.beginAddPasskey as PublicKeyCredentialCreationOptionsJSON;
  return client.call(FINISH_ADD, {response: authenticator.register(options)});
}

const passkeysOf = async (client: Client) => (await client.call(PASSKEYS)).data!.passkeys as Passkey[];
const errorCode = (result: {errors?: Array<{extensions?: {code?: string}}>}) => result.errors?.[0]?.extensions?.code;

describe('listing passkeys', () => {
  test('the first passkey is named, dated, and says whether it is synced', async () => {
    const server = await setup();
    const {client} = await user(server, {verified: false});
    const [first] = await passkeysOf(client);
    expect(first).toMatchObject({name: 'Passkey 1', synced: false, lastUsedAt: null});

    const synced = await user(server, {verified: false, synced: true});
    expect((await passkeysOf(synced.client))[0]!.synced).toBe(true);
  });
});

describe('adding a passkey', () => {
  test('after confirming with the first one, a second passkey is added and signs in', async () => {
    const server = await setup();
    const {client, phone} = await user(server);
    expect(errorCode(await addPasskey(client, phone))).toBe('STEP_UP_REQUIRED');

    const confirmed = await stepUp(client, phone);
    expect(confirmed.errors).toBeUndefined();
    expect(Date.parse(confirmed.data!.finishStepUp as string) - Date.now()).toBeGreaterThan(4 * 60 * 1000);

    const laptop = new SoftAuthenticator(ORIGIN, RP_ID, {synced: true});
    const added = await addPasskey(client, laptop, '  Work   laptop ');
    expect(added.errors).toBeUndefined();
    expect(added.data!.finishAddPasskey).toMatchObject({name: 'Work laptop', synced: true});
    expect((await passkeysOf(client)).map(p => p.name)).toEqual(['Passkey 1', 'Work laptop']);
    // Same user handle: passkey managers group it with the first.
    expect(laptop.credentials[0]!.userHandle).toBe(phone.credentials[0]!.userHandle);

    const other = createClient(server.app.handler);
    const signedIn = await signIn(other, laptop);
    expect(signedIn.errors).toBeUndefined();
    expect(signedIn.data!.finishSignIn).toMatchObject({displayName: 'Alex'});
  });

  test('unnamed passkeys are numbered', async () => {
    const server = await setup();
    const {client, phone} = await user(server);
    await stepUp(client, phone);
    await addPasskey(client, new SoftAuthenticator(ORIGIN, RP_ID));
    await addPasskey(client, new SoftAuthenticator(ORIGIN, RP_ID), '');
    expect((await passkeysOf(client)).map(p => p.name)).toEqual(['Passkey 1', 'Passkey 2', 'Passkey 3']);
  });

  test('needs a verified account', async () => {
    const server = await setup();
    const {client, phone} = await user(server, {verified: false});
    await stepUp(client, phone);
    expect((await addPasskey(client, new SoftAuthenticator(ORIGIN, RP_ID))).errors?.[0]).toMatchObject({
      message: 'Verify your account with an email address or phone number first.', extensions: {code: 'NOT_VERIFIED'}
    });
  });

  test('a confirmation counts for 5 minutes', async () => {
    const server = await setup();
    const {client, phone} = await user(server);
    await stepUp(client, phone);
    vi.useFakeTimers({toFake: ['Date'], now: Date.now() + STEP_UP_TTL_MS + 1000});
    expect(errorCode(await addPasskey(client, new SoftAuthenticator(ORIGIN, RP_ID)))).toBe('STEP_UP_REQUIRED');
  });

  test('a confirmation counts for its own session only', async () => {
    const server = await setup();
    const {client, phone} = await user(server);
    await stepUp(client, phone);
    const otherSession = createClient(server.app.handler);
    await signIn(otherSession, phone);
    expect(errorCode(await addPasskey(otherSession, new SoftAuthenticator(ORIGIN, RP_ID)))).toBe('STEP_UP_REQUIRED');
  });

  test('confirming needs a passkey of this account', async () => {
    const server = await setup();
    const alex = await user(server);
    const sam = createClient(server.app.handler);
    const samsKey = new SoftAuthenticator(ORIGIN, RP_ID);
    await register(sam, samsKey, 'Sam');

    const begin = await alex.client.call(BEGIN_STEP_UP);
    const options = begin.data!.beginStepUp as PublicKeyCredentialRequestOptionsJSON;
    expect(options.allowCredentials?.map(c => c.id)).toEqual([alex.phone.credentials[0]!.id.toString('base64url')]);
    const answered = await alex.client.call(FINISH_STEP_UP, {response: samsKey.authenticate(options)});
    expect(answered.errors?.[0]?.message).toBe('Use a passkey of this wallet.');
    expect(errorCode(await addPasskey(alex.client, new SoftAuthenticator(ORIGIN, RP_ID)))).toBe('STEP_UP_REQUIRED');
  });

  test('an authenticator that already holds one of the account\'s passkeys is excluded', async () => {
    const server = await setup();
    const {client, phone} = await user(server);
    await stepUp(client, phone);
    const begin = await client.call(BEGIN_ADD, {name: 'Again'});
    const options = begin.data!.beginAddPasskey as PublicKeyCredentialCreationOptionsJSON;
    expect(options.excludeCredentials?.map(c => c.id)).toEqual([phone.credentials[0]!.id.toString('base64url')]);
    expect(() => phone.register(options)).toThrow(/InvalidStateError/);
  });

  test('names have a length limit', async () => {
    const server = await setup();
    const {client, phone} = await user(server);
    await stepUp(client, phone);
    expect(errorCode(await client.call(BEGIN_ADD, {name: 'x'.repeat(65)}))).toBe('BAD_USER_INPUT');
  });

  test('needs a signed-in account', async () => {
    const server = await setup();
    expect(errorCode(await createClient(server.app.handler).call(BEGIN_STEP_UP))).toBe('UNAUTHENTICATED');
  });
});

describe('removing a passkey', () => {
  test('removes one, never the last, and gives what the Signal API needs', async () => {
    const server = await setup();
    const {client, phone} = await user(server);
    await stepUp(client, phone);
    const laptop = new SoftAuthenticator(ORIGIN, RP_ID);
    const added = (await addPasskey(client, laptop, 'Laptop')).data!.finishAddPasskey as Passkey;
    const [first] = await passkeysOf(client);

    const removed = await client.call(REMOVE, {id: first!.id});
    expect(removed.errors).toBeUndefined();
    expect(removed.data!.removePasskey).toMatchObject({
      passkeys: [{id: added.id, name: 'Laptop'}], rpId: RP_ID, userId: phone.credentials[0]!.userHandle
    });
    // The removed passkey no longer signs in.
    expect(errorCode(await signIn(createClient(server.app.handler), phone))).toBe('PASSKEY_NOT_REGISTERED');

    const last = await client.call(REMOVE, {id: added.id});
    expect(last.errors?.[0]?.message).toBe('This is your only passkey: add another before removing it.');
  });

  test('needs a confirmation, and only removes this account\'s passkeys', async () => {
    const server = await setup();
    const alex = await user(server);
    const sam = createClient(server.app.handler);
    const samsKey = new SoftAuthenticator(ORIGIN, RP_ID);
    await register(sam, samsKey, 'Sam');
    const samsId = samsKey.credentials[0]!.id.toString('base64url');

    expect(errorCode(await alex.client.call(REMOVE, {id: samsId}))).toBe('STEP_UP_REQUIRED');
    await stepUp(alex.client, alex.phone);
    expect(errorCode(await alex.client.call(REMOVE, {id: samsId}))).toBe('NOT_FOUND');
    expect(await passkeysOf(sam)).toHaveLength(1);
  });
});
