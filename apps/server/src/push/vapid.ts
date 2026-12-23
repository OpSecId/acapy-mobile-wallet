import {createECDH, hkdfSync} from 'node:crypto';

/** The order of the P-256 group: a private key must be between 1 and this, exclusive. */
const P256_ORDER = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;

/**
 * The server's VAPID key pair (base64url), derived from the webhook secret
 * under its own HKDF label, so no key needs storing and the two uses stay
 * independent. Rotating the webhook secret changes this key pair, which ends
 * every push subscription: users then turn notifications on again.
 */
export function deriveVapidKeys(secret: string): {publicKey: string; privateKey: string} {
  // A candidate outside the group's range is vanishingly rare; the counter
  // derives another rather than biasing the key.
  for(let counter = 0; ; counter++) {
    const privateKey = Buffer.from(hkdfSync('sha256', secret, '', `acapy-mobile-wallet/vapid/${counter}`, 32));
    const scalar = BigInt(`0x${privateKey.toString('hex')}`);
    if(scalar === 0n || scalar >= P256_ORDER) {
      continue;
    }
    const ecdh = createECDH('prime256v1');
    ecdh.setPrivateKey(privateKey);
    return {publicKey: ecdh.getPublicKey().toString('base64url'), privateKey: privateKey.toString('base64url')};
  }
}

/**
 * The VAPID contact push services can reach: the setting if given, else the
 * wallet's origin when it is public https, else a placeholder. Apple rejects
 * localhost subjects.
 */
export function vapidSubject(setting: string | undefined, origin: string): string {
  if(setting) {
    return setting;
  }
  const url = new URL(origin);
  return url.protocol === 'https:' && url.hostname !== 'localhost' ? url.origin : 'mailto:wallet-admin@example.org';
}
