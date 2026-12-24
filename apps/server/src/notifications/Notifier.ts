import type {Presence} from '../events/presence';
import type {Logger} from '../log';
import type {PushService} from '../push/PushService';

/**
 * What a notification says. Only the event's topic, state and record ID: a
 * push passes through the browser vendor's push service, which must see no
 * labels or credential data. The service worker turns it into text.
 */
export interface Notification {
  topic: string;
  state: string | null;
  recordId: string | null;
}

/**
 * Tells a wallet's user that something needs their attention. Open apps
 * already get every event live (the walletEvents subscription), so this
 * sends a Web Push only when none of the wallet's apps is open.
 */
export class Notifier {
  constructor(
    private readonly presence: Presence,
    private readonly push: PushService,
    private readonly log: Logger
  ) {}

  notify(walletId: string, notification: Notification): void {
    if(this.presence.isOpen(walletId)) {
      this.log.debug({walletId, topic: notification.topic}, 'notification shown live; an app is open');
      return;
    }
    this.log.debug({walletId, topic: notification.topic}, 'notification sent by Web Push');
    this.push.notify(walletId, notification);
  }
}
