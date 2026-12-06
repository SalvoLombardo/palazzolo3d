import { NodeIO } from '@gltf-transform/core';
import { EXTMeshoptCompression, KHRMeshQuantization } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

/**
 * Compressione meshopt dei GLB della pipeline (M3.4, ADR-0014).
 *
 * La pipeline Python scrive GLB già quantizzati (interi al posto dei float, estensione
 * `KHR_mesh_quantization`): le scelte con perdita le fa lei, ed è lì che si testano. Qui si
 * applica solo il codec **senza perdita** di meshoptimizer (`EXT_meshopt_compression`,
 * docs/glossary-3d.md#compressione-meshopt-e-ktx2): riordina i byte di vertici e indici
 * perché si comprimano bene, come farebbe gzip, e il motore li decodifica nel browser
 * restituendo esattamente i dati di partenza. Per questo il metodo è `QUANTIZE`, che non
 * applica filtri: con `FILTER` le normali passerebbero da una seconda quantizzazione.
 *
 * Si usano le stesse librerie, alle stesse versioni, del modello di prova
 * (`scripts/build-test-model.ts`, ADR-0008): l'encoder ufficiale di meshoptimizer (MIT) e
 * glTF Transform (MIT). Il risultato è deterministico: stessi byte in ingresso, stessi byte
 * in uscita.
 */

async function io(): Promise<NodeIO> {
  await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready]);
  return new NodeIO()
    .registerExtensions([EXTMeshoptCompression, KHRMeshQuantization])
    .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
}

export async function compressGlb(input: Uint8Array): Promise<Uint8Array> {
  const nodeIO = await io();
  const document = await nodeIO.readBinary(input);
  // "Required": un loader senza decoder meshopt deve rifiutare il file, non leggere byte
  // compressi come se fossero vertici.
  document
    .createExtension(EXTMeshoptCompression)
    .setRequired(true)
    .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  return nodeIO.writeBinary(document);
}

/** Decodifica un GLB compresso: per i test e per confrontare i dati con l'originale. */
export async function readGlb(input: Uint8Array): ReturnType<NodeIO['readBinary']> {
  return (await io()).readBinary(input);
}
