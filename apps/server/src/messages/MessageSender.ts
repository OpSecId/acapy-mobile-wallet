import {AcapyError} from '../acapy/AcapyAdmin';
import type {TenantService} from '../acapy/TenantService';
import type {EventBus} from '../events/bus';
import {errorMessage, type Logger} from '../log';
import type {MessageRecord, MessageStore} from './MessageStore';

export interface MessageSenderSettings {
  /** Waits before each retry; after the last one fails, the message fails. */
  retryDelaysMs: number[];
}

export const DEFAULT_MESSAGE_SENDER_SETTINGS: MessageSenderSettings = {
  retryDelaysMs: [5_000, 30_000, 2 * 60_000, 10 * 60_000]
};

// ACA-Py's ConnRecord.is_ready: it silently drops a basic message to a connection in any other state.
const READY_STATES = new Set(['active', 'completed', 'response']);

/** Why an attempt failed: worth trying again later, or not. */
class SendError extends Error {
  constructor(message: string, readonly permanent: boolean) {
    super(message);
  }
}

interface Queue {
  messages: MessageRecord[];
  running: boolean;
  timer?: ReturnType<typeof setTimeout>;
}

/**
 * Hands pending messages to the wallet's ACA-Py tenant. Each connection has
 * its own queue, sent one at a time and in order: while the first message
 * waits to be retried, the ones behind it wait too. Different connections
 * and wallets send in parallel. Nothing polls: a queue runs when a message
 * joins it or its retry is due. Queues live in memory, in one server process;
 * `resume()` rebuilds them from the store after a restart.
 */
export class MessageSender {
  private readonly queues = new Map<string, Queue>();
  private readonly running = new Set<Promise<void>>();
  private readonly settings: MessageSenderSettings;
  private stopped = false;

  constructor(
    private readonly deps: {messages: MessageStore; tenants: TenantService; events: EventBus; logger: Logger},
    settings: Partial<MessageSenderSettings> = {}
  ) {
    this.settings = {...DEFAULT_MESSAGE_SENDER_SETTINGS, ...settings};
  }

  /** Queues a pending message. A message already in its queue is not added again. */
  enqueue(message: MessageRecord): void {
    const key = queueKey(message.walletId, message.connectionId);
    let queue = this.queues.get(key);
    if(!queue) {
      queue = {messages: [], running: false};
      this.queues.set(key, queue);
    }
    if(queue.messages.some(queued => queued.id === message.id)) {
      return;
    }
    queue.messages.push(message);
    this.run(key);
  }

  /** Queues every pending message in the store, after a restart. Returns how many. */
  async resume(): Promise<number> {
    const pending = await this.deps.messages.pending();
    for(const message of pending) {
      this.enqueue(message);
    }
    return pending.length;
  }

  /** Drops a connection's queue, when the connection is deleted. */
  forget(walletId: string, connectionId: string): void {
    const key = queueKey(walletId, connectionId);
    const queue = this.queues.get(key);
    if(queue) {
      clearTimeout(queue.timer);
      queue.messages = [];
      this.queues.delete(key);
    }
  }

  /** Waits for sends in progress, not for retries that are scheduled. For tests and shutdown. */
  async drain(): Promise<void> {
    while(this.running.size > 0) {
      await Promise.all(this.running);
    }
  }

  /** Cancels scheduled retries. The messages stay pending in the store, for `resume()`. */
  stop(): void {
    this.stopped = true;
    for(const queue of this.queues.values()) {
      clearTimeout(queue.timer);
    }
    this.queues.clear();
  }

  private run(key: string): void {
    const queue = this.queues.get(key);
    if(!queue || queue.running || queue.timer || this.stopped) {
      return;
    }
    queue.running = true;
    const task = this.work(key, queue).catch(error => {
      this.deps.logger.error({err: errorMessage(error)}, 'message queue stopped');
    }).finally(() => {
      queue.running = false;
      this.running.delete(task);
    });
    this.running.add(task);
  }

  private async work(key: string, queue: Queue): Promise<void> {
    while(queue.messages.length > 0 && !this.stopped) {
      const message = queue.messages[0]!;
      const retryInMs = await this.attempt(message);
      if(retryInMs !== null && this.queues.get(key) === queue) {
        queue.timer = setTimeout(() => {
          queue.timer = undefined;
          this.run(key);
        }, retryInMs);
        queue.timer.unref?.();
        return;
      }
      queue.messages.shift();
    }
    if(queue.messages.length === 0 && this.queues.get(key) === queue) {
      this.queues.delete(key);
    }
  }

  /** Tries to send the message. Returns when to try again, or null when it is done with. */
  private async attempt(message: MessageRecord): Promise<number | null> {
    const {messages, tenants, logger} = this.deps;
    const {walletId, connectionId, id} = message;
    const log = logger.child({walletId, connectionId, messageId: id});
    // It may have been sent, deleted or retried since it was queued.
    const current = await messages.get(walletId, id);
    if(!current || current.status !== 'pending') {
      return null;
    }
    try {
      const api = tenants.apiForWallet(walletId);
      const path = `/connections/${encodeURIComponent(connectionId)}`;
      let connection: {state?: string};
      try {
        connection = await api<{state?: string}>('GET', path);
      } catch(error) {
        throw error instanceof AcapyError && error.status === 404 ?
          new SendError('The connection no longer exists.', true) : error;
      }
      if(!READY_STATES.has(connection.state ?? '')) {
        throw new SendError(`The connection is not ready (${connection.state ?? 'no state'}).`, false);
      }
      await api('POST', `${path}/send-message`, {content: current.content});
    } catch(error) {
      const permanent = error instanceof SendError ? error.permanent :
        error instanceof AcapyError && error.status >= 400 && error.status < 500 && error.status !== 429;
      const attempts = current.attempts + 1;
      const retryInMs = permanent ? undefined : this.settings.retryDelaysMs[attempts - 1];
      const failed = retryInMs === undefined;
      log.warn({attempts, err: errorMessage(error), retryInMs: retryInMs ?? null}, failed ?
        'message could not be sent' : 'message send failed; will retry');
      await this.save(current, failed ? {status: 'failed', attempts} : {attempts});
      return failed ? null : retryInMs;
    }
    log.info({attempts: current.attempts + 1}, 'message sent');
    await this.save(current, {status: 'sent', sentAt: new Date().toISOString()});
    return null;
  }

  private async save(message: MessageRecord, change: Parameters<MessageStore['update']>[2]): Promise<void> {
    const updated = await this.deps.messages.update(message.walletId, message.id, change);
    if(updated && updated.status !== message.status) {
      this.deps.events.publish('wallet-event', message.walletId, {
        topic: 'basicmessages', state: updated.status, recordId: updated.id, receivedAt: new Date()
      });
    }
  }
}

const queueKey = (walletId: string, connectionId: string) => `${walletId}\u0000${connectionId}`;
