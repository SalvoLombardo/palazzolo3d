import {
  environment,
  TEST_SCENE_BOOKMARKS,
  TEST_SCENE_CAMERA,
  terrainLayer,
  testScene,
  type CameraSetup,
  type CameraView,
  type SubsystemFactory,
  type TerrainTile,
} from '../../engine';
// Il manifest del mondo, generato dalla pipeline (ADR-0011). Importarlo invece di scaricarlo
// lo mette nel chunk del viewer (2 KB): niente richiesta in più, e soprattutto nessun JSON da
// convalidare nel browser. La convalida con Zod avviene in build (pagina Esplora) e nei test.
import worldManifest from '../../../public/world/manifest.json';
import type { SceneId } from './options.ts';

/** I pulsanti della pagina (`data-bookmark="…"`): ogni scena ha le stesse inquadrature. */
export type BookmarkId = 'overview' | 'north';
export type Bookmarks = Readonly<Record<BookmarkId, CameraView>>;

/** Ciò che serve per avviare l'Engine su una scena: inquadrature, limiti e sottosistemi. */
export interface ExploreScene {
  readonly camera: CameraSetup;
  readonly bookmarks: Bookmarks;
  readonly subsystems: readonly SubsystemFactory[];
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
 * nei pendii lo garantirà il campionamento della quota (M2.4.2).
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

/** La parte del manifest che serve al terreno: la forma completa è `WorldManifestSchema`. */
export interface TerrainManifest {
  readonly zones: readonly {
    readonly id: string;
    readonly layers: { readonly terrain: { readonly file: string; readonly sha256: string } };
  }[];
}

/**
 * Le zone del manifest come pezzi di terreno per il motore. I file stanno accanto al
 * manifest (`world/`); l'impronta del contenuto entra nell'URL (`?v=…`): quando la pipeline
 * rigenera un GLB l'indirizzo cambia, e nessuna cache può servire la versione vecchia.
 */
export function terrainTiles(manifest: TerrainManifest, baseUrl: string): TerrainTile[] {
  return manifest.zones.map((zone) => {
    const { file, sha256 } = zone.layers.terrain;
    return { id: zone.id, url: `${baseUrl}world/${file}?v=${sha256.slice(0, 16)}` };
  });
}

/**
 * La scena da mostrare. Il mondo vero è la scena normale; quella di prova (`?scene=test`)
 * resta per gli e2e che collaudano il motore su una geometria nota: limiti della camera,
 * modello compresso con meshopt e KTX2, memoria.
 */
export function exploreScene(id: SceneId, baseUrl: string): ExploreScene {
  if (id === 'test') {
    return {
      camera: TEST_SCENE_CAMERA,
      bookmarks: TEST_SCENE_BOOKMARKS,
      // Il pilastro di prova (M1.6), generato da `scripts/build-test-model.ts`.
      subsystems: [environment(), testScene({ modelUrl: `${baseUrl}models/test-pillar.glb` })],
    };
  }
  return {
    camera: WORLD_CAMERA,
    bookmarks: WORLD_BOOKMARKS,
    subsystems: [environment(), terrainLayer({ tiles: terrainTiles(worldManifest, baseUrl) })],
  };
}
