import {
  Menu as RACMenu, MenuItem as RACMenuItem, MenuTrigger, Popover, type MenuItemProps, type MenuProps
} from 'react-aria-components';
import {withBase} from '../lib/cx';

export {MenuTrigger};

/** A list of actions in a popover. Put it in a MenuTrigger after its button. */
export function Menu<T extends object>({className, ...props}: MenuProps<T>) {
  return (
    <Popover
      className={
        'min-w-48 rounded-md border border-border bg-surface-raised p-1 shadow-2 outline-none ' +
        'data-entering:animate-fade-in data-exiting:animate-fade-out'
      }>
      <RACMenu {...props} className={withBase(className, 'outline-none')} />
    </Popover>
  );
}

export interface WalletMenuItemProps extends MenuItemProps {
  /** Style the item as destructive, such as "Delete credential". */
  isDanger?: boolean;
}

export function MenuItem({className, isDanger, ...props}: WalletMenuItemProps) {
  return (
    <RACMenuItem
      {...props}
      className={withBase(className,
        'flex min-h-10 cursor-default items-center gap-3 rounded-sm px-3 text-base outline-none ' +
        'data-focused:bg-surface-hover data-disabled:text-fg-disabled ' +
        (isDanger ? 'text-danger-text' : 'text-fg'))}
    />
  );
}
