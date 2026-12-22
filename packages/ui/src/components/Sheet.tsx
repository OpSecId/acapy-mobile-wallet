import {Dialog as RACDialog, Heading, Modal, ModalOverlay, type ModalOverlayProps} from 'react-aria-components';
import type {ReactNode} from 'react';

export interface SheetProps extends Omit<ModalOverlayProps, 'children'> {
  title: string;
  /** Hide the title visually while keeping it as the accessible name. */
  hideTitle?: boolean;
  children: ReactNode | ((opts: {close: () => void}) => ReactNode);
}

/**
 * A panel that slides up from the bottom of the screen: the mobile pattern
 * for choices and short flows. Open it from a DialogTrigger, like Dialog.
 */
export function Sheet({title, hideTitle, children, isDismissable = true, ...props}: SheetProps) {
  return (
    <ModalOverlay
      {...props}
      isDismissable={isDismissable}
      className={
        'fixed inset-0 z-50 flex items-end justify-center bg-overlay ' +
        'data-entering:animate-fade-in data-exiting:animate-fade-out'
      }>
      <Modal
        className={
          'w-full max-w-lg rounded-t-xl border border-b-0 border-border bg-surface-raised text-fg shadow-3 ' +
          'outline-none pb-[env(safe-area-inset-bottom)] ' +
          'data-entering:animate-sheet-in data-exiting:animate-sheet-out'
        }>
        <RACDialog className="flex max-h-[85dvh] flex-col outline-none">
          {({close}) => (
            <>
              <div aria-hidden="true" className="mx-auto mt-3 h-1 w-10 shrink-0 rounded-full bg-border-strong" />
              <Heading slot="title" className={hideTitle ? 'sr-only' : 'px-6 pt-4 text-lg font-semibold'}>
                {title}
              </Heading>
              <div className="overflow-y-auto px-6 pb-6 pt-4">
                {typeof children === 'function' ? children({close}) : children}
              </div>
            </>
          )}
        </RACDialog>
      </Modal>
    </ModalOverlay>
  );
}
