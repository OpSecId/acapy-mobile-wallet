import type {WalletEvent} from '../events/bus';

/**
 * The events worth a notification while none of the wallet's apps is open,
 * as webhook topic to record states. A connection reports `active` (or
 * `completed`, its RFC 23 name) once it can carry messages.
 */
const NOTIFY: Record<string, readonly string[]> = {
  connections: ['active', 'completed']
};

export function shouldNotify(event: Pick<WalletEvent, 'topic' | 'state'>): boolean {
  return event.state !== null && (NOTIFY[event.topic]?.includes(event.state) ?? false);
}
