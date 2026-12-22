import {ProgressBar} from 'react-aria-components';
import {cx} from '../lib/cx';

const SIZES = {sm: 'size-4', md: 'size-5', lg: 'size-8'} as const;

export interface SpinnerProps {
  size?: keyof typeof SIZES;
  /**
   * Accessible label. Leave it out only when the spinner is decorative and
   * something else announces the loading state (for example a pending Button).
   */
  label?: string;
  className?: string;
}

function SpinnerIcon({size = 'md', className}: {size?: keyof typeof SIZES; className?: string}) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"
      className={cx(SIZES[size], 'animate-spin motion-reduce:animate-[spin_1.5s_linear_infinite]', className)}>
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

/** An indeterminate loading indicator. */
export function Spinner({size = 'md', label, className}: SpinnerProps) {
  if(!label) {
    return <SpinnerIcon size={size} className={className} />;
  }
  return (
    <ProgressBar isIndeterminate aria-label={label} className={cx('inline-flex text-fg-muted', className)}>
      <SpinnerIcon size={size} />
    </ProgressBar>
  );
}
