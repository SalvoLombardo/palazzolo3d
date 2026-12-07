import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * Codifica delle texture in **KTX2 / Basis Universal** con `ktx create` di KTX-Software,
 * eseguito nell'immagine Docker `tools/ktx/Dockerfile` (versione fissata, pacchetto verificato
 * con SHA-256): niente da installare sul Mac, stesso encoder in locale e in CI (ADR-0008).
 *
 * KTX2 è un formato di texture che la GPU legge **compresso** (docs/glossary-3d.md#compressione-meshopt-e-ktx2):
 * un PNG va decompresso in memoria video a 4 byte per pixel, una texture Basis resta 4-8 volte
 * più piccola anche lì. Usato da `scripts/build-test-model.ts` (M1.6) e da
 * `npm run assets:build` (M4.4.3).
 */

/**
 * Come si usa una texture, che decide codifica e spazio colore:
 * - `color`: colore base ed emissivo. Codifica **ETC1S** (`basis-lz`, molto compatta) e spazio
 *   sRGB, perché sono colori pensati per l'occhio (docs/glossary-3d.md#spazio-colore-e-tone-mapping);
 * - `data`: normal map, occlusione, metallicità/rugosità. Sono numeri, non colori: codifica
 *   **UASTC** (più fedele, gli errori di una normal map si vedono come luce sbagliata) e spazio
 *   lineare.
 */
export type TextureUse = 'color' | 'data';

/** Canali per pixel di un PNG a 8 bit: grigio, grigio + alfa, RGB, RGBA. */
export type Channels = 1 | 2 | 3 | 4;

/** Codifica un PNG in KTX2. Iniettata, così i test non hanno bisogno di Docker. */
export type TextureEncoder = (png: Uint8Array, use: TextureUse) => Promise<Uint8Array>;

const FORMATS: Record<Channels, string> = { 1: 'R8', 2: 'R8G8', 3: 'R8G8B8', 4: 'R8G8B8A8' };

/** Argomenti di `ktx create` per un PNG con questi canali e questo uso. */
export function ktxCreateArguments(
  use: TextureUse,
  channels: Channels,
  input: string,
  output: string,
): string[] {
  const color = use === 'color';
  return [
    'create',
    '--format',
    `${FORMATS[channels]}_${color ? 'SRGB' : 'UNORM'}`,
    ...(color
      ? ['--encode', 'basis-lz']
      : // Qualità UASTC 2 (su 4) è il compromesso consigliato da KTX-Software; zstd comprime
        // poi i blocchi UASTC, che da soli sono grandi quanto un PNG.
        ['--encode', 'uastc', '--uastc-quality', '2', '--zstd', '18']),
    // Il PNG può non dichiarare lo spazio colore: lo si dichiara qui. La GPU linearizza da sé
    // le texture sRGB quando le legge; quelle di dati vanno lette così come sono.
    '--assign-tf',
    color ? 'srgb' : 'linear',
    // Le mipmap (copie a metà, a un quarto… della risoluzione) evitano lo sfarfallio delle
    // texture viste da lontano: docs/glossary-3d.md#texture-e-mipmap.
    '--generate-mipmap',
    input,
    output,
  ];
}

/**
 * Canali di un PNG dall'intestazione (blocco IHDR), o `undefined` se non è un PNG a 8 bit
 * senza tavolozza. `ktx create` vuole un `--format` con lo stesso numero di canali del file;
 * i PNG a 16 bit e quelli a colori indicizzati vanno risalvati (lo dice `assets:build`).
 */
export function pngChannels(png: Uint8Array): Channels | undefined {
  // Firma (8 byte), lunghezza e tipo del primo blocco (8 byte), poi IHDR: larghezza (4),
  // altezza (4), profondità in bit (1), tipo di colore (1).
  if (png.byteLength < 26 || String.fromCharCode(...png.subarray(12, 16)) !== 'IHDR') {
    return undefined;
  }
  const bitDepth = png[24];
  const colorType = png[25];
  if (bitDepth !== 8) return undefined;
  switch (colorType) {
    case 0:
      return 1;
    case 4:
      return 2;
    case 2:
      return 3;
    case 6:
      return 4;
    default:
      return undefined;
  }
}

const KTX_IMAGE = 'palazzolo3d-ktx';

/**
 * L'encoder vero, con Docker. L'immagine si costruisce una volta sola, alla prima texture: un
 * modello senza texture non richiede Docker.
 */
export function dockerTextureEncoder(): TextureEncoder {
  let imageReady = false;
  return (png, use) => {
    const channels = pngChannels(png);
    if (channels === undefined) {
      return Promise.reject(new Error('Only 8-bit PNG textures without a palette can be encoded'));
    }
    if (!imageReady) {
      execFileSync('docker', ['build', '--quiet', '--tag', KTX_IMAGE, 'tools/ktx'], {
        stdio: ['ignore', 'ignore', 'inherit'],
      });
      imageReady = true;
    }
    const workDir = mkdtempSync(join(tmpdir(), 'palazzolo3d-ktx-'));
    try {
      writeFileSync(join(workDir, 'texture.png'), png);
      execFileSync(
        'docker',
        [
          'run',
          '--rm',
          '--volume',
          `${workDir}:/data`,
          KTX_IMAGE,
          'ktx',
          ...ktxCreateArguments(use, channels, '/data/texture.png', '/data/texture.ktx2'),
        ],
        { stdio: ['ignore', 'ignore', 'inherit'] },
      );
      return Promise.resolve(new Uint8Array(readFileSync(join(workDir, 'texture.ktx2'))));
    } finally {
      rmSync(workDir, { recursive: true, force: true });
    }
  };
}
