import type {EventBus} from '../events/bus';
import {errorMessage} from '../log';
import {BasicMessagesHandler} from './handlers/BasicMessagesHandler';
import {ConnectionsHandler} from './handlers/ConnectionsHandler';
import {ACAPY_TOPICS, recordIdOf} from './topics';
import {NotImplementedHandler, type HandlerDeps, type WebhookEvent, type WebhookHandler} from './WebhookHandler';
import {WebhookLog, type WebhookLogEntry, type WebhookOutcome} from './WebhookLog';

/** The handlers that implement features. Every other known topic gets NotImplementedHandler. */
export const FEATURE_HANDLERS: Array<new (deps: HandlerDeps) => WebhookHandler> = [ConnectionsHandler, BasicMessagesHandler];

export interface TopicRegistration {
  topic: string;
  handler: string;
  implemented: boolean;
}

/**
 * Routes each webhook to its topic's handler, records the call in the
 * wallet's webhook log, then publishes it live to the wallet's open apps.
 * Handling runs in the background so ACA-Py gets its response at once. Each
 * wallet's webhooks are handled one at a time, in the order they came, so its
 * apps see a record's states in order; different wallets run in parallel.
 */
export class WebhookDispatcher {
  private readonly handlers = new Map<string, WebhookHandler>();
  private readonly pending = new Set<Promise<void>>();
  /** Each wallet's last webhook in flight, which its next one waits for. */
  private readonly queues = new Map<string, Promise<void>>();

  constructor(
    private readonly deps: HandlerDeps & {events: EventBus; webhookLog: WebhookLog},
    featureHandlers: WebhookHandler[] = FEATURE_HANDLERS.map(Handler => new Handler(deps))
  ) {
    const fallback = new NotImplementedHandler(deps, Object.keys(ACAPY_TOPICS));
    for(const topic of fallback.topics) {
      this.handlers.set(topic, fallback);
    }
    for(const handler of featureHandlers) {
      this.register(handler);
    }
  }

  /** Makes `handler` the one for its topics, replacing what was there. */
  register(handler: WebhookHandler): void {
    for(const topic of handler.topics) {
      this.handlers.set(topic, handler);
    }
  }

  /** Every topic with a handler, and whether a feature implements it. */
  registrations(): TopicRegistration[] {
    return [...this.handlers].map(([topic, handler]) => ({
      topic, handler: handler.name, implemented: !(handler instanceof NotImplementedHandler)
    })).sort((a, b) => a.topic.localeCompare(b.topic));
  }

  /** Accepts a webhook whose key was checked, and handles it in the background. */
  dispatch(walletId: string, topic: string, payload: Record<string, unknown>): void {
    const receivedAt = new Date();
    const event: WebhookEvent = {
      walletId, topic, receivedAt, payload,
      state: typeof payload.state === 'string' ? payload.state : null,
      recordId: recordIdOf(topic, payload)
    };
    // Never rejects, so a failed webhook does not stop the ones after it.
    const previous = this.queues.get(walletId) ?? Promise.resolve();
    const task = previous.then(() => this.handle(event)).then(() => {}, error => {
      this.deps.logger.error({walletId, topic, err: errorMessage(error)}, 'webhook could not be recorded');
    });
    this.queues.set(walletId, task);
    this.pending.add(task);
    void task.finally(() => {
      this.pending.delete(task);
      if(this.queues.get(walletId) === task) {
        this.queues.delete(walletId);
      }
    });
  }

  /** Waits for webhooks in flight. For tests and shutdown. */
  async drain(): Promise<void> {
    while(this.pending.size > 0) {
      await Promise.all(this.pending);
    }
  }

  private async handle(event: WebhookEvent): Promise<WebhookLogEntry> {
    const {walletId, topic, state, recordId, receivedAt} = event;
    const handler = this.handlers.get(topic) ?? null;
    const log = this.deps.logger.child({walletId, topic, recordId, handler: handler?.name ?? null});
    const started = performance.now();
    let outcome: WebhookOutcome;
    let summary: string | null = null;
    let error: string | null = null;

    if(!handler) {
      outcome = 'unknown_topic';
      log.warn({state}, 'webhook for a topic this server does not know');
    } else {
      try {
        const result = await handler.handle(event, log);
        outcome = result.outcome;
        summary = result.summary ?? null;
      } catch(e) {
        outcome = 'error';
        error = errorMessage(e);
        log.error({state, err: error}, 'webhook handler failed');
      }
    }
    const durationMs = Math.round((performance.now() - started) * 10) / 10;
    log.info({state, outcome, durationMs}, 'webhook');

    try {
      return await this.deps.webhookLog.record({
        id: WebhookLog.newId(receivedAt), walletId, receivedAt: receivedAt.toISOString(), topic, state, recordId,
        handler: handler?.name ?? null, outcome, summary, error, durationMs, payload: event.payload
      });
    } finally {
      // After recording, so an app that refetches the log on this event finds the entry.
      this.deps.events.publish('wallet-event', walletId, {topic, state, recordId, receivedAt});
    }
  }
}
