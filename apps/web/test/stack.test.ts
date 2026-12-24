/**
 * End to end: the app's Apollo client against the real server, in process,
 * with a software passkey authenticator. Proves every request is sent by
 * trusted-document hash only, carries the CSRF header, and that passkey
 * registration, sign-out and sign-in work through the whole stack.
 */
import {gql} from '@apollo/client';
import {createHmac} from 'node:crypto';
import {createApp} from '@acapy-mobile-wallet/server';
import {generateStoreKey, openStore} from '@acapy-mobile-wallet/server/store';
import {SoftAuthenticator} from '@acapy-mobile-wallet/server/testing';
import {createFakeAcapy, FAKE_ADMIN_KEY, FAKE_ADMIN_URL} from '@acapy-mobile-wallet/server/testing/acapy';
import type {
  PublicKeyCredentialCreationOptionsJSON, PublicKeyCredentialRequestOptionsJSON
} from '@simplewebauthn/browser';
import {describe, expect, test} from 'vitest';
import {createApolloClient} from '../src/apollo';
import manifest from '../src/gql/persisted-documents.json';
import {
  BeginRegistrationMutation, BeginSignInMutation, ClearWebhookLogMutation, ConfirmEmailMutation, ConnectionsQuery,
  ConversationsQuery, CreateInvitationMutation, FinishRegistrationMutation, FinishSignInMutation,
  MarkConversationReadMutation, MeQuery, MessagesQuery, RenameAccountMutation, SendMessageMutation, SignOutMutation,
  StartEmailVerificationMutation, UpdateContactMutation, AccountVerificationChannelsQuery, WebhookLogQuery,
  WebhookTopicsQuery, BeginAddPasskeyMutation, BeginStepUpMutation, FinishAddPasskeyMutation, FinishStepUpMutation,
  PasskeysQuery, RemovePasskeyMutation
} from '../src/operations';
import {toContacts} from '../src/contacts';

const ORIGIN = 'http://localhost:5173';

interface SentRequest {
  query?: string;
  extensions?: {persistedQuery?: {version: number; sha256Hash: string}};
  csrf: string | null;
}

async function setup() {
  const outbox: Array<{to: string; subject: string; text: string}> = [];
  const store = await openStore({uri: 'sqlite://:memory:', key: generateStoreKey()});
  const acapy = createFakeAcapy();
  const app = createApp({
    persistedDocuments: manifest,
    store,
    auth: {rpId: 'localhost', rpName: 'Test', origin: ORIGIN, sessionTtlMs: 60_000, ceremonyTtlMs: 60_000},
    acapy: {adminUrl: FAKE_ADMIN_URL, adminApiKey: FAKE_ADMIN_KEY, walletLabel: 'Test', fetch: acapy.fetch},
    webhooks: {secret: 'test-webhook-secret', baseUrl: 'http://wallet.test'},
    push: {publicKey: 'test-public-key', privateKey: 'test-private-key', subject: 'mailto:test@example.org'},
    secureCookies: false,
    accountVerification: {email: async message => {
      outbox.push(message);
    }}
  });
  const sent: SentRequest[] = [];
  const jar = new Map<string, string>();
  // A fetch that behaves like the browser: keeps cookies between requests.
  const browserFetch: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    sent.push({...(await request.clone().json()), csrf: request.headers.get('x-mobile-wallet-csrf')});
    request.headers.set('cookie', [...jar].map(([k, v]) => `${k}=${v}`).join('; '));
    const response = await handler(request);
    for(const header of response.headers.getSetCookie()) {
      const [pair] = header.split(';');
      const [name, value] = [pair!.slice(0, pair!.indexOf('=')), pair!.slice(pair!.indexOf('=') + 1)];
      if(/Max-Age=0/.test(header)) {
        jar.delete(name);
      } else {
        jar.set(name, value);
      }
    }
    return response;
  };
  const {handler} = app;
  const client = createApolloClient({uri: 'http://localhost/graphql', fetch: browserFetch});
  return {client, sent, app, acapy, handler, outbox, close: () => store.close()};
}

