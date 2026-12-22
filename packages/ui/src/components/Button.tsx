import {Button as RACButton, composeRenderProps, type ButtonProps as RACButtonProps} from 'react-aria-components';
import {withBase} from '../lib/cx';
import {Spinner} from './Spinner';

const VARIANTS = {
  primary: 'bg-accent text-on-accent data-hovered:bg-accent-hover data-pressed:bg-accent-pressed',
  secondary:
    'border border-border-strong bg-surface text-fg data-hovered:bg-surface-hover data-pressed:bg-surface-pressed',
  ghost: 'bg-transparent text-fg data-hovered:bg-surface-hover data-pressed:bg-surface-pressed',
  danger: 'bg-danger-solid text-on-danger data-hovered:bg-danger-solid-hover data-pressed:bg-danger-solid-hover'
} as const;

const SIZES = {
  sm: 'h-8 px-3 text-sm',
  md: 'h-10 px-4 text-sm',
  lg: 'h-12 px-5 text-base'
} as const;

export const buttonBase =
  'inline-flex shrink-0 cursor-default select-none items-center justify-center gap-2 rounded-md font-medium ' +
  'outline-none motion-colors data-focus-visible:focus-ring data-disabled:opacity-50 data-pending:cursor-wait';

export type ButtonVariant = keyof typeof VARIANTS;

export interface ButtonProps extends RACButtonProps {
  variant?: ButtonVariant;
  size?: keyof typeof SIZES;
  /** Stretch to the container's width, for primary actions on mobile. */
  isFullWidth?: boolean;
}

/**
 * A button. While `isPending` is set it shows a spinner, stays focusable and
 * ignores presses; React Aria announces the pending state.
 */
export function Button({variant = 'primary', size = 'md', isFullWidth, className, children, ...props}: ButtonProps) {
  return (
    <RACButton
      {...props}
      className={withBase(className, `${buttonBase} ${VARIANTS[variant]} ${SIZES[size]}${isFullWidth ? ' w-full' : ''}`)}>
      {composeRenderProps(children, (content, {isPending}) => (
        <>
          {isPending && <Spinner size="sm" />}
          {content}
        </>
      ))}
    </RACButton>
  );
}

export {VARIANTS as buttonVariants};
