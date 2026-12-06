/**
 * GLB finti per i test dei budget: solo l'intestazione e il blocco JSON, con un blocco BIN di
 * riempimento per arrivare alla dimensione voluta.
 */
export interface FakeGlbOptions {
  /** Una mesh con una primitiva indicizzata per voce. */
  primitives?: { triangles: number }[];
  /** In alternativa, il JSON glTF completo. */
  json?: object;
  /** Dimensione totale del file in byte (almeno quella dell'intestazione e del JSON). */
  bytes?: number;
}

export function fakeGlb({ primitives = [], json, bytes = 0 }: FakeGlbOptions): Uint8Array {
  const document = json ?? {
    nodes: [{ mesh: 0 }],
    meshes: [
      {
        primitives: primitives.map((_, index) => ({
          attributes: { POSITION: 0 },
          indices: index + 1,
        })),
      },
    ],
    accessors: [{ count: 3 }, ...primitives.map(({ triangles }) => ({ count: triangles * 3 }))],
  };
  let text = new TextEncoder().encode(JSON.stringify(document));
  const padded = new Uint8Array(Math.ceil(text.byteLength / 4) * 4).fill(0x20);
  padded.set(text);
  text = padded;
  const binLength = Math.max(0, Math.ceil((bytes - 28 - text.byteLength) / 4) * 4);
  const total = 20 + text.byteLength + (binLength > 0 ? 8 + binLength : 0);
  const glb = new Uint8Array(Math.max(total, bytes));
  const view = new DataView(glb.buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, glb.byteLength, true);
  view.setUint32(12, text.byteLength, true);
  view.setUint32(16, 0x4e4f534a, true);
  glb.set(text, 20);
  if (binLength > 0) {
    view.setUint32(20 + text.byteLength, glb.byteLength - 28 - text.byteLength, true);
    view.setUint32(24 + text.byteLength, 0x004e4942, true);
  }
  return glb;
}
