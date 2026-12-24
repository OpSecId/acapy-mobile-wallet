import {ChevronRight} from 'lucide-react';
import {Button} from 'react-aria-components';
import {Avatar} from '../components/Avatar';
import {Badge} from '../components/Badge';

export type ConnectionState = 'active' | 'pending' | 'error';

export interface ConnectionRowProps {
  /** The other party's name, such as "Example University". */
  label: string;
  avatarUrl?: string;
  state: ConnectionState;
  /** Already formatted, such as "Last used yesterday" or the last message. */
  detail?: string;
  /** Already formatted, such as "10:42" or "Yesterday": when the detail happened. */
  time?: string;
  /** Unread messages; shown as a count, and the label and detail in bold. */
  unreadCount?: number;
  onPress?: () => void;
}

/** A connection to another agent, as a row in a list. */
export function ConnectionRow({label, avatarUrl, state, detail, time, unreadCount = 0, onPress}: ConnectionRowProps) {
  const unread = unreadCount > 0;
  return (
    <Button
      onPress={onPress}
      className={
        'flex min-h-16 w-full cursor-default items-center gap-3 rounded-md px-3 py-2 text-left outline-none ' +
        'motion-colors data-hovered:bg-surface-hover data-pressed:bg-surface-pressed data-focus-visible:focus-ring'
      }>
      <Avatar name={label} src={avatarUrl} isDecorative />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={`truncate text-base text-fg ${unread ? 'font-semibold' : 'font-medium'}`}>{label}</span>
        {detail && <span className={`truncate text-sm ${unread ? 'font-medium text-fg' : 'text-fg-muted'}`}>{detail}</span>}
      </span>
      {(time || unread) && (
        <span className="flex shrink-0 flex-col items-end gap-1">
          {time && <span className="text-xs text-fg-muted">{time}</span>}
          {unread && (
            <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-accent px-1.5 text-xs font-semibold text-on-accent">
              {unreadCount > 99 ? '99+' : unreadCount}
              <span className="sr-only"> unread</span>
            </span>
          )}
        </span>
      )}
      {state === 'pending' && <Badge tone="info">Pending</Badge>}
      {state === 'error' && <Badge tone="danger">Problem</Badge>}
      <ChevronRight aria-hidden="true" size={18} className="shrink-0 text-fg-muted" />
    </Button>
  );
}
