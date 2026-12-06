/**
 * Lettura minima dell'intestazione di un GLB per i budget di rendering (M3.4).
 *
 * Draw call e triangoli di un file si ricavano dal solo blocco JSON, senza decodificare i
 * vertici (che negli edifici sono compressi con meshopt): ogni primitiva di una mesh
 * agganciata a un nodo è una draw call (docs/glossary-3d.md#draw-call), e i suoi triangoli
 * sono gli indici diviso tre. È ciò che il motore disegnerà per quella zona.
 */

export interface GlbDrawStats {
  drawCalls: number;
  triangles: number;
}

interface GltfJson {
  nodes?: { mesh?: number }[];
  meshes?: {
    primitives: { indices?: number; mode?: number; attributes: Record<string, number> }[];
  }[];
  accessors?: { count: number }[];
}

const GLB_MAGIC = 0x46546c67; // "glTF" letto come uint32 little-endian
const CHUNK_JSON = 0x4e4f534a; // "JSON"
const TRIANGLES = 4;

/** Draw call e triangoli di un GLB, o `undefined` se il file non è un GLB leggibile. */
export function glbDrawStats(bytes: Uint8Array): GlbDrawStats | undefined {
  if (bytes.byteLength < 20) return undefined;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== GLB_MAGIC || view.getUint32(16, true) !== CHUNK_JSON) {
    return undefined;
  }
  const length = view.getUint32(12, true);
  let json: GltfJson;
  try {
    json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + length))) as GltfJson;
  } catch {
    return undefined;
  }

  let drawCalls = 0;
  let triangles = 0;
  for (const node of json.nodes ?? []) {
    if (node.mesh === undefined) continue;
    for (const primitive of json.meshes?.[node.mesh]?.primitives ?? []) {
      drawCalls += 1;
      // `mode` assente vale "triangoli" per la specifica; punti e linee non hanno triangoli.
      if ((primitive.mode ?? TRIANGLES) !== TRIANGLES) continue;
      const source = primitive.indices ?? primitive.attributes.POSITION;
      triangles += Math.floor((json.accessors?.[source ?? -1]?.count ?? 0) / 3);
    }
  }
  return { drawCalls, triangles };
}
