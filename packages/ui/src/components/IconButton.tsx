import {Button as RACButton, type ButtonProps as RACButtonProps} from 'react-aria-components';
import {withBase} from '../lib/cx';
import {buttonBase, buttonVariants, type ButtonVariant} from './Button';

const SIZES = {sm: 'size-8', md: 'size-10', lg: 'size-12'} as const;

export interface IconButtonProps extends Omit<RACButtonProps, 'aria-label'> {
  /** Required: an icon alone has no accessible name. */
  'aria-label': string;
  variant?: ButtonVariant;
  size?: keyof typeof SIZES;
}

/** A square button holding only an icon. */
export function IconButton({variant = 'ghost', size = 'md', className, ...props}: IconButtonProps) {
  return (
    <RACButton {...props} className={withBase(className, `${buttonBase} ${buttonVariants[variant]} ${SIZES[size]} px-0`)} />
  );
}
