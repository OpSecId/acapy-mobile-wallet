import {afterEach, describe, expect, test, vi} from 'vitest';
import {normalizeEmail, normalizePhone} from '../src/accountVerification/addresses';
import {accountVerificationConfig} from '../src/accountVerification/config';
import {createTwilioSender} from '../src/accountVerification/senders';
import {createClient, lastCode, ORIGIN, RP_ID, startServer} from './support/harness';
import {DOCS, register} from './support/flows';
import {SoftAuthenticator} from './support/softAuthenticator';

const ACCOUNT = 'id verified email { value verifiedAt } phone { value verifiedAt }';
const ME = `query Me { me { ${ACCOUNT} } }`;
const CHANNELS = 'query AccountVerificationChannels { accountVerificationChannels { email phone } }';
const START_EMAIL = 'mutation StartEmail($email: String!) { startEmailVerification(email: $email) { sentTo expiresAt } }';
const START_PHONE = 'mutation StartPhone($phone: String!) { startPhoneVerification(phone: $phone) { sentTo expiresAt } }';
const CONFIRM_EMAIL = `mutation ConfirmEmail($code: String!) { confirmEmail(code: $code) { ${ACCOUNT} } }`;
const CONFIRM_PHONE = `mutation ConfirmPhone($code: String!) { confirmPhone(code: $code) { ${ACCOUNT} } }`;
const REMOVE_EMAIL = `mutation RemoveEmail { removeEmail { ${ACCOUNT} } }`;
const REMOVE_PHONE = `mutation RemovePhone { removePhone { ${ACCOUNT} } }`;
const VERIFY_DOCS = [...DOCS, ME, CHANNELS, START_EMAIL, START_PHONE, CONFIRM_EMAIL, CONFIRM_PHONE, REMOVE_EMAIL,
  REMOVE_PHONE];

type Account = {verified: boolean; email: {value: string} | null; phone: {value: string} | null};

let close: (() => Promise<unknown>) | undefined;
afterEach(async () => {
  vi.useRealTimers();
  await close?.();
  close = undefined;
});

async function setup(options: Parameters<typeof startServer>[1] = {}) {
  const server = await startServer(VERIFY_DOCS, options);
  close = () => server.store.close();
  return server;
}

type Server = Awaited<ReturnType<typeof setup>>;

async function user(server: Server, name = 'Alex') {
  const client = createClient(server.app.handler);
  await register(client, new SoftAuthenticator(ORIGIN, RP_ID), name);
  return client;
}

const code = (result: {errors?: Array<{message: string; extensions?: {code?: string}}>}) => result.errors?.[0];

/** A code that is not the one sent: same length, different digits. */
const wrong = (right: string) => right.split('').map(d => String((Number(d) + 1) % 10)).join('');

