/**
 * Schema di `content/places/<slug>/place.json` (M4.1, ADR-0004, ADR-0017): i dati di un
 * luogo che non dipendono dalla lingua. Posizione, monumento con il suo segnaposto,
 * inquadrature della camera e punti di interesse.
 *
 * I testi (titolo, descrizione, nomi dei punti di interesse, testi alternativi delle
 * immagini) stanno nei file Markdown per lingua: `placeText.ts`.
 *
 * Due sistemi di coordinate, ciascuno dove serve (ADR-0017):
 *
 * - **UTM 33N** per ciò che sta sulla mappa (posizione del luogo, ancoraggio del monumento):
 *   si confronta con OSM e con le zone di `world.json`, e non dipende dall'origine della scena;
 * - **coordinate di scena** (metri, X = Est, Y = su, Z = Sud; ADR-0003) per le inquadrature:
 *   si leggono dal pannello di debug (`?debug`) mentre si naviga, come le usa il motore.
 *
 * Le regole tra campi dello stesso file (identificativi unici, punti di interesse legati a un
 * monumento che esiste) stanno qui, in `superRefine`, con il percorso del campo: così
 * `content:check` sa indicare la riga. Le regole tra file diversi (la zona esiste, il luogo
 * sta dentro la zona, l'ordine è unico) sono in `scripts/lib/content-check.ts`.
 */
import { z } from 'astro/zod';

import { finite, OsmElementSchema, SlugSchema, UtmPointSchema } from './common.ts';

/** Vettore in coordinate di scena, in metri: `[x, y, z]`. */
const SceneVec3Schema = z.tuple([finite, finite, finite]);

/**
 * Inquadratura della camera: da dove guarda (`position`) e che cosa (`target`), in
 * coordinate di scena. È la stessa forma della `CameraView` del motore.
 */
export const CameraBookmarkSchema = z
  .object({
    id: SlugSchema,
    position: SceneVec3Schema,
    target: SceneVec3Schema,
    /**
     * Se `true`, i test di regressione visiva fotografano questa inquadratura
     * (docs/testing.md §3): aggiungendo un luogo si aggiungono anche le sue immagini di
     * riferimento.
     */
    visualTest: z.boolean().optional(),
  })
  .strict()
  .refine((b) => b.position.some((value, axis) => value !== b.target[axis]), {
    error: 'position and target must differ',
    path: ['target'],
  });

/** Misura in metri entro limiti plausibili per un edificio: scarta errori di unità (cm, km). */
const metres = (min: number, max: number) => finite.min(min).max(max);

/**
 * Parametri del segnaposto procedurale di una chiesa barocca (generatore in M4.3).
 * Le misure sono quelle esterne dell'edificio, in metri, con la facciata sul lato corto.
 */
const ChurchBaroqueSchema = z
  .object({
    kind: z.literal('church-baroque'),
    /** Larghezza della facciata. */
    width: metres(4, 60),
    /** Profondità, dalla facciata al fondo. */
    depth: metres(4, 120),
    /** Altezza della facciata alla sommità del timpano. */
    facadeHeight: metres(4, 60),
    /** Ordini sovrapposti della facciata (i "piani" di colonne e cornici). */
    orders: z.int().min(1).max(3),
    /** Cupola sopra l'incrocio della navata. */
    dome: z.boolean().optional(),
    /** Campanile: a lato della facciata o al centro, sopra di essa ("facciata-campanile"). */
    bellTower: z
      .object({
        height: metres(4, 90),
        position: z.enum(['left', 'right', 'centre']),
      })
      .strict()
      .optional(),
  })
  .strict()
  // La torre al centro sta sopra la facciata: più bassa, sarebbe dentro il timpano (M4.3).
  .refine(
    (church) =>
      church.bellTower?.position !== 'centre' || church.bellTower.height > church.facadeHeight,
    {
      path: ['bellTower', 'height'],
      message: 'a centre bell tower must be taller than the facade',
    },
  );

/**
 * Segnaposto procedurale: un'unione con `kind` come discriminante, così un nuovo
 * generatore (campanile isolato, fontana) è un nuovo membro, senza toccare gli altri.
 */
export const PlaceholderSpecSchema = z.discriminatedUnion('kind', [ChurchBaroqueSchema]);

/**
 * Monumento del luogo: il modello 3D (`public/models/<assetId>.glb`) se esiste, altrimenti
 * il segnaposto. Modello e segnaposto condividono ancoraggio e azimut (architecture.md §8).
 */
