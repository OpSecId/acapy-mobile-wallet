import {createServer} from 'node:http';
import type {AddressInfo} from 'node:net';
import type {PublicKeyCredentialCreationOptionsJSON} from '@simplewebauthn/server';
import {afterEach, describe, expect, test} from 'vitest';
import {CSRF_HEADER} from '../src/app';
import {normalizeInviteCode} from '../src/auth/InviteService';
import {inviteLink, parseDuration, runInviteCommand} from '../src/auth/inviteCommand';
import {clientAddress} from '../src/limits/clientAddress';
import {RateLimiter, rateLimited, type RateLimitSettings} from '../src/limits/RateLimiter';
import {createClient, ORIGIN, RP_ID, sha256Hex, startServer} from './support/harness';
import {BEGIN_REG, BEGIN_SIGN_IN, DOCS, FINISH_REG, ME} from './support/flows';
import {SoftAuthenticator} from './support/softAuthenticator';

const MODE = 'query RegistrationMode { registrationMode }';
const BEGIN_INVITED = 'mutation BeginInvited($displayName: String!, $inviteCode: String) ' +
  '{ beginRegistration(displayName: $displayName, inviteCode: $inviteCode) }';

const HOUR = 60 * 60 * 1000;

let cleanup: Array<() => Promise<unknown> | unknown> = [];
afterEach(async () => {
  for(const fn of cleanup.reverse()) {
    await fn();
  }
  cleanup = [];
});

async function setup(options?: Parameters<typeof startServer>[1]) {
  const server = await startServer([...DOCS, MODE, BEGIN_INVITED], options);
  cleanup.push(() => server.store.close());
  const client = (remoteAddress = '192.0.2.1') => createClient(server.app.handler, {remoteAddress});
  return {...server, client};
}

type Client = ReturnType<typeof createClient>;

async function begin(client: Client, inviteCode?: string) {
  const result = await client.call(BEGIN_INVITED, {displayName: 'Alex', inviteCode});
  return {result, options: result.data?.beginRegistration as PublicKeyCredentialCreationOptionsJSON | undefined};
}

async function create(client: Client, inviteCode?: string) {
  const {result, options} = await begin(client, inviteCode);
  if(!options) {
    return result;
  }
  return client.call(FINISH_REG, {response: new SoftAuthenticator(ORIGIN, RP_ID).register(options)});
}

const code = (result: {errors?: Array<{extensions?: {code?: string}}>}) => result.errors?.[0]?.extensions?.code;

describe('rate limiter', () => {
  const rules: RateLimitSettings = {
    beginRegistration: {limit: 2, windowMs: 1000},
    finishRegistration: {limit: 1, windowMs: 1000},
    beginSignIn: {limit: 1, windowMs: 1000},
    newWallet: {limit: 1, windowMs: 120_000},
    shortLink: {limit: 1, windowMs: 1000},
    createInvitation: {limit: 1, windowMs: 1000},
    accountVerificationCode: {limit: 1, windowMs: 1000},
    accountVerificationTarget: {limit: 1, windowMs: 1000},
    sms: {limit: 1, windowMs: 1000}
  };

  test('allows the limit in a window, then says how long to wait, then allows again', () => {
    let time = 10_000;
    const limiter = new RateLimiter(rules, () => time);
    expect(limiter.take('beginRegistration', 'a')).toBe(0);
    expect(limiter.take('beginRegistration', 'a')).toBe(0);
    time += 400;
    expect(limiter.take('beginRegistration', 'a')).toBe(600);
    expect(limiter.take('beginRegistration', 'b')).toBe(0);
    expect(limiter.take('beginSignIn', 'a')).toBe(0);
    time += 600;
    expect(limiter.take('beginRegistration', 'a')).toBe(0);
  });

  test('forgets windows that have ended', () => {
    let time = 0;
    const limiter = new RateLimiter(rules, () => time);
    for(let i = 0; i < 50; i++) {
      limiter.take('beginSignIn', `client-${i}`);
    }
    limiter.take('newWallet', '*');
    expect(limiter.size).toBe(51);
    time += 61_000;
    limiter.take('beginSignIn', 'late');
    // The sign-in windows (1 s) ended; the wallet window (2 min) has not.
    expect(limiter.size).toBe(2);
  });

  test('the error says when to try again, in minutes and in seconds', () => {
    expect(rateLimited(30_000).message).toBe('Too many attempts. Try again in 1 minute.');
    const error = rateLimited(25 * 60 * 1000 + 1);
    expect(error.message).toBe('Too many attempts. Try again in 26 minutes.');
    expect(error.extensions).toEqual({code: 'RATE_LIMITED', retryAfterSeconds: 1501});
  });
});

