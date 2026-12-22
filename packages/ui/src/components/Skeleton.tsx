import {cx} from '../lib/cx';

export interface SkeletonProps {
  className?: string;
  /** Round shape, for avatars. */
  isCircle?: boolean;
}

/**
 * A placeholder shape shown while content loads. It is hidden from screen
 * readers: announce loading with a Spinner label or text instead.
 */
export function Skeleton({className, isCircle}: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={cx(
        'animate-pulse bg-surface-pressed motion-reduce:animate-none',
        isCircle ? 'rounded-full' : 'rounded-md',
        className)}
    />
  );
}