export const MonumentRefSchema = z
  .object({
    assetId: SlugSchema,
    /**
     * Edificio OSM che il monumento rappresenta. Il layer degli edifici estrusi lo contiene già
     * come blocco: la pipeline lo toglierà, così segnaposto o modello non si sovrappongono a
     * un doppione (M4.3).
     */
    osm: OsmElementSchema.optional(),
    /** Punto di ancoraggio: il centro della base della facciata. La quota la dà il terreno. */
    anchor: UtmPointSchema,
    /**
     * Azimut verso cui guarda la facciata, in gradi da nord in senso orario (0 = nord,
     * 90 = est). Convertito in rotazione da `azimuthToYaw` (src/engine/geo/).
     */
    headingDeg: finite.min(0).lt(360),
    placeholder: PlaceholderSpecSchema,
  })
  .strict();

/**
 * Posizione di un punto di interesse, in uno di due riferimenti:
 *
 * - `monument`: rispetto al monumento, in metri `[destra, su, avanti]` guardando la facciata
 *   da fuori. Un dettaglio della facciata segue il monumento se se ne corregge
 *   l'ancoraggio o l'azimut (docs/glossary-3d.md#trasformazioni: spazio locale);
 * - `map`: un punto sulla mappa in UTM, a una certa altezza sopra il suolo (un belvedere).
 */
const PoiPositionSchema = z.discriminatedUnion('frame', [
  z
    .object({
      frame: z.literal('monument'),
      offset: SceneVec3Schema,
    })
    .strict(),
  z
    .object({
      frame: z.literal('map'),
      point: UtmPointSchema,
      heightAboveGround: metres(0, 100),
    })
    .strict(),
]);

export const PoiSchema = z
  .object({
    id: SlugSchema,
    /** `monument`: l'edificio intero; `detail`: una sua parte; `viewpoint`: un punto di vista. */
    kind: z.enum(['monument', 'detail', 'viewpoint']),
    position: PoiPositionSchema,
  })
  .strict();

/** Segnala i doppioni di `id` in un elenco, con il percorso del secondo. */
function rejectDuplicateIds(
  items: readonly { id: string }[],
  key: string,
  ctx: z.RefinementCtx,
): void {
  const seen = new Set<string>();
  items.forEach((item, index) => {
    if (seen.has(item.id)) {
      ctx.addIssue({
        code: 'custom',
        message: `duplicate id "${item.id}"`,
        path: [key, index, 'id'],
      });
    }
    seen.add(item.id);
  });
}

export const PlaceSchema = z
  .object({
    /** Riferimento al JSON Schema, per il completamento automatico negli editor. */
    $schema: z.string().optional(),
    /** Uguale al nome della cartella: è anche l'URL della pagina del luogo. */
    slug: SlugSchema,
    /** Zona del mondo (`content/world.json`) in cui sta il luogo. */
    zone: SlugSchema,
    /** Posizione nel percorso di visita, da 1: decide "precedente" e "successivo" (M4.5.3). */
    order: z.int().min(1),
    /** Centro del luogo, per l'elenco dei luoghi e la mappa. */
    location: UtmPointSchema,
    /** Elemento OSM da cui viene la posizione: permette di ricontrollarla. */
    osm: OsmElementSchema.optional(),
    monument: MonumentRefSchema.optional(),
    /** Inquadrature del luogo; la prima è quella d'arrivo. */
    bookmarks: z.array(CameraBookmarkSchema).min(1),
    pois: z.array(PoiSchema),
  })
  .strict()
  .superRefine((place, ctx) => {
    rejectDuplicateIds(place.bookmarks, 'bookmarks', ctx);
    rejectDuplicateIds(place.pois, 'pois', ctx);
    if (place.monument === undefined) {
      place.pois.forEach((poi, index) => {
        if (poi.position.frame === 'monument') {
          ctx.addIssue({
            code: 'custom',
            message: 'a position relative to the monument needs a "monument"',
            path: ['pois', index, 'position', 'frame'],
          });
        }
      });
    }
  });

export type CameraBookmark = z.infer<typeof CameraBookmarkSchema>;
export type PlaceholderSpec = z.infer<typeof PlaceholderSpecSchema>;
export type MonumentRef = z.infer<typeof MonumentRefSchema>;
export type Poi = z.infer<typeof PoiSchema>;
export type Place = z.infer<typeof PlaceSchema>;

/** Parsing con eccezione: per il codice che riceve dati già controllati da `content:check`. */
export function parsePlace(data: unknown): Place {
  return PlaceSchema.parse(data);
}
