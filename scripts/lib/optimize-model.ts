import { ImageUtils, NodeIO, Root, type Document, type Texture } from '@gltf-transform/core';
import {
  ALL_EXTENSIONS,
  EXTMeshoptCompression,
  KHRTextureBasisu,
} from '@gltf-transform/extensions';
import { pack } from 'gltfpack';
import validator, { type ValidationMessage } from 'gltf-validator';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

import { glbDrawStats } from './glb.ts';
import { pngChannels, type TextureEncoder, type TextureUse } from './ktx.ts';

/**
 * Ottimizzazione e validazione di un modello esportato da Blender (M4.4.3, ADR-0019):
 * il cuore di `npm run assets:build`, dal GLB "grezzo" a quello pronto per `public/models/`.
 *
 * Passi, ciascuno con un controllo che si ferma al primo problema serio:
 *
 * 1. **Validazione del sorgente** con glTF-Validator di Khronos: zero errori. È il punto in
 *    cui un errore dell'export (indici fuori dai limiti, accessor incoerenti) ha ancora un
 *    significato per chi modella.
 * 2. **Regole del progetto** sul sorgente: texture PNG a 8 bit, lato potenza di 2 e entro il
 *    budget, numero di materiali. Non si ridimensiona niente in automatico: il budget è un
 *    vincolo di modellazione, e una texture rimpicciolita di nascosto è una sorpresa (oltre a
 *    richiedere una libreria nativa di elaborazione immagini, ADR-0019).
 * 3. **Geometria** con gltfpack (meshoptimizer): elimina dati inutilizzati, unisce le mesh che
 *    condividono il materiale (meno draw call, docs/glossary-3d.md#draw-call), riordina i
 *    vertici per la cache della GPU e li **quantizza** (docs/glossary-3d.md#quantizzazione).
 *    Il risultato, ancora non compresso, si valida di nuovo: è l'ultimo momento in cui il
 *    validatore può leggere i vertici.
 * 4. **Budget** di draw call e triangoli (budgets.json), prima del passo lento.
 * 5. **Texture** in KTX2 (ETC1S per i colori, UASTC per i dati: `lib/ktx.ts`) e compressione
 *    **meshopt** della geometria, senza perdita: la stessa di `lib/meshopt.ts`, verificata dai
 *    suoi test di andata e ritorno.
 * 6. Validazione del file finale (zero errori: il validatore non conosce meshopt e KTX2, e lo
 *    segnala solo come avviso) e budget di peso.
 *
 * Funzione pura rispetto al file system: riceve byte, restituisce byte. L'encoder delle
 * texture è iniettato, così i test non hanno bisogno di Docker.
 */

/** Limiti per un modello: la sezione `models` di budgets.json (docs/performance.md). */
export interface ModelLimits {
  readonly maxModelMiB: number;
  /** Draw call di un modello: una per primitiva, cioè per materiale di ogni oggetto e LOD. */
  readonly maxModelDrawCalls: number;
  /** Triangoli di tutti i nodi del file, LOD compresi. */
  readonly maxModelTriangles: number;
  readonly maxMaterials: number;
  /** Lato massimo, in pixel, delle texture di colore (base, emissivo). */
  readonly maxColorTextureSize: number;
  /** Lato massimo, in pixel, delle texture di dati (normal, occlusione, metallicità/rugosità). */
  readonly maxDataTextureSize: number;
}

export interface OptimizedModel {
  readonly glb: Uint8Array;
  readonly drawCalls: number;
  readonly triangles: number;
  readonly materials: number;
  readonly textures: readonly { readonly use: TextureUse; readonly size: string }[];
  /** Avvisi del validatore sul sorgente: non bloccano, ma conviene leggerli. */
  readonly warnings: readonly string[];
}

/** Il modello non si può pubblicare: `problems` dice cosa correggere, uno per riga. */
export class ModelBuildError extends Error {
  readonly problems: readonly string[];

  constructor(problems: readonly string[]) {
    super(problems.join('\n'));
    this.name = 'ModelBuildError';
    this.problems = problems;
  }
}

