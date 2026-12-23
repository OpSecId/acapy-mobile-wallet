import {describe, expect, test} from 'vitest';
import {acapyTime, connectionState} from '../src/acapy/connections';
import {InvitationError, parseInvitation} from '../src/acapy/invitations';

const INVITATION = {
  '@type': 'https://didcomm.org/out-of-band/1.1/invitation',
  '@id': 'a8c9c1f6-7d1e-4c55-9a52-6a1f1f2c3b4d',
  label: 'Example Issuer',
  handshake_protocols: ['https://didcomm.org/didexchange/1.1'],
  services: ['did:peer:2.Ez6LS']
};

const encode = (value: unknown, encoding: BufferEncoding) => Buffer.from(JSON.stringify(value)).toString(encoding);

describe('parseInvitation', () => {
  test('reads invitation JSON', () => {
    expect(parseInvitation(JSON.stringify(INVITATION))).toEqual(INVITATION);
  });

  test('reads the oob parameter of a link, in either base64 alphabet', () => {
    expect(parseInvitation(`https://issuer.example/connect?oob=${encode(INVITATION, 'base64url')}`)).toEqual(INVITATION);
    expect(parseInvitation(`didcomm://invite?oob=${encodeURIComponent(encode(INVITATION, 'base64'))}`))
      .toEqual(INVITATION);
    // A "+" left unescaped arrives as a space.
    const raw = encode({...INVITATION, label: 'Ünïcødé ~~~ >>>'}, 'base64');
    expect(raw).toMatch(/[+/]/);
    expect(parseInvitation(`https://issuer.example/?oob=${raw}`).label).toBe('Ünïcødé ~~~ >>>');
  });

  test('accepts the older did:sov message type prefix and version 1.0', () => {
    const type = 'did:sov:BzCbsNYhMrjHiqZDTUASHg;spec/out-of-band/1.0/invitation';
    expect(parseInvitation(JSON.stringify({...INVITATION, '@type': type}))['@type']).toBe(type);
  });

  test.each([
    ['', /Paste or scan/],
    ['hello', /not an invitation link/],
    ['{not json', /not a valid invitation/],
    ['https://issuer.example/connect', /no invitation in it/],
    ['https://issuer.example/?c_i=abc', /older protocol/],
    ['https://issuer.example/?oob=%%%', /damaged/],
    [JSON.stringify({...INVITATION, '@type': 'https://didcomm.org/connections/1.0/invitation'}), /not an out-of-band/],
    [JSON.stringify([INVITATION]), /not an out-of-band/],
    [JSON.stringify({...INVITATION, services: []}), /how to reach/],
    ['{' + ' '.repeat(40_000) + '}', /too long/]
  ])('rejects %#', (input, message) => {
    expect(() => parseInvitation(input)).toThrow(InvitationError);
    expect(() => parseInvitation(input)).toThrow(message);
  });
});

describe('connection records', () => {
  test('maps ACA-Py states to pending, active and failed', () => {
    expect(['invitation', 'request', 'response', 'start', undefined].map(connectionState))
      .toEqual(Array(5).fill('PENDING'));
    expect(['active', 'completed'].map(connectionState)).toEqual(['ACTIVE', 'ACTIVE']);
    expect(['abandoned', 'error'].map(connectionState)).toEqual(['FAILED', 'FAILED']);
  });

  test('reads ACA-Py timestamps', () => {
    expect(acapyTime('2026-12-22 21:18:57.123456Z')).toBe('2026-12-22T21:18:57.123Z');
    expect(acapyTime('2026-12-22T21:18:57Z')).toBe('2026-12-22T21:18:57.000Z');
    expect(acapyTime('nonsense')).toBeNull();
    expect(acapyTime(undefined)).toBeNull();
  });
});