describe('passkeys through Apollo Client', () => {
  test('register, sign out and sign back in, all by trusted-document hash', async () => {
    const {client, sent, close} = await setup();
    const authenticator = new SoftAuthenticator(ORIGIN, 'localhost');
    const me = async () => (await client.query({query: MeQuery, fetchPolicy: 'network-only'})).data?.me;

    expect(await me()).toBeNull();

    const beginReg = await client.mutate({mutation: BeginRegistrationMutation, variables: {displayName: 'Alex'}});
    const regOptions = beginReg.data!.beginRegistration as PublicKeyCredentialCreationOptionsJSON;
    const created = await client.mutate({
      mutation: FinishRegistrationMutation, variables: {response: authenticator.register(regOptions)}
    });
    expect(created.data!.finishRegistration.displayName).toBe('Alex');
    expect(await me()).toMatchObject({displayName: 'Alex'});

    await client.mutate({mutation: SignOutMutation});
    expect(await me()).toBeNull();

    const beginSignIn = await client.mutate({mutation: BeginSignInMutation});
    const signInOptions = beginSignIn.data!.beginSignIn as PublicKeyCredentialRequestOptionsJSON;
    await client.mutate({mutation: FinishSignInMutation, variables: {response: authenticator.authenticate(signInOptions)}});
    expect(await me()).toMatchObject({id: created.data!.finishRegistration.id});

    // Every request: hash only, a hash in the manifest, and the CSRF header.
    expect(sent.length).toBeGreaterThan(8);
    for(const body of sent) {
      expect(body.query).toBeUndefined();
      expect(Object.keys(manifest)).toContain(body.extensions?.persistedQuery?.sha256Hash);
      expect(body.csrf).toBe('1');
    }
    await close();
  });

  test('an operation that is not a trusted document fails before any request', async () => {
    const {client, sent, close} = await setup();
    const untrusted = gql`query Sneaky { me { id } }`;
    await expect(client.query({query: untrusted})).rejects.toThrow(/not a trusted document/);
    expect(sent).toHaveLength(0);
    await close();
  });
});

describe('developer tools through Apollo Client', () => {
  test('the webhook log and topic list load, and clear, by trusted-document hash', async () => {
    const {client, app, handler, close} = await setup();
    const authenticator = new SoftAuthenticator(ORIGIN, 'localhost');
    const beginReg = await client.mutate({mutation: BeginRegistrationMutation, variables: {displayName: 'Alex'}});
    const created = await client.mutate({mutation: FinishRegistrationMutation,
      variables: {response: authenticator.register(beginReg.data!.beginRegistration as PublicKeyCredentialCreationOptionsJSON)}});
    const {walletId} = (await app.tenants.forAccount(created.data!.finishRegistration.id))!;

    // The agent reports a connection, as ACA-Py would.
    const response = await handler(new Request('http://localhost/webhooks/topic/connections/', {
      method: 'POST',
      headers: {
        'content-type': 'application/json', 'x-wallet-id': walletId,
        'x-api-key': createHmac('sha256', 'test-webhook-secret').update(walletId).digest('base64url')
      },
      body: JSON.stringify({connection_id: 'c-1', state: 'active', their_label: 'Acme', invitation_key: 'secret'})
    }));
    expect(response.status).toBe(204);
    await app.dispatcher.drain();

    const log = await client.query({query: WebhookLogQuery, variables: {limit: 10}, fetchPolicy: 'network-only'});
    expect(log.data!.webhookLog).toMatchObject([{
      topic: 'connections', state: 'active', recordId: 'c-1', outcome: 'HANDLED', summary: 'Connected to Acme',
      payload: {connection_id: 'c-1', invitation_key: '[redacted]'}
    }]);
    const topics = await client.query({query: WebhookTopicsQuery});
    expect(topics.data!.webhookTopics.filter(topic => topic.implemented).map(topic => topic.topic)).toEqual(['basicmessages', 'connections']);

    await client.mutate({mutation: ClearWebhookLogMutation});
    const cleared = await client.query({query: WebhookLogQuery, variables: {limit: 10}, fetchPolicy: 'network-only'});
    expect(cleared.data!.webhookLog).toEqual([]);
    await close();
  });
});

describe('account names through Apollo Client', () => {
  test('renaming updates the cached account and returns the passkey details', async () => {
    const {client, close} = await setup();
    const authenticator = new SoftAuthenticator(ORIGIN, 'localhost');
    // The app sends no name: the server generates one, such as "Amber Falcon".
    const beginReg = await client.mutate({mutation: BeginRegistrationMutation, variables: {displayName: ''}});
    await client.mutate({mutation: FinishRegistrationMutation,
      variables: {response: authenticator.register(beginReg.data!.beginRegistration as PublicKeyCredentialCreationOptionsJSON)}});
    const me = await client.query({query: MeQuery, fetchPolicy: 'network-only'});
    expect(me.data?.me?.displayName).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+$/);

    const renamed = await client.mutate({mutation: RenameAccountMutation, variables: {displayName: 'Alex'}});
    expect(renamed.data!.renameAccount.passkey).toEqual({__typename: 'PasskeyUserDetails', rpId: 'localhost',
      userId: authenticator.credentials[0]!.userHandle, name: 'Alex', displayName: 'Alex'});
    // The account is normalized by id, so Me shows the new name without a refetch.
    expect((await client.query({query: MeQuery, fetchPolicy: 'cache-only'})).data?.me?.displayName).toBe('Alex');
    await close();
  });
});

