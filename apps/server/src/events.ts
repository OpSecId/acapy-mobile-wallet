import {createPubSub} from 'graphql-yoga';

export interface TestEvent {
  id: string;
  message: string;
  createdAt: Date;
}

/**
 * In-process event bus. Webhook handling will publish ACA-Py events here and
 * subscriptions deliver them to open apps. With more than one server
 * instance this needs a shared transport (Redis, for example).
 */
export function createEventBus() {
  return createPubSub<{'test-event': [TestEvent]}>();
}

export type EventBus = ReturnType<typeof createEventBus>;
