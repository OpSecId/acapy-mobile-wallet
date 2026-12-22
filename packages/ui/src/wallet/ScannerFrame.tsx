import {CameraOff, Flashlight, FlashlightOff} from 'lucide-react';
import type {ReactNode} from 'react';
import {Button} from 'react-aria-components';
import {Spinner} from '../components/Spinner';
import {cx} from '../lib/cx';

export type ScannerStatus = 'starting' | 'scanning' | 'denied' | 'error';

export interface ScannerFrameProps {
  status: ScannerStatus;
  /** The camera preview, usually a <video> element filling the frame. */
  children?: ReactNode;
  /** Instruction shown while scanning. */
  hint?: string;
  /** Shown when the camera fails or access is denied. */
  errorMessage?: string;
  /** Shown only when the device has a torch. */
  isTorchOn?: boolean;
  onToggleTorch?: () => void;
  className?: string;
}

// The preview is always dark, whatever the theme, so these colours are fixed.
const CORNER = 'absolute size-10 border-[var(--cw-gray-0)]';

/**
 * The QR scanner viewport: the camera preview with a target frame, a status
 * line for screen readers, and an optional torch toggle. The scanning logic
 * itself lives in the app.
 */
export function ScannerFrame(
  {status, children, hint = 'Point the camera at a QR code', errorMessage, isTorchOn, onToggleTorch, className}:
  ScannerFrameProps
) {
  const failed = status === 'denied' || status === 'error';
  const message = failed ?
    errorMessage ?? (status === 'denied' ?
      'Camera access is blocked. Allow it in your browser settings to scan.' :
      'The camera could not start.') :
    status === 'starting' ? 'Starting camera' : hint;

  return (
    <div className={cx('relative aspect-square w-full overflow-hidden rounded-xl bg-[var(--cw-gray-950)]', className)}>
      <div className="absolute inset-0 [&>video]:size-full [&>video]:object-cover">{children}</div>

      {!failed && (
        <div aria-hidden="true" className="absolute inset-[15%]">
          <span className={cx(CORNER, 'left-0 top-0 rounded-tl-lg border-l-4 border-t-4')} />
          <span className={cx(CORNER, 'right-0 top-0 rounded-tr-lg border-r-4 border-t-4')} />
          <span className={cx(CORNER, 'bottom-0 left-0 rounded-bl-lg border-b-4 border-l-4')} />
          <span className={cx(CORNER, 'bottom-0 right-0 rounded-br-lg border-b-4 border-r-4')} />
        </div>
      )}

      <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-3 bg-[var(--cw-gray-950)]/75 p-4 text-[var(--cw-gray-50)]">
        <p role="status" className="flex items-center gap-2 text-sm">
          {status === 'starting' && <Spinner size="sm" />}
          {failed && <CameraOff aria-hidden="true" size={18} />}
          {message}
        </p>
        {onToggleTorch && !failed && (
          <Button
            aria-label={isTorchOn ? 'Turn off torch' : 'Turn on torch'}
            aria-pressed={isTorchOn}
            onPress={onToggleTorch}
            className={
              'flex size-10 shrink-0 cursor-default items-center justify-center rounded-md outline-none ' +
              'motion-colors data-hovered:bg-[var(--cw-gray-50)]/15 data-pressed:bg-[var(--cw-gray-50)]/25 ' +
              'data-focus-visible:outline-2 data-focus-visible:outline-offset-2 ' +
              'data-focus-visible:outline-[var(--cw-gray-0)]'
            }>
            {isTorchOn ? <FlashlightOff aria-hidden="true" size={20} /> : <Flashlight aria-hidden="true" size={20} />}
          </Button>
        )}
      </div>
    </div>
  );
}
