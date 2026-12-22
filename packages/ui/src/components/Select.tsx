import {ChevronDown} from 'lucide-react';
import {
  Button, FieldError, ListBox, ListBoxItem, Popover, Select as RACSelect, SelectValue, Text,
  type ListBoxItemProps, type SelectProps as RACSelectProps, type ValidationResult, Label
} from 'react-aria-components';
import type {ReactNode} from 'react';
import {withBase} from '../lib/cx';
import {fieldDescription, fieldError, fieldLabel} from './TextField';

export interface SelectProps<T extends object> extends Omit<RACSelectProps<T>, 'children'> {
  label: string;
  description?: string;
  errorMessage?: string | ((validation: ValidationResult) => string);
  items?: Iterable<T>;
  children: ReactNode | ((item: T) => ReactNode);
}

/** A labelled dropdown that picks one option from a list. */
export function Select<T extends object>(
  {label, description, errorMessage, items, children, className, ...props}: SelectProps<T>
) {
  return (
    <RACSelect {...props} className={withBase(className, 'group flex flex-col gap-1.5')}>
      <Label className={fieldLabel}>{label}</Label>
      <Button
        className={
          'flex h-11 w-full items-center justify-between gap-2 rounded-md border border-border-strong bg-surface px-3 ' +
          'text-left text-base text-fg outline-none motion-colors data-hovered:border-fg-muted ' +
          'data-focus-visible:focus-ring group-data-invalid:border-danger-solid group-data-disabled:opacity-50'
        }>
        <SelectValue className="truncate data-placeholder:text-fg-muted" />
        <ChevronDown aria-hidden="true" size={18} className="shrink-0 text-fg-muted" />
      </Button>
      {description && <Text slot="description" className={fieldDescription}>{description}</Text>}
      <FieldError className={fieldError}>{errorMessage}</FieldError>
      <Popover
        className={
          'w-(--trigger-width) overflow-auto rounded-md border border-border bg-surface-raised p-1 shadow-2 ' +
          'outline-none data-entering:animate-fade-in data-exiting:animate-fade-out'
        }>
        <ListBox items={items} className="max-h-72 outline-none">
          {children}
        </ListBox>
      </Popover>
    </RACSelect>
  );
}

/** An option inside a Select. */
export function SelectItem({className, ...props}: ListBoxItemProps) {
  return (
    <ListBoxItem
      {...props}
      className={withBase(className,
        'flex min-h-10 cursor-default items-center rounded-sm px-3 text-base text-fg outline-none ' +
        'data-focused:bg-surface-hover data-selected:font-semibold data-selected:text-accent-text ' +
        'data-disabled:text-fg-disabled')}
    />
  );
}
