import {randomBytes} from 'node:crypto';
import {CATEGORY} from '../auth/records';
import {withSession, type Store} from '../store';
import {redactWebhookPayload} from './redact';

export type WebhookOutcome = 'handled' | 'ignored' | 'not_implemented' | 'unknown_topic' | 'error';

/** One webhook call, as the wallet's developer view shows it. Entry name: its id. Tags: walletId, ~seq. */
export interface WebhookLogEntry {
  /** Sortable: newer entries have greater ids. */
  id: string;
  walletId: string;
  receivedAt: string;
  topic: string;
  state: string | null;
  recordId: string | null;
  /** The handler's name, or null for an unknown topic. */
  handler: string | null;
  outcome: WebhookOutcome;
  summary: string | null;
  error: string | null;
  durationMs: number;
  /** The payload with secret-looking fields redacted; a string when it was cut short. */
  payload: unknown;
  payloadTruncated: boolean;
}

export interface WebhookLogSettings {
  /** How long an entry is kept. */
  retentionMs: number;
  /** Most entries kept per wallet. */
  maxEntries: number;
  /** Largest stored payload, as JSON. */
  maxPayloadBytes: number;
}

export const DEFAULT_WEBHOOK_LOG_SETTINGS: WebhookLogSettings = {
  retentionMs: 7 * 24 * 60 * 60 * 1000,
  maxEntries: 500,
  maxPayloadBytes: 16 * 1024
};

/** Pruning runs once a wallet is this many entries over its limit, not on every write. */
const PRUNE_SLACK = 50;

/** Each wallet's recent webhook calls, in the Askar store (encrypted at rest). */
export class WebhookLog {
  private readonly settings: WebhookLogSettings;

  constructor(private readonly store: Store, settings: Partial<WebhookLogSettings> = {}) {
    this.settings = {...DEFAULT_WEBHOOK_LOG_SETTINGS, ...settings};
  }

  /** A new, sortable entry id: the time, then random bits for calls in the same millisecond. */
  static newId(at: Date): string {
    return `${at.getTime().toString().padStart(15, '0')}-${randomBytes(6).toString('hex')}`;
  }

  async record(entry: Omit<WebhookLogEntry, 'payload' | 'payloadTruncated'> & {payload: unknown}): Promise<WebhookLogEntry> {
    const redacted = JSON.stringify(redactWebhookPayload(entry.topic, entry.payload)) ?? 'null';
    const truncated = Buffer.byteLength(redacted) > this.settings.maxPayloadBytes;
    const stored: WebhookLogEntry = {
      ...entry,
      payload: truncated ? Buffer.from(redacted).subarray(0, this.settings.maxPayloadBytes).toString() :
        JSON.parse(redacted),
      payloadTruncated: truncated
    };
    await withSession(this.store, async session => {
      await session.insert({
        category: CATEGORY.webhookLog, name: stored.id, value: {...stored},
        // "~" makes the tag plaintext, so it can be compared for paging.
        tags: {walletId: stored.walletId, '~seq': stored.id},
        expiryMs: this.settings.retentionMs
      });
      const count = await session.count({category: CATEGORY.webhookLog, tagFilter: {walletId: stored.walletId}});
      if(count > this.settings.maxEntries + PRUNE_SLACK) {
        const oldest = await session.fetchAll({
          category: CATEGORY.webhookLog, tagFilter: {walletId: stored.walletId}, orderBy: 'id', descending: false,
          limit: count - this.settings.maxEntries
        });
        for(const old of oldest) {
          await session.remove({category: CATEGORY.webhookLog, name: old.name});
        }
      }
    });
    return stored;
  }

  /** A wallet's entries, newest first, older than `before` when given. */
  async list(walletId: string, {limit = 50, before}: {limit?: number; before?: string | null} = {}):
    Promise<WebhookLogEntry[]> {
    const cutoff = Date.now() - this.settings.retentionMs;
    const entries = await withSession(this.store, session => session.fetchAll({
      category: CATEGORY.webhookLog,
      tagFilter: before ? {walletId, '~seq': {$lt: before}} : {walletId},
      orderBy: 'id', descending: true, limit: Math.min(Math.max(limit, 1), 200), isJson: true
    }));
    // Expiry is enforced by Askar; this also hides entries past retention.
    return entries.map(entry => entry.value as unknown as WebhookLogEntry)
      .filter(entry => Date.parse(entry.receivedAt) >= cutoff);
  }

  async clear(walletId: string): Promise<void> {
    await withSession(this.store, session => session.removeAll({category: CATEGORY.webhookLog, tagFilter: {walletId}}));
  }
}
