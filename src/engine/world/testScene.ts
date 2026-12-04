import {
  BoxGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  SphereGeometry,
  type BufferGeometry,
  type Object3D,
} from 'three';

import type { AssetHandle } from '../assets/AssetManager.ts';
import { disposeObjectTree } from '../assets/disposeObject.ts';
import { instantiateModel, type ModelAsset } from '../assets/gltf.ts';
import type { CameraSetup, CameraView } from '../camera/cameraView.ts';
import type { EngineContext, SubsystemFactory } from '../core/Engine.ts';
import type { Subsystem } from '../core/Subsystem.ts';

/**
 * Scena di prova del motore (M1.3): un piano, due luci e alcuni solidi semplici.
 *
 * Non è un luogo di Palazzolo: serve a vedere e a collaudare la catena di rendering
 * (renderer, camera, luci, materiali, resize, test visivi) prima che arrivino i dati veri
 * (terreno in M2, edifici in M3). Usa le stesse convenzioni del mondo reale: 1 unità =
 * 1 metro, X = Est, Y = su, Z = Sud (ADR-0003), così un errore di orientamento si vede
 * già qui.
 */

/** Colore del cielo dietro la scena. */
const SKY_COLOR = '#bcd4e6';

/**
 * Inquadrature della scena di prova (bookmark), come dati: in futuro arriveranno dai
 * contenuti dei luoghi. Il bersaglio sta a terra (y = 0): con i limiti della navigazione
 * la camera resta così sempre sopra il suolo.
 */
export const TEST_SCENE_BOOKMARKS = {
  /** Vista d'insieme da sud-est, a 25 m di altezza. */
  overview: { position: [36, 25, 46], target: [0, 0, 0] },
  /** Primo piano del cono che indica il nord, visto da sud-ovest. */
  north: { position: [-10, 8, -14], target: [0, 0, -30] },
} as const satisfies Record<string, CameraView>;

/**
 * Inquadratura iniziale e limiti della navigazione: da 8 a 140 m dal bersaglio, mai sotto
 * i 5° sopra l'orizzonte (85° dalla verticale), bersaglio entro 45 m dal centro.
 */
export const TEST_SCENE_CAMERA: CameraSetup = {
  view: TEST_SCENE_BOOKMARKS.overview,
  constraints: {
    minDistance: 8,
    maxDistance: 140,
    maxPolarAngleDeg: 85,
    bounds: { center: [0, 0, 0], radius: 45 },
  },
};

/** Il sottoalbero della scena di prova e la funzione che ne libera le risorse GPU. */
export interface TestScene {
  readonly root: Group;
  dispose(): void;
}

/**
 * Mesh = geometria (la forma) + materiale (come la superficie risponde alla luce).
 * Vedi docs/glossary-3d.md#mesh-geometria-materiale.
 *
 * `MeshStandardMaterial` è il materiale PBR di Three.js (lo stesso modello dei file glTF):
 * si descrive la superficie con parametri fisici, colore e rugosità, e la luce si comporta
 * in modo plausibile con qualunque illuminazione. Vedi docs/glossary-3d.md#materiali-pbr.
 * `roughness` alta = superficie opaca, come la pietra calcarea; `metalness` 0 = non metallo.
 */
function solid(name: string, geometry: BufferGeometry, color: string, roughness = 0.9): Mesh {
  const mesh = new Mesh(geometry, new MeshStandardMaterial({ color, roughness, metalness: 0 }));
  mesh.name = name;
  return mesh;
}

