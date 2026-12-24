import type {TenantCall, TenantService} from '../acapy/TenantService';
import type {ContactStore} from '../contacts/ContactStore';
import type {Logger} from '../log';
import type {MessageSender} from '../messages/MessageSender';
import type {MessageStore} from '../messages/MessageStore';
import type {Notification, Notifier} from '../notifications/Notifier';

/** A webhook from ACA-Py for one wallet, after its key was checked. */
export interface WebhookEvent {
  walletId: string;
  topic: string;
  /** The record's new state, when it has one. */
  state: string | null;
  /** The ID of the record the webhook is about, when known. */
  recordId: string | null;
  receivedAt: Date;
  /** The webhook body as ACA-Py sent it. Never logged whole: it may hold keys. */
  payload: Record<string, unknown>;
}

/** What a handler did with a webhook. */
export interface HandlerResult {
  outcome: 'handled' | 'ignored' | 'not_implemented';
  /** One line for the wallet's webhook log, such as "Connected to Example University". */
  summary?: string;
}

/** What every handler is built with. */
export interface HandlerDeps {
  tenants: TenantService;
  notifier: Notifier;
  logger: Logger;
  messages: MessageStore;
  sender: MessageSender;
  contacts: ContactStore;
}

/**
 * Base class for the handlers of ACA-Py webhook topics. A subclass lists
 * the topics it handles and implements `handle`. It can act in the wallet's
 * ACA-Py tenant (`acapy`), notify the wallet's user (`notify`) and log.
 *
 * Handlers run after ACA-Py got its response, one webhook at a time per
 * call; a thrown error is logged and recorded, never sent back to ACA-Py.
 */
export abstract class WebhookHandler {
  abstract readonly topics: readonly string[];

  constructor(protected readonly deps: HandlerDeps) {}

  /** The handler's name in logs and the webhook log. */
  get name(): string {
    return this.constructor.name;
  }

  abstract handle(event: WebhookEvent, log: Logger): Promise<HandlerResult>;

  /** The wallet's ACA-Py tenant API. Fetches a token on first use only. */
  protected acapy(walletId: string): TenantCall {
    return this.deps.tenants.apiForWallet(walletId);
  }

  /** Tells the wallet's user; by Web Push when none of their apps is open. */
  protected notify(event: WebhookEvent, notification: Partial<Notification> = {}): void {
    this.deps.notifier.notify(event.walletId, {
      topic: event.topic, state: event.state, recordId: event.recordId, ...notification
    });
  }
}

/** The default for a known topic no feature handles yet: records the call, does nothing. */
export class NotImplementedHandler extends WebhookHandler {
  constructor(deps: HandlerDeps, readonly topics: readonly string[]) {
    super(deps);
  }

  async handle(): Promise<HandlerResult> {
    return {outcome: 'not_implemented'};
  }
}
