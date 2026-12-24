import type {Logger} from '../../log';
import {WebhookHandler, type HandlerResult, type WebhookEvent} from '../WebhookHandler';

const label = (event: WebhookEvent) =>
  typeof event.payload.their_label === 'string' && event.payload.their_label ? event.payload.their_label : null;

/**
 * Connection state changes. A connection that can carry messages
 * (`active`, or `completed`, its RFC 23 name) is worth telling the user
 * about; a failed one is logged.
 */
export class ConnectionsHandler extends WebhookHandler {
  readonly topics = ['connections'] as const;

  async handle(event: WebhookEvent, log: Logger): Promise<HandlerResult> {
    const name = label(event);
    switch(event.state) {
      case 'active':
      case 'completed':
        this.notify(event);
        return {outcome: 'handled', summary: name ? `Connected to ${name}` : 'Connection established'};
      case 'abandoned':
      case 'error': {
        const reason = typeof event.payload.error_msg === 'string' ? event.payload.error_msg : null;
        log.warn({connectionId: event.recordId, reason}, 'connection failed');
        return {
          outcome: 'handled',
          summary: `Connection ${name ? `to ${name} ` : ''}failed${reason ? `: ${reason}` : ''}`
        };
      }
      default:
        return {outcome: 'ignored'};
    }
  }
}