const MIB = 1024 * 1024;
/** Oltre questo numero di messaggi il report diventa illeggibile: il resto si riassume. */
const MAX_LISTED_ISSUES = 20;
/**
 * I riferimenti dei materiali che contengono colori; gli altri (normal, occlusione…) sono
 * dati. Sono i nomi degli archi del grafo di glTF Transform, uguali alle chiavi del JSON glTF.
 */
const COLOR_SLOTS = new Set([
  'baseColorTexture',
  'emissiveTexture',
  'sheenColorTexture',
  'specularColorTexture',
  'diffuseTexture',
]);

async function createIO(): Promise<NodeIO> {
  await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready]);
  return new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
}

function describeIssue({ code, message, pointer }: ValidationMessage): string {
  return `${code}${pointer === undefined ? '' : ` at ${pointer}`}: ${message}`;
}

/** Valida un GLB; lancia `ModelBuildError` se il validatore trova errori. */
async function validate(glb: Uint8Array, stage: string): Promise<readonly string[]> {
  const report = await validator.validateBytes(glb, {
    format: 'glb',
    writeTimestamp: false,
    maxIssues: 0,
  });
  const describe = (severity: number) =>
    report.issues.messages
      .filter((issue) => issue.severity === severity)
      .map((issue) => `${stage}: ${describeIssue(issue)}`);
  const errors = describe(0);
  if (errors.length > 0) {
    const listed = errors.slice(0, MAX_LISTED_ISSUES);
    if (errors.length > listed.length) {
      listed.push(`${stage}: … and ${errors.length - listed.length} more validation errors`);
    }
    throw new ModelBuildError(listed);
  }
  return describe(1);
}

function textureLabel(texture: Texture, index: number): string {
  const name = texture.getName() || texture.getURI();
  return name === '' ? `texture #${index}` : `texture "${name}"`;
}

/** L'uso di una texture, dai riferimenti dei materiali che la citano. */
function textureUse(document: Document, texture: Texture): TextureUse | 'mixed' {
  const uses = new Set(
    document
      .getGraph()
      .listParentEdges(texture)
      // La radice del documento elenca tutte le texture: non è un uso.
      .filter((edge) => !(edge.getParent() instanceof Root))
      .map((edge) => (COLOR_SLOTS.has(edge.getName()) ? 'color' : 'data')),
  );
  if (uses.size > 1) return 'mixed';
  return uses.has('data') ? 'data' : 'color';
}

function isPowerOfTwo(value: number): boolean {
  return value > 0 && (value & (value - 1)) === 0;
}

/** Le regole del progetto sul sorgente (passo 2): l'elenco di cosa non va. */
function checkSource(document: Document, limits: ModelLimits): string[] {
  const problems: string[] = [];
  const root = document.getRoot();
  const materials = root.listMaterials().length;
  if (materials > limits.maxMaterials) {
    problems.push(`${materials} materials > ${limits.maxMaterials}: share materials between parts`);
  }
  root.listTextures().forEach((texture, index) => {
    const label = textureLabel(texture, index);
    const image = texture.getImage();
    if (image === null) {
      problems.push(`${label}: not embedded in the GLB — export with images included`);
      return;
    }
    if (texture.getMimeType() !== 'image/png') {
      problems.push(`${label}: ${texture.getMimeType()} — save the image as PNG in Blender`);
      return;
    }
    if (pngChannels(image) === undefined) {
      problems.push(`${label}: save it as an 8-bit RGB, RGBA or grayscale PNG (no palette)`);
    }
    const use = textureUse(document, texture);
    if (use === 'mixed') {
      problems.push(`${label}: used both as colour and as data — use two separate images`);
      return;
    }
    const [width, height] = ImageUtils.getSize(image, 'image/png') ?? [0, 0];
    const max = use === 'color' ? limits.maxColorTextureSize : limits.maxDataTextureSize;
    if (!isPowerOfTwo(width) || !isPowerOfTwo(height)) {
      problems.push(`${label}: ${width}×${height}, sides must be powers of 2 (512, 1024, 2048)`);
    }
    if (width > max || height > max) {
      problems.push(`${label}: ${width}×${height} > ${max}×${max} for a ${use} texture`);
    }
  });
  return problems;
}