describe('verifying an email address', () => {
  test('a code sent to the address confirms it, and the account is verified', async () => {
    const server = await setup();
    const client = await user(server);
    expect(((await client.call(ME)).data!.me as Account).verified).toBe(false);

    const started = await client.call(START_EMAIL, {email: '  Alex@Example.ORG '});
    expect(started.errors).toBeUndefined();
    expect(started.data!.startEmailVerification).toMatchObject({sentTo: 'alex@example.org'});
    expect(server.outbox).toHaveLength(1);
    expect(server.outbox[0]).toMatchObject({kind: 'email', to: 'alex@example.org'});
    expect(server.outbox[0]!.text).toMatch(/^Your verification code\nYour Test Wallet verification code is \d{6}\./);

    const confirmed = await client.call(CONFIRM_EMAIL, {code: lastCode(server.outbox, 'alex@example.org')});
    expect(confirmed.errors).toBeUndefined();
    expect(confirmed.data!.confirmEmail).toMatchObject({verified: true, email: {value: 'alex@example.org'}, phone: null});
    expect(((await client.call(ME)).data!.me as Account).email?.value).toBe('alex@example.org');
  });

  test('refuses an address that is not one, and one already verified', async () => {
    const server = await setup();
    const client = await user(server);
    expect(code(await client.call(START_EMAIL, {email: 'not an email'}))).toMatchObject({
      message: 'Enter an email address such as name@example.org.', extensions: {code: 'BAD_USER_INPUT'}
    });
    await client.call(START_EMAIL, {email: 'alex@example.org'});
    await client.call(CONFIRM_EMAIL, {code: lastCode(server.outbox, 'alex@example.org')});
    expect(code(await client.call(START_EMAIL, {email: 'ALEX@example.org'}))?.message)
      .toBe('This email address is already verified.');
  });

  test('a wrong code says so, and five wrong codes end the code', async () => {
    const server = await setup();
    const client = await user(server);
    await client.call(START_EMAIL, {email: 'alex@example.org'});
    const right = lastCode(server.outbox, 'alex@example.org');
    for(let i = 0; i < 4; i++) {
      expect(code(await client.call(CONFIRM_EMAIL, {code: wrong(right)}))?.message)
        .toBe('That code is not right. Check it and try again.');
    }
    expect(code(await client.call(CONFIRM_EMAIL, {code: wrong(right)}))?.message)
      .toBe('Too many wrong codes. Ask for a new one.');
    expect(code(await client.call(CONFIRM_EMAIL, {code: right}))?.message).toBe('This code has expired. Ask for a new one.');
  });

  test('a code works once, for ten minutes, and a new one replaces it', async () => {
    const server = await setup();
    const client = await user(server);
    await client.call(START_EMAIL, {email: 'alex@example.org'});
    const first = lastCode(server.outbox, 'alex@example.org');
    await client.call(START_EMAIL, {email: 'alex@example.org'});
    const second = lastCode(server.outbox, 'alex@example.org');
    if(first !== second) {
      expect(code(await client.call(CONFIRM_EMAIL, {code: first}))?.message).toMatch(/not right/);
    }
    vi.useFakeTimers({toFake: ['Date'], now: Date.now() + 11 * 60 * 1000});
    expect(code(await client.call(CONFIRM_EMAIL, {code: second}))?.message).toBe('This code has expired. Ask for a new one.');
  });

  test('spaces in a typed code do not matter', async () => {
    const server = await setup();
    const client = await user(server);
    await client.call(START_EMAIL, {email: 'alex@example.org'});
    const right = lastCode(server.outbox, 'alex@example.org');
    const typed = `${right.slice(0, 3)} ${right.slice(3)}`;
    expect((await client.call(CONFIRM_EMAIL, {code: typed})).errors).toBeUndefined();
  });

  test('an address verifies one account only, which is told only at confirming', async () => {
    const server = await setup();
    const alex = await user(server, 'Alex');
    const sam = await user(server, 'Sam');
    await alex.call(START_EMAIL, {email: 'shared@example.org'});
    await alex.call(CONFIRM_EMAIL, {code: lastCode(server.outbox, 'shared@example.org')});

    // The code is sent anyway: starting does not tell whether an address has a wallet.
    expect((await sam.call(START_EMAIL, {email: 'shared@example.org'})).errors).toBeUndefined();
    expect(code(await sam.call(CONFIRM_EMAIL, {code: lastCode(server.outbox, 'shared@example.org')}))?.message)
      .toBe('This email address is already used by another wallet.');

    // Removed, it is free again.
    await alex.call(REMOVE_EMAIL);
    await sam.call(START_EMAIL, {email: 'shared@example.org'});
    const confirmed = await sam.call(CONFIRM_EMAIL, {code: lastCode(server.outbox, 'shared@example.org')});
    expect(confirmed.data!.confirmEmail).toMatchObject({email: {value: 'shared@example.org'}});
  });

  test('a new address replaces the old one and frees it', async () => {
    const server = await setup();
    const alex = await user(server, 'Alex');
    const sam = await user(server, 'Sam');
    await alex.call(START_EMAIL, {email: 'old@example.org'});
    await alex.call(CONFIRM_EMAIL, {code: lastCode(server.outbox, 'old@example.org')});
    await alex.call(START_EMAIL, {email: 'new@example.org'});
    expect((await alex.call(CONFIRM_EMAIL, {code: lastCode(server.outbox, 'new@example.org')})).data!.confirmEmail)
      .toMatchObject({email: {value: 'new@example.org'}});
    await sam.call(START_EMAIL, {email: 'old@example.org'});
    expect((await sam.call(CONFIRM_EMAIL, {code: lastCode(server.outbox, 'old@example.org')})).errors).toBeUndefined();
  });

  test('removing the address leaves the account unverified', async () => {
    const server = await setup();
    const client = await user(server);
    await client.call(START_EMAIL, {email: 'alex@example.org'});
    await client.call(CONFIRM_EMAIL, {code: lastCode(server.outbox, 'alex@example.org')});
    expect((await client.call(REMOVE_EMAIL)).data!.removeEmail).toMatchObject({verified: false, email: null});
  });

  test('a code that could not be sent leaves nothing to confirm', async () => {
    const server = await setup({accountVerification: {email: async () => {
      throw new Error('SMTP down');
    }}});
    const client = await user(server);
    expect(code(await client.call(START_EMAIL, {email: 'alex@example.org'}))).toMatchObject({
      message: 'The code could not be sent. Check the address and try again later.', extensions: {code: 'UNAVAILABLE'}
    });
    expect(code(await client.call(CONFIRM_EMAIL, {code: '000000'}))?.message).toMatch(/expired/);
  });

  test('needs a signed-in account', async () => {
    const server = await setup();
    const result = await createClient(server.app.handler).call(START_EMAIL, {email: 'alex@example.org'});
    expect(code(result)?.extensions?.code).toBe('UNAUTHENTICATED');
  });
});

