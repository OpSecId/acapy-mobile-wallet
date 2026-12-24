import {useMemo} from 'react';
import {qrPath} from './qrCode';

/** A QR code, dark on light in every theme so cameras can read it. */
export function QrImage({value, label}: {value: string; label: string}) {
  const {size, path} = useMemo(() => qrPath(value), [value]);
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${size} ${size}`}
      shapeRendering="crispEdges"
      className="aspect-square w-full max-w-72 rounded-lg">
      <rect width={size} height={size} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  );
}
