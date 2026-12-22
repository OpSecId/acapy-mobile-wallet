import type {ReactNode} from 'react';
import {cx} from '../lib/cx';

const TONES = {
  neutral: 'bg-surface-sunken text-fg-muted',
  accent: 'bg-accent-subtle text-accent-text',
  success: 'bg-success-subtle text-success-text',
  warning: 'bg-warning-subtle text-warning-text',
  danger: 'bg-danger-subtle text-danger-text',
  info: 'bg-info-subtle text-info-text'
} as const;

export type BadgeTone = keyof typeof TONES;

export interface BadgeProps {
  tone?: BadgeTone;
  /** An optional leading icon. It is decorative; the text carries the meaning. */
  icon?: ReactNode;
  children: ReactNode;
  className?: string;
}

/** A short status label. Never rely on its colour alone: the text says it. */
export function Badge({tone = 'neutral', icon, children, className}: BadgeProps) {
  return (
    <span
      className={cx(
        'inline-flex h-6 items-center gap-1 rounded-full px-2.5 text-xs font-medium whitespace-nowrap',
        TONES[tone], className)}>
      {icon && <span aria-hidden="true" className="flex">{icon}</span>}
      {children}
    </span>
  );
}
