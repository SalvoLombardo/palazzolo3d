/**
 * Rigenera il worker di decodifica KTX2/Basis servito come file (ADR-0008):
 * `node scripts/build-basis-worker.ts`. Va eseguito dopo ogni aggiornamento di Three.js che
 * tocca `KTX2Loader` o il transcoder: lo segnala il test `scripts/lib/basis-worker.test.ts`.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

import { BASIS_WORKER_FILE, captureBasisWorkerSource } from './lib/basis-worker.ts';

const source = await captureBasisWorkerSource();
mkdirSync(dirname(BASIS_WORKER_FILE), { recursive: true });
writeFileSync(BASIS_WORKER_FILE, source);
console.log(`✓ ${BASIS_WORKER_FILE}: ${String(source.length)} bytes`);
