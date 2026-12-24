import {encode} from 'uqr';

/** A QR code as one SVG path of unit squares, with its side in modules. */
export interface QrPath {
  size: number;
  path: string;
}

/**
 * Encodes text as a QR code with a four-module quiet zone, as scanners
 * expect. Medium error correction survives a phone screen's glare.
 */
export function qrPath(text: string): QrPath {
  const {data, size} = encode(text, {ecc: 'M', border: 4});
  let path = '';
  data.forEach((row, y) => row.forEach((dark, x) => {
    if(dark) {
      path += `M${x} ${y}h1v1h-1z`;
    }
  }));
  return {size, path};
}
