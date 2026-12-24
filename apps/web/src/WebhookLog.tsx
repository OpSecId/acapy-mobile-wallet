import {useMutation, useQuery} from '@apollo/client/react';
import {Badge, Button, EmptyState, Skeleton, type BadgeTone} from '@acapy-mobile-wallet/ui';
import {ArrowLeft, Webhook} from 'lucide-react';
import {useState} from 'react';
import type {WebhookLogQuery as WebhookLogResult, WebhookOutcome} from './gql/graphql';
import {ClearWebhookLogMutation, WebhookLogQuery, WebhookTopicsQuery} from './operations';

type Entry = WebhookLogResult['webhookLog'][number];

const PAGE = 50;
const MAX = 200;

const OUTCOME: Record<WebhookOutcome, {label: string; tone: BadgeTone}> = {
  HANDLED: {label: 'Handled', tone: 'success'},
  IGNORED: {label: 'Ignored', tone: 'neutral'},
  NOT_IMPLEMENTED: {label: 'Not implemented', tone: 'info'},
  UNKNOWN_TOPIC: {label: 'Unknown topic', tone: 'warning'},
  ERROR: {label: 'Error', tone: 'danger'}
};

const time = new Intl.DateTimeFormat(undefined, {dateStyle: 'short', timeStyle: 'medium'});

/**
 * Developer tools: the wallet's recent webhook calls from its agent, newest
 * first, updated live. Payloads have secret-looking fields redacted by the
 * server.
 */
export function WebhookLog() {
  const [limit, setLimit] = useState(PAGE);
  const {data, loading, error, refetch} = useQuery(WebhookLogQuery, {variables: {limit}});
  const topics = useQuery(WebhookTopicsQuery);
  const [clear, clearing] = useMutation(ClearWebhookLogMutation, {refetchQueries: ['WebhookLog']});
  const entries = data?.webhookLog ?? [];
  const implemented = topics.data?.webhookTopics.filter(topic => topic.implemented) ?? [];

  return (
    <section aria-labelledby="webhook-log-heading">
      <a href="#/settings" className="mb-3 inline-flex items-center gap-1 text-sm text-accent-text hover:underline">
        <ArrowLeft size={16} aria-hidden="true" />Settings
      </a>
      <div className="mb-2 flex items-center justify-between gap-3">
        <h2 id="webhook-log-heading" className="text-lg font-semibold text-fg">Webhook log</h2>
        <Button size="sm" variant="secondary" isDisabled={entries.length === 0} isPending={clearing.loading}
          onPress={() => void clear()}>
          Clear
        </Button>
      </div>
      <p className="mb-4 text-sm text-fg-muted">
        Calls from your agent in the last 7 days.
        {topics.data && ` ${implemented.length} of ${topics.data.webhookTopics.length} topics are handled: ` +
          `${implemented.map(topic => topic.topic).join(', ') || 'none'}.`}
      </p>

      {loading && !data ? (
        <div className="flex flex-col gap-2" aria-busy="true" aria-label="Loading the webhook log">
          <Skeleton className="h-14" /><Skeleton className="h-14" /><Skeleton className="h-14" />
        </div>
      ) : error && !data ? (
        <div className="flex flex-col items-center gap-3 py-8 text-center">
          <p role="alert" className="text-base text-danger-text">Cannot load the webhook log.</p>
          <Button variant="secondary" onPress={() => void refetch()}>Try again</Button>
        </div>
      ) : entries.length ? (
        <>
          <ul className="flex flex-col gap-2">
            {entries.map(entry => <EntryRow key={entry.id} entry={entry} />)}
          </ul>
          {entries.length >= limit && limit < MAX && (
            <div className="mt-4 flex justify-center">
              <Button variant="secondary" size="sm" onPress={() => setLimit(current => Math.min(current + PAGE, MAX))}>
                Show older
              </Button>
            </div>
          )}
        </>
      ) : (
        <EmptyState
          icon={<Webhook size={28} />}
          title="No webhook calls"
          description="Calls from your agent appear here as they arrive."
        />
      )}
    </section>
  );
}

function EntryRow({entry}: {entry: Entry}) {
  const outcome = OUTCOME[entry.outcome];
  return (
    <li className="rounded-lg border border-border bg-surface">
      <details className="group">
        <summary className="flex cursor-pointer list-none flex-col gap-1 p-3 focus-visible:focus-ring rounded-lg">
          <span className="flex flex-wrap items-center gap-2">
            <code className="font-mono text-sm text-fg">{entry.topic}</code>
            {entry.state && <span className="text-sm text-fg-muted">{entry.state}</span>}
            <Badge tone={outcome.tone} className="ml-auto">{outcome.label}</Badge>
          </span>
          <span className="flex flex-wrap items-center gap-x-3 text-xs text-fg-muted">
            <time dateTime={entry.receivedAt}>{time.format(new Date(entry.receivedAt))}</time>
            <span>{entry.durationMs} ms</span>
            {entry.handler && <span>{entry.handler}</span>}
          </span>
          {(entry.summary || entry.error) && (
            <span className={`text-sm ${entry.error ? 'text-danger-text' : 'text-fg'}`}>{entry.error ?? entry.summary}</span>
          )}
        </summary>
        <div className="border-t border-border p-3">
          {entry.recordId && (
            <p className="mb-2 text-xs text-fg-muted">Record <code className="font-mono">{entry.recordId}</code></p>
          )}
          <pre className="max-h-80 overflow-auto rounded-md bg-surface-sunken p-3 font-mono text-xs text-fg">
            {typeof entry.payload === 'string' ? entry.payload : JSON.stringify(entry.payload, null, 2)}
          </pre>
          {entry.payloadTruncated && <p className="mt-2 text-xs text-fg-muted">The payload was cut short at 16 KB.</p>}
        </div>
      </details>
    </li>
  );
}
