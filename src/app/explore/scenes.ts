import {
  environment,
  TEST_SCENE_BOOKMARKS,
  TEST_SCENE_CAMERA,
  TEST_SCENE_MONUMENTS,
  testScene,
  zoneManager,
  type CameraSetup,
  type CameraView,
  type StreamingRadii,
  type SubsystemFactory,
  type Vec3Tuple,
  utmToScene,
  type WorldMonument,
  type WorldPoi,
  type WorldZone,
  type ZoneEvent,
  type ZoneLayerKind,
} from '../../engine';
// Il manifest del mondo, generato dalla pipeline (ADR-0011). Importarlo invece di scaricarlo
// lo mette nel chunk del viewer (2 KB): niente richiesta in più, e soprattutto nessun JSON da
// convalidare nel browser. La convalida con Zod avviene in build (pagina Esplora) e nei test.
import worldManifest from '../../../public/world/manifest.json';
// I modelli 3D di `public/models/`, elencati dalla build (plugin `assetManifestPlugin`,
// ADR-0019): il viewer sa quali esistono senza chiederlo al server.
import assetManifest from 'virtual:palazzolo/asset-manifest';
import type { Place } from '../../content/schema/place.ts';
import { PALAZZOLO_ATMOSPHERE } from './atmosphere.ts';
import type { SceneId } from './options.ts';
import { PLACES } from './places.ts';
import { poiId } from './poiId.ts';
import { tourPlaces, type TourPlace } from './tour.ts';

/** I pulsanti della pagina (`data-bookmark="…"`): ogni scena ha le stesse inquadrature. */
export type BookmarkId = 'overview' | 'north';
export type Bookmarks = Readonly<Record<BookmarkId, CameraView>>;

/** Ciò che serve per avviare l'Engine su una scena: inquadrature, limiti e sottosistemi. */
export interface ExploreScene {
  readonly camera: CameraSetup;
  readonly bookmarks: Bookmarks;
  readonly subsystems: readonly SubsystemFactory[];
  /** Le tappe del percorso di visita (M4.5): i luoghi del mondo, nessuna nella scena di prova. */
  readonly places: readonly TourPlace[];
}

/**
 * Inquadrature del mondo vero, in coordinate di scena (metri; X = Est, Z = Sud, ADR-0003).
 * Le quote dei bersagli sono quelle del terreno al centro delle zone. Arriveranno dai
 * contenuti dei luoghi con M4; per ora sono dati del viewer.
 *
 * - `overview`: tutta l'area delle tre zone vista dall'alto, da sud-est, a circa 25° dalla
 *   verticale e 950 m di distanza: è la "vista dall'alto" dei test visivi;
 * - `north`: da sopra Piazza del Popolo verso Piazza San Paolo, che sta circa 300 m più a
 *   nord, a circa 65° dalla verticale. Se il nord fosse dalla parte sbagliata, la piazza non
 *   sarebbe al centro.
 */
export const WORLD_BOOKMARKS = {
  overview: { position: [55, 871, 196], target: [-229, 10, -88] },
  north: { position: [-10, 220, 110], target: [-139, 7, -318] },
} as const satisfies Bookmarks;

/**
 * Limiti della navigazione sul terreno: da 15 a 1200 m dal bersaglio, mai sotto i 10° sopra
 * l'orizzonte, bersaglio entro 420 m dal centro dell'area delle zone. Che la camera non entri
 * nei pendii lo garantisce il motore con la quota del suolo (M2.4.2).
 */
export const WORLD_CAMERA: CameraSetup = {
  view: WORLD_BOOKMARKS.overview,
  constraints: {
    minDistance: 15,
    maxDistance: 1200,
    maxPolarAngleDeg: 80,
    bounds: { center: [-229, 10, -128], radius: 420 },
  },
};

/**
 * Raggi dello streaming delle zone (ADR-0012), misurati dalla camera alla scatola di ogni
 * zona. Scelti perché in ogni inquadratura prevista (i bookmark, la navigazione normale)
 * tutte le zone siano caricate: la più lontana dalla vista d'insieme è a circa 960 m. Si
 * scarica solo allontanandosi molto, ai margini della navigazione; i 200 m di differenza
 * sono la fascia d'isteresi.
 */
