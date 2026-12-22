import {afterEach, describe, expect, test} from 'vitest';
import type {PublicKeyCredentialCreationOptionsJSON, PublicKeyCredentialRequestOptionsJSON} from '@simplewebauthn/server';
import {SoftAuthenticator} from './support/softAuthenticator';
import {createClient, ORIGIN, RP_ID, sha256Hex, startServer} from './support/harness';

const ME = 'query Me { me { id displayName } }';
const BEGIN_REG = 'mutation BeginRegistration($displayName: String!) { beginRegistration(displayName: $displayName) }';
const FINISH_REG = 'mutation FinishRegistration($response: JSON!) { finishRegistration(response: $response) { id displayName } }';
const BEGIN_SIGN_IN = 'mutation BeginSignIn { beginSignIn }';
const FINISH_SIGN_IN = 'mutation FinishSignIn($response: JSON!) { finishSignIn(response: $response) { id displayName } }';
const SIGN_OUT = 'mutation SignOut { signOut }';
const DOCS = [ME, BEGIN_REG, FINISH_REG, BEGIN_SIGN_IN, FINISH_SIGN_IN, SIGN_OUT];

let close: (() => Promise<unknown>) | undefined;
afterEach(async () => {
  await close?.();
  close = undefined;
});

async function setup(options?: Parameters<typeof startServer>[1]) {
  const {app, store} = await startServer(DOCS, options);
  close = () => store.close();
  return {client: createClient(app.handler), authenticator: new SoftAuthenticator(ORIGIN, RP_ID), app};
}

async function register(client: ReturnType<typeof createClient>, authenticator: SoftAuthenticator, name = 'Alex') {
  const begin = await client.call(BEGIN_REG, {displayName: name});
  const options = begin.data!.beginRegistration as PublicKeyCredentialCreationOptionsJSON;
  return client.call(FINISH_REG, {response: authenticator.register(options)});
}