describe('messages through Apollo Client', () => {
  test('receive, page, send and mark read, as the chat screen does', async () => {
    const {client, app, acapy, handler, close} = await setup();
    const authenticator = new SoftAuthenticator(ORIGIN, 'localhost');
    const beginReg = await client.mutate({mutation: BeginRegistrationMutation, variables: {displayName: 'Alex'}});
    const created = await client.mutate({mutation: FinishRegistrationMutation,
      variables: {response: authenticator.register(beginReg.data!.beginRegistration as PublicKeyCredentialCreationOptionsJSON)}});
    const {walletId} = (await app.tenants.forAccount(created.data!.finishRegistration.id))!;
    const wallet = acapy.wallets.get(walletId)!;
    wallet.connections.set('c-1', {connection_id: 'c-1', state: 'active', their_label: 'City Library'});

    for(const [id, content] of [['m-1', 'Your card is ready.'], ['m-2', 'Collect it at the front desk.']]) {
      await handler(new Request('http://localhost/webhooks/topic/basicmessages/', {
        method: 'POST',
        headers: {
          'content-type': 'application/json', 'x-wallet-id': walletId,
          'x-api-key': createHmac('sha256', 'test-webhook-secret').update(walletId).digest('base64url')
        },
        body: JSON.stringify({connection_id: 'c-1', message_id: id, content, state: 'received'})
      }));
      await app.dispatcher.drain();
    }

    const contacts = async () => toContacts(
      (await client.query({query: ConnectionsQuery, fetchPolicy: 'network-only'})).data!.connections,
      (await client.query({query: ConversationsQuery, fetchPolicy: 'network-only'})).data!.conversations);
    expect(await contacts()).toMatchObject([{
      id: 'c-1', name: 'City Library', unreadCount: 2, lastMessage: {preview: 'Collect it at the front desk.'}
    }]);

    const newest = await client.query({query: MessagesQuery, variables: {connectionId: 'c-1', limit: 1}});
    expect(newest.data!.messages.map(m => m.content)).toEqual(['Collect it at the front desk.']);
    const older = await client.query({query: MessagesQuery,
      variables: {connectionId: 'c-1', limit: 1, before: newest.data!.messages[0]!.id}});
    expect(older.data!.messages.map(m => m.content)).toEqual(['Your card is ready.']);

    const sent = await client.mutate({mutation: SendMessageMutation, variables: {connectionId: 'c-1', content: 'Thanks!'}});
    expect(sent.data!.sendMessage).toMatchObject({direction: 'SENT', status: 'PENDING'});
    await app.sender.drain();
    expect(wallet.sent).toEqual([{connectionId: 'c-1', content: 'Thanks!'}]);
    const latest = await client.query({query: MessagesQuery, variables: {connectionId: 'c-1', limit: 50},
      fetchPolicy: 'network-only'});
    expect(latest.data!.messages[0]).toMatchObject({content: 'Thanks!', status: 'SENT'});

    await client.mutate({mutation: MarkConversationReadMutation, variables: {connectionId: 'c-1'}});
    expect(await contacts()).toMatchObject([{unreadCount: 0, lastMessage: {direction: 'SENT', preview: 'Thanks!'}}]);
    app.sender.stop();
    await close();
  });
});

describe('contacts through Apollo Client', () => {
  test('my code is a short link on this origin that answers with the invitation', async () => {
    const {client, handler, close} = await setup();
    const authenticator = new SoftAuthenticator(ORIGIN, 'localhost');
    const beginReg = await client.mutate({mutation: BeginRegistrationMutation, variables: {displayName: 'Alex'}});
    await client.mutate({mutation: FinishRegistrationMutation,
      variables: {response: authenticator.register(beginReg.data!.beginRegistration as PublicKeyCredentialCreationOptionsJSON)}});

    const created = await client.mutate({mutation: CreateInvitationMutation});
    const code = created.data!.createInvitation;
    expect(code.url).toMatch(new RegExp(`^${ORIGIN}/oob/[A-Za-z0-9_-]+$`));
    const response = await handler(new Request(code.url, {headers: {accept: 'application/json'}}));
    expect(await response.json()).toMatchObject({'@id': code.invitationId, label: 'Alex'});
    await close();
  });

  test('a nickname and notes, once saved, show wherever the contact does, without a refetch', async () => {
    const {client, app, acapy, close} = await setup();
    const authenticator = new SoftAuthenticator(ORIGIN, 'localhost');
    const beginReg = await client.mutate({mutation: BeginRegistrationMutation, variables: {displayName: 'Alex'}});
    const created = await client.mutate({mutation: FinishRegistrationMutation,
      variables: {response: authenticator.register(beginReg.data!.beginRegistration as PublicKeyCredentialCreationOptionsJSON)}});
    const {walletId} = (await app.tenants.forAccount(created.data!.finishRegistration.id))!;
    acapy.wallets.get(walletId)!.connections.set('c-1', {connection_id: 'c-1', state: 'active', their_label: 'City Library'});

    const connections = await client.query({query: ConnectionsQuery});
    expect(toContacts(connections.data!.connections, [])[0]).toMatchObject({name: 'City Library', nickname: null});

    const updated = await client.mutate({mutation: UpdateContactMutation,
      variables: {connectionId: 'c-1', nickname: 'Library', notes: 'Card number on the back.'}});
    expect(updated.data!.updateContact).toMatchObject({nickname: 'Library', notes: 'Card number on the back.'});
    const cached = await client.query({query: ConnectionsQuery, fetchPolicy: 'cache-only'});
    expect(toContacts(cached.data!.connections, [])[0]).toMatchObject({
      name: 'Library', theirName: 'City Library', notes: 'Card number on the back.'
    });
    await close();
  });
});