describe('client address', () => {
  test('without trusted proxies, X-Forwarded-For is ignored', () => {
    expect(clientAddress('192.0.2.1', '198.51.100.7', 0)).toBe('192.0.2.1');
  });

  test('behind one proxy, the client is the last entry the proxy appended', () => {
    expect(clientAddress('10.0.0.2', '198.51.100.7', 1)).toBe('198.51.100.7');
  });

  test('entries a client forges to the left are never used', () => {
    expect(clientAddress('10.0.0.2', '203.0.113.9, 203.0.113.10, 198.51.100.7', 1)).toBe('198.51.100.7');
    expect(clientAddress('10.0.0.3', '203.0.113.9, 198.51.100.7, 10.0.0.2', 2)).toBe('198.51.100.7');
  });

  test('a request that skipped the proxy, with no header, counts by its own address', () => {
    expect(clientAddress('192.0.2.1', null, 1)).toBe('192.0.2.1');
    expect(clientAddress(undefined, null, 0)).toBe('unknown');
  });

  test('IPv6 counts by /64, and IPv4-mapped and port forms by their IPv4 address', () => {
    expect(clientAddress('2001:db8:1:2:aaaa::1', null, 0)).toBe('2001:db8:1:2::/64');
    expect(clientAddress('2001:db8:1:2:bbbb:cccc:dddd:eeee', null, 0)).toBe('2001:db8:1:2::/64');
    expect(clientAddress('2001:db8::1', null, 0)).toBe('2001:db8:0:0::/64');
    expect(clientAddress('::ffff:192.0.2.1', null, 0)).toBe('192.0.2.1');
    expect(clientAddress('10.0.0.2', '[2001:db8:1:2::9]:4711', 1)).toBe('2001:db8:1:2::/64');
    expect(clientAddress('10.0.0.2', '198.51.100.7:4711', 1)).toBe('198.51.100.7');
  });
});

