import { describe, expect, it } from 'vitest';

import { ktxCreateArguments, pngChannels } from './ktx.ts';
import { encodePng } from './png.ts';

/** Un PNG RGB vero, con profondità e tipo di colore riscritti nell'intestazione. */
function pngWith(bitDepth: number, colorType: number): Uint8Array {
  const png = new Uint8Array(encodePng({ width: 2, height: 2, pixels: new Uint8Array(12) }));
  png[24] = bitDepth;
  png[25] = colorType;
  return png;
}

describe('pngChannels', () => {
  it('reads the channels of 8-bit PNGs from the header', () => {
    expect(pngChannels(encodePng({ width: 2, height: 2, pixels: new Uint8Array(12) }))).toBe(3);
    expect(pngChannels(pngWith(8, 0))).toBe(1);
    expect(pngChannels(pngWith(8, 4))).toBe(2);
    expect(pngChannels(pngWith(8, 6))).toBe(4);
  });

  it('refuses palettes, 16-bit images and files that are not PNG', () => {
    expect(pngChannels(pngWith(8, 3))).toBeUndefined();
    expect(pngChannels(pngWith(16, 2))).toBeUndefined();
    expect(pngChannels(new TextEncoder().encode('not a PNG at all, really not'))).toBeUndefined();
    expect(pngChannels(new Uint8Array(4))).toBeUndefined();
  });
});

describe('ktxCreateArguments', () => {
  it('encodes colours as sRGB ETC1S with mipmaps, as the test model always did', () => {
    expect(ktxCreateArguments('color', 3, 'in.png', 'out.ktx2')).toEqual([
      'create',
      '--format',
      'R8G8B8_SRGB',
      '--encode',
      'basis-lz',
      '--assign-tf',
      'srgb',
      '--generate-mipmap',
      'in.png',
      'out.ktx2',
    ]);
  });

  it('encodes data as linear UASTC with zstd, keeping the channels of the image', () => {
    const args = ktxCreateArguments('data', 4, 'in.png', 'out.ktx2');
    expect(args.slice(0, 3)).toEqual(['create', '--format', 'R8G8B8A8_UNORM']);
    expect(args).toContain('uastc');
    expect(args).toContain('--zstd');
    expect(args[args.indexOf('--assign-tf') + 1]).toBe('linear');
  });
});
