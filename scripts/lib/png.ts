import { crc32, deflateSync } from 'node:zlib';

/**
 * Codifica minima di un'immagine RGB a 8 bit in PNG, con la sola libreria standard di Node.
 *
 * Serve a generare texture procedurali (es. la texture del modello di prova, M1.6) da passare
 * all'encoder KTX2, senza aggiungere una dipendenza per una funzione di poche righe
 * (docs/security.md#4-supply-chain). Supporta solo ciò che serve: RGB, 8 bit, niente
 * interlacciamento, filtro "None" su ogni riga (la compressione finale la fa comunque KTX2).
 *
 * Struttura di un PNG: firma di 8 byte, poi "chunk" (lunghezza, tipo, dati, CRC-32):
 * IHDR (dimensioni e formato), IDAT (pixel compressi con zlib), IEND (fine).
 */
const SIGNATURE = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
const BYTES_PER_PIXEL = 3;

export interface RgbImage {
  readonly width: number;
  readonly height: number;
  /** Pixel riga per riga dall'alto, 3 byte (R, G, B) ciascuno: `width * height * 3` byte. */
  readonly pixels: Uint8Array;
}

function chunk(type: string, data: Uint8Array): Buffer {
  const typeBytes = Buffer.from(type, 'latin1');
  const header = Buffer.alloc(4);
  header.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  // Il CRC copre tipo + dati, non la lunghezza.
  crc.writeUInt32BE(crc32(Buffer.concat([typeBytes, data])));
  return Buffer.concat([header, typeBytes, data, crc]);
}

export function encodePng(image: RgbImage): Buffer {
  const { width, height, pixels } = image;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
    throw new Error(`Invalid PNG size ${String(width)}×${String(height)}`);
  }
  const rowBytes = width * BYTES_PER_PIXEL;
  if (pixels.length !== rowBytes * height) {
    throw new Error(
      `Expected ${String(rowBytes * height)} bytes of RGB data, got ${String(pixels.length)}`,
    );
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit per canale
  ihdr[9] = 2; // tipo colore 2 = RGB
  // byte 10–12: compressione 0 (deflate), filtro 0, interlacciamento 0 (nessuno)

  // Ogni riga è preceduta dal byte del filtro (0 = None).
  const raw = Buffer.alloc((rowBytes + 1) * height);
  for (let row = 0; row < height; row += 1) {
    raw.set(pixels.subarray(row * rowBytes, (row + 1) * rowBytes), row * (rowBytes + 1) + 1);
  }

  return Buffer.concat([
    SIGNATURE,
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', new Uint8Array(0)),
  ]);
}
