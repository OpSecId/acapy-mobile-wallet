import {createHash} from 'node:crypto';
import {sendNotification, WebPushError} from 'web-push';
import {CATEGORY, type PushSubscriptionRecord} from '../auth/records';
import {errorMessage, silentLogger, type Logger} from '../log';
import type {Notification} from '../notifications/Notifier';
import {inTransaction, withSession, type Store} from '../store';

export interface PushSettings {
  /** VAPID key pair (base64url); see deriveVapidKeys. */
  publicKey: string;
  privateKey: string;
  /** VAPID contact for push services: a mailto: or https: URL. */
  subject: string;
  /**
   * Push service hosts the server will post to. An entry starting with a dot
   * matches any subdomain. Defaults to the major browsers' push services.
   */
  allowedHosts?: readonly string[];
  /** Test hook: sends one notification. Defaults to web-push. */
  send?: PushSender;
}

export interface PushSubscriptionInput {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export type PushSender = (
  subscription: {endpoint: string; keys: {p256dh: string; auth: string}},
  payload: string,
  options: {
    vapidDetails: {subject: string; publicKey: string; privateKey: string};
    TTL: number;
    urgency: 'normal';
  }
) => Promise<unknown>;

/** Chrome and Android (FCM), Firefox, Safari and iOS, Edge (WNS). */
export const DEFAULT_PUSH_HOSTS = [
  'fcm.googleapis.com', '.push.services.mozilla.com', '.push.apple.com', '.notify.windows.com'
];

/** A notification waits this long at the push service for an offline device. */
const TTL_SECONDS = 24 * 60 * 60;
const MAX_ENDPOINT_LENGTH = 2048;

export class PushSubscriptionError extends Error {}

const nameFor = (endpoint: string) => createHash('sha256').update(endpoint).digest('base64url');

function decodedLength(value: string): number | null {
  return /^[A-Za-z0-9_-]+={0,2}$/.test(value) ? Buffer.from(value, 'base64url').length : null;
}

/** Stores browsers' push subscriptions and sends them agent events. */
export class PushService {
  private readonly send: PushSender;
  private readonly allowedHosts: readonly string[];
  private readonly pending = new Set<Promise<void>>();

  constructor(
    private readonly store: Store,
    private readonly settings: PushSettings,
    private readonly log: Logger = silentLogger()
  ) {
    this.send = settings.send ?? sendNotification;
    this.allowedHosts = settings.allowedHosts ?? DEFAULT_PUSH_HOSTS;
  }

  get publicKey(): string {
    return this.settings.publicKey;
  }

  /**
   * Checks a subscription from the browser. The server will post to its
   * endpoint, so only https URLs at known push services are accepted.
   */
  validate(input: PushSubscriptionInput): void {
    let url: URL;
    try {
      url = new URL(input.endpoint);
    } catch {
      throw new PushSubscriptionError('The push endpoint is not a URL.');
    }
    if(url.protocol !== 'https:' || input.endpoint.length > MAX_ENDPOINT_LENGTH || url.username || url.password) {
      throw new PushSubscriptionError('The push endpoint must be an https URL.');
    }
    const host = url.hostname.toLowerCase();
    if(!this.allowedHosts.some(allowed => allowed.startsWith('.') ? host.endsWith(allowed) : host === allowed)) {
      throw new PushSubscriptionError('The push endpoint is not at a known push service.');
    }
    // An uncompressed P-256 public key, and a 16-byte authentication secret.
    if(decodedLength(input.p256dh) !== 65 || Buffer.from(input.p256dh, 'base64url')[0] !== 0x04 ||
      decodedLength(input.auth) !== 16) {
      throw new PushSubscriptionError('The push subscription keys are malformed.');
    }
  }

  /** Saves a subscription for an account. A browser's endpoint belongs to the last account that saved it. */
  async subscribe(owner: {accountId: string; walletId: string}, input: PushSubscriptionInput): Promise<void> {
    this.validate(input);
    const record: PushSubscriptionRecord = {
      ...owner,
      endpoint: input.endpoint,
      keys: {p256dh: input.p256dh, auth: input.auth},
      createdAt: new Date().toISOString()
    };
    const entry = {
      category: CATEGORY.pushSubscription, name: nameFor(input.endpoint), value: {...record},
      tags: {accountId: owner.accountId, walletId: owner.walletId}
    };
    await inTransaction(this.store, async session => {
      const existing = await session.fetch({category: CATEGORY.pushSubscription, name: entry.name, forUpdate: true});
      await (existing ? session.replace(entry) : session.insert(entry));
    });
  }

  /** Removes an account's subscription. Returns false when the account has none with that endpoint. */
  async unsubscribe(accountId: string, endpoint: string): Promise<boolean> {
    return inTransaction(this.store, async session => {
      const name = nameFor(endpoint);
      const entry = await session.fetch({category: CATEGORY.pushSubscription, name, forUpdate: true, isJson: true});
      if(!entry || (entry.value as unknown as PushSubscriptionRecord).accountId !== accountId) {
        return false;
      }
      await session.remove({category: CATEGORY.pushSubscription, name});
      return true;
    });
  }

  async forWallet(walletId: string): Promise<PushSubscriptionRecord[]> {
    const entries = await withSession(this.store, session => session.fetchAll({
      category: CATEGORY.pushSubscription, tagFilter: {walletId}, isJson: true
    }));
    return entries.map(entry => entry.value as unknown as PushSubscriptionRecord);
  }

  /**
   * Sends an event to every subscription of the wallet, in the background.
   * The payload names the event only: the push service sees no labels or
   * credential data. Subscriptions the push service reports gone are removed.
   */
  notify(walletId: string, notification: Notification): void {
    const task = this.deliver(walletId, notification).catch(error => {
      this.log.warn({walletId, err: errorMessage(error)}, 'Web Push delivery failed');
    });
    this.pending.add(task);
    void task.finally(() => this.pending.delete(task));
  }

  /** Waits for notifications in flight. For tests and shutdown. */
  async drain(): Promise<void> {
    while(this.pending.size > 0) {
      await Promise.all(this.pending);
    }
  }

  private async deliver(walletId: string, notification: Notification): Promise<void> {
    const {topic, state, recordId} = notification;
    const payload = JSON.stringify({topic, state, recordId});
    const {subject, publicKey, privateKey} = this.settings;
    const subscriptions = await this.forWallet(walletId);
    await Promise.all(subscriptions.map(async subscription => {
      try {
        await this.send({endpoint: subscription.endpoint, keys: subscription.keys}, payload, {
          vapidDetails: {subject, publicKey, privateKey}, TTL: TTL_SECONDS, urgency: 'normal'
        });
      } catch(error) {
        const status = error instanceof WebPushError ? error.statusCode :
          (error as {statusCode?: unknown} | null)?.statusCode;
        if(status === 404 || status === 410) {
          await this.unsubscribe(subscription.accountId, subscription.endpoint);
          this.log.info({walletId, status}, 'push subscription gone; removed');
          return;
        }
        // Never log the endpoint: it is a capability URL.
        this.log.warn({walletId, status: typeof status === 'number' ? status : null}, 'Web Push delivery failed');
      }
    }));
  }
}