describe('rate limits', () => {
  test('starting wallet creation is limited per client address', async () => {
    const {client} = await setup({registration: {rateLimits: {beginRegistration: {limit: 2, windowMs: HOUR}}}});
    const first = client();
    expect(code((await begin(first)).result)).toBeUndefined();
    expect(code((await begin(first)).result)).toBeUndefined();
    const {result} = await begin(first);
    expect(code(result)).toBe('RATE_LIMITED');
    expect(result.errors![0]!.message).toBe('Too many attempts. Try again in 60 minutes.');
    expect(result.errors![0]!.extensions!.retryAfterSeconds).toBeGreaterThan(3590);
    // The same address with a fresh cookie jar is still limited; another address is not.
    expect(code((await begin(client())).result)).toBe('RATE_LIMITED');
    expect(code((await begin(client('192.0.2.2'))).result)).toBeUndefined();
  });

  test('finishing wallet creation is limited per client address', async () => {
    const {client, acapy} = await setup({registration: {rateLimits: {finishRegistration: {limit: 1, windowMs: HOUR}}}});
    expect(code(await create(client()))).toBeUndefined();
    expect(code(await create(client()))).toBe('RATE_LIMITED');
    expect(acapy.wallets.size).toBe(1);
  });

  test('starting a sign-in is limited per client address', async () => {
    const {client} = await setup({registration: {rateLimits: {beginSignIn: {limit: 1, windowMs: HOUR}}}});
    expect(code(await client().call(BEGIN_SIGN_IN))).toBeUndefined();
    expect(code(await client().call(BEGIN_SIGN_IN))).toBe('RATE_LIMITED');
    expect(code(await client('192.0.2.2').call(BEGIN_SIGN_IN))).toBeUndefined();
  });

  test('new wallets are limited on the whole server, before a wallet is made', async () => {
    const {client, acapy} = await setup({registration: {rateLimits: {newWallet: {limit: 2, windowMs: HOUR}}}});
    expect(code(await create(client('192.0.2.1')))).toBeUndefined();
    expect(code(await create(client('192.0.2.2')))).toBeUndefined();
    const third = client('192.0.2.3');
    expect(code(await create(third))).toBe('RATE_LIMITED');
    expect(acapy.wallets.size).toBe(2);
    expect((await third.call(ME)).data!.me).toBeNull();
  });

  test('over HTTP, limits count by the socket address, or by X-Forwarded-For behind a trusted proxy', async () => {
    async function listen(trustedProxies: number) {
      const {app} = await setup({
        registration: {trustedProxies, rateLimits: {beginSignIn: {limit: 1, windowMs: HOUR}}}
      });
      const http = createServer(app.handler);
      await new Promise<void>(resolve => http.listen(0, '127.0.0.1', resolve));
      cleanup.push(() => new Promise(resolve => http.close(resolve)));
      const {port} = http.address() as AddressInfo;
      return (forwardedFor: string) => fetch(`http://127.0.0.1:${port}/graphql`, {
        method: 'POST',
        headers: {'content-type': 'application/json', [CSRF_HEADER]: '1', 'x-forwarded-for': forwardedFor},
        body: JSON.stringify({extensions: {persistedQuery: {version: 1, sha256Hash: sha256Hex(BEGIN_SIGN_IN)}}})
      }).then(response => response.json() as Promise<{errors?: Array<{extensions?: {code?: string}}>}>);
    }
    // Without a trusted proxy a client cannot dodge the limit with the header.
    const direct = await listen(0);
    expect(code(await direct('198.51.100.1'))).toBeUndefined();
    expect(code(await direct('198.51.100.2'))).toBe('RATE_LIMITED');
    // Behind one proxy, each forwarded client has its own limit.
    const proxied = await listen(1);
    expect(code(await proxied('198.51.100.1'))).toBeUndefined();
    expect(code(await proxied('198.51.100.2'))).toBeUndefined();
    expect(code(await proxied('198.51.100.1'))).toBe('RATE_LIMITED');
  });
});

