import {lookup as dnsLookup, type LookupAddress} from 'node:dns';
import {request as httpRequest, type IncomingMessage} from 'node:http';
import {request as httpsRequest} from 'node:https';
import {BlockList, isIP} from 'node:net';

/** One response, without following redirects. */
export interface PublicResponse {
  status: number;
  /** The Location header, for redirects. */
  location: string | null;
  contentType: string | null;
  body: string;
}

/** Fetches a URL the user gave, such as a scanned invitation link. */
export type PublicFetcher = (url: URL, accept: string) => Promise<PublicResponse>;

/** Why a URL was not fetched, or its response not read. Fit to show the user. */
export class PublicFetchError extends Error {}

export interface PublicFetchOptions {
  /** Allow http:// to localhost and loopback addresses. Development only. */
  allowLocalhost?: boolean;
  timeoutMs?: number;
  maxBytes?: number;
  /** Test hook: DNS resolution. */
  lookup?: typeof dnsLookup;
}

// Addresses a user-supplied URL must never reach: this server's own network.
const BLOCKED = new BlockList();
for(const [network, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]
] as const) {
  BLOCKED.addSubnet(network, prefix, 'ipv4');
}
for(const [network, prefix] of [
  ['::', 128], ['::1', 128], ['64:ff9b::', 96], ['100::', 64], ['2001:db8::', 32], ['fc00::', 7], ['fe80::', 10],
  ['ff00::', 8]
] as const) {
  BLOCKED.addSubnet(network, prefix, 'ipv6');
}

const LOOPBACK = new BlockList();
LOOPBACK.addSubnet('127.0.0.0', 8, 'ipv4');
LOOPBACK.addAddress('::1', 'ipv6');

/** Whether an address is private, loopback, link-local, reserved or multicast. */
export function isBlockedAddress(address: string): boolean {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  if(mapped) {
    return BLOCKED.check(mapped[1]!, 'ipv4');
  }
  const family = isIP(address);
  if(family === 0) {
    return true;
  }
  return BLOCKED.check(address, family === 4 ? 'ipv4' : 'ipv6');
}

const isLoopback = (address: string) => {
  const family = isIP(address);
  return family !== 0 && LOOPBACK.check(address, family === 4 ? 'ipv4' : 'ipv6');
};

const isLocalhostName = (hostname: string) =>
  hostname === 'localhost' || hostname === '[::1]' || /^127\.\d+\.\d+\.\d+$/.test(hostname);

/**
 * A fetcher for URLs from users. Only https, to public addresses: every
 * address the name resolves to is checked when the connection is made, so
 * a name cannot be pointed at this server's network between a check and
 * the request. Redirects are returned, not followed: the caller checks the
 * next URL like the first. Responses are cut off at `maxBytes` and
 * `timeoutMs`.
 */
export function createPublicFetcher({
  allowLocalhost = false, timeoutMs = 5000, maxBytes = 64 * 1024, lookup = dnsLookup
}: PublicFetchOptions = {}): PublicFetcher {
  return (url, accept) => new Promise<PublicResponse>((resolve, reject) => {
    const local = allowLocalhost && isLocalhostName(url.hostname);
    if(url.protocol !== 'https:' && !(local && url.protocol === 'http:')) {
      reject(new PublicFetchError('Only https links can be opened.'));
      return;
    }
    if(url.username || url.password) {
      reject(new PublicFetchError('Links with a user name or password are not opened.'));
      return;
    }
    const checkedLookup = ((hostname: string, options: object,
      callback: (error: Error | null, address: string | LookupAddress[], family?: number) => void) => {
      lookup(hostname, {...options, all: true}, (error, addresses: LookupAddress[]) => {
        if(error) {
          callback(error, []);
          return;
        }
        const allowed = addresses.filter(({address}) => !isBlockedAddress(address) || (local && isLoopback(address)));
        if(allowed.length === 0 || allowed.length !== addresses.length) {
          callback(new PublicFetchError('This link points to a private network address.'), []);
          return;
        }
        if((options as {all?: boolean}).all) {
          callback(null, allowed);
        } else {
          callback(null, allowed[0]!.address, allowed[0]!.family);
        }
      });
    }) as unknown as typeof dnsLookup;

    // A literal IP skips DNS, so check it here.
    const literal = url.hostname.replace(/^\[|\]$/g, '');
    if(isIP(literal) && isBlockedAddress(literal) && !(local && isLoopback(literal))) {
      reject(new PublicFetchError('This link points to a private network address.'));
      return;
    }

    // Settles once: errors after a failure, or after the response ended, are ignored.
    let settled = false;
    const fail = (error: unknown) => {
      if(!settled) {
        settled = true;
        clearTimeout(deadline);
        reject(error instanceof PublicFetchError ? error : new PublicFetchError('This link could not be opened.'));
      }
      request.destroy();
    };
    const request = (url.protocol === 'https:' ? httpsRequest : httpRequest)(url, {
      method: 'GET',
      headers: {accept, 'user-agent': 'ACA-Py-Mobile-Wallet'},
      lookup: checkedLookup,
      timeout: timeoutMs
    }, (response: IncomingMessage) => {
      const chunks: Buffer[] = [];
      let size = 0;
      response.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if(size > maxBytes) {
          fail(new PublicFetchError('The response from this link is too large.'));
          return;
        }
        chunks.push(chunk);
      });
      response.on('end', () => {
        if(settled) {
          return;
        }
        settled = true;
        clearTimeout(deadline);
        resolve({
          status: response.statusCode ?? 0,
          location: typeof response.headers.location === 'string' ? response.headers.location : null,
          contentType: response.headers['content-type'] ?? null,
          body: Buffer.concat(chunks).toString('utf8')
        });
      });
      response.on('error', fail);
      response.on('aborted', () => fail(new PublicFetchError('This link could not be opened.')));
    });
    // The whole exchange, not only idle time, must finish in time.
    const deadline = setTimeout(() => fail(new PublicFetchError('This link took too long to answer.')), timeoutMs);
    request.on('timeout', () => fail(new PublicFetchError('This link took too long to answer.')));
    request.on('error', fail);
    request.end();
  });
}