/** Il passo di gltfpack (3), tutto in memoria. */
async function packGeometry(source: Uint8Array): Promise<Uint8Array> {
  let output: Uint8Array | undefined;
  // Opzioni predefinite di gltfpack: quantizzazione a 14 bit per le posizioni (0,1 mm su un
  // monumento di 50 m), 12 per le UV, 8 per le normali. Niente `-c`: la compressione meshopt
  // la applica glTF Transform dopo le texture, e il validatore deve poter leggere i vertici.
  await pack(['-i', 'source.glb', '-o', 'packed.glb'], {
    read: () => source,
    write: (_path, data) => {
      output = data.slice();
    },
  });
  if (output === undefined) throw new Error('gltfpack produced no output');
  return output;
}

/** Texture in KTX2 e geometria compressa con meshopt (passo 5). */
async function compress(
  io: NodeIO,
  packed: Uint8Array,
  encodeTexture: TextureEncoder,
): Promise<{ glb: Uint8Array; textures: OptimizedModel['textures'] }> {
  const document = await io.readBinary(packed);
  const textures: { use: TextureUse; size: string }[] = [];
  for (const texture of document.getRoot().listTextures()) {
    const image = texture.getImage();
    if (image === null) continue;
    const used = textureUse(document, texture);
    const use = used === 'mixed' ? 'data' : used; // già escluso da checkSource
    const [width, height] = ImageUtils.getSize(image, 'image/png') ?? [0, 0];
    texture.setImage(await encodeTexture(image, use)).setMimeType('image/ktx2');
    textures.push({ use, size: `${width}×${height}` });
  }
  // Estensioni "required": un loader che non le conosce deve rifiutare il file invece di
  // mostrarlo sbagliato (texture mancanti, geometria illeggibile).
  if (textures.length > 0) document.createExtension(KHRTextureBasisu).setRequired(true);
  document
    .createExtension(EXTMeshoptCompression)
    .setRequired(true)
    // `QUANTIZE`: solo il codec senza perdita, sui dati già quantizzati da gltfpack
    // (come lib/meshopt.ts per gli edifici).
    .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  return { glb: await io.writeBinary(document), textures };
}

export async function optimizeModel(
  source: Uint8Array,
  limits: ModelLimits,
  encodeTexture: TextureEncoder,
): Promise<OptimizedModel> {
  const warnings = await validate(source, 'source');
  const io = await createIO();
  const sourceDocument = await io.readBinary(source);
  const sourceProblems = checkSource(sourceDocument, limits);
  if (sourceProblems.length > 0) throw new ModelBuildError(sourceProblems);

  const packed = await packGeometry(source);
  await validate(packed, 'optimized');
  const stats = glbDrawStats(packed) ?? { drawCalls: 0, triangles: 0 };
  const budgetProblems: string[] = [];
  if (stats.drawCalls > limits.maxModelDrawCalls) {
    budgetProblems.push(
      `${stats.drawCalls} draw calls > ${limits.maxModelDrawCalls}: fewer materials or objects`,
    );
  }
  if (stats.triangles > limits.maxModelTriangles) {
    budgetProblems.push(`${stats.triangles} triangles > ${limits.maxModelTriangles}`);
  }
  if (budgetProblems.length > 0) throw new ModelBuildError(budgetProblems);

  const { glb, textures } = await compress(io, packed, encodeTexture);
  await validate(glb, 'final');
  const mib = glb.byteLength / MIB;
  if (mib > limits.maxModelMiB) {
    throw new ModelBuildError([`${mib.toFixed(2)} MiB > ${limits.maxModelMiB} MiB`]);
  }
  return {
    glb,
    ...stats,
    materials: sourceDocument.getRoot().listMaterials().length,
    textures,
    warnings,
  };
}
