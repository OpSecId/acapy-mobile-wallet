import {useApolloClient, useMutation, useQuery} from '@apollo/client/react';
import {Avatar, Button, EmptyState, IconButton, Skeleton} from '@acapy-mobile-wallet/ui';
import {ArrowLeft, Info, MessageSquare, SendHorizontal} from 'lucide-react';
import {useEffect, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent} from 'react';
import {
  COUNT_FROM, dayLabel, enterSends, groupByDay, MAX_MESSAGE_LENGTH, messageTime, statusText, type ChatMessage
} from './chat';
import {ContactDetailsDialog} from './Connections';
import {useContacts, type Contact} from './contacts';
import {MarkConversationReadMutation, MessagesQuery, RetryMessageMutation, SendMessageMutation} from './operations';

const PAGE = 50;

const STATE_TEXT: Record<Contact['state'], string> = {ACTIVE: 'Connected', PENDING: 'Connecting', FAILED: 'Problem'};

/** A contact's page: their basic messages, newest at the bottom, and a box to write one. */
export function Chat({contactId}: {contactId: string}) {
  const {contacts, loading} = useContacts();
  const contact = contacts?.find(candidate => candidate.id === contactId);
  if(loading) {
    return (
      <div className="flex flex-col gap-3" aria-busy="true" aria-label="Loading">
        <Skeleton className="h-12" /><Skeleton className="h-16" /><Skeleton className="h-16" />
      </div>
    );
  }
  if(!contact) {
    return (
      <EmptyState
        icon={<MessageSquare size={28} />}
        title="Connection not found"
        description="It may have been removed from your wallet."
        action={<a href="#/connections" className="font-medium text-accent-text underline-offset-2 hover:underline">
          Back to connections
        </a>}
      />
    );
  }
  return <Conversation key={contact.id} contact={contact} />;
}