describe('verifying the account through Apollo Client', () => {
  test('an emailed code verifies the account, and the cached account shows it', async () => {
    const {client, outbox, close} = await setup();
    const authenticator = new SoftAuthenticator(ORIGIN, 'localhost');
    const beginReg = await client.mutate({mutation: BeginRegistrationMutation, variables: {displayName: 'Alex'}});
    await client.mutate({mutation: FinishRegistrationMutation,
      variables: {response: authenticator.register(beginReg.data!.beginRegistration as PublicKeyCredentialCreationOptionsJSON)}});
    expect((await client.query({query: AccountVerificationChannelsQuery})).data!.accountVerificationChannels)
      .toMatchObject({email: true, phone: false});
    expect((await client.query({query: MeQuery, fetchPolicy: 'network-only'})).data!.me).toMatchObject({verified: false});

    const started = await client.mutate({mutation: StartEmailVerificationMutation, variables: {email: 'Alex@Example.org'}});
    expect(started.data!.startEmailVerification.sentTo).toBe('alex@example.org');
    const code = outbox.at(-1)!.text.match(/\d{6}/)![0];
    await client.mutate({mutation: ConfirmEmailMutation, variables: {code}});
    // The account is normalized by id: Me shows the verified address without a refetch.
    expect((await client.query({query: MeQuery, fetchPolicy: 'cache-only'})).data!.me).toMatchObject({
      verified: true, email: {value: 'alex@example.org'}, phone: null
    });
    await close();
  });
});

describe('passkeys through Apollo Client', () => {
  test('confirm, add a synced passkey, and remove the first, by trusted-document hash', async () => {
    const {client, outbox, close} = await setup();
    const phone = new SoftAuthenticator(ORIGIN, 'localhost');
    const beginReg = await client.mutate({mutation: BeginRegistrationMutation, variables: {displayName: 'Alex'}});
    await client.mutate({mutation: FinishRegistrationMutation,
      variables: {response: phone.register(beginReg.data!.beginRegistration as PublicKeyCredentialCreationOptionsJSON)}});
    await client.mutate({mutation: StartEmailVerificationMutation, variables: {email: 'alex@example.org'}});
    await client.mutate({mutation: ConfirmEmailMutation, variables: {code: outbox.at(-1)!.text.match(/\d{6}/)![0]}});

    const beginStepUp = await client.mutate({mutation: BeginStepUpMutation});
    await client.mutate({mutation: FinishStepUpMutation,
      variables: {response: phone.authenticate(beginStepUp.data!.beginStepUp as PublicKeyCredentialRequestOptionsJSON)}});
    const laptop = new SoftAuthenticator(ORIGIN, 'localhost', {synced: true});
    const beginAdd = await client.mutate({mutation: BeginAddPasskeyMutation, variables: {name: 'Laptop'}});
    const added = await client.mutate({mutation: FinishAddPasskeyMutation,
      variables: {response: laptop.register(beginAdd.data!.beginAddPasskey as PublicKeyCredentialCreationOptionsJSON)}});
    expect(added.data!.finishAddPasskey).toMatchObject({name: 'Laptop', synced: true});

    const listed = await client.query({query: PasskeysQuery, fetchPolicy: 'network-only'});
    expect(listed.data!.passkeys.map(p => p.name)).toEqual(['Passkey 1', 'Laptop']);
    const removed = await client.mutate({mutation: RemovePasskeyMutation, variables: {id: listed.data!.passkeys[0]!.id}});
    expect(removed.data!.removePasskey.passkeys.map(p => p.name)).toEqual(['Laptop']);
    await close();
  });
});
