import {
  FieldError, Label, Text, TextArea as RACTextArea, TextField as RACTextField,
  type TextFieldProps as RACTextFieldProps, type ValidationResult
} from 'react-aria-components';
import {withBase} from '../lib/cx';
import {fieldDescription, fieldError, fieldLabel, inputBase} from './TextField';

// The text field's look, several lines high and growing on request.
const textAreaBase = inputBase.replace('h-11 ', '') + ' min-h-24 resize-y py-2';

export interface TextAreaProps extends RACTextFieldProps {
  label: string;
  description?: string;
  errorMessage?: string | ((validation: ValidationResult) => string);
  placeholder?: string;
  /** Visible lines before it scrolls. */
  rows?: number;
}

/** A labelled multi-line text input, such as for notes. */
export function TextArea({label, description, errorMessage, placeholder, rows = 4, className, ...props}: TextAreaProps) {
  return (
    <RACTextField {...props} className={withBase(className, 'flex flex-col gap-1.5')}>
      <Label className={fieldLabel}>{label}</Label>
      <RACTextArea placeholder={placeholder} rows={rows} className={textAreaBase} />
      {description && <Text slot="description" className={fieldDescription}>{description}</Text>}
      <FieldError className={fieldError}>{errorMessage}</FieldError>
    </RACTextField>
  );
}
