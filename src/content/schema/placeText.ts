/**
 * Schema del frontmatter di `content/places/<slug>/<lingua>.md` (M4.1, ADR-0004, ADR-0017):
 * i testi di un luogo in una lingua. Il corpo del file è Markdown senza HTML grezzo
 * (controllato da `content:check`).
 *
 * Tutto ciò che si legge sta qui, anche i nomi dei punti di interesse e i testi alternativi
 * delle immagini: `place.json` resta senza testi, quindi tradurre un luogo vuol dire
 * aggiungere un file, mai modificarne uno condiviso.
 */
import { z } from 'astro/zod';

import { SlugSchema } from './common.ts';

/** Testo di una riga, senza spazi superflui ai bordi (un refuso comune nel YAML). */
const line = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .refine((text) => text.trim() === text, 'must not start or end with spaces');

const PoiTextSchema = z
  .object({
    title: line(80),
    description: line(600),
  })
  .strict();

/**
 * Un'immagine del luogo. Il file sta in `content/places/<slug>/images/`. Il testo
 * alternativo è obbligatorio e per lingua (WCAG 1.1.1): descrive che cosa mostra
 * l'immagine, non il nome del file.
 */
const ImageSchema = z
  .object({
    file: z
      .string()
      .regex(
        /^[a-z0-9]+(?:-[a-z0-9]+)*\.(?:jpg|png|webp|avif)$/,
        'must be a kebab-case file name ending in .jpg, .png, .webp or .avif',
      ),
    alt: line(250),
    /** Autore e licenza, se l'immagine non è nostra (docs/data-pipeline.md#licenze-e-attribuzioni). */
    credit: line(200).optional(),
  })
  .strict();

export const PlaceTextSchema = z
  .object({
    title: line(80),
    /** Una o due frasi: elenco dei luoghi, anteprime, meta description. */
    summary: line(300),
    /** Nome e descrizione di ogni punto di interesse di `place.json`, per `id`. */
    pois: z.record(SlugSchema, PoiTextSchema).optional(),
    images: z.array(ImageSchema).optional(),
  })
  .strict();

export type PlaceText = z.infer<typeof PlaceTextSchema>;
