/**
 * Mattoni comuni agli schemi dei contenuti (ADR-0004).
 */
import { z } from 'astro/zod';

/** Numero finito: niente `NaN` né infiniti, che JSON non sa scrivere e i calcoli propagano. */
export const finite = z.number().refine(Number.isFinite, 'must be a finite number');

/** Identificativo leggibile in kebab-case: zone, fonti, luoghi. */
export const SlugSchema = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'must be a kebab-case slug (e.g. "piazza-san-paolo")');

/** Punto in metri UTM 33N (EPSG:32633), lo stesso sistema di `content/world.json` (ADR-0003). */
export const UtmPointSchema = z
  .object({
    easting: finite,
    northing: finite,
  })
  .strict();

export type UtmPoint = z.infer<typeof UtmPointSchema>;

/** Elemento OpenStreetMap, nella forma degli URL di openstreetmap.org: `way/295517051`. */
export const OsmElementSchema = z
  .string()
  .regex(/^(node|way|relation)\/\d+$/, 'must look like "way/123", "node/123" or "relation/123"');
