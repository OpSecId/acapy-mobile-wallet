import {CircleAlert, CircleCheck, Info, TriangleAlert, X} from 'lucide-react';
import {
  Button, Text, UNSTABLE_Toast as RACToast, UNSTABLE_ToastContent as RACToastContent,
  UNSTABLE_ToastQueue as RACToastQueue, UNSTABLE_ToastRegion as RACToastRegion
} from 'react-aria-components';
import {cx} from '../lib/cx';

/*
 * React Aria's toast components are still marked UNSTABLE_ (react-aria-
 * components 1.23). They are wrapped here so the rest of the code base does
 * not depend on those names.
 */

export type ToastTone = 'neutral' | 'success' | 'warning' | 'danger';

export interface ToastContent {
  title: string;
  description?: string;
  tone?: ToastTone;
}

export class ToastQueue extends RACToastQueue<ToastContent> {}

/** The app-wide queue. Show a toast with `toasts.add({title: '...'}, {timeout: 5000})`. */
export const toasts = new ToastQueue({maxVisibleToasts: 3});

const ICONS = {
  neutral: Info,
  success: CircleCheck,
  warning: TriangleAlert,
  danger: CircleAlert
} as const;

const ICON_COLOURS = {
  neutral: 'text-fg-muted',
  success: 'text-success-solid',
  warning: 'text-warning-solid',
  danger: 'text-danger-solid'
} as const;

export interface ToastRegionProps {
  queue?: ToastQueue;
}

/**
 * Renders the visible toasts. Place one near the root of the app. Toasts are
 * announced by screen readers and can be reached with F6.
 */
export function ToastRegion({queue = toasts}: ToastRegionProps) {
  return (
    <RACToastRegion
      queue={queue}
      className={
        'fixed inset-x-4 bottom-[calc(1rem+env(safe-area-inset-bottom))] z-60 flex flex-col-reverse items-center ' +
        'gap-2 outline-none sm:inset-x-auto sm:right-4 sm:items-end'
      }>
      {({toast}) => {
        const tone = toast.content.tone ?? 'neutral';
        const Icon = ICONS[tone];
        return (
          <RACToast
            toast={toast}
            className={
              'flex w-full max-w-sm items-start gap-3 rounded-lg border border-border bg-surface-raised p-4 ' +
              'text-fg shadow-3 outline-none data-focus-visible:focus-ring'
            }>
            <Icon aria-hidden="true" size={20} className={cx('mt-0.5 shrink-0', ICON_COLOURS[tone])} />
            <RACToastContent className="flex min-w-0 flex-1 flex-col gap-0.5">
              <Text slot="title" className="text-sm font-semibold">{toast.content.title}</Text>
              {toast.content.description && (
                <Text slot="description" className="text-sm text-fg-muted">{toast.content.description}</Text>
              )}
            </RACToastContent>
            <Button
              slot="close"
              aria-label="Dismiss"
              className={
                '-mr-1 -mt-1 flex size-8 shrink-0 items-center justify-center rounded-md text-fg-muted outline-none ' +
                'motion-colors data-hovered:bg-surface-hover data-focus-visible:focus-ring'
              }>
              <X aria-hidden="true" size={16} />
            </Button>
          </RACToast>
        );
      }}
    </RACToastRegion>
  );
}