export const WORLD_STREAMING: StreamingRadii = { loadRadius: 1100, unloadRadius: 1300 };

interface LayerFile {
  readonly file: string;
  readonly sha256: string;
}

/** La parte del manifest che serve alle zone: la forma completa è `WorldManifestSchema`. */
export interface ZonesManifest {
  /** Il punto UTM che è l'origine della scena (ADR-0003): per convertire i contenuti. */
  readonly origin: {
    readonly easting: number;
    readonly northing: number;
    readonly elevation: number;
  };
  readonly zones: readonly {
    readonly id: string;
    readonly bounds: { readonly min: readonly number[]; readonly max: readonly number[] };
    readonly layers: {
      readonly terrain: LayerFile;
      readonly buildings?: LayerFile | undefined;
      readonly roads?: LayerFile | undefined;
    };
  }[];
}

/**
 * Come il motore tratta ogni layer del manifest (M3.6): il terreno alimenta la quota del
 * suolo, gli edifici sono solidi, le strade sono drappeggiate sul terreno (polygon offset).
 * L'ordine è quello di disegno, e quello in cui compaiono nella scena.
 */
const LAYER_KINDS = [
  ['terrain', 'terrain'],
  ['roads', 'draped'],
  ['buildings', 'solid'],
] as const satisfies readonly (readonly [
  keyof ZonesManifest['zones'][number]['layers'],
  ZoneLayerKind,
])[];

/** La parte del manifest dei modelli che serve al viewer (`AssetManifest` in scripts/lib). */
export interface ModelsManifest {
  readonly models: Readonly<Record<string, { readonly file: string; readonly sha256: string }>>;
}

/**
 * L'indirizzo del modello di un monumento, se il GLB esiste; altrimenti `undefined` e il
 * motore mostra il segnaposto. Come per i file del mondo, l'impronta entra nell'URL.
 */
export function modelUrl(
  assetId: string,
  models: ModelsManifest,
  baseUrl: string,
): string | undefined {
  const model = models.models[assetId];
  return model && `${baseUrl}${model.file}?v=${model.sha256.slice(0, 16)}`;
}

/**
 * Le zone del manifest come zone del motore. I file stanno accanto al manifest (`world/`);
 * l'impronta del contenuto entra nell'URL (`?v=…`): quando la pipeline rigenera un GLB
 * l'indirizzo cambia, e nessuna cache può servire la versione vecchia.
 *
 * I monumenti dei luoghi (M4.3) vanno nella zona del loro luogo, con l'ancoraggio convertito
 * da UTM a coordinate di scena con l'origine del manifest: la stessa con cui la pipeline ha
 * generato terreno ed edifici. Un monumento con il suo GLB in `public/models/` riceve
 * l'indirizzo del modello (M4.4). Anche i punti di interesse dei luoghi vanno nella zona del
 * luogo (M4.5), con un identificativo unico nel mondo (`poiId`).
 */
export function worldZones(
  manifest: ZonesManifest,
  baseUrl: string,
  places: readonly Place[] = [],
  models: ModelsManifest = { models: {} },
): WorldZone[] {
  const known = new Set(manifest.zones.map((zone) => zone.id));
  for (const place of places) {
    if (!known.has(place.zone)) {
      throw new Error(
        `Place "${place.slug}" is in zone "${place.zone}", not in the world manifest`,
      );
    }
  }
  return manifest.zones.map(({ id, bounds, layers }) => ({
    id,
    bounds: { min: vec3(bounds.min), max: vec3(bounds.max) },
    layers: LAYER_KINDS.flatMap(([name, kind]) => {
      const layer = layers[name];
      if (layer === undefined) return [];
      return [{ kind, name, url: `${baseUrl}world/${layer.file}?v=${layer.sha256.slice(0, 16)}` }];
    }),
    monuments: places.flatMap((place) =>
      place.zone === id && place.monument !== undefined
        ? [
            {
              ...worldMonument(place.monument, manifest.origin),
              modelUrl: modelUrl(place.monument.assetId, models, baseUrl),
            },
          ]
        : [],
    ),
    pois: places.flatMap((place) => (place.zone === id ? worldPois(place, manifest.origin) : [])),
  }));
}

