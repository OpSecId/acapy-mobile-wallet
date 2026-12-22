import {useMutation, useQuery, useSubscription} from '@apollo/client/react';
import {
  AppShell, Badge, Button, EmptyState, NotificationItem, Spinner, TextField, toasts, type NavItem
} from '@acapy-cloud-wallet/ui';
import {Activity, Radio} from 'lucide-react';
import {useState, type FormEvent} from 'react';
import type {EventsSubscription as EventsData} from './gql/graphql';
import {EventsSubscription, SendTestEventMutation, StatusQuery} from './operations';

const NAV: NavItem[] = [{id: 'stack', label: 'Stack check', icon: <Activity size={22} />, href: '/'}];

type TestEvent = EventsData['events'];

const timeFormat = new Intl.DateTimeFormat(undefined, {timeStyle: 'medium'});

/**
 * Stack check: proves a query, a mutation and a subscription work end to end
 * with trusted documents. Replaced by the real wallet screens later.
 */
export function App() {
  const status = useQuery(StatusQuery);
  const [send, sending] = useMutation(SendTestEventMutation);
  const [message, setMessage] = useState('');
  const [events, setEvents] = useState<TestEvent[]>([]);

  const subscription = useSubscription(EventsSubscription, {
    onData: ({data}) => {
      const event = data.data?.events;
      if(event) {
        setEvents(previous => [event, ...previous].slice(0, 20));
      }
    }
  });

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    try {
      await send({variables: {message}});
      setMessage('');
    } catch(error) {
      toasts.add({title: 'Could not send the event', description: String(error), tone: 'danger'});
    }
  }

  return (
    <AppShell nav={NAV} currentId="stack" title="Stack check">
      <div className="flex flex-col gap-6">
        <section aria-labelledby="status-title" className="rounded-lg border border-border bg-surface p-4">
          <h2 id="status-title" className="mb-2 text-lg font-semibold">Server</h2>
          {status.loading ? <Spinner label="Loading server status" /> : status.error ? (
            <p className="text-danger-text">{status.error.message}</p>
          ) : status.data && (
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
              <dt className="text-fg-muted">Name</dt><dd>{status.data.status.name}</dd>
              <dt className="text-fg-muted">Version</dt><dd>{status.data.status.version}</dd>
              <dt className="text-fg-muted">Time</dt><dd>{timeFormat.format(new Date(status.data.status.time))}</dd>
            </dl>
          )}
        </section>

        <section aria-labelledby="send-title" className="rounded-lg border border-border bg-surface p-4">
          <h2 id="send-title" className="mb-3 text-lg font-semibold">Send a test event</h2>
          <form onSubmit={onSubmit} className="flex flex-col gap-3">
            <TextField label="Message" value={message} onChange={setMessage} isRequired maxLength={200} />
            <Button type="submit" isPending={sending.loading} isDisabled={!message}>Send</Button>
          </form>
        </section>

        <section aria-labelledby="events-title">
          <div className="mb-2 flex items-center justify-between">
            <h2 id="events-title" className="text-lg font-semibold">Live events</h2>
            {subscription.error ? <Badge tone="danger">Disconnected</Badge> : <Badge tone="success">Listening</Badge>}
          </div>
          {events.length === 0 ? (
            <EmptyState icon={<Radio size={28} />} title="No events yet"
              description="Send a test event, from this tab or another one, and it appears here." />
          ) : (
            <ul aria-live="polite" className="flex flex-col">
              {events.map(event => (
                <li key={event.id}>
                  <NotificationItem kind="info" title={event.message}
                    timeLabel={timeFormat.format(new Date(event.createdAt))} />
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </AppShell>
  );
}
