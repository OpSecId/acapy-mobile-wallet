import {createServer, type Server} from 'node:http';
import type {AddressInfo} from 'node:net';
import {afterEach, describe, expect, test} from 'vitest';
import {createPublicFetcher, isBlockedAddress, PublicFetchError} from '../src/invitations/publicFetch';

let server: Server | undefined;
afterEach(async () => {
  server?.closeAllConnections();
  await new Promise(resolve => server ? server.close(resolve) : resolve(undefined));
  server = undefined;
});

/** A local server; its base URL uses the loopback address literally. */
async function serve(handler: Parameters<typeof createServer>[1]): Promise<string> {
  server = createServer(handler);
  await new Promise<void>(resolve => server!.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

/** A DNS lookup that answers every name with these addresses. */
const fakeLookup = (...addresses: string[]) => ((_host: string, _options: object,
  callback: (error: null, addresses: Array<{address: string; family: number}>) => void) => {
  callback(null, addresses.map(address => ({address, family: address.includes(':') ? 6 : 4})));
}) as never;

const refuses = (promise: Promise<unknown>, message: string) =>
  expect(promise).rejects.toSatisfy(error => error instanceof PublicFetchError && error.message === message);

describe('isBlockedAddress', () => {
  test('blocks private, loopback, link-local, reserved and multicast addresses', () => {
    for(const address of ['10.1.2.3', '127.0.0.1', '169.254.169.254', '172.20.0.1', '192.168.1.1', '100.64.0.1',
      '0.0.0.0', '224.0.0.1', '255.255.255.255', '::1', '::', 'fe80::1', 'fd00::1', 'ff02::1', '::ffff:10.0.0.1',
      '::ffff:127.0.0.1', 'not-an-ip']) {
      expect(isBlockedAddress(address), address).toBe(true);
    }
  });

  test('allows public addresses', () => {
    for(const address of ['93.184.215.14', '1.1.1.1', '2606:4700:4700::1111', '::ffff:1.1.1.1']) {
      expect(isBlockedAddress(address), address).toBe(false);
    }
  });
});

describe('createPublicFetcher', () => {
  test('refuses http, and links with credentials', async () => {
    const fetch = createPublicFetcher();
    await refuses(fetch(new URL('http://issuer.example/x'), 'application/json'), 'Only https links can be opened.');
    await refuses(fetch(new URL('https://user:pw@issuer.example/x'), 'application/json'),
      'Links with a user name or password are not opened.');
  });

  test('refuses literal private addresses and names that resolve to one', async () => {
    const fetch = createPublicFetcher({lookup: fakeLookup('10.0.0.5')});
    await refuses(fetch(new URL('https://127.0.0.1/x'), 'application/json'),
      'This link points to a private network address.');
    await refuses(fetch(new URL('https://[::1]/x'), 'application/json'),
      'This link points to a private network address.');
    await refuses(fetch(new URL('https://issuer.example/x'), 'application/json'),
      'This link points to a private network address.');
  });

  test('refuses a name when any of its addresses is private', async () => {
    const fetch = createPublicFetcher({lookup: fakeLookup('93.184.215.14', '192.168.0.10')});
    await refuses(fetch(new URL('https://issuer.example/x'), 'application/json'),
      'This link points to a private network address.');
  });

  test('in development, opens http on loopback, without following redirects', async () => {
    const base = await serve((request, response) => {
      if(request.url === '/go') {
        response.writeHead(302, {location: '/there'}).end();
        return;
      }
      response.writeHead(200, {'content-type': 'application/json'}).end(JSON.stringify({accept: request.headers.accept}));
    });
    const fetch = createPublicFetcher({allowLocalhost: true});
    const ok = await fetch(new URL(`${base}/x`), 'application/json');
    expect(ok).toMatchObject({status: 200, contentType: 'application/json'});
    expect(JSON.parse(ok.body)).toEqual({accept: 'application/json'});
    expect(await fetch(new URL(`${base}/go`), 'application/json')).toMatchObject({status: 302, location: '/there'});
  });

  test('in development, a localhost name must still resolve to loopback', async () => {
    const fetch = createPublicFetcher({allowLocalhost: true, lookup: fakeLookup('10.0.0.5')});
    await refuses(fetch(new URL('http://localhost:1/x'), 'application/json'),
      'This link points to a private network address.');
  });

  test('cuts off large responses', async () => {
    const base = await serve((_request, response) => {
      response.writeHead(200).end('x'.repeat(2048));
    });
    const fetch = createPublicFetcher({allowLocalhost: true, maxBytes: 1024});
    await refuses(fetch(new URL(base), 'application/json'), 'The response from this link is too large.');
  });

  test('gives up on slow responses', async () => {
    const base = await serve((_request, response) => {
      response.writeHead(200);
      response.write('{');
      // Trickles, never ends: the deadline is for the whole exchange.
      const timer = setInterval(() => response.write(' '), 20);
      response.on('close', () => clearInterval(timer));
    });
    const fetch = createPublicFetcher({allowLocalhost: true, timeoutMs: 200});
    await refuses(fetch(new URL(base), 'application/json'), 'This link took too long to answer.');
  });

  test('reports connection failures plainly', async () => {
    const base = await serve(() => {});
    const port = (server!.address() as AddressInfo).port;
    await new Promise(resolve => server!.close(resolve));
    server = undefined;
    const fetch = createPublicFetcher({allowLocalhost: true});
    await refuses(fetch(new URL(`http://127.0.0.1:${port}/`), 'application/json'), 'This link could not be opened.');
    expect(base).toContain(String(port));
  });
});