/** Un punto UTM come ancoraggio (x, z) di scena, con l'origine del manifest. */
function sceneAnchor(
  point: { readonly easting: number; readonly northing: number },
  origin: ZonesManifest['origin'],
): [x: number, z: number] {
  const [x, , z] = utmToScene(origin, { ...point, elevation: origin.elevation });
  return [x, z];
}

/**
 * I punti di interesse di un luogo come li vuole il motore. Un dettaglio del monumento ha il
 * riferimento del monumento (ancoraggio e azimut); un punto sulla mappa ha il proprio
 * ancoraggio, senza rotazione, e l'altezza sopra il suolo come spostamento verso l'alto.
 */
function worldPois(place: Place, origin: ZonesManifest['origin']): WorldPoi[] {
  return place.pois.map((poi) => {
    const id = poiId(place.slug, poi.id);
    const { position } = poi;
    if (position.frame === 'map') {
      return {
        id,
        anchor: sceneAnchor(position.point, origin),
        headingDeg: 0,
        offset: [0, position.heightAboveGround, 0],
      };
    }
    // Lo schema garantisce il monumento quando un POI è riferito a esso.
    const { monument } = place;
    if (monument === undefined) throw new Error(`POI "${id}" refers to a missing monument`);
    return {
      id,
      anchor: sceneAnchor(monument.anchor, origin),
      headingDeg: monument.headingDeg,
      offset: position.offset,
    };
  });
}

/** Il monumento di un luogo come lo vuole il motore: in coordinate di scena. */
function worldMonument(
  monument: NonNullable<Place['monument']>,
  origin: ZonesManifest['origin'],
): WorldMonument {
  return {
    id: monument.assetId,
    anchor: sceneAnchor(monument.anchor, origin),
    headingDeg: monument.headingDeg,
    placeholder: monument.placeholder,
  };
}

/**
 * Tre numeri come punto. Dal JSON importato TypeScript vede array di lunghezza qualunque:
 * invece di forzare il tipo con un cast, lo si verifica (Zod l'ha già fatto in build).
 */
function vec3(values: readonly number[]): Vec3Tuple {
  const [x, y, z] = values;
  if (values.length !== 3 || x === undefined || y === undefined || z === undefined) {
    throw new Error(`Expected 3 coordinates, got ${String(values.length)}`);
  }
  return [x, y, z];
}

/**
 * La scena da mostrare. Il mondo vero è la scena normale, con le zone caricate e scaricate
 * secondo la posizione della camera (`onZoneEvent` riceve ogni cambiamento); quella di prova (`?scene=test`)
 * resta per gli e2e che collaudano il motore su una geometria nota: limiti della camera,
 * modello compresso con meshopt e KTX2, memoria.
 */
export function exploreScene(
  id: SceneId,
  baseUrl: string,
  onZoneEvent?: (event: ZoneEvent) => void,
): ExploreScene {
  if (id === 'test') {
    return {
      camera: TEST_SCENE_CAMERA,
      bookmarks: TEST_SCENE_BOOKMARKS,
      // Il pilastro di prova (M1.6, generato da `scripts/build-test-model.ts`) è il modello del
      // monumento `test-pillar`: lo stesso percorso dei modelli veri (M4.4).
      subsystems: [
        environment(PALAZZOLO_ATMOSPHERE),
        testScene({
          monuments: TEST_SCENE_MONUMENTS.map((monument) => ({
            ...monument,
            modelUrl: modelUrl(monument.id, assetManifest, baseUrl),
          })),
        }),
      ],
      places: [],
    };
  }
  return {
    camera: WORLD_CAMERA,
    bookmarks: WORLD_BOOKMARKS,
    places: tourPlaces(PLACES),
    subsystems: [
      environment(PALAZZOLO_ATMOSPHERE),
      zoneManager({
        zones: worldZones(worldManifest, baseUrl, PLACES, assetManifest),
        radii: WORLD_STREAMING,
        onEvent: onZoneEvent,
      }),
    ],
  };
}
