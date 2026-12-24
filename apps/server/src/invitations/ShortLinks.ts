import {randomBytes} from 'node:crypto';
import {CATEGORY} from '../auth/records';
import {withSession, type Store} from '../store';

/**
 * A short link to an out-of-band invitation (Aries RFC 0434). Entry name: its
 * id. Tag: walletId. Expires with the entry; reads also check `expiresAt`,
 * because the store removes expired entries only eventually.
 */
export interface ShortLinkRecord {
  /** Random and unguessable: anyone with the link can read the invitation. */
  id: string;
  walletId: string;
  /** The invitation message, for clients that ask for JSON. */
  invitation: Record<string, unknown>;
  /** The long invitation URL, for clients that follow a redirect. */
  invitationUrl: string;
  createdAt: string;
  expiresAt: string;
}

export interface ShortLinkSettings {
  /** The origin short links are served from, such as "https://wallet.example.org". */
  baseUrl: string;
  ttlMs: number;
}

/** The path short links are served at, and how ids look in it. */
export const SHORT_LINK_PATH = /^\/oob\/([A-Za-z0-9_-]{8,32})$/;

/** Short links to invitations, in the Askar store. */
export class ShortLinks {
  constructor(private readonly store: Store, private readonly settings: ShortLinkSettings) {}

  async create(walletId: string, invitation: Record<string, unknown>, invitationUrl: string):
    Promise<{record: ShortLinkRecord; url: string}> {
    const now = Date.now();
    const record: ShortLinkRecord = {
      id: randomBytes(8).toString('base64url'),
      walletId,
      invitation,
      invitationUrl,
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(now + this.settings.ttlMs).toISOString()
    };
    await withSession(this.store, session => session.insert({
      category: CATEGORY.shortLink, name: record.id, value: {...record}, tags: {walletId},
      expiryMs: this.settings.ttlMs
    }));
    return {record, url: this.urlFor(record.id)};
  }

  /** A live short link, or null when it does not exist or has expired. */
  async get(id: string): Promise<ShortLinkRecord | null> {
    const entry = await withSession(this.store, session =>
      session.fetch({category: CATEGORY.shortLink, name: id, isJson: true}));
    const record = entry?.value as unknown as ShortLinkRecord | undefined;
    if(!record || Date.parse(record.expiresAt) <= Date.now()) {
      return null;
    }
    return record;
  }

  urlFor(id: string): string {
    return `${this.settings.baseUrl.replace(/\/$/, '')}/oob/${id}`;
  }
}