describe('verifying a phone number', () => {
  test('a texted code confirms the number, written any common way', async () => {
    const server = await setup();
    const client = await user(server);
    const started = await client.call(START_PHONE, {phone: '+1 (555) 010-4477'});
    expect(started.data!.startPhoneVerification).toMatchObject({sentTo: '+15550104477'});
    expect(server.outbox[0]!.text).toMatch(/^\d{6} is your Test Wallet code\.$/);
    const confirmed = await client.call(CONFIRM_PHONE, {code: lastCode(server.outbox, '+15550104477')});
    expect(confirmed.data!.confirmPhone).toMatchObject({verified: true, phone: {value: '+15550104477'}});
    expect((await client.call(REMOVE_PHONE)).data!.removePhone).toMatchObject({verified: false, phone: null});
  });

  test('an email and a phone number are verified separately', async () => {
    const server = await setup();
    const client = await user(server);
    await client.call(START_EMAIL, {email: 'alex@example.org'});
    await client.call(START_PHONE, {phone: '+15550104477'});
    await client.call(CONFIRM_PHONE, {code: lastCode(server.outbox, '+15550104477')});
    const confirmed = await client.call(CONFIRM_EMAIL, {code: lastCode(server.outbox, 'alex@example.org')});
    expect(confirmed.data!.confirmEmail).toMatchObject({
      email: {value: 'alex@example.org'}, phone: {value: '+15550104477'}
    });
  });

  test('refuses numbers without a country code', async () => {
    const client = await user(await setup());
    expect(code(await client.call(START_PHONE, {phone: '555 010 4477'}))?.message)
      .toBe('Enter the number in international form, starting with + and the country code.');
  });
});

describe('limits and availability', () => {
  test('codes are rate limited per account, per address, and texts for the whole server', async () => {
    const server = await setup({registration: {rateLimits: {
      accountVerificationCode: {limit: 3, windowMs: 60_000},
      accountVerificationTarget: {limit: 2, windowMs: 60_000},
      sms: {limit: 1, windowMs: 60_000}
    }}});
    const alex = await user(server, 'Alex');
    await alex.call(START_EMAIL, {email: 'a@example.org'});
    await alex.call(START_EMAIL, {email: 'a@example.org'});
    expect(code(await alex.call(START_EMAIL, {email: 'a@example.org'}))?.extensions?.code).toBe('RATE_LIMITED');
    expect(code(await alex.call(START_EMAIL, {email: 'b@example.org'}))?.extensions?.code).toBe('RATE_LIMITED');

    const sam = await user(server, 'Sam');
    const kim = await user(server, 'Kim');
    expect((await sam.call(START_PHONE, {phone: '+15550104477'})).errors).toBeUndefined();
    expect(code(await kim.call(START_PHONE, {phone: '+15550109999'}))?.extensions?.code).toBe('RATE_LIMITED');
  });

  test('without a sender, that kind is off and says so', async () => {
    const server = await setup({accountVerification: {}});
    const client = await user(server);
    expect((await client.call(CHANNELS)).data!.accountVerificationChannels).toEqual({email: false, phone: false});
    expect(code(await client.call(START_PHONE, {phone: '+15550104477'}))).toMatchObject({
      message: 'This server cannot verify phone numbers.', extensions: {code: 'UNAVAILABLE'}
    });
  });

  test('channels list what is configured', async () => {
    const client = await user(await setup());
    expect((await client.call(CHANNELS)).data!.accountVerificationChannels).toEqual({email: true, phone: true});
  });
});

describe('addresses', () => {
  test('emails are trimmed and lowercased, and must look like one', () => {
    expect(normalizeEmail(' Kim.Lee+wallet@Example.co.UK ')).toBe('kim.lee+wallet@example.co.uk');
    for(const bad of ['', 'kim', 'kim@', '@example.org', 'kim@example', 'kim lee@example.org', 'a@b..c',
      `${'x'.repeat(250)}@example.org`]) {
      expect(() => normalizeEmail(bad), bad).toThrow();
    }
  });

  test('phone numbers become E.164', () => {
    expect(normalizePhone('+44 20 7946 0958')).toBe('+442079460958');
    expect(normalizePhone('+1.555.010.4477')).toBe('+15550104477');
    for(const bad of ['5550104477', '+0 555 010 4477', '+1 555', '+1234567890123456', '+1 555 CALL NOW']) {
      expect(() => normalizePhone(bad), bad).toThrow();
    }
  });
});

