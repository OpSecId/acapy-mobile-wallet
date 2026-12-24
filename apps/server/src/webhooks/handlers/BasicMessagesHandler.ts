import type {Logger} from '../../log';
import {WebhookHandler, type HandlerResult, type WebhookEvent} from '../WebhookHandler';

const text = (value: unknown) => (typeof value === 'string' ? value : null);

/**
 * DIDComm basic messages (RFC 0095) from a connection. ACA-Py keeps no copy,
 * so each is stored; a webhook sent again is stored once. The push for a
 * closed app says only that a message came: never what it says.
 */
export class BasicMessagesHandler extends WebhookHandler {
  readonly topics = ['basicmessages'] as const;

  async handle(event: WebhookEvent, log: Logger): Promise<HandlerResult> {
    const {payload} = event;
    const connectionId = text(payload.connection_id);
    const messageId = text(payload.message_id);
    const content = text(payload.content);
    if(event.state !== 'received' || !connectionId || !messageId || content === null) {
      return {outcome: 'ignored'};
    }
    const message = await this.deps.messages.receive(event.walletId, {
      connectionId, messageId, content, sentTime: text(payload.sent_time)
    });
    if(!message) {
      log.debug({connectionId}, 'basic message already stored');
      return {outcome: 'ignored', summary: 'Message already stored'};
    }
    this.notify(event);
    return {outcome: 'handled', summary: 'Message received'};
  }
}
