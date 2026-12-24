import type {Session} from '@openwallet-foundation/askar-shared';
import {createHash, randomBytes, randomInt} from 'node:crypto';
import {withSession, type Store} from '../store';
import {authError} from './AuthService';
import {CATEGORY, type InviteRecord} from './records';

// No 0/O, 1/I/L or U, so a code read aloud or copied by hand survives.
const ALPHABET = 'ABCDEFGHJKMNPQRSTVWXYZ23456789';
const CODE_LENGTH = 8;

/** A new invite, with its code. The code is shown once and never stored. */
export interface CreatedInvite {
  id: string;
  /** Such as "K7QM-2HZD". */
  code: string;
  uses: number;
  expiresAt: string;
}

export const inviteInvalid = () =>
  authError('This invite code isn\'t valid. It may have expired or been used up.', 'INVITE_INVALID');

/**
 * Turns what a user typed into a code: case and separators don't matter.
 * Returns null when it cannot be a code.
 */
export function normalizeInviteCode(input: string): string | null {
  const code = input.toUpperCase().replace(/[\s-]/g, '');
  if(code.length !== CODE_LENGTH || [...code].some(c => !ALPHABET.includes(c))) {
    return null;
  }
  return code;
}

const inviteKey = (code: string) => createHash('sha256').update(code).digest('base64url');

const isLive = (invite: InviteRecord, time = Date.now()) =>
  invite.usesLeft > 0 && Date.parse(invite.expiresAt) > time;

/**
 * Invites to create a wallet, for registration mode "invite". Each has a
 * number of uses and an expiry. Only a hash of each code is stored.
 */
export class InviteService {
  constructor(private readonly store: Store) {}

  async create({uses, expiresInMs}: {uses: number; expiresInMs: number}): Promise<CreatedInvite> {
    if(!Number.isInteger(uses) || uses < 1) {
      throw new RangeError('An invite needs at least one use.');
    }
    if(!(expiresInMs > 0)) {
      throw new RangeError('An invite must expire in the future.');
    }
    const raw = Array.from({length: CODE_LENGTH}, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
    const createdAt = new Date();
    const record: InviteRecord = {
      id: randomBytes(4).toString('hex'),
      usesLeft: uses,
      uses,
      createdAt: createdAt.toISOString(),
      expiresAt: new Date(createdAt.getTime() + expiresInMs).toISOString()
    };
    await withSession(this.store, session => session.insert({
      category: CATEGORY.invite, name: inviteKey(raw), value: {...record}, tags: {id: record.id},
      expiryMs: expiresInMs
    }));
    return {id: record.id, code: `${raw.slice(0, 4)}-${raw.slice(4)}`, uses, expiresAt: record.expiresAt};
  }

  /**
   * The entry name of a live invite for a code a user typed. Throws
   * INVITE_INVALID when there is none. Takes no use.
   */
  async check(input: string): Promise<string> {
    const code = normalizeInviteCode(input);
    if(!code) {
      throw inviteInvalid();
    }
    const key = inviteKey(code);
    if(!await this.isLive(key)) {
      throw inviteInvalid();
    }
    return key;
  }

  /** Whether the invite with this entry name can still be used. */
  async isLive(key: string): Promise<boolean> {
    const entry = await withSession(this.store, session =>
      session.fetch({category: CATEGORY.invite, name: key, isJson: true}));
    return Boolean(entry && isLive(entry.value as unknown as InviteRecord));
  }

  /**
   * Takes one use of an invite, in the caller's transaction, so the use is
   * taken only if the wallet is created. The last use deletes the invite.
   */
  async take(session: Session, key: string): Promise<void> {
    const entry = await session.fetch({category: CATEGORY.invite, name: key, forUpdate: true, isJson: true});
    const invite = entry?.value as unknown as InviteRecord | undefined;
    const time = Date.now();
    if(!invite || !isLive(invite, time)) {
      throw inviteInvalid();
    }
    if(invite.usesLeft === 1) {
      await session.remove({category: CATEGORY.invite, name: key});
      return;
    }
    await session.replace({
      category: CATEGORY.invite, name: key, value: {...invite, usesLeft: invite.usesLeft - 1}, tags: {id: invite.id},
      expiryMs: Date.parse(invite.expiresAt) - time
    });
  }

  /** The live invites, soonest to expire first. Never includes codes. */
  async list(): Promise<InviteRecord[]> {
    const entries = await withSession(this.store, session =>
      session.fetchAll({category: CATEGORY.invite, isJson: true}));
    const time = Date.now();
    return entries.map(entry => entry.value as unknown as InviteRecord)
      .filter(invite => isLive(invite, time))
      .sort((a, b) => a.expiresAt.localeCompare(b.expiresAt));
  }

  /** Deletes an invite by its ID. Returns false when there is none. */
  async revoke(id: string): Promise<boolean> {
    return withSession(this.store, async session => {
      const tagFilter = {id};
      if(await session.count({category: CATEGORY.invite, tagFilter}) === 0) {
        return false;
      }
      await session.removeAll({category: CATEGORY.invite, tagFilter});
      return true;
    });
  }
}