describe('passkey registration', () => {
  test('creates an account, signs in, and me returns it', async () => {
    const {client, authenticator} = await setup();
    expect((await client.call(ME)).data!.me).toBeNull();

    const begin = await client.call(BEGIN_REG, {displayName: 'Alex'});
    const options = begin.data!.beginRegistration as PublicKeyCredentialCreationOptionsJSON;
    expect(options.rp.id).toBe(RP_ID);
    expect(options.authenticatorSelection).toMatchObject({residentKey: 'required', userVerification: 'required'});

    const finish = await client.call(FINISH_REG, {response: authenticator.register(options)});
    expect(finish.errors).toBeUndefined();
    expect(finish.data!.finishRegistration).toMatchObject({displayName: 'Alex'});
    expect((await client.call(ME)).data!.me).toMatchObject({displayName: 'Alex'});
  });

  test('sets HttpOnly, SameSite=Strict cookies, Secure with the __Host- prefix over https', async () => {
    const {client, authenticator} = await setup({secureCookies: true});
    await register(client, authenticator);
    const session = client.setCookies.find(c => c.startsWith('__Host-cw_session='));
    expect(session).toBeDefined();
    expect(session).toMatch(/HttpOnly/);
    expect(session).toMatch(/SameSite=Strict/);
    expect(session).toMatch(/Secure/);
    expect(session).toMatch(/Path=\//);
  });

  test('a challenge can be answered only once', async () => {
    const {client, authenticator} = await setup();
    const begin = await client.call(BEGIN_REG, {displayName: 'Alex'});
    const options = begin.data!.beginRegistration as PublicKeyCredentialCreationOptionsJSON;
    const ceremonyCookie = client.jar.get('cw_ceremony')!;
    await client.call(FINISH_REG, {response: authenticator.register(options)});

    client.jar.set('cw_ceremony', ceremonyCookie); // replay the old ceremony
    const replay = await client.call(FINISH_REG, {response: authenticator.register(options)});
    expect(replay.errors?.[0]?.extensions?.code).toBe('CEREMONY_EXPIRED');
  });

  test('rejects a response for a different origin', async () => {
    const {client} = await setup();
    const begin = await client.call(BEGIN_REG, {displayName: 'Alex'});
    const options = begin.data!.beginRegistration as PublicKeyCredentialCreationOptionsJSON;
    const phishing = new SoftAuthenticator('https://evil.example', RP_ID).register(options);
    const finish = await client.call(FINISH_REG, {response: phishing});
    expect(finish.errors?.[0]?.extensions?.code).toBe('UNAUTHENTICATED');
    expect((await client.call(ME)).data!.me).toBeNull();
  });

  test('rejects a malformed response', async () => {
    const {client} = await setup();
    await client.call(BEGIN_REG, {displayName: 'Alex'});
    const finish = await client.call(FINISH_REG, {response: {nope: true}});
    expect(finish.errors?.[0]?.extensions?.code).toBe('BAD_USER_INPUT');
  });
});

describe('passkey sign-in and sign-out', () => {
  test('signs out, then signs back in with the same passkey', async () => {
    const {client, authenticator} = await setup();
    const created = await register(client, authenticator);
    const accountId = (created.data!.finishRegistration as {id: string}).id;

    expect((await client.call(SIGN_OUT)).data!.signOut).toBe(true);
    expect(client.jar.has('cw_session')).toBe(false);
    expect((await client.call(ME)).data!.me).toBeNull();

    const begin = await client.call(BEGIN_SIGN_IN);
    const options = begin.data!.beginSignIn as PublicKeyCredentialRequestOptionsJSON;
    expect(options.allowCredentials ?? []).toHaveLength(0); // discoverable: no account hint
    const finish = await client.call(FINISH_SIGN_IN, {response: authenticator.authenticate(options)});
    expect(finish.errors).toBeUndefined();
    expect((await client.call(ME)).data!.me).toMatchObject({id: accountId});
  });

  test('a signed-out session cookie no longer works', async () => {
    const {client, authenticator} = await setup();
    await register(client, authenticator);
    const stolen = client.jar.get('cw_session')!;
    await client.call(SIGN_OUT);
    client.jar.set('cw_session', stolen);
    expect((await client.call(ME)).data!.me).toBeNull();
  });

  test('rejects a passkey this server does not know', async () => {
    const {client} = await setup();
    const stranger = new SoftAuthenticator(ORIGIN, RP_ID);
    stranger.register({
      challenge: 'x', rp: {name: 'x', id: RP_ID}, user: {id: 'dXNlcg', name: 'u', displayName: 'u'},
      pubKeyCredParams: [{type: 'public-key', alg: -7}]
    });
    const begin = await client.call(BEGIN_SIGN_IN);
    const finish = await client.call(FINISH_SIGN_IN, {
      response: stranger.authenticate(begin.data!.beginSignIn as PublicKeyCredentialRequestOptionsJSON)
    });
    expect(finish.errors?.[0]?.extensions?.code).toBe('UNAUTHENTICATED');
  });

  test('rejects a replayed assertion (signature counter did not increase)', async () => {
    const {client, authenticator} = await setup();
    await register(client, authenticator);
    await client.call(SIGN_OUT);
    const credential = authenticator.credentials[0]!;

    let begin = await client.call(BEGIN_SIGN_IN);
    await client.call(FINISH_SIGN_IN, {
      response: authenticator.authenticate(begin.data!.beginSignIn as PublicKeyCredentialRequestOptionsJSON)
    });
    await client.call(SIGN_OUT);

    credential.counter = 0; // a cloned authenticator would restart its counter
    begin = await client.call(BEGIN_SIGN_IN);
    const replay = await client.call(FINISH_SIGN_IN, {
      response: authenticator.authenticate(begin.data!.beginSignIn as PublicKeyCredentialRequestOptionsJSON)
    });
    expect(replay.errors?.[0]?.extensions?.code).toBe('UNAUTHENTICATED');
  });

  test('signOut without a session is refused', async () => {
    const {client} = await setup();
    expect((await client.call(SIGN_OUT)).errors?.[0]?.extensions?.code).toBe('UNAUTHENTICATED');
  });

  test('sessions expire', {timeout: 10_000}, async () => {
    // The store expires the session; the test's cookie jar ignores Max-Age.
    const {client, authenticator} = await setup({sessionTtlMs: 1500});
    await register(client, authenticator);
    expect((await client.call(ME)).data!.me).not.toBeNull();
    await new Promise(resolve => setTimeout(resolve, 2000));
    expect((await client.call(ME)).data!.me).toBeNull();
  });
});

describe('request protection', () => {
  test('rejects a request without the CSRF header and with a simple content type', async () => {
    const {app} = await setup();
    const response = await app.handler(new Request('http://localhost/graphql', {
      method: 'POST',
      headers: {'content-type': 'text/plain'},
      body: JSON.stringify({extensions: {persistedQuery: {version: 1, sha256Hash: sha256Hex(ME)}}})
    }));
    expect(response.status).toBe(403);
  });

  test('rejects query text', async () => {
    const {app} = await setup();
    const response = await app.handler(new Request('http://localhost/graphql', {
      method: 'POST',
      headers: {'content-type': 'application/json'},
      body: JSON.stringify({query: ME})
    }));
    expect((await response.json()).errors[0].message).toBe('PersistedQueryOnly');
  });

  test('unknown paths are 404', async () => {
    const {app} = await setup();
    expect((await app.handler(new Request('http://localhost/other'))).status).toBe(404);
  });
});
