import {X} from 'lucide-react';
import {
  Dialog as RACDialog, DialogTrigger, Heading, Modal, ModalOverlay, type ModalOverlayProps
} from 'react-aria-components';
import type {ReactNode} from 'react';
import {IconButton} from './IconButton';

export {DialogTrigger};

export interface DialogProps extends Omit<ModalOverlayProps, 'children'> {
  title: string;
  /** Content, or a function that receives `close` for action buttons. */
  children: ReactNode | ((opts: {close: () => void}) => ReactNode);
  /** Buttons along the bottom, usually the cancel and confirm actions. */
  actions?: (opts: {close: () => void}) => ReactNode;
  /** Use "alertdialog" for confirmations that interrupt the user. */
  role?: 'dialog' | 'alertdialog';
}

/**
 * A centred modal dialog. Put it inside a DialogTrigger next to the button
 * that opens it, or control it with `isOpen` and `onOpenChange`.
 */
export function Dialog({title, children, actions, role = 'dialog', isDismissable = true, ...props}: DialogProps) {
  return (
    <ModalOverlay
      {...props}
      isDismissable={isDismissable}
      className={
        'fixed inset-0 z-50 flex items-center justify-center bg-overlay p-4 ' +
        'data-entering:animate-fade-in data-exiting:animate-fade-out'
      }>
      <Modal
        className={
          'w-full max-w-md rounded-xl border border-border bg-surface-raised text-fg shadow-3 outline-none ' +
          'data-entering:animate-pop-in data-exiting:animate-pop-out'
        }>
        <RACDialog role={role} className="relative flex max-h-[85dvh] flex-col outline-none">
          {({close}) => (
            <>
              <div className="flex items-start justify-between gap-4 px-6 pt-6">
                <Heading slot="title" className="text-lg font-semibold">{title}</Heading>
                {isDismissable && (
                  <IconButton aria-label="Close" size="sm" onPress={close} className="-mr-2 -mt-1">
                    <X aria-hidden="true" size={18} />
                  </IconButton>
                )}
              </div>
              <div className="overflow-y-auto px-6 py-4 text-base text-fg-muted">
                {typeof children === 'function' ? children({close}) : children}
              </div>
              {actions && (
                <div className="flex flex-col-reverse gap-2 px-6 pb-6 sm:flex-row sm:justify-end">
                  {actions({close})}
                </div>
              )}
            </>
          )}
        </RACDialog>
      </Modal>
    </ModalOverlay>
  );
}
