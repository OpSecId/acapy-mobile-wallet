import {createPubSub} from 'graphql-yoga';

/** A summary of an ACA-Py webhook event, for the tenant it belongs to. */
export interface WalletEvent {
  topic: string;
  state: string | null;
  recordId: string | null;
  receivedAt: Date;
}

/**
 * In-process event bus: webhooks publish, subscriptions deliver to the
 * tenant's open apps. With more than one server instance this needs a
 * shared transport, such as Redis.
 */
export function createEventBus() {
  return createPubSub<{'wallet-event': [walletId: string, event: WalletEvent]}>();
}

export type EventBus = ReturnType<typeof createEventBus>;
