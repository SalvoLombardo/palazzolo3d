import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';

/**
 * Sorgente del Web Worker che decodifica le texture KTX2 / Basis Universal (ADR-0008).
 *
 * Il problema: `KTX2Loader` di Three.js compone il codice del worker a runtime (costanti +
 * `basis_transcoder.js` + la funzione `KTX2Loader.BasisWorker`) e lo avvia da un URL `blob:`.
 * Un worker `blob:` eredita la CSP della pagina, e `basis_transcoder.js` (compilato con
 * Emscripten/embind) genera funzioni con `new Function(…)`: servirebbe `'unsafe-eval'` per
 * TUTTA la pagina. Inaccettabile (docs/security.md#header-http).
 *
 * La soluzione: lo stesso codice servito come file del nostro dominio. Un worker caricato da
 * URL riceve la CSP dalla *propria* risposta HTTP: al solo worker si concede `'unsafe-eval'`,
 * in un contesto senza DOM e senza accesso alla rete (`default-src 'none'`).
 *
 * Per non copiare (e lasciare invecchiare) la logica di Three.js, il sorgente non si scrive a
 * mano: si fa eseguire a `KTX2Loader.init()` in Node e si cattura il `Blob` che produce.
 * Il file generato è versionato; `basis-worker.test.ts` fallisce se Three.js cambia e il file
 * va rigenerato con `node scripts/build-basis-worker.ts`.
 */
export const BASIS_WORKER_FILE = 'src/engine/assets/generated/basis-worker.js';

const FAKE_ORIGIN = 'http://transcoder.invalid/';

function basisLibraryDir(): string {
  const require = createRequire(import.meta.url);
  return join(dirname(require.resolve('three')), '..', 'examples', 'jsm', 'libs', 'basis');
}

/** Esegue `KTX2Loader.init()` con rete e `URL.createObjectURL` simulati e ne cattura il worker. */
export async function captureBasisWorkerSource(): Promise<string> {
  const libraryDir = basisLibraryDir();
  const originalFetch = globalThis.fetch;
  const originalCreate = URL.createObjectURL.bind(URL);
  const originalRevoke = URL.revokeObjectURL.bind(URL);
  const hadProgressEvent = 'ProgressEvent' in globalThis;
  let captured: Blob | undefined;

  // `FileLoader` segnala l'avanzamento con `ProgressEvent`, che esiste nel browser ma non in Node.
  if (!hadProgressEvent) {
    Object.defineProperty(globalThis, 'ProgressEvent', {
      configurable: true,
      value: class extends Event {},
    });
  }

  // I file del decoder si leggono da node_modules invece che dalla rete.
  globalThis.fetch = (input: RequestInfo | URL) => {
    const url = input instanceof Request ? input.url : String(input);
    if (!url.startsWith(FAKE_ORIGIN)) return Promise.reject(new Error(`Unexpected fetch ${url}`));
    const bytes = readFileSync(join(libraryDir, url.slice(FAKE_ORIGIN.length)));
    return Promise.resolve(new Response(bytes));
  };
  URL.createObjectURL = (object: Blob | MediaSource) => {
    if (!(object instanceof Blob)) throw new Error('Expected a Blob');
    captured = object;
    return 'blob:captured';
  };
  URL.revokeObjectURL = () => undefined;

  const loader = new KTX2Loader().setTranscoderPath(FAKE_ORIGIN);
  try {
    await loader.init();
  } finally {
    loader.dispose();
    globalThis.fetch = originalFetch;
    URL.createObjectURL = originalCreate;
    URL.revokeObjectURL = originalRevoke;
    if (!hadProgressEvent) Reflect.deleteProperty(globalThis, 'ProgressEvent');
  }
  if (captured === undefined) throw new Error('KTX2Loader.init() did not create a worker');

  const header = [
    '// GENERATO da scripts/build-basis-worker.ts: non modificare a mano.',
    '// Worker di decodifica Basis Universal di Three.js, servito come file del nostro dominio',
    '// invece che come URL blob: (ADR-0008). Licenze: Three.js MIT, Basis Universal Apache-2.0.',
    '',
  ].join('\n');
  return header + (await captured.text()) + '\n';
}
