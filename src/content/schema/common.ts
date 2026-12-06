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