describe('registration modes', () => {
  test('open is the default, and an invite code is ignored', async () => {
    const {client} = await setup();
    const c = client();
    expect((await c.call(MODE)).data!.registrationMode).toBe('OPEN');
    expect(code(await create(c, 'not-a-code'))).toBeUndefined();
  });

  test('closed refuses new wallets but still lets users start signing in', async () => {
    const {client, acapy} = await setup({registration: {mode: 'closed'}});
    const c = client();
    expect((await c.call(MODE)).data!.registrationMode).toBe('CLOSED');
    const {result} = await begin(c);
    expect(code(result)).toBe('REGISTRATION_CLOSED');
    expect(result.errors![0]!.message).toBe('This wallet isn\'t accepting new accounts.');
    expect(code(await c.call(BEGIN_SIGN_IN))).toBeUndefined();
    expect(acapy.wallets.size).toBe(0);
  });

  test('invite mode needs a live invite code', async () => {
    const {client, app} = await setup({registration: {mode: 'invite'}});
    const c = client();
    expect((await c.call(MODE)).data!.registrationMode).toBe('INVITE');
    expect(code((await begin(c)).result)).toBe('INVITE_INVALID');
    expect(code((await begin(c, 'ABCD-EFGH')).result)).toBe('INVITE_INVALID');
    expect(code((await begin(c, 'nonsense')).result)).toBe('INVITE_INVALID');
    const invite = await app.invites.create({uses: 1, expiresInMs: HOUR});
    expect(code(await create(c, invite.code))).toBeUndefined();
    expect((await c.call(ME)).data!.me).toMatchObject({displayName: 'Alex'});
  });

  test('codes ignore case and separators', async () => {
    const {client, app} = await setup({registration: {mode: 'invite'}});
    const invite = await app.invites.create({uses: 1, expiresInMs: HOUR});
    expect(code(await create(client(), ` ${invite.code.replace('-', '').toLowerCase()} `))).toBeUndefined();
    expect(normalizeInviteCode('k7qm 2hzd')).toBe('K7QM2HZD');
    expect(normalizeInviteCode('K7QM-2HZ0')).toBeNull(); // 0 is not in the alphabet
  });

  test('an invite creates as many wallets as it has uses, then stops working', async () => {
    const {client, app, acapy} = await setup({registration: {mode: 'invite'}});
    const invite = await app.invites.create({uses: 2, expiresInMs: HOUR});
    expect(code(await create(client('192.0.2.1'), invite.code))).toBeUndefined();
    expect((await app.invites.list())[0]).toMatchObject({id: invite.id, usesLeft: 1, uses: 2});
    expect(code(await create(client('192.0.2.2'), invite.code))).toBeUndefined();
    expect(await app.invites.list()).toEqual([]);
    expect(code(await create(client('192.0.2.3'), invite.code))).toBe('INVITE_INVALID');
    expect(acapy.wallets.size).toBe(2);
  });

  test('starting and abandoning the passkey prompt takes no use', async () => {
    const {client, app} = await setup({registration: {mode: 'invite'}});
    const invite = await app.invites.create({uses: 1, expiresInMs: HOUR});
    expect((await begin(client('192.0.2.1'), invite.code)).options).toBeDefined();
    expect((await begin(client('192.0.2.1'), invite.code)).options).toBeDefined();
    expect((await app.invites.list())[0]!.usesLeft).toBe(1);
    expect(code(await create(client('192.0.2.2'), invite.code))).toBeUndefined();
  });

  test('when two people race for the last use, only one wallet is created', async () => {
    const {client, app, acapy} = await setup({registration: {mode: 'invite'}});
    const invite = await app.invites.create({uses: 1, expiresInMs: HOUR});
    const first = client('192.0.2.1');
    const second = client('192.0.2.2');
    const a = await begin(first, invite.code);
    const b = await begin(second, invite.code);
    const finish = (c: Client, options: PublicKeyCredentialCreationOptionsJSON) =>
      c.call(FINISH_REG, {response: new SoftAuthenticator(ORIGIN, RP_ID).register(options)});
    expect(code(await finish(first, a.options!))).toBeUndefined();
    expect(code(await finish(second, b.options!))).toBe('INVITE_INVALID');
    expect(acapy.wallets.size).toBe(1);
    expect((await second.call(ME)).data!.me).toBeNull();
  });

  test('an expired or revoked invite does not work', async () => {
    const {client, app} = await setup({registration: {mode: 'invite'}});
    const expired = await app.invites.create({uses: 1, expiresInMs: 1});
    await new Promise(resolve => setTimeout(resolve, 10));
    expect(code((await begin(client(), expired.code)).result)).toBe('INVITE_INVALID');
    const revoked = await app.invites.create({uses: 5, expiresInMs: HOUR});
    expect(await app.invites.revoke(revoked.id)).toBe(true);
    expect(await app.invites.revoke(revoked.id)).toBe(false);
    expect(code((await begin(client(), revoked.code)).result)).toBe('INVITE_INVALID');
    expect(await app.invites.list()).toEqual([]);
  });

  test('an invite revoked during the passkey prompt creates no wallet', async () => {
    const {client, app, acapy} = await setup({registration: {mode: 'invite'}});
    const invite = await app.invites.create({uses: 1, expiresInMs: HOUR});
    const c = client();
    const {options} = await begin(c, invite.code);
    await app.invites.revoke(invite.id);
    const result = await c.call(FINISH_REG, {response: new SoftAuthenticator(ORIGIN, RP_ID).register(options!)});
    expect(code(result)).toBe('INVITE_INVALID');
    expect(acapy.wallets.size).toBe(0);
  });

  test('a call that leaves out inviteCode is refused in invite mode', async () => {
    const {client} = await setup({registration: {mode: 'invite'}});
    const result = await client().call(BEGIN_REG, {displayName: 'Alex'});
    expect(code(result)).toBe('INVITE_INVALID');
  });
});

