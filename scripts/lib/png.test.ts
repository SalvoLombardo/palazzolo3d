import { crc32, inflateSync } from 'node:zlib';

import { describe, expect, it } from 'vitest';

import { encodePng } from './png.ts';

interface Chunk {
  readonly type: string;
  readonly data: Buffer;
  readonly crcValid: boolean;
}

/** Lettore minimo dei chunk, indipendente dall'encoder: verifica la struttura del file. */
function readChunks(png: Buffer): Chunk[] {
  const chunks: Chunk[] = [];
  let offset = 8;
  while (offset < png.length) {
    const length = png.readUInt32BE(offset);
    const typeAndData = png.subarray(offset + 4, offset + 8 + length);
    chunks.push({
      type: typeAndData.subarray(0, 4).toString('latin1'),
      data: typeAndData.subarray(4),
      crcValid: crc32(typeAndData) === png.readUInt32BE(offset + 8 + length),
    });
    offset += 12 + length;
  }
  return chunks;
}

describe('encodePng', () => {
  const image = {
    width: 2,
    height: 2,
    // rosso, verde / blu, bianco
    pixels: Uint8Array.of(255, 0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 255),
  };

  it('writes the PNG signature and the IHDR, IDAT, IEND chunks with valid CRCs', () => {
    const png = encodePng(image);
    expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const chunks = readChunks(png);
    expect(chunks.map((chunk) => chunk.type)).toEqual(['IHDR', 'IDAT', 'IEND']);
    expect(chunks.every((chunk) => chunk.crcValid)).toBe(true);
  });

  it('declares size, 8-bit RGB and no interlacing in IHDR', () => {
    const [ihdr] = readChunks(encodePng({ ...image }));
    expect(ihdr?.data.readUInt32BE(0)).toBe(2);
    expect(ihdr?.data.readUInt32BE(4)).toBe(2);
    expect([...(ihdr?.data.subarray(8) ?? [])]).toEqual([8, 2, 0, 0, 0]);
  });

  it('stores each row behind a "None" filter byte', () => {
    const idat = readChunks(encodePng(image))[1];
    expect([...inflateSync(idat?.data ?? Buffer.alloc(0))]).toEqual([
      0, 255, 0, 0, 0, 255, 0, 0, 0, 0, 255, 255, 255, 255,
    ]);
  });

  it('rejects inconsistent sizes', () => {
    expect(() => encodePng({ ...image, width: 3 })).toThrow(/Expected 18 bytes/);
    expect(() => encodePng({ width: 0, height: 1, pixels: new Uint8Array(0) })).toThrow(/size/);
  });
});
