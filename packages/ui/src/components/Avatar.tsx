import {useState} from 'react';
import {cx} from '../lib/cx';
import {initials} from '../lib/initials';

const SIZES = {sm: 'size-8 text-xs', md: 'size-10 text-sm', lg: 'size-12 text-base'} as const;

export interface AvatarProps {
  /** The name it represents; used for initials and as the image's alt text. */
  name: string;
  src?: string;
  size?: keyof typeof SIZES;
  /** Hide from screen readers when the name is already shown next to it. */
  isDecorative?: boolean;
  className?: string;
}

/** A round image for a person or organization, falling back to initials. */
export function Avatar({name, src, size = 'md', isDecorative, className}: AvatarProps) {
  const [failed, setFailed] = useState(false);
  const base = cx('inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full', SIZES[size], className);
  if(src && !failed) {
    return (
      <img src={src} alt={isDecorative ? '' : name} onError={() => setFailed(true)}
        className={cx(base, 'bg-surface-sunken object-cover')} />
    );
  }
  return (
    <span
      role={isDecorative ? undefined : 'img'}
      aria-label={isDecorative ? undefined : name}
      aria-hidden={isDecorative || undefined}
      className={cx(base, 'bg-accent-subtle font-semibold text-accent-text')}>
      {initials(name)}
    </span>
  );
}
