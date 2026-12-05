/**
 * Schema di `content/world.json` (ADR-0003, ADR-0004): origine della scena, area di interesse
 * e zone del mondo.
 *
 * Zod è la fonte di verità del contratto: da qui si deducono i tipi TypeScript e
 * `npm run schema:export` ricava `schemas/world.schema.json` per la pipeline Python.
 * Si importa da `astro/zod`, la copia di Zod 4 che Astro usa per le content collections:
 * nessuna dipendenza in più e la stessa versione ovunque.
 *
 * Il JSON Schema esportato descrive la **forma** dei dati. Le regole che legano più campi
 * (zone dentro l'area, zone senza sovrapposizioni, identificativi unici) non hanno un
 * equivalente in JSON Schema: stanno in `worldRuleViolations`, e la pipeline le ripete in
 * `pipeline/palazzolo_pipeline/world.py`, con gli stessi casi di test.
 */
import { z } from 'astro/zod';

/** Metri in UTM 33N (EPSG:32633). */
const metres = z.number().refine(Number.isFinite, 'must be a finite number');

const slug = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'must be a kebab-case slug (e.g. "piazza-san-paolo")');

/**
 * Rettangolo allineato agli assi UTM: Est da `minEasting` a `maxEasting`, Nord da
 * `minNorthing` a `maxNorthing`. Rettangoli e non poligoni qualsiasi: il terreno si ritaglia
 * e si suddivide per righe e colonne del raster, e i confronti restano semplici.
 */
export const UtmBoundsSchema = z
  .object({
    minEasting: metres,
    minNorthing: metres,
    maxEasting: metres,
    maxNorthing: metres,
  })
  .strict()
  .refine((b) => b.minEasting < b.maxEasting && b.minNorthing < b.maxNorthing, {
    error: 'min values must be smaller than max values',
  });

export const ZoneSchema = z
  .object({
    id: slug,
    /** Nome leggibile, per i log della pipeline e gli strumenti di sviluppo. */
    name: z.string().min(1),
    bounds: UtmBoundsSchema,
  })
  .strict();

export const WorldSchema = z
  .object({
    /** Riferimento al JSON Schema, per il completamento automatico negli editor. */
    $schema: z.string().optional(),
    crs: z.literal('EPSG:32633'),
    origin: z
      .object({
        easting: metres,
        northing: metres,
        /** Quota di riferimento convenzionale (m s.l.m.), non la quota del suolo. */
        elevation: metres,
        /** Elemento OSM da cui è ricavata l'origine (verificato dalla pipeline). */
        osm: z
          .object({
            element: z.string().regex(/^(node|way|relation)\/\d+$/),
            name: z.string().min(1),
            lon: z.number().min(-180).max(180),
            lat: z.number().min(-90).max(90),
          })
          .strict(),
      })
      .strict(),
    /** Area di interesse: i dati (DEM, OSM) si scaricano e si elaborano solo qui dentro. */
    aoi: UtmBoundsSchema,
    zones: z.array(ZoneSchema).min(1),
  })
  .strict();

export type UtmBounds = z.infer<typeof UtmBoundsSchema>;
export type Zone = z.infer<typeof ZoneSchema>;
export type World = z.infer<typeof WorldSchema>;

const contains = (outer: UtmBounds, inner: UtmBounds): boolean =>
  inner.minEasting >= outer.minEasting &&
  inner.maxEasting <= outer.maxEasting &&
  inner.minNorthing >= outer.minNorthing &&
  inner.maxNorthing <= outer.maxNorthing;

/** Due rettangoli si sovrappongono se condividono un'area; un lato in comune è ammesso. */
const overlaps = (a: UtmBounds, b: UtmBounds): boolean =>
  a.minEasting < b.maxEasting &&
  b.minEasting < a.maxEasting &&
  a.minNorthing < b.maxNorthing &&
  b.minNorthing < a.maxNorthing;

/**
 * Regole tra più campi, che il JSON Schema non può esprimere. Restituisce l'elenco dei
 * problemi (vuoto se il mondo è coerente).
 */
export function worldRuleViolations(world: World): string[] {
  const problems: string[] = [];
  const { origin, aoi, zones } = world;

  const originInside =
    origin.easting >= aoi.minEasting &&
    origin.easting <= aoi.maxEasting &&
    origin.northing >= aoi.minNorthing &&
    origin.northing <= aoi.maxNorthing;
  if (!originInside) problems.push('origin must lie inside aoi');

  const seen = new Set<string>();
  zones.forEach((zone, index) => {
    if (seen.has(zone.id)) problems.push(`zones[${String(index)}]: duplicate id "${zone.id}"`);
    seen.add(zone.id);
    if (!contains(aoi, zone.bounds)) {
      problems.push(`zones[${String(index)}] "${zone.id}" must lie inside aoi`);
    }
    zones.slice(0, index).forEach((other) => {
      if (overlaps(other.bounds, zone.bounds)) {
        problems.push(`zones "${other.id}" and "${zone.id}" overlap`);
      }
    });
  });
  return problems;
}
