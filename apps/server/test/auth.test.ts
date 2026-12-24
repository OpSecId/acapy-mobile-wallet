import {afterEach, describe, expect, test} from 'vitest';
import type {PublicKeyCredentialCreationOptionsJSON, PublicKeyCredentialRequestOptionsJSON} from '@simplewebauthn/server';
import {SoftAuthenticator} from './support/softAuthenticator';
import {createClient, ORIGIN, RP_ID, sha256Hex, startServer} from './support/harness';
import {ADJECTIVES, generateWalletName, NOUNS} from '../src/auth/names';
import {BEGIN_REG, BEGIN_SIGN_IN, DOCS, FINISH_REG, FINISH_SIGN_IN, ME, register, SIGN_OUT} from './support/flows';

const RENAME = 'mutation RenameAccount($displayName: String!) { renameAccount(displayName: $displayName) { ' +
  'account { id displayName } passkey { rpId userId name displayName } } }';

let close: (() => Promise<unknown>) | undefined;
afterEach(async () => {
  await close?.();
  close = undefined;
});

async function setup(options?: Parameters<typeof startServer>[1]) {
  const {app, store} = await startServer([...DOCS, RENAME], options);
  close = () => store.close();
  return {client: createClient(app.handler), authenticator: new SoftAuthenticator(ORIGIN, RP_ID), app};
}


describe('account names', () => {
  test('a wallet created without a name gets a generated one, on the passkey and the account', async () => {
    const {client, authenticator} = await setup();
    const begin = await client.call(BEGIN_REG, {displayName: '   '});
    const options = begin.data!.beginRegistration as PublicKeyCredentialCreationOptionsJSON;
    const [adjective, noun] = options.user.name.split(' ');
    expect(ADJECTIVES).toContain(adjective);
    expect(NOUNS).toContain(noun);
    expect(options.user.displayName).toBe(options.user.name);
    const finish = await client.call(FINISH_REG, {response: authenticator.register(options)});
    expect(finish.data!.finishRegistration).toMatchObject({displayName: options.user.name});
  });

  test('generated names pair an adjective with a noun, all within the length limit', () => {
    expect(generateWalletName(() => 0)).toBe('Amber Anchor');
    expect(generateWalletName(n => n - 1)).toBe('Woven Willow');
    for(const adjective of ADJECTIVES) {
      for(const noun of NOUNS) {
        expect(`${adjective} ${noun}`.length).toBeLessThanOrEqual(64);
      }
    }
  });

  test('the word lists have no repeats, and give over 2,000 names', () => {
    expect(new Set(ADJECTIVES).size).toBe(ADJECTIVES.length);
    expect(new Set(NOUNS).size).toBe(NOUNS.length);
    expect(ADJECTIVES.length * NOUNS.length).toBeGreaterThan(2000);
  });

  test('renaming needs a signed-in user', async () => {
    const {client} = await setup();
    const result = await client.call(RENAME, {displayName: 'Alex'});
    expect(result.errors?.[0]?.extensions?.code).toBe('UNAUTHENTICATED');
  });

  test('renames the account and returns the passkey details for the browser', async () => {
    const {client, authenticator} = await setup();
    await register(client, authenticator, 'Amber Falcon');
    const result = await client.call(RENAME, {displayName: '  Alex  '});
    const renamed = result.data!.renameAccount as {
      account: {displayName: string}; passkey: {rpId: string; userId: string; name: string; displayName: string};
    };
    expect(renamed.account.displayName).toBe('Alex');
    expect(renamed.passkey).toEqual({
      rpId: RP_ID, userId: authenticator.credentials[0]!.userHandle, name: 'Alex', displayName: 'Alex'
    });
    expect((await client.call(ME)).data!.me).toMatchObject({displayName: 'Alex'});
  });

  test.each([['empty', '   '], ['too long', 'x'.repeat(65)]])('rejects a name that is %s', async (_case, name) => {
    const {client, authenticator} = await setup();
    await register(client, authenticator, 'Alex');
    const result = await client.call(RENAME, {displayName: name});
    expect(result.errors?.[0]?.extensions?.code).toBe('BAD_USER_INPUT');
    expect((await client.call(ME)).data!.me).toMatchObject({displayName: 'Alex'});
  });
});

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
    expect(finish.errors?.[0]).toMatchObject({
      message: 'This passkey isn\'t registered with this wallet.', extensions: {code: 'PASSKEY_NOT_REGISTERED'}
    });
  });

  test('a known passkey with a bad signature gets the generic error, not PASSKEY_NOT_REGISTERED', async () => {
    const {client, authenticator} = await setup();
    await register(client, authenticator);
    await client.call(SIGN_OUT);
    const begin = await client.call(BEGIN_SIGN_IN);
    const response = authenticator.authenticate(begin.data!.beginSignIn as PublicKeyCredentialRequestOptionsJSON);
    const signature = Buffer.from(response.response.signature, 'base64url');
    signature[signature.length - 1]! ^= 0xff;
    response.response.signature = signature.toString('base64url');
    const finish = await client.call(FINISH_SIGN_IN, {response});
    expect(finish.errors?.[0]).toMatchObject({
      message: 'The passkey could not be verified.', extensions: {code: 'UNAUTHENTICATED'}
    });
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
