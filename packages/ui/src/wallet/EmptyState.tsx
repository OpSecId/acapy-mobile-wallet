import type {ReactNode} from 'react';

export interface EmptyStateProps {
  /** A decorative icon. */
  icon?: ReactNode;
  title: string;
  description?: string;
  /** Usually a Button that gets the user started. */
  action?: ReactNode;
}

/** What a list shows when it has nothing in it yet. */
export function EmptyState({icon, title, description, action}: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
      {icon && (
        <span aria-hidden="true" className="flex size-14 items-center justify-center rounded-full bg-surface-sunken text-fg-muted">
          {icon}
        </span>
      )}
      <h3 className="text-lg font-semibold text-fg">{title}</h3>
      {description && <p className="max-w-xs text-base text-fg-muted">{description}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}
