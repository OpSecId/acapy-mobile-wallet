/** Askar categories and the values stored in them. */
export const CATEGORY = {
  account: 'account',
  passkey: 'passkey',
  session: 'session',
  ceremony: 'ceremony',
  tenant: 'tenant',
  pushSubscription: 'push_subscription',
  webhookLog: 'webhook_log',
  invite: 'invite',
  message: 'message',
  conversation: 'conversation',
  shortLink: 'short_link',
  contact: 'contact',
  accountVerification: 'account_verification',
  verifiedAddress: 'verified_address'
} as const;

/** An email address or phone number the account holder proved they receive messages at. */
export interface VerifiedAddress {
  /** The normalized address: lowercase email, or E.164 phone number. */
  value: string;
  verifiedAt: string;
}

/** A wallet user. Entry name: the account ID. */
export interface AccountRecord {
  id: string;
  displayName: string;
  /** The WebAuthn user handle (base64url): random, and never shown. */
  webauthnUserId: string;
  createdAt: string;
  email?: VerifiedAddress | null;
  phone?: VerifiedAddress | null;
}

/** A passkey. Entry name: the credential ID. Tag: accountId. */
export interface PasskeyRecord {
  credentialId: string;
  accountId: string;
  /** What the user calls it, such as "Work laptop". Missing on passkeys from before names. */
  name?: string;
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
  /** The tenant's ACA-Py bearer token. Never sent to the browser. */
  tenantToken: string;
  /** When the user last confirmed with a passkey in this session, for changes to their passkeys. */
  steppedUpAt?: string;
}

/** An account's ACA-Py subwallet. Entry name: the account ID. Tag: walletId. */
export interface TenantRecord {
  accountId: string;
  walletId: string;
  /** The subwallet key. Askar encrypts it at rest with the rest of the store. */
  walletKey: string;
  createdAt: string;
}

/**
 * A browser's Web Push subscription. Entry name: hash of the endpoint. Tags:
 * accountId, walletId. The endpoint is a capability URL: never log it.
 */
export interface PushSubscriptionRecord {
  accountId: string;
  walletId: string;
  endpoint: string;
  keys: {p256dh: string; auth: string};
  createdAt: string;
}

/**
 * An invite to create a wallet. Entry name: the SHA-256 hash of the code, so
 * the code itself is never stored. Tag: id. Expires with the entry.
 */
export interface InviteRecord {
  /** A short ID to list and revoke the invite by. */
  id: string;
  /** How many more wallets it can create. */
  usesLeft: number;
  /** How many wallets it could create at first. */
  uses: number;
  createdAt: string;
  expiresAt: string;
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
    /** The invite's entry name, when the wallet needs an invite. */
    invite?: string;
  }
  | {
    kind: 'authentication';
    challenge: string;
  }
  | {
    /** Confirming with an existing passkey before changing the account's passkeys. */
    kind: 'stepUp';
    challenge: string;
    accountId: string;
  }
  | {
    kind: 'addPasskey';
    challenge: string;
    accountId: string;
    name: string;
  };
