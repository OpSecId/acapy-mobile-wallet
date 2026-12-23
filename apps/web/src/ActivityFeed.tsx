import {EmptyState} from '@acapy-mobile-wallet/ui';
import {Activity} from 'lucide-react';
import type {WalletEvent} from './useWalletEvents';

const time = new Intl.DateTimeFormat(undefined, {timeStyle: 'medium'});

/** Live events from the agent for this wallet, newest first. */
export function ActivityFeed({events, error}: {events: WalletEvent[]; error?: unknown}) {
  return (
    <section aria-labelledby="activity-heading">
      <h2 id="activity-heading" className="mb-3 text-lg font-semibold text-fg">Agent activity</h2>
      {error ? <p role="alert" className="mb-3 text-sm text-danger-text">Live updates stopped. Reload to reconnect.</p> : null}
      {events.length === 0 ? (
        <EmptyState
          icon={<Activity size={28} />}
          title="No activity yet"
          description="Events from your agent appear here as they happen."
        />
      ) : (
        <ul aria-live="polite" className="divide-y divide-border rounded-md border border-border bg-surface">
          {events.map((event, index) => (
            <li key={`${event.receivedAt}-${index}`} className="flex items-baseline gap-3 px-4 py-3">
              <span className="font-medium text-fg">{event.topic}</span>
              {event.state && <span className="text-sm text-fg-muted">{event.state}</span>}
              <time dateTime={event.receivedAt} className="ml-auto text-xs text-fg-muted">
                {time.format(new Date(event.receivedAt))}
              </time>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
