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
  /** Already formatted, such as "Last used yesterday". */
  detail?: string;
  onPress?: () => void;
}

/** A connection to another agent, as a row in a list. */
export function ConnectionRow({label, avatarUrl, state, detail, onPress}: ConnectionRowProps) {
  return (
    <Button
      onPress={onPress}
      className={
        'flex min-h-16 w-full cursor-default items-center gap-3 rounded-md px-3 py-2 text-left outline-none ' +
        'motion-colors data-hovered:bg-surface-hover data-pressed:bg-surface-pressed data-focus-visible:focus-ring'
      }>
      <Avatar name={label} src={avatarUrl} isDecorative />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-base font-medium text-fg">{label}</span>
        {detail && <span className="truncate text-sm text-fg-muted">{detail}</span>}
      </span>
      {state === 'pending' && <Badge tone="info">Pending</Badge>}
      {state === 'error' && <Badge tone="danger">Problem</Badge>}
      <ChevronRight aria-hidden="true" size={18} className="shrink-0 text-fg-muted" />
    </Button>
  );
}
