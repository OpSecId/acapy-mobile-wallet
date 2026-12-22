/** Askar categories and the values stored in them. */
export const CATEGORY = {
  account: 'account',
  passkey: 'passkey',
  session: 'session',
  ceremony: 'ceremony'
} as const;

/** A wallet user. Entry name: the account ID. */
export interface AccountRecord {
  id: string;
  displayName: string;
  /** The WebAuthn user handle (base64url): random, and never shown. */
  webauthnUserId: string;
  createdAt: string;
}

/** A passkey. Entry name: the credential ID. Tag: accountId. */
export interface PasskeyRecord {
  credentialId: string;
  accountId: string;
  /** COSE public key, base64url. */
  publicKey: string;
  counter: number;
  transports?: string[];
  deviceType: 'singleDevice' | 'multiDevice';
  backedUp: boolean;
  createdAt: string;
  lastUsedAt?: string;
}

/** A signed-in browser. Entry name: hash of the session cookie. Expires. */
export interface SessionRecord {
  accountId: string;
  createdAt: string;
  lastSeenAt: string;
}

/**
 * A WebAuthn ceremony in progress. Entry name: hash of the ceremony cookie.
 * Expires after five minutes and is deleted on first use.
 */
export type CeremonyRecord =
  | {
    kind: 'registration';
    challenge: string;
    account: {id: string; displayName: string; webauthnUserId: string};
  }
  | {
    kind: 'authentication';
    challenge: string;
  };
