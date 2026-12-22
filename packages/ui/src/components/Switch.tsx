import {composeRenderProps, Switch as RACSwitch, type SwitchProps} from 'react-aria-components';
import {withBase} from '../lib/cx';

export type {SwitchProps};

/** An on/off switch with its label, for settings that apply immediately. */
export function Switch({className, children, ...props}: SwitchProps) {
  return (
    <RACSwitch
      {...props}
      className={withBase(className, 'group flex min-h-6 items-center gap-3 text-base text-fg data-disabled:opacity-50')}>
      {composeRenderProps(children, content => (
        <>
          <span
            aria-hidden="true"
            className={
              'flex h-6 w-11 shrink-0 items-center rounded-full border-2 border-border-strong bg-surface-sunken px-0.5 ' +
              'motion-colors group-data-focus-visible:focus-ring ' +
              'group-data-selected:border-accent group-data-selected:bg-accent'
            }>
            <span
              className={
                'size-4 rounded-full bg-fg-muted shadow-1 transition-transform duration-[var(--cw-duration-fast)] ' +
                'ease-standard group-data-selected:translate-x-5 group-data-selected:bg-on-accent'
              }
            />
          </span>
          {content}
        </>
      ))}
    </RACSwitch>
  );
}
