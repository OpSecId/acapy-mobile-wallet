import type {Session} from '@openwallet-foundation/askar-shared';
import {randomBytes} from 'node:crypto';
import {CATEGORY} from '../auth/records';
import {inTransaction, withSession, type Store} from '../store';

export type MessageDirection = 'received' | 'sent';

/**
 * received: from the other party. pending: waiting to be handed to the agent.
 * sent: handed to the agent (DIDComm basic messages have no delivery receipt).
 * failed: gave up; the user can retry.
 */
export type MessageStatus = 'received' | 'pending' | 'sent' | 'failed';

/**
 * A DIDComm basic message (RFC 0095), either way. ACA-Py keeps no copy, so
 * this is the only one. Entry name: walletId and id. Tags: walletId, connectionId, status, ~seq.
 */
export interface MessageRecord {
  /** "r:" and the agent's message ID for received messages, so a repeated webhook is stored once; "s:" for sent. */
  id: string;
  walletId: string;
  connectionId: string;
  direction: MessageDirection;
  content: string;
  status: MessageStatus;
  /** When it was received, or written. */
  createdAt: string;
  /** The sender's time for received messages; when it was handed to the agent for sent ones. */
  sentAt: string | null;
  /** Send attempts that failed. */
  attempts: number;
  /** Sortable: later messages have greater values. */
  seq: string;
}

/**
 * One wallet's messages with one connection, kept with every message so the
 * list of conversations is one query. Entry name: walletId and connectionId.
 * Tag: walletId.
 */
export interface ConversationRecord {
  walletId: string;
  connectionId: string;
  /** The start of the last message. */
  preview: string;
  lastMessageId: string;
  lastDirection: MessageDirection;
  lastStatus: MessageStatus;
  lastMessageAt: string;
  unreadCount: number;
}

/** The longest message the wallet sends. */
export const MAX_MESSAGE_LENGTH = 2000;
/** Received messages longer than this are cut short when stored. */
export const MAX_STORED_LENGTH = 16 * 1024;
const PREVIEW_LENGTH = 140;

const conversationName = (walletId: string, connectionId: string) => `${walletId}:${connectionId}`;

/** A sortable sequence value: the time, then random bits for messages in the same millisecond. */
const newSeq = (at: Date) => `${at.getTime().toString().padStart(15, '0')}-${randomBytes(6).toString('hex')}`;

const preview = (content: string) =>
  content.length > PREVIEW_LENGTH ? `${content.slice(0, PREVIEW_LENGTH - 1)}…` : content;

/** Basic messages and conversations, in the Askar store (encrypted at rest). */
export class MessageStore {
  constructor(private readonly store: Store) {}

  /**
   * Stores a message from the other party. Returns null when it was stored
   * before: ACA-Py may send a webhook again.
   */
  async receive(walletId: string, {connectionId, messageId, content, sentTime}: {
    connectionId: string;
    messageId: string;
    content: string;
    sentTime: string | null;
  }): Promise<MessageRecord | null> {
    const at = new Date();
    const message: MessageRecord = {
      id: `r:${messageId}`,
      walletId,
      connectionId,
      direction: 'received',
      content: content.length > MAX_STORED_LENGTH ? content.slice(0, MAX_STORED_LENGTH) : content,
      status: 'received',
      createdAt: at.toISOString(),
      sentAt: sentTime,
      attempts: 0,
      seq: newSeq(at)
    };
    return inTransaction(this.store, async session => {
      // Message IDs come from the other party: the entry name scopes them to the wallet.
      if(await session.fetch({category: CATEGORY.message, name: entryName(message)})) {
        return null;
      }
      await this.insert(session, message);
      return message;
    });
  }

  /** Stores a message to send, as pending. */
  async compose(walletId: string, connectionId: string, content: string): Promise<MessageRecord> {
    const at = new Date();
    const message: MessageRecord = {
      id: `s:${randomBytes(16).toString('hex')}`,
      walletId,
      connectionId,
      direction: 'sent',
      content,
      status: 'pending',
      createdAt: at.toISOString(),
      sentAt: null,
      attempts: 0,
      seq: newSeq(at)
    };
    await inTransaction(this.store, session => this.insert(session, message));
    return message;
  }

  /** Changes a sent message's status. Returns the updated message, or null when it is gone. */
  async update(walletId: string, id: string, change: Partial<Pick<MessageRecord, 'status' | 'sentAt' | 'attempts'>>):
    Promise<MessageRecord | null> {
    return inTransaction(this.store, async session => {
      const current = await this.fetchEntry(session, walletId, id, true);
      if(!current) {
        return null;
      }
      const message: MessageRecord = {...current, ...change};
      await session.replace({
        category: CATEGORY.message, name: entryName(message), value: {...message}, tags: tagsOf(message)
      });
      const conversation = await this.fetchConversation(session, walletId, message.connectionId);
      if(conversation && conversation.lastMessageId === message.id) {
        await this.saveConversation(session, {...conversation, lastStatus: message.status});
      }
      return message;
    });
  }

