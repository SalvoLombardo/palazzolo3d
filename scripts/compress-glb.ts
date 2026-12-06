/**
 * Comprime con meshopt un GLB letto da stdin e lo scrive su stdout (M3.4, ADR-0014).
 *
 * Lo chiama la pipeline Python (`palazzolo-pipeline build`) per ogni GLB degli edifici, così
 * l'impronta sha256 nel manifest è calcolata sul file finale. La logica sta in
 * `lib/meshopt.ts`, testata con Vitest; qui solo l'ingresso e l'uscita.
 */
import { buffer } from 'node:stream/consumers';

import { compressGlb } from './lib/meshopt.ts';

const input = await buffer(process.stdin);
process.stdout.write(await compressGlb(new Uint8Array(input)));
