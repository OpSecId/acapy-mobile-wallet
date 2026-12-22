import {Bell, FileCheck, Link2, Send} from 'lucide-react';
import {Button} from 'react-aria-components';

export type NotificationKind = 'offer' | 'request' | 'connection' | 'info';

const ICONS = {offer: FileCheck, request: Send, connection: Link2, info: Bell} as const;

export interface NotificationItemProps {
  kind: NotificationKind;
  title: string;
  body?: string;
  /** Already formatted, such as "2 min ago". */
  timeLabel: string;
  isUnread?: boolean;
  onPress?: () => void;
}

/** An entry in the activity feed: a new offer, request or connection. */
export function NotificationItem({kind, title, body, timeLabel, isUnread, onPress}: NotificationItemProps) {
  const Icon = ICONS[kind];
  return (
    <Button
      onPress={onPress}
      className={
        'flex w-full cursor-default items-start gap-3 rounded-md px-3 py-3 text-left outline-none motion-colors ' +
        'data-hovered:bg-surface-hover data-pressed:bg-surface-pressed data-focus-visible:focus-ring'
      }>
      <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-full bg-accent-subtle text-accent-text">
        <Icon size={20} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className={isUnread ? 'text-base font-semibold text-fg' : 'text-base text-fg'}>
          {isUnread && <span className="sr-only">Unread: </span>}
          {title}
        </span>
        {body && <span className="text-sm text-fg-muted">{body}</span>}
        <span className="text-xs text-fg-muted">{timeLabel}</span>
      </span>
      {isUnread && <span aria-hidden="true" className="mt-2 size-2.5 shrink-0 rounded-full bg-accent" />}
    </Button>
  );
}