export function buildTestScene(): TestScene {
  // Un `Group` è un nodo vuoto del grafo della scena: raccoglie i figli in un sottoalbero
  // che si aggiunge e si toglie in un colpo solo. Vedi docs/glossary-3d.md#scene-graph.
  const root = new Group();
  root.name = 'test-scene';

  // Il suolo: un piano di 120 × 120 m. `PlaneGeometry` nasce verticale (nel piano XY,
  // rivolto verso +Z); ruotarlo di −90° attorno a X lo stende a terra con la faccia verso
  // l'alto (+Y). È una trasformazione: rotazione espressa in radianti, relativa al genitore.
  // Vedi docs/glossary-3d.md#trasformazioni.
  const ground = solid('ground', new PlaneGeometry(120, 120), '#c9b994', 1);
  ground.rotation.x = -Math.PI / 2;

  // Le geometrie di Three.js sono centrate nell'origine: per appoggiare un solido al suolo
  // lo si alza di metà della sua altezza. Le posizioni sono in metri (X Est, Z Sud).
  const block = solid('block', new BoxGeometry(14, 10, 9), '#e3d2b0');
  block.position.set(-14, 5, 2);

  const column = solid('column', new CylinderGeometry(1.4, 1.6, 14, 32), '#d8c7a3');
  column.position.set(8, 7, -8);

  // Una cupola: la metà superiore di una sfera (angolo verticale da 0 a 90°). La sua base è
  // già all'altezza dell'origine, quindi resta a quota 0.
  const dome = solid(
    'dome',
    new SphereGeometry(5, 48, 16, 0, Math.PI * 2, 0, Math.PI / 2),
    '#b8865b',
    0.7,
  );
  dome.position.set(14, 0, 10);

  // Un cono rosso a nord (−Z, ADR-0003): se in un'inquadratura il nord non è dove ci si
  // aspetta, l'errore di orientamento salta all'occhio.
  const northMarker = solid('north-marker', new ConeGeometry(2, 6, 32), '#a63d2f', 0.6);
  northMarker.position.set(0, 3, -30);

  // Luci. Vedi docs/glossary-3d.md#luci.
  // Emisferica: luce diffusa che arriva dal cielo (azzurra) e rimbalza dal suolo (calda);
  // non ha direzione né ombre ed è quasi gratuita: impedisce che le facce in ombra siano nere.
  const skyLight = new HemisphereLight('#dfeaf5', '#8c7b5a', 1.6);

  // Direzionale: il sole, con raggi paralleli. Conta solo la direzione, da `position` verso
  // il bersaglio (l'origine): qui da sud-ovest (+Z è Sud, −X è Ovest) e alto sull'orizzonte.
  // Le ombre arriveranno con la configurazione per livello di qualità (M5).
  const sun = new DirectionalLight('#fff4e0', 2.4);
  sun.position.set(-40, 70, 35);

  root.add(ground, block, column, dome, northMarker, skyLight, sun);

  return {
    root,
    dispose: () => {
      disposeObjectTree(root);
      root.removeFromParent();
    },
  };
}

/** Dove sta il modello di prova: a sud del centro, ben visibile nell'inquadratura d'insieme. */
const TEST_MODEL_POSITION = [-4, 0, 16] as const;

export interface TestSceneOptions {
  /**
   * URL di un modello GLB da mettere in scena (il pilastro di prova, M1.6). Lo decide chi
   * usa il motore: il motore non conosce gli indirizzi del sito.
   */
  readonly modelUrl?: string;
}

/**
 * Sottosistema che mette la scena di prova nell'Engine: aggiunge il sottoalbero e il cielo,
 * e all'uscita rimette tutto com'era liberando le risorse. L'inquadratura non è affar suo:
 * la decidono i controlli della camera (`TEST_SCENE_CAMERA`, ADR-0007).
 */
class TestSceneSubsystem implements Subsystem {
  readonly name = 'test-scene';
  private readonly context: EngineContext;
  private readonly options: TestSceneOptions;
  private testScene: TestScene | undefined;
  private model:
    { readonly handle: AssetHandle<ModelAsset>; readonly instance: Object3D } | undefined;
  private disposed = false;

  constructor(context: EngineContext, options: TestSceneOptions) {
    this.context = context;
    this.options = options;
  }

  async init(): Promise<void> {
    const { scene } = this.context;
    this.testScene = buildTestScene();
    scene.add(this.testScene.root);
    scene.background = new Color(SKY_COLOR);
    this.context.invalidate();

    if (this.options.modelUrl === undefined) return;
    // L'avvio aspetta il modello: la scena è "pronta" solo quando è completa (i test visivi
    // e, da M1.8, la schermata di caricamento contano su questo).
    const handle = await this.context.assets.acquire(this.options.modelUrl);
    if (this.disposed) {
      handle.release();
      return;
    }
    // Una copia del modello in cache: nodi propri, geometrie e texture condivise.
    const instance = instantiateModel(handle.asset);
    instance.position.set(...TEST_MODEL_POSITION);
    this.testScene.root.add(instance);
    this.model = { handle, instance };
    this.context.invalidate();
  }

  dispose(): void {
    this.disposed = true;
    // Prima il modello: le sue risorse sono condivise con la cache e le libera l'AssetManager.
    // Se restasse nel sottoalbero, `disposeObjectTree` le distruggerebbe per tutti.
    this.model?.instance.removeFromParent();
    this.model?.handle.release();
    this.model = undefined;
    this.testScene?.dispose();
    this.testScene = undefined;
    this.context.scene.background = null;
  }
}

/**
 * Da passare all'Engine:
 * `new Engine({ canvas, camera: TEST_SCENE_CAMERA, subsystems: [testScene({ modelUrl })] })`.
 */
export function testScene(options: TestSceneOptions = {}): SubsystemFactory {
  return (context) => new TestSceneSubsystem(context, options);
}
