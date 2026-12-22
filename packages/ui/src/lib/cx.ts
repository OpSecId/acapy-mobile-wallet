import {composeRenderProps} from 'react-aria-components';

/** Joins class names, skipping falsy values. */
export function cx(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(' ');
}

/**
 * Merges a component's base classes with a React Aria `className` prop, which
 * may be a string or a function of the component's render state.
 */
export function withBase<T>(className: string | ((values: T) => string) | undefined, base: string) {
  return composeRenderProps(className, (cn: string | undefined) => cx(base, cn));
}