describe('pnpm invite', () => {
  async function run(args: string[], mode = 'invite') {
    const {app} = await setup({registration: {mode: 'invite'}});
    const lines: string[] = [];
    const exit = await runInviteCommand(args, {
      invites: app.invites, origin: 'https://wallet.example.org/', mode, print: line => lines.push(line)
    });
    return {exit, output: lines.join('\n'), app, lines};
  }

  test('creates an invite and prints its code and link once', async () => {
    const {exit, output, app} = await run(['--uses', '3', '--expires', '12h']);
    expect(exit).toBe(0);
    const inviteCode = /Code: (\S+)/.exec(output)![1]!;
    expect(inviteCode).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(output).toContain(`Link: https://wallet.example.org/#/invite/${inviteCode}`);
    expect(output).not.toContain('Note:');
    const [invite] = await app.invites.list();
    expect(invite).toMatchObject({usesLeft: 3, uses: 3});
    const hours = (Date.parse(invite!.expiresAt) - Date.now()) / HOUR;
    expect(hours).toBeGreaterThan(11.9);
    expect(hours).toBeLessThanOrEqual(12);
  });

  test('lists and revokes invites without ever showing codes', async () => {
    const {app} = await run([]);
    const created = await app.invites.create({uses: 2, expiresInMs: HOUR});
    const lines: string[] = [];
    const options = {invites: app.invites, origin: ORIGIN, mode: 'invite', print: (line: string) => lines.push(line)};
    expect(await runInviteCommand(['--list'], options)).toBe(0);
    expect(lines.join('\n')).toContain(`${created.id}  2 of 2 uses left`);
    expect(lines.join('\n')).not.toContain(created.code);
    expect(lines).toHaveLength(2);
    expect(await runInviteCommand(['--revoke', created.id], options)).toBe(0);
    expect(await runInviteCommand(['--revoke', created.id], options)).toBe(1);
    expect(await app.invites.list()).toHaveLength(1);
  });

  test('rejects bad arguments, and warns when the server is not in invite mode', async () => {
    expect((await run(['--uses', '0'])).exit).toBe(2);
    expect((await run(['--expires', '7 days'])).exit).toBe(2);
    expect((await run(['--bogus'])).exit).toBe(2);
    expect((await run(['--help'])).output).toContain('Usage:');
    expect((await run([], 'open')).output).toContain('MOBILE_WALLET_REGISTRATION is "open"');
  });

  test('durations and links', () => {
    expect(parseDuration('30m')).toBe(30 * 60 * 1000);
    expect(parseDuration('7d')).toBe(7 * 24 * HOUR);
    expect(parseDuration('0d')).toBeNull();
    expect(parseDuration('1w')).toBeNull();
    expect(inviteLink('https://w.example/', 'ABCD-EFGH')).toBe('https://w.example/#/invite/ABCD-EFGH');
  });
});
