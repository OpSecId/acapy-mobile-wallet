import {describe, expect, test} from 'vitest';
import {InvitationError} from '../src/acapy/invitations';
import {PublicFetchError, type PublicFetcher, type PublicResponse} from '../src/invitations/publicFetch';
import {resolveInvitation} from '../src/invitations/resolveInvitation';

const INVITATION = {
  '@type': 'https://didcomm.org/out-of-band/1.1/invitation',
  '@id': 'a8c9c1f6-7d1e-4c55-9a52-6a1f1f2c3b4d',
  label: 'Example Issuer',
  handshake_protocols: ['https://didcomm.org/didexchange/1.1'],
  services: ['did:peer:2.Ez6LS']
};
const LONG = `https://issuer.example/connect?oob=${Buffer.from(JSON.stringify(INVITATION)).toString('base64url')}`;

const json = (body: unknown): PublicResponse =>
  ({status: 200, location: null, contentType: 'application/json', body: JSON.stringify(body)});
const redirect = (location: string): PublicResponse =>
  ({status: 302, location, contentType: null, body: ''});
const status = (code: number): PublicResponse => ({status: code, location: null, contentType: null, body: ''});

/** A fetcher that answers from a table, and records what it was asked. */
function table(routes: Record<string, PublicResponse | Error>) {
  const calls: Array<{url: string; accept: string}> = [];
  const fetcher: PublicFetcher = async (url, accept) => {
    calls.push({url: url.href, accept});
    const answer = routes[url.href];
    if(answer instanceof Error) {
      throw answer;
    }
    return answer ?? status(404);
  };
  return {fetcher, calls};
}

const rejects = (promise: Promise<unknown>, message: string | RegExp) =>
  expect(promise).rejects.toSatisfy(error => error instanceof InvitationError &&
    (typeof message === 'string' ? error.message === message : message.test(error.message)));

