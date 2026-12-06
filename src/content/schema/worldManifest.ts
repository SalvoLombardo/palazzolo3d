/**
 * Schema del manifest del mondo `public/world/manifest.json` (ADR-0004, ADR-0011).
 *
 * Il manifest è il contratto tra la pipeline Python, che lo genera insieme ai GLB, e il
 * motore, che lo legge per sapere quali zone esistono, dove stanno e quali file caricare.
 * Come per `world.ts`, la forma si esporta in JSON Schema (`npm run schema:export`) e la
 * pipeline la usa per convalidare ciò che scrive; le regole tra più campi stanno in
 * `worldManifestRuleViolations` e in `pipeline/palazzolo_pipeline/manifest.py`, verificate
 * con gli stessi casi (`tests/fixtures/world-manifest-rule-cases.json`).
 */
import { z } from 'astro/zod';

import { finite, SlugSchema } from './common.ts';

const sha256 = z.string().regex(/^[0-9a-f]{64}$/, 'must be a lowercase hex SHA-256');

/** Punto in coordinate di scena (metri, ADR-0003): [x = Est, y = quota, z = Sud]. */
const Vector3Schema = z.tuple([finite, finite, finite]);

/**
 * Scatola allineata agli assi, in coordinate di scena: serve allo streaming (M2.5) per
 * sapere quanto dista una zona dalla camera senza averla caricata.
 */
export const SceneBoxSchema = z.object({ min: Vector3Schema, max: Vector3Schema }).strict();

/**
 * Percorso di un file **relativo al manifest**, solo minuscole, cifre e trattini, con
 * estensione `.glb`. La forma esclude per costruzione URL esterni (`https://…`), percorsi
 * assoluti e risalite (`../`): il motore può risolverlo accanto al manifest senza temere di
 * caricare risorse di terzi (docs/security.md).
 */
const assetPath = z
  .string()
  .regex(
    /^(?:[a-z0-9]+(?:-[a-z0-9]+)*\/)*[a-z0-9]+(?:-[a-z0-9]+)*\.glb$/,
    'must be a relative path like "terrain/piazza-del-popolo.glb"',
  );

/** Un file di un layer: dove sta, la sua impronta (per la cache e i controlli) e il suo peso. */
export const LayerFileSchema = z
  .object({
    file: assetPath,
    sha256,
    bytes: z.int().positive(),
    /** Triangoli totali, controllati dai budget di prestazioni (docs/performance.md). */
    triangles: z.int().positive(),
  })
  .strict();

export const ManifestZoneSchema = z
  .object({
    id: SlugSchema,
    bounds: SceneBoxSchema,
    /**
     * Un file per layer. Il terreno c'è sempre; edifici (M3.3) e strade (M3.5) solo nelle
     * zone che ne hanno.
     */
    layers: z
      .object({
        terrain: LayerFileSchema,
        buildings: LayerFileSchema.optional(),
        roads: LayerFileSchema.optional(),
      })
      .strict(),
  })
  .strict();

/** Fonte dei dati usata, con licenza e attribuzione: alimenta la pagina dei crediti (M6.5). */
export const DataSourceSchema = z
  .object({
    id: SlugSchema,
    license: z.string().min(1),
    attribution: z.string().min(1),
    sha256,
  })
  .strict();

export const WorldManifestSchema = z
  .object({
    /** Versione del formato: cambia solo se il motore deve leggere il file in modo diverso. */
    formatVersion: z.literal(1),
    pipelineVersion: z.string().regex(/^\d+\.\d+\.\d+$/, 'must be a semantic version'),
    crs: z.literal('EPSG:32633'),
    /** Origine usata per generare i GLB: deve coincidere con quella di `content/world.json`. */
    origin: z.object({ easting: finite, northing: finite, elevation: finite }).strict(),
    zones: z.array(ManifestZoneSchema).min(1),
    sources: z.array(DataSourceSchema).min(1),
  })
  .strict();

export type SceneBox = z.infer<typeof SceneBoxSchema>;
export type LayerFile = z.infer<typeof LayerFileSchema>;
export type ManifestZone = z.infer<typeof ManifestZoneSchema>;
export type DataSource = z.infer<typeof DataSourceSchema>;
export type WorldManifest = z.infer<typeof WorldManifestSchema>;

/** Regole tra più campi, che il JSON Schema non può esprimere (vuoto se il manifest è coerente). */
export function worldManifestRuleViolations(manifest: WorldManifest): string[] {
  const problems: string[] = [];
  const zoneIds = new Set<string>();
  manifest.zones.forEach((zone, index) => {
    if (zoneIds.has(zone.id)) problems.push(`zones[${String(index)}]: duplicate id "${zone.id}"`);
    zoneIds.add(zone.id);
    const { min, max } = zone.bounds;
    if (min[0] > max[0] || min[1] > max[1] || min[2] > max[2]) {
      problems.push(`zones[${String(index)}] "${zone.id}": bounds min must not exceed max`);
    }
  });
  const sourceIds = new Set<string>();
  manifest.sources.forEach((source, index) => {
    if (sourceIds.has(source.id)) {
      problems.push(`sources[${String(index)}]: duplicate id "${source.id}"`);
    }
    sourceIds.add(source.id);
  });
  return problems;
}

/**
 * Forma e regole insieme: restituisce il manifest tipizzato o lancia un errore che dice cosa
 * non va. La usa la pagina Esplora durante la build: un manifest rotto ferma la build invece
 * di arrivare al browser.
 */
export function parseWorldManifest(raw: unknown): WorldManifest {
  const result = WorldManifestSchema.safeParse(raw);
  if (!result.success) {
    throw new Error(`Invalid world manifest: ${z.prettifyError(result.error)}`);
  }
  const problems = worldManifestRuleViolations(result.data);
  if (problems.length > 0) {
    throw new Error(`Inconsistent world manifest: ${problems.join('; ')}`);
  }
  return result.data;
}