describe('configuration', () => {
  const env = (values: Record<string, string>) => values;

  test('off unless set', () => {
    expect(accountVerificationConfig({}, 'https://wallet.example.org')).toEqual({email: null, sms: null});
  });

  test('smtp and twilio need their settings', () => {
    expect(() => accountVerificationConfig(env({MOBILE_WALLET_EMAIL_TRANSPORT: 'smtp'}), 'https://wallet.example.org'))
      .toThrow(/MOBILE_WALLET_SMTP_URL/);
    expect(() => accountVerificationConfig(env({MOBILE_WALLET_SMS_PROVIDER: 'twilio', MOBILE_WALLET_TWILIO_ACCOUNT_SID: 'AC1'}),
      'https://wallet.example.org')).toThrow(/MOBILE_WALLET_TWILIO_AUTH_TOKEN/);
    expect(accountVerificationConfig(env({
      MOBILE_WALLET_EMAIL_TRANSPORT: 'smtp', MOBILE_WALLET_SMTP_URL: 'smtps://u:p@smtp.example.org',
      MOBILE_WALLET_EMAIL_FROM: 'Wallet <no-reply@example.org>', MOBILE_WALLET_SMS_PROVIDER: 'twilio',
      MOBILE_WALLET_TWILIO_ACCOUNT_SID: 'AC1', MOBILE_WALLET_TWILIO_AUTH_TOKEN: 't', MOBILE_WALLET_TWILIO_FROM: '+15550100000'
    }), 'https://wallet.example.org')).toMatchObject({email: {transport: 'smtp'}, sms: {provider: 'twilio'}});
  });

  test('the log transports work only for a localhost origin', () => {
    expect(accountVerificationConfig(env({MOBILE_WALLET_EMAIL_TRANSPORT: 'log', MOBILE_WALLET_SMS_PROVIDER: 'log'}),
      'http://localhost:5173')).toEqual({email: {transport: 'log'}, sms: {provider: 'log'}});
    expect(() => accountVerificationConfig(env({MOBILE_WALLET_SMS_PROVIDER: 'log'}), 'https://wallet.example.org'))
      .toThrow(/development only/);
  });

  test('unknown values are refused', () => {
    expect(() => accountVerificationConfig(env({MOBILE_WALLET_EMAIL_TRANSPORT: 'sendgrid'}), 'http://localhost:5173'))
      .toThrow(/smtp or log/);
  });
});

describe('Twilio sender', () => {
  test('posts the message with basic auth, from a number or a messaging service', async () => {
    const calls: Array<{url: string; init: RequestInit}> = [];
    const fetch = (async (url: string, init: RequestInit) => {
      calls.push({url, init});
      return new Response('{}', {status: 201});
    }) as unknown as typeof globalThis.fetch;
    await createTwilioSender({accountSid: 'AC123', authToken: 'secret', from: '+15550100000', fetch})(
      {to: '+15550104477', body: '123456 is your code.'});
    await createTwilioSender({accountSid: 'AC123', authToken: 'secret', from: 'MG999', fetch})(
      {to: '+15550104477', body: 'x'});
    expect(calls[0]!.url).toBe('https://api.twilio.com/2010-04-01/Accounts/AC123/Messages.json');
    expect((calls[0]!.init.headers as Record<string, string>).authorization)
      .toBe(`Basic ${Buffer.from('AC123:secret').toString('base64')}`);
    expect(Object.fromEntries(calls[0]!.init.body as URLSearchParams))
      .toEqual({To: '+15550104477', Body: '123456 is your code.', From: '+15550100000'});
    expect(Object.fromEntries(calls[1]!.init.body as URLSearchParams)).toMatchObject({MessagingServiceSid: 'MG999'});
  });

  test('fails with Twilio\'s error code, without the token', async () => {
    const fetch = (async () => Response.json({code: 21211, message: 'Invalid To'}, {status: 400})) as unknown as
      typeof globalThis.fetch;
    const send = createTwilioSender({accountSid: 'AC123', authToken: 'secret', from: '+15550100000', fetch});
    await expect(send({to: '+15550104477', body: 'x'})).rejects.toThrow('Twilio answered 400 (21211)');
    await expect(send({to: '+15550104477', body: 'x'})).rejects.not.toThrow(/secret/);
  });
});