describe('resolveInvitation', () => {
  test('reads invitation JSON and long links without fetching anything', async () => {
    const {fetcher, calls} = table({});
    expect(await resolveInvitation(JSON.stringify(INVITATION), fetcher)).toEqual(INVITATION);
    expect(await resolveInvitation(`  ${LONG}\n`, fetcher)).toEqual(INVITATION);
    expect(calls).toEqual([]);
  });

  test('still refuses legacy c_i links without fetching them', async () => {
    const {fetcher, calls} = table({});
    await expect(resolveInvitation('https://issuer.example/?c_i=abc', fetcher)).rejects.toBeInstanceOf(InvitationError);
    expect(calls).toEqual([]);
  });

  test('opens a short link that answers JSON, asking for JSON', async () => {
    const {fetcher, calls} = table({'https://s.example/abc': json(INVITATION)});
    expect(await resolveInvitation('https://s.example/abc', fetcher)).toEqual(INVITATION);
    expect(calls).toEqual([{url: 'https://s.example/abc', accept: 'application/json'}]);
  });

  test('follows a short link\'s redirect to the long link, and a chain of short links', async () => {
    const {fetcher} = table({
      'https://s.example/a': redirect('/b'),
      'https://s.example/b': redirect(LONG)
    });
    expect(await resolveInvitation('https://s.example/a', fetcher)).toEqual(INVITATION);
  });

  test('reads an interaction URL\'s didcomm protocol', async () => {
    const {fetcher, calls} = table({
      'https://verifier.example/i/1?iuv=1': json({protocols: {didcomm: LONG, vcapi: 'https://verifier.example/x'}})
    });
    expect(await resolveInvitation('https://verifier.example/i/1?iuv=1', fetcher)).toEqual(INVITATION);
    expect(calls).toHaveLength(1);
  });

  test('accepts the interaction: and web+interaction: prefixes', async () => {
    const {fetcher} = table({'https://verifier.example/i/1?iuv=1': json({protocols: {didcomm: LONG}})});
    expect(await resolveInvitation('interaction:https://verifier.example/i/1?iuv=1', fetcher)).toEqual(INVITATION);
    expect(await resolveInvitation('web+interaction:https://verifier.example/i/1?iuv=1', fetcher)).toEqual(INVITATION);
  });

  test('opens a didcomm protocol that is itself a short link', async () => {
    const {fetcher} = table({
      'https://verifier.example/i/1?iuv=1': json({protocols: {didcomm: 'https://s.example/abc'}}),
      'https://s.example/abc': json(INVITATION)
    });
    expect(await resolveInvitation('https://verifier.example/i/1?iuv=1', fetcher)).toEqual(INVITATION);
  });

  test('follows interact up to two hops, then stops', async () => {
    const two = table({
      'https://a.example/?iuv=1': json({protocols: {interact: 'https://b.example/?iuv=1'}}),
      'https://b.example/?iuv=1': json({protocols: {interact: 'https://c.example/?iuv=1'}}),
      'https://c.example/?iuv=1': json({protocols: {didcomm: LONG}})
    });
    expect(await resolveInvitation('https://a.example/?iuv=1', two.fetcher)).toEqual(INVITATION);

    const three = table({
      'https://a.example/?iuv=1': json({protocols: {interact: 'https://b.example/?iuv=1'}}),
      'https://b.example/?iuv=1': json({protocols: {interact: 'https://c.example/?iuv=1'}}),
      'https://c.example/?iuv=1': json({protocols: {interact: 'https://d.example/?iuv=1'}}),
      'https://d.example/?iuv=1': json({protocols: {didcomm: LONG}})
    });
    await rejects(resolveInvitation('https://a.example/?iuv=1', three.fetcher), /doesn't support yet/);
    expect(three.calls).toHaveLength(3);
  });

  test('says when an interaction offers no DIDComm', async () => {
    const {fetcher} = table({'https://v.example/?iuv=1': json({protocols: {vcapi: 'https://v.example/x'}})});
    await rejects(resolveInvitation('https://v.example/?iuv=1', fetcher),
      'This code starts a kind of interaction this wallet doesn\'t support yet.');
  });

  test('stops after five requests', async () => {
    const routes: Record<string, PublicResponse> = {};
    for(let i = 0; i < 10; i++) {
      routes[`https://s.example/${i}`] = redirect(`https://s.example/${i + 1}`);
    }
    const {fetcher, calls} = table(routes);
    await rejects(resolveInvitation('https://s.example/0', fetcher), 'This link redirects too many times.');
    expect(calls).toHaveLength(5);
  });

  test('explains expired links, failures and pages without an invitation', async () => {
    const {fetcher} = table({
      'https://s.example/gone': status(410),
      'https://s.example/broken': status(500),
      'https://s.example/page': {status: 200, location: null, contentType: 'text/html', body: '<html></html>'},
      'https://s.example/other': json({hello: 'world'}),
      'https://s.example/nowhere': {status: 302, location: null, contentType: null, body: ''}
    });
    await rejects(resolveInvitation('https://s.example/missing', fetcher),
      'This invitation link has expired or does not exist.');
    await rejects(resolveInvitation('https://s.example/gone', fetcher),
      'This invitation link has expired or does not exist.');
    await rejects(resolveInvitation('https://s.example/broken', fetcher), 'This link could not be opened.');
    await rejects(resolveInvitation('https://s.example/page', fetcher), 'This link has no invitation in it.');
    await rejects(resolveInvitation('https://s.example/other', fetcher), 'This link has no invitation in it.');
    await rejects(resolveInvitation('https://s.example/nowhere', fetcher), 'This link could not be opened.');
  });

  test('passes on why the fetcher refused, and hides other errors', async () => {
    const {fetcher} = table({
      'https://s.example/private': new PublicFetchError('This link points to a private network address.'),
      'https://s.example/crash': new Error('ECONNRESET 10.0.0.5')
    });
    await rejects(resolveInvitation('https://s.example/private', fetcher),
      'This link points to a private network address.');
    await rejects(resolveInvitation('https://s.example/crash', fetcher), 'This link could not be opened.');
  });
});
