import {encode} from 'uqr';
import {describe, expect, test} from 'vitest';
import {qrPath} from '../src/qrCode';

describe('qrPath', () => {
  test('draws one unit square per dark module, inside a four-module quiet zone', () => {
    const text = 'https://wallet.example/oob/AbCdEfGhIjK';
    const {size, path} = qrPath(text);
    const {data} = encode(text, {ecc: 'M', border: 4});
    expect(size).toBe(data.length);
    const squares = [...path.matchAll(/M(\d+) (\d+)h1v1h-1z/g)].map(([, x, y]) => [Number(x), Number(y)]);
    expect(squares.length).toBe(data.flat().filter(Boolean).length);
    expect(path.replace(/M\d+ \d+h1v1h-1z/g, '')).toBe('');
    for(const [x, y] of squares) {
      expect(data[y!]![x!]).toBe(true);
      expect(Math.min(x!, y!)).toBeGreaterThanOrEqual(4);
      expect(Math.max(x!, y!)).toBeLessThan(size - 4);
    }
  });

  test('a short link makes a small code', () => {
    expect(qrPath('https://wallet.example/oob/AbCdEfGhIjK').size).toBeLessThanOrEqual(37);
  });
});
