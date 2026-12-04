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
  Vector3,
  type BufferGeometry,
  type Material,
  type Object3D,
} from 'three';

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
 * Punto di vista iniziale: da sud-est, 22 m di altezza, verso il centro della scena.
 * Provvisorio: in M1.4 la camera avrà controlli e bookmark.
 */
export const TEST_SCENE_VIEW = {
  position: new Vector3(36, 22, 46),
  target: new Vector3(0, 4, 0),
} as const;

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
      disposeSubtree(root);
      root.removeFromParent();
    },
  };
}

/**
 * Libera geometrie e materiali di un sottoalbero. La memoria della GPU non è gestita dal
 * garbage collector di JavaScript: togliere un oggetto dalla scena non basta, va chiamato
 * `dispose()` su ciò che ha caricato sulla GPU. Vedi docs/glossary-3d.md#dispose.
 * Un `Set` evita di liberare due volte risorse condivise tra più mesh.
 */
function disposeSubtree(root: Object3D): void {
  const resources = new Set<BufferGeometry | Material>();
  root.traverse((object) => {
    if (object instanceof Mesh) {
      resources.add(object.geometry as BufferGeometry);
      const material = object.material as Material | Material[];
      for (const item of Array.isArray(material) ? material : [material]) resources.add(item);
    }
  });
  for (const resource of resources) resource.dispose();
}

/**
 * Sottosistema che mette la scena di prova nell'Engine: aggiunge il sottoalbero, imposta
 * cielo e punto di vista, e all'uscita rimette tutto com'era liberando le risorse.
 */
class TestSceneSubsystem implements Subsystem {
  readonly name = 'test-scene';
  private readonly context: EngineContext;
  private testScene: TestScene | undefined;

  constructor(context: EngineContext) {
    this.context = context;
  }

  init(): void {
    const { scene, camera } = this.context;
    this.testScene = buildTestScene();
    scene.add(this.testScene.root);
    scene.background = new Color(SKY_COLOR);

    // Posizione della camera e direzione dello sguardo: `lookAt` ruota la camera in modo
    // che guardi il punto dato. Vedi docs/glossary-3d.md#camera.
    camera.position.copy(TEST_SCENE_VIEW.position);
    camera.lookAt(TEST_SCENE_VIEW.target);
    this.context.invalidate();
  }

  dispose(): void {
    this.testScene?.dispose();
    this.testScene = undefined;
    this.context.scene.background = null;
  }
}

/** Da passare all'Engine: `new Engine({ canvas, subsystems: [testScene()] })`. */
export function testScene(): SubsystemFactory {
  return (context) => new TestSceneSubsystem(context);
}
