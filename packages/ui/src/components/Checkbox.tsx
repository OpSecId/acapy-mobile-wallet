import {Check, Minus} from 'lucide-react';
import {Checkbox as RACCheckbox, composeRenderProps, type CheckboxProps} from 'react-aria-components';
import {withBase} from '../lib/cx';

export type {CheckboxProps};

/** A checkbox with its label. */
export function Checkbox({className, children, ...props}: CheckboxProps) {
  return (
    <RACCheckbox
      {...props}
      className={withBase(className, 'group flex min-h-6 items-center gap-3 text-base text-fg data-disabled:opacity-50')}>
      {composeRenderProps(children, (content, {isSelected, isIndeterminate}) => (
        <>
          <span
            aria-hidden="true"
            className={
              'flex size-5 shrink-0 items-center justify-center rounded-sm border-2 border-border-strong bg-surface ' +
              'text-on-accent motion-colors group-data-focus-visible:focus-ring ' +
              'group-data-selected:border-accent group-data-selected:bg-accent ' +
              'group-data-indeterminate:border-accent group-data-indeterminate:bg-accent ' +
              'group-data-invalid:border-danger-solid'
            }>
            {isIndeterminate ? <Minus size={14} strokeWidth={3} /> : isSelected ? <Check size={14} strokeWidth={3} /> : null}
          </span>
          {content}
        </>
      ))}
    </RACCheckbox>
  );
}