  async get(walletId: string, id: string): Promise<MessageRecord | null> {
    return withSession(this.store, async session => (await this.fetchEntry(session, walletId, id, false)));
  }

  /** A conversation's messages, newest first. */
  async list(walletId: string, connectionId: string, {limit, before}: {limit: number; before?: string | null}):
    Promise<MessageRecord[]> {
    let seqBefore: string | undefined;
    if(before) {
      const anchor = await this.get(walletId, before);
      if(!anchor || anchor.connectionId !== connectionId) {
        return [];
      }
      seqBefore = anchor.seq;
    }
    const entries = await withSession(this.store, session => session.fetchAll({
      category: CATEGORY.message,
      tagFilter: seqBefore ? {walletId, connectionId, '~seq': {$lt: seqBefore}} : {walletId, connectionId},
      isJson: true
    }));
    return entries.map(entry => entry.value as unknown as MessageRecord)
      .sort((a, b) => b.seq.localeCompare(a.seq))
      .slice(0, Math.max(1, Math.min(limit, 200)));
  }

  /** The wallet's conversations, most recent first. */
  async conversations(walletId: string): Promise<ConversationRecord[]> {
    const entries = await withSession(this.store, session => session.fetchAll({
      category: CATEGORY.conversation, tagFilter: {walletId}, isJson: true
    }));
    return entries.map(entry => entry.value as unknown as ConversationRecord)
      .sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt));
  }

  /** Marks a conversation's messages as read. Returns false when there is no such conversation. */
  async markRead(walletId: string, connectionId: string): Promise<boolean> {
    return inTransaction(this.store, async session => {
      const conversation = await this.fetchConversation(session, walletId, connectionId);
      if(!conversation) {
        return false;
      }
      if(conversation.unreadCount > 0) {
        await this.saveConversation(session, {...conversation, unreadCount: 0});
      }
      return true;
    });
  }

  /** Every pending message on the server, oldest first: the send queue after a restart. */
  async pending(): Promise<MessageRecord[]> {
    const entries = await withSession(this.store, session => session.fetchAll({
      category: CATEGORY.message, tagFilter: {status: 'pending'}, isJson: true
    }));
    return entries.map(entry => entry.value as unknown as MessageRecord).sort((a, b) => a.seq.localeCompare(b.seq));
  }

  /** Deletes a connection's messages and its conversation. */
  async removeConnection(walletId: string, connectionId: string): Promise<void> {
    await inTransaction(this.store, async session => {
      await session.removeAll({category: CATEGORY.message, tagFilter: {walletId, connectionId}});
      const name = conversationName(walletId, connectionId);
      if(await session.fetch({category: CATEGORY.conversation, name})) {
        await session.remove({category: CATEGORY.conversation, name});
      }
    });
  }

  private async insert(session: Session, message: MessageRecord): Promise<void> {
    await session.insert({
      category: CATEGORY.message, name: entryName(message), value: {...message}, tags: tagsOf(message)
    });
    const current = await this.fetchConversation(session, message.walletId, message.connectionId);
    await this.saveConversation(session, {
      walletId: message.walletId,
      connectionId: message.connectionId,
      preview: preview(message.content),
      lastMessageId: message.id,
      lastDirection: message.direction,
      lastStatus: message.status,
      lastMessageAt: message.createdAt,
      unreadCount: (current?.unreadCount ?? 0) + (message.direction === 'received' ? 1 : 0)
    }, current !== null);
  }

  private async fetchEntry(session: Session, walletId: string, id: string, forUpdate: boolean):
    Promise<MessageRecord | null> {
    const entry = await session.fetch({category: CATEGORY.message, name: `${walletId}:${id}`, forUpdate, isJson: true});
    return entry ? entry.value as unknown as MessageRecord : null;
  }

  private async fetchConversation(session: Session, walletId: string, connectionId: string):
    Promise<ConversationRecord | null> {
    const entry = await session.fetch({
      category: CATEGORY.conversation, name: conversationName(walletId, connectionId), forUpdate: true, isJson: true
    });
    return entry ? entry.value as unknown as ConversationRecord : null;
  }

  private async saveConversation(session: Session, conversation: ConversationRecord, exists = true): Promise<void> {
    const entry = {
      category: CATEGORY.conversation, name: conversationName(conversation.walletId, conversation.connectionId),
      value: {...conversation}, tags: {walletId: conversation.walletId}
    };
    await (exists ? session.replace(entry) : session.insert(entry));
  }
}

/** Entry names are unique in the store; message IDs only in a wallet. */
const entryName = (message: MessageRecord) => `${message.walletId}:${message.id}`;

const tagsOf = (message: MessageRecord) => ({
  walletId: message.walletId, connectionId: message.connectionId, status: message.status,
  '~seq': message.seq
});