function Conversation({contact}: {contact: Contact}) {
  const client = useApolloClient();
  const [details, setDetails] = useState(false);
  const latest = useQuery(MessagesQuery, {variables: {connectionId: contact.id, limit: PAGE}});
  const [earlier, setEarlier] = useState<ChatMessage[]>([]);
  const [hasEarlier, setHasEarlier] = useState<boolean | null>(null);
  const [loadingEarlier, setLoadingEarlier] = useState(false);
  const [markRead] = useMutation(MarkConversationReadMutation, {refetchQueries: ['Conversations']});

  const latestMessages = latest.data?.messages;
  const messages = mergeMessages(earlier, latestMessages ?? []);
  const canLoadEarlier = hasEarlier ?? (latestMessages?.length === PAGE);

  // Reading the conversation, including messages that arrive while it is open, marks it read.
  useEffect(() => {
    if(contact.unreadCount > 0) {
      void markRead({variables: {connectionId: contact.id}}).catch(() => {});
    }
  }, [contact.id, contact.unreadCount, markRead]);

  // Keep the newest message in view as messages arrive, unless the user scrolled up to read.
  const end = useRef<HTMLDivElement>(null);
  const newestId = latestMessages?.[0]?.id;
  const nearBottom = useRef(true);
  useEffect(() => {
    const onScroll = () => {
      nearBottom.current = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 160;
    };
    window.addEventListener('scroll', onScroll, {passive: true});
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  useLayoutEffect(() => {
    if(newestId && nearBottom.current) {
      end.current?.scrollIntoView?.({block: 'end'});
    }
  }, [newestId]);

  async function loadEarlier() {
    const oldest = messages[0];
    if(!oldest) {
      return;
    }
    setLoadingEarlier(true);
    try {
      const {data} = await client.query({
        query: MessagesQuery, variables: {connectionId: contact.id, limit: PAGE, before: oldest.id},
        fetchPolicy: 'network-only'
      });
      const page = data?.messages ?? [];
      setEarlier(current => mergeMessages(page, current));
      setHasEarlier(page.length === PAGE);
    } finally {
      setLoadingEarlier(false);
    }
  }

  return (
    <section aria-labelledby="chat-heading" className="flex flex-col">
      <header className="mb-4 flex items-center gap-2">
        <a href="#/connections" aria-label="Back to connections"
          className="-ml-2 flex size-10 items-center justify-center rounded-md text-fg-muted hover:bg-surface-hover focus-visible:focus-ring">
          <ArrowLeft size={20} aria-hidden="true" />
        </a>
        <Avatar name={contact.name} isDecorative />
        <div className="flex min-w-0 flex-1 flex-col">
          <h2 id="chat-heading" className="truncate text-lg font-semibold text-fg">{contact.name}</h2>
          <p className="text-sm text-fg-muted">{STATE_TEXT[contact.state]}</p>
        </div>
        <IconButton aria-label={`About ${contact.name}`} onPress={() => setDetails(true)}>
          <Info size={20} aria-hidden="true" />
        </IconButton>
      </header>

      {latest.loading && !latest.data ? (
        <div className="flex flex-col gap-3" aria-busy="true" aria-label="Loading messages">
          <Skeleton className="h-12 w-2/3" /><Skeleton className="ml-auto h-12 w-1/2" />
        </div>
      ) : latest.error && !latest.data ? (
        <div className="flex flex-col items-center gap-3 py-8 text-center">
          <p role="alert" className="text-base text-danger-text">Cannot load your messages.</p>
          <Button variant="secondary" onPress={() => void latest.refetch()}>Try again</Button>
        </div>
      ) : (
        <>
          {canLoadEarlier && (
            <div className="mb-4 flex justify-center">
              <Button variant="ghost" size="sm" isPending={loadingEarlier} onPress={() => void loadEarlier()}>
                Show earlier messages
              </Button>
            </div>
          )}
          <div role="log" aria-live="polite" aria-label={`Messages with ${contact.name}`} className="flex flex-col gap-4">
            {messages.length === 0 && (
              <p className="py-8 text-center text-sm text-fg-muted">
                No messages yet. Messages you exchange with {contact.name} appear here.
              </p>
            )}
            {groupByDay(messages).map(group => (
              <div key={group.day} className="flex flex-col gap-2">
                <p className="text-center text-xs font-medium text-fg-muted">{dayLabel(group.messages[0]!.createdAt)}</p>
                {group.messages.map(message => <Bubble key={message.id} message={message} />)}
              </div>
            ))}
          </div>
        </>
      )}
      <div ref={end} />

      <Composer contact={contact} />
      {details && <ContactDetailsDialog contact={contact} onClose={() => setDetails(false)} />}
    </section>
  );
}

/** Messages from both lists, without repeats, oldest first. Later lists win: they are fresher. */
function mergeMessages(...lists: ReadonlyArray<readonly ChatMessage[]>): ChatMessage[] {
  const byId = new Map<string, ChatMessage>();
  for(const list of lists) {
    for(const message of list) {
      byId.set(message.id, message);
    }
  }
  return [...byId.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}

function Bubble({message}: {message: ChatMessage}) {
  const [retry, {loading}] = useMutation(RetryMessageMutation, {refetchQueries: ['Messages', 'Conversations']});
  const sent = message.direction === 'SENT';
  const status = statusText(message.status);
  return (
    <div className={`flex max-w-[85%] flex-col gap-1 ${sent ? 'items-end self-end' : 'items-start self-start'}`}>
      <p className={
        'whitespace-pre-wrap break-words rounded-2xl px-4 py-2 text-base ' +
        (sent ? 'rounded-br-sm bg-accent text-on-accent' : 'rounded-bl-sm border border-border bg-surface text-fg') +
        (message.status === 'PENDING' ? ' opacity-70' : '')
      }>
        <span className="sr-only">{sent ? 'You: ' : 'They wrote: '}</span>
        {message.content}
      </p>
      <p className={`flex items-center gap-2 text-xs ${message.status === 'FAILED' ? 'text-danger-text' : 'text-fg-muted'}`}>
        <time dateTime={message.createdAt}>{messageTime(message.createdAt)}</time>
        {status && <span aria-hidden="true">&middot;</span>}
        {status && <span>{status}</span>}
        {message.status === 'FAILED' && (
          <button type="button" disabled={loading}
            className="rounded-sm font-medium text-accent-text underline-offset-2 hover:underline focus-visible:focus-ring disabled:opacity-50"
            onClick={() => void retry({variables: {id: message.id}}).catch(() => {})}>
            Retry
          </button>
        )}
      </p>
    </div>
  );
}

function Composer({contact}: {contact: Contact}) {
  const [text, setText] = useState('');
  const [send, {error, reset}] = useMutation(SendMessageMutation, {refetchQueries: ['Messages', 'Conversations']});
  const input = useRef<HTMLTextAreaElement>(null);
  const trimmed = text.trim();
  const tooLong = text.length > MAX_MESSAGE_LENGTH;

  // Grow with the text, up to a few lines.
  useLayoutEffect(() => {
    const element = input.current;
    if(element) {
      element.style.height = 'auto';
      element.style.height = `${Math.min(element.scrollHeight, 160)}px`;
    }
  }, [text]);

  async function submit(event?: FormEvent) {
    event?.preventDefault();
    if(!trimmed || tooLong) {
      return;
    }
    const content = text;
    setText('');
    reset();
    const result = await send({variables: {connectionId: contact.id, content}}).catch(() => null);
    if(!result || result.error) {
      setText(current => current || content); // keep what they wrote, to try again
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
    if(enterSends({key: event.key, shiftKey: event.shiftKey, isComposing: event.nativeEvent.isComposing}, coarse)) {
      event.preventDefault();
      void submit();
    }
  }

  return (
    <form onSubmit={event => void submit(event)} aria-label={`Write to ${contact.name}`}
      className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] -mx-4 mt-4 border-t border-border bg-bg/95 px-4 py-3 backdrop-blur">
      {contact.state !== 'ACTIVE' && (
        <p className="mb-2 text-sm text-fg-muted">
          {contact.state === 'PENDING' ? 'Messages will be sent once the connection is ready.' :
            'This connection has a problem. Messages may not be sent.'}
        </p>
      )}
      <div className="flex items-end gap-2">
        <textarea
          ref={input}
          rows={1}
          value={text}
          onChange={event => setText(event.target.value)}
          onKeyDown={onKeyDown}
          aria-label="Message"
          aria-invalid={tooLong || undefined}
          aria-describedby={text.length >= COUNT_FROM ? 'message-count' : undefined}
          placeholder="Message"
          className={
            'min-h-11 flex-1 resize-none rounded-md border border-border-strong bg-surface px-3 py-2.5 text-base text-fg ' +
            'outline-none placeholder:text-fg-muted focus-visible:focus-ring aria-invalid:border-danger-solid'
          }
        />
        <IconButton type="submit" aria-label="Send" variant="primary" isDisabled={!trimmed || tooLong}>
          <SendHorizontal size={20} aria-hidden="true" />
        </IconButton>
      </div>
      {text.length >= COUNT_FROM && (
        <p id="message-count" className={`mt-1 text-right text-xs ${tooLong ? 'text-danger-text' : 'text-fg-muted'}`}>
          {text.length} / {MAX_MESSAGE_LENGTH}
        </p>
      )}
      {error && <p role="alert" className="mt-2 text-sm text-danger-text">{error.message}</p>}
    </form>
  );
}
