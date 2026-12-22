import {
  FieldError, Input, Label, Text, TextField as RACTextField, type TextFieldProps as RACTextFieldProps,
  type ValidationResult
} from 'react-aria-components';
import {withBase} from '../lib/cx';

export const fieldLabel = 'text-sm font-medium text-fg';
export const fieldDescription = 'text-sm text-fg-muted';
export const fieldError = 'text-sm text-danger-text';
export const inputBase =
  'h-11 w-full rounded-md border border-border-strong bg-surface px-3 text-base text-fg outline-none motion-colors ' +
  'placeholder:text-fg-muted data-hovered:border-fg-muted data-focused:focus-ring data-focused:outline-offset-0 ' +
  'data-invalid:border-danger-solid data-disabled:opacity-50';

export interface TextFieldProps extends RACTextFieldProps {
  label: string;
  description?: string;
  errorMessage?: string | ((validation: ValidationResult) => string);
  placeholder?: string;
}

/** A labelled text input with optional help text and validation message. */
export function TextField({label, description, errorMessage, placeholder, className, ...props}: TextFieldProps) {
  return (
    <RACTextField {...props} className={withBase(className, 'flex flex-col gap-1.5')}>
      <Label className={fieldLabel}>{label}</Label>
      {/* 16px text stops iOS from zooming in when the field gets focus. */}
      <Input placeholder={placeholder} className={inputBase} />
      {description && <Text slot="description" className={fieldDescription}>{description}</Text>}
      <FieldError className={fieldError}>{errorMessage}</FieldError>
    </RACTextField>
  );
}
