/**
 * Tipi di `gltf-validator` (Khronos, Apache-2.0), che non li distribuisce: solo la parte che
 * usa `scripts/lib/optimize-model.ts`. Formato del report dal README e da
 * `validation.schema.json` del pacchetto.
 */
declare module 'gltf-validator' {
  export interface ValidationMessage {
    readonly code: string;
    readonly message: string;
    /** 0 errore, 1 avviso, 2 informazione, 3 suggerimento. */
    readonly severity: 0 | 1 | 2 | 3;
    /** JSON Pointer dell'elemento in questione (`/images/0/mimeType`). */
    readonly pointer?: string;
  }

  export interface ValidationReport {
    readonly issues: {
      readonly numErrors: number;
      readonly numWarnings: number;
      readonly messages: readonly ValidationMessage[];
    };
  }

  export interface ValidationOptions {
    readonly uri?: string;
    readonly format?: 'glb' | 'gltf';
    readonly writeTimestamp?: boolean;
    /** 0 = nessun limite. */
    readonly maxIssues?: number;
    readonly ignoredIssues?: readonly string[];
  }

  const validator: {
    validateBytes(data: Uint8Array, options?: ValidationOptions): Promise<ValidationReport>;
    version(): string;
  };
  export default validator;
}
