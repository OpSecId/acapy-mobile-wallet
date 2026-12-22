import {createHash, randomBytes} from 'node:crypto';

/** A random token for a cookie: 32 bytes, base64url. */
export function newToken(): string {
  return randomBytes(32).toString('base64url');
}

/**
 * The store key for a cookie token. Only the hash is stored, so a leaked
 * copy of the store cannot be replayed as cookies.
 */
export function tokenId(token: string): string {
  return createHash('sha256').update(token).digest('base64url');
}
