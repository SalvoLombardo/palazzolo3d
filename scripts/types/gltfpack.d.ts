/**
 * Tipi di `gltfpack` (meshoptimizer, MIT), che non li distribuisce: solo la funzione che usa
 * `scripts/lib/optimize-model.ts`. Firma dal sorgente del pacchetto (`library.js`).
 */
declare module 'gltfpack' {
  /** Il "file system" che gltfpack usa: qui tutto in memoria, nessun file temporaneo. */
  export interface GltfpackInterface {
    read(path: string): Uint8Array;
    write(path: string, data: Uint8Array): void;
  }

  /** Esegue gltfpack con gli argomenti della riga di comando; risolve con il suo log. */
  export function pack(args: readonly string[], iface: GltfpackInterface): Promise<string>;
}
