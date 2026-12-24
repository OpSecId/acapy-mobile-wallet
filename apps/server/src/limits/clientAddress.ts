import {isIPv6} from 'node:net';

/**
 * The address of the client that sent a request, as a rate limit key.
 *
 * `socketAddress` is the address of the TCP peer. With `trustedProxies` set
 * to N, the server sits behind N proxies, each appending the address it
 * received from to X-Forwarded-For; the client is the entry N places from
 * the right, counting the socket's peer. Entries further left are whatever
 * the client sent and are never used. With 0 the header is ignored.
 *
 * IPv6 addresses are reduced to their /64 network: one host usually gets a
 * whole /64 and can pick any address in it.
 */
export function clientAddress(
  socketAddress: string | undefined, forwardedFor: string | null, trustedProxies: number
): string {
  const chain = trustedProxies > 0 && forwardedFor ?
    forwardedFor.split(',').map(entry => entry.trim()).filter(Boolean) :
    [];
  chain.push(socketAddress ?? 'unknown');
  const index = Math.max(0, chain.length - 1 - trustedProxies);
  return rateLimitKey(chain[index]!);
}

function rateLimitKey(address: string): string {
  let value = address;
  // [2001:db8::1]:1234 or 192.0.2.1:1234, as some proxies write them.
  const bracketed = /^\[([^\]]+)\](?::\d+)?$/.exec(value);
  if(bracketed) {
    value = bracketed[1]!;
  } else if(/^\d+\.\d+\.\d+\.\d+:\d+$/.test(value)) {
    value = value.slice(0, value.lastIndexOf(':'));
  }
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(value);
  if(mapped) {
    return mapped[1]!;
  }
  if(!isIPv6(value)) {
    return value;
  }
  return `${expandIPv6(value).slice(0, 4).join(':')}::/64`;
}

/** The eight 16-bit groups of an IPv6 address, without leading zeros. */
function expandIPv6(address: string): string[] {
  const [head = '', tail] = address.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  // An embedded IPv4 address (::ffff:192.0.2.1 is handled above) takes two groups.
  const last = right.length ? right : left;
  if(last.length && last[last.length - 1]!.includes('.')) {
    last.push('0');
  }
  const missing = tail === undefined ? 0 : 8 - left.length - right.length;
  return [...left, ...Array<string>(missing).fill('0'), ...right]
    .map(group => (parseInt(group, 16) || 0).toString(16));
}
