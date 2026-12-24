import {CATEGORY} from '../auth/records';
import {inTransaction, withSession, type Store} from '../store';

/**
 * What the user keeps about one of their connections: details the other
 * party never sees. Entry name: walletId and connectionId. Tags: walletId,
 * connectionId. No record means no details.
 */
export interface ContactRecord {
  walletId: string;
  connectionId: string;
  /** What the user calls them, in place of the name they gave. */
  nickname: string | null;
  notes: string | null;
  updatedAt: string;
}

export const MAX_NICKNAME_LENGTH = 80;
export const MAX_NOTES_LENGTH = 1000;

/** A change the user asked for that cannot be saved. Fit to show the user. */
export class ContactError extends Error {}

/** A change to a contact's details: a value replaces, null clears, undefined keeps. */
export interface ContactChanges {
  nickname?: string | null;
  notes?: string | null;
}

const entryName = (walletId: string, connectionId: string) => `${walletId}:${connectionId}`;

function cleanNickname(value: string | null): string | null {
  // One line: runs of whitespace, newlines included, become one space.
  const nickname = (value ?? '').replace(/\s+/g, ' ').trim();
  if([...nickname].length > MAX_NICKNAME_LENGTH) {
    throw new ContactError(`A nickname can be at most ${MAX_NICKNAME_LENGTH} characters.`);
  }
  return nickname || null;
}

function cleanNotes(value: string | null): string | null {
  const notes = (value ?? '').trim();
  if([...notes].length > MAX_NOTES_LENGTH) {
    throw new ContactError(`Notes can be at most ${MAX_NOTES_LENGTH} characters.`);
  }
  return notes || null;
}

/** Contact details, in the Askar store (encrypted at rest). */
export class ContactStore {
  constructor(private readonly store: Store) {}

  /** Every contact with details in a wallet, by connection ID. */
  async list(walletId: string): Promise<Map<string, ContactRecord>> {
    const entries = await withSession(this.store, session => session.fetchAll({
      category: CATEGORY.contact, tagFilter: {walletId}, isJson: true
    }));
    return new Map(entries.map(entry => {
      const record = entry.value as unknown as ContactRecord;
      return [record.connectionId, record];
    }));
  }

  /**
   * Changes a contact's details and returns them, or null when none are
   * left: a contact with no details has no record.
   */
  async update(walletId: string, connectionId: string, changes: ContactChanges): Promise<ContactRecord | null> {
    const nickname = changes.nickname === undefined ? undefined : cleanNickname(changes.nickname);
    const notes = changes.notes === undefined ? undefined : cleanNotes(changes.notes);
    return inTransaction(this.store, async session => {
      const name = entryName(walletId, connectionId);
      const entry = await session.fetch({category: CATEGORY.contact, name, forUpdate: true, isJson: true});
      const current = entry?.value as unknown as ContactRecord | undefined;
      const record: ContactRecord = {
        walletId,
        connectionId,
        nickname: nickname === undefined ? current?.nickname ?? null : nickname,
        notes: notes === undefined ? current?.notes ?? null : notes,
        updatedAt: new Date().toISOString()
      };
      if(record.nickname === null && record.notes === null) {
        if(current) {
          await session.remove({category: CATEGORY.contact, name});
        }
        return null;
      }
      const value = {category: CATEGORY.contact, name, value: {...record}, tags: {walletId, connectionId}};
      await (current ? session.replace(value) : session.insert(value));
      return record;
    });
  }

  /** Forgets a contact's details, when its connection is deleted. */
  async remove(walletId: string, connectionId: string): Promise<void> {
    await inTransaction(this.store, async session => {
      const name = entryName(walletId, connectionId);
      if(await session.fetch({category: CATEGORY.contact, name})) {
        await session.remove({category: CATEGORY.contact, name});
      }
    });
  }
}
