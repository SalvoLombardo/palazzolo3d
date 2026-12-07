import { Raycaster, Scene, Vector2, Vector3, type PerspectiveCamera } from 'three';

import { AssetManager, type AssetLoader } from '../assets/AssetManager.ts';
import { createGltfLoader, type ModelAsset } from '../assets/gltf.ts';
import type { CameraSetup, CameraView, Vec3Tuple } from '../camera/cameraView.ts';
import { CameraControlsSubsystem, type GoToOptions } from '../camera/CameraControlsSubsystem.ts';
import { GroundHeight } from '../world/groundHeight.ts';
import { applyAspect, createCamera } from '../camera/createCamera.ts';
import type { CameraAction } from '../input/actions.ts';
import { PickingSubsystem } from '../picking/PickingSubsystem.ts';
import { PoiMarkers, type PoiDescription } from '../poi/PoiMarkers.ts';
import { createRenderer } from '../rendering/createRenderer.ts';
import { DEFAULT_QUALITY_TIER, type QualityTier } from '../rendering/QualityTier.ts';
import {
  RendererSubsystem,
  type RendererFactory,
  type RendererLike,
  type RenderStats,
} from '../rendering/RendererSubsystem.ts';
import type { Viewport } from '../rendering/viewport.ts';
import { ViewportSubsystem, type SizeObserver } from '../rendering/ViewportSubsystem.ts';
import {
  browserFrameScheduler,
  documentVisibility,
  prefersReducedMotionQuery,
  resizeObserverSize,
  windowDevicePixelRatio,
} from './browser.ts';
import { frozenTimeScheduler } from './deterministic.ts';
import { EventBus } from './EventBus.ts';
import { RenderLoop, type FrameScheduler, type VisibilitySource } from './RenderLoop.ts';
import type { Subsystem } from './Subsystem.ts';
import { SubsystemGroup } from './SubsystemGroup.ts';

/** Eventi emessi dall'Engine verso chi lo usa (`app/`). Cresceranno con le milestone. */
export interface EngineEvents {
  /** Sottosistemi pronti e primo frame richiesto. */
  ready: undefined;
  /** Il canvas ha cambiato dimensioni (pixel CSS). */
  resized: Viewport;
  /**
   * Un frame è stato disegnato. `app/` lo usa per sapere quando la scena è davvero visibile
   * (es. per marcare il canvas con `data-ready` dopo il primo frame). Con il rendering on
   * demand arriva solo quando qualcosa cambia, quindi ascoltarlo costa poco.
   */
  rendered: undefined;
  /**
   * L'utente ha selezionato un punto di interesse con un clic o un tocco sul suo marcatore
   * (M4.5.1). Il motore lo evidenzia; che cosa segue (camera, elenco, annuncio) lo decide chi
   * usa il motore. Non arriva per le selezioni fatte con `selectPoi()`.
   */
  'poi:selected': { readonly id: string };
  /** Tutte le risorse sono state liberate. */
  disposed: undefined;
}

/**
 * Tutto ciò che il motore chiede al browser. Nel browser si usano le implementazioni
 * reali (`browser.ts`, `createRenderer.ts`); i test sostituiscono ciò che serve, così la
 * logica del motore si verifica in Node, senza GPU.
 */
export interface EnginePlatform {
  readonly scheduler: FrameScheduler;
  readonly visibility: VisibilitySource;
  readonly observeSize: SizeObserver;
  readonly devicePixelRatio: () => number;
  readonly prefersReducedMotion: () => boolean;
  readonly createRenderer: RendererFactory;
  /** Crea il loader dei modelli glTF (meshopt + KTX2); riceve il renderer già creato. */
  readonly createModelLoader: (renderer: RendererLike) => AssetLoader<ModelAsset>;
}

/**
 * Ciò che un sottosistema aggiuntivo può usare dell'Engine: la scena in cui aggiungere i
 * propri oggetti, la camera, la cache dei modelli, la quota del suolo e la richiesta di un
 * nuovo frame. Niente renderer né loop: restano dettagli interni.
 */
export interface EngineContext {
  readonly scene: Scene;
  readonly camera: PerspectiveCamera;
  readonly assets: AssetManager<ModelAsset>;
  /** Quota del suolo: i layer di terreno vi registrano la loro superficie (M2.4.2). */
  readonly ground: GroundHeight;
  /** Registro dei marcatori dei punti di interesse: le zone vi creano i loro (M4.5.1). */
  readonly pois: PoiMarkers;
  invalidate(): void;
}

/**
 * Crea un sottosistema dato il contesto dell'Engine. Si passa una funzione e non il
 * sottosistema già costruito perché scena e camera nascono insieme all'Engine: chi usa il
 * motore dichiara *cosa* aggiungere, l'Engine decide *quando* costruirlo.
 */
export type SubsystemFactory = (context: EngineContext) => Subsystem;

export interface EngineOptions {
  /** Il `<canvas>` in cui disegnare; le sue dimensioni visibili le decide il CSS. */
  readonly canvas: HTMLCanvasElement;
  readonly quality?: QualityTier;
  /**
   * Navigazione in orbita con inquadratura iniziale e limiti (ADR-0007). Senza, la camera
   * resta ferma dove la mettono i sottosistemi: utile per i test e per viste non interattive.
   */
  readonly camera?: CameraSetup;
  /**
   * Sottosistemi aggiuntivi, inizializzati dopo quelli di base (renderer, viewport) e
   * distrutti prima. Temporaneo: camera, input e mondo diventeranno sottosistemi interni
   * nelle prossime tappe.
   */
  readonly subsystems?: readonly SubsystemFactory[];
  /**
   * Modalità deterministica per i test (visivi ed e2e): tempo congelato (`dt` sempre 0) e
   * device pixel ratio 1, così lo stesso codice produce gli stessi pixel su ogni macchina e
   * in ogni esecuzione. Crescerà con il motore (es. adattamento della qualità disattivato).
   */
  readonly deterministic?: boolean;
  readonly platform?: Partial<EnginePlatform>;
}

type EngineState = 'created' | 'initializing' | 'running' | 'disposed';

function browserPlatform(): EnginePlatform {
  return {
    scheduler: browserFrameScheduler(),
    visibility: documentVisibility(),
    observeSize: resizeObserverSize(),
    devicePixelRatio: windowDevicePixelRatio(),
    prefersReducedMotion: prefersReducedMotionQuery(),
    createRenderer,
    createModelLoader: createGltfLoader,
  };
}

/**
 * Piattaforma effettiva: quella del browser, con le sostituzioni passate dal chiamante
 * (i test) e, in modalità deterministica, l'orologio congelato e il DPR fisso. Il tempo
 * congelato avvolge lo scheduler scelto, qualunque sia: così vale anche nei test.
 */
function resolvePlatform(options: EngineOptions): EnginePlatform {
  const platform: EnginePlatform = { ...browserPlatform(), ...options.platform };
  if (options.deterministic !== true) return platform;
  return {
    ...platform,
    scheduler: frozenTimeScheduler(platform.scheduler),
    devicePixelRatio: () => 1,
    // Niente inerzia né transizioni animate: con il tempo congelato non avanzerebbero.
    prefersReducedMotion: () => true,
  };
}

/**
 * Il punto d'ingresso del motore: possiede scena, camera, sottosistemi, render loop e bus
 * di eventi, e ne orchestra il ciclo di vita.
 *
 *   const engine = new Engine({ canvas });
 *   engine.events.on('ready', () => …);
 *   await engine.init();
 *   …
 *   engine.dispose();   // obbligatorio quando la vista 3D viene chiusa
 */
export class Engine {
  readonly events = new EventBus<EngineEvents>();
  /**
   * Radice del grafo della scena: l'albero di tutti gli oggetti 3D. Vedi
   * docs/glossary-3d.md#scene-graph. Esposta per i livelli del mondo e per i test;
   * `app/` non la manipola direttamente.
   */
  readonly scene = new Scene();
  readonly camera: PerspectiveCamera = createCamera();
  readonly quality: QualityTier;
  /**
   * Cache dei modelli glTF con conteggio dei riferimenti (ADR-0008): chi carica un modello
   * riceve un handle e lo restituisce quando non gli serve più. Si usa dopo `init()`.
   */
  readonly assets: AssetManager<ModelAsset>;
  /**
   * Quota del suolo sotto un punto, alimentata dai layer di terreno: la camera la usa per non
   * entrare nei pendii (M2.4.2).
   */
  private readonly ground = new GroundHeight();
  /** Marcatori dei punti di interesse e POI selezionato (ADR-0020). */
  private readonly poiMarkers = new PoiMarkers();
  /** Riusato a ogni tocco: niente allocazioni per gesto. */
  private readonly raycaster = new Raycaster();
  private readonly pointer = new Vector2();

  private readonly rendererSubsystem: RendererSubsystem;
  private readonly viewportSubsystem: ViewportSubsystem;
  private readonly cameraControls: CameraControlsSubsystem | undefined;
  private readonly group: SubsystemGroup;
  private readonly loop: RenderLoop;
  private state: EngineState = 'created';

  constructor(options: EngineOptions) {
    const platform = resolvePlatform(options);
    this.quality = options.quality ?? DEFAULT_QUALITY_TIER;

    this.rendererSubsystem = new RendererSubsystem({
      canvas: options.canvas,
      tier: this.quality,
      createRenderer: platform.createRenderer,
    });
    // Il loader dei modelli nasce al primo caricamento, quando il renderer esiste già.
    this.assets = new AssetManager(() =>
      platform.createModelLoader(this.rendererSubsystem.renderer),
    );
    this.viewportSubsystem = new ViewportSubsystem({
      element: options.canvas,
      tier: this.quality,
      observeSize: platform.observeSize,
      devicePixelRatio: platform.devicePixelRatio,
      onChange: this.handleViewportChange,
    });
    // L'ordine conta: il renderer deve esistere prima che il viewport gli applichi le
    // dimensioni; alla chiusura il renderer sarà l'ultimo a essere distrutto.
    this.cameraControls =
      options.camera === undefined
        ? undefined
        : new CameraControlsSubsystem({
            camera: this.camera,
            element: options.canvas,
            setup: options.camera,
            smoothMotion: () => !platform.prefersReducedMotion(),
            groundHeight: (x, z) => this.ground.heightAt(x, z),
            invalidate: () => {
              this.invalidate();
            },
          });
    // Il picking ha senso solo in una scena navigabile: con la camera configurata.
    const picking =
      options.camera === undefined
        ? undefined
        : new PickingSubsystem({
            element: options.canvas,
            pick: (x, y) => {
              this.pickPoi(x, y);
            },
          });
    const context: EngineContext = {
      scene: this.scene,
      camera: this.camera,
      assets: this.assets,
      ground: this.ground,
      pois: this.poiMarkers,
      invalidate: () => {
        this.invalidate();
      },
    };
    this.group = new SubsystemGroup([
      this.rendererSubsystem,
      this.viewportSubsystem,
      ...(this.cameraControls === undefined ? [] : [this.cameraControls]),
      ...(picking === undefined ? [] : [picking]),
      ...(options.subsystems ?? []).map((create) => create(context)),
    ]);
    this.loop = new RenderLoop({
      scheduler: platform.scheduler,
      visibility: platform.visibility,
      update: (dtSeconds) => this.group.update(dtSeconds),
      render: () => {
        this.rendererSubsystem.render(this.scene, this.camera);
        this.events.emit('rendered');
      },
    });
  }

  get isRunning(): boolean {
    return this.state === 'running';
  }

  /**
   * Getter e non confronto diretto: dopo un `await` lo stato può essere cambiato da
   * `dispose()`, ma TypeScript continuerebbe a considerarlo quello di prima dell'`await`.
   */
  private get isDisposed(): boolean {
    return this.state === 'disposed';
  }

  /** Contatori del renderer (memoria GPU, draw call), o `undefined` se non è avviato. */
  get renderStats(): RenderStats | undefined {
    return this.rendererSubsystem.stats;
  }

  /** Ultimo viewport misurato, o `undefined` se il canvas non ha ancora dimensioni. */
  get viewport(): Viewport | undefined {
    return this.viewportSubsystem.viewport;
  }

  async init(): Promise<void> {
    if (this.state !== 'created') {
      throw new Error(`Engine.init() called in state "${this.state}"`);
    }
    this.state = 'initializing';
    try {
      await this.group.init();
    } catch (error) {
      // `dispose()` durante l'avvio (l'utente ha lasciato la pagina): l'errore è solo una
      // conseguenza della chiusura voluta (es. un caricamento interrotto), non un guasto.
      if (this.isDisposed) return;
      // I sottosistemi sono già stati liberati dal gruppo; resta da chiudere il resto.
      this.dispose();
      throw error;
    }
    // dispose() durante l'inizializzazione: niente avvio, niente evento "ready".
    if (this.group.isDisposed) return;

    this.state = 'running';
    this.loop.start();
    this.events.emit('ready');
  }

  /** Quota del suolo sotto (x, z) in metri di scena, o `undefined` se lì non c'è terreno. */
  groundHeightAt(x: number, z: number): number | undefined {
    return this.ground.heightAt(x, z);
  }

  /** Inquadratura attuale (posizione e punto guardato), se la navigazione è configurata. */
  get cameraView(): CameraView | undefined {
    return this.cameraControls?.view;
  }

  /**
   * Porta la camera su un'inquadratura (es. un bookmark), con una transizione animata
   * oppure con un taglio netto se l'utente preferisce movimenti ridotti. I limiti della
   * navigazione valgono anche qui.
   */
  goTo(view: CameraView, options?: GoToOptions): void {
    if (this.cameraControls === undefined) {
      throw new Error('Engine.goTo() requires the "camera" option');
    }
    if (this.state !== 'running') {
      throw new Error(`Engine.goTo() called in state "${this.state}"`);
    }
    this.cameraControls.goTo(view, options);
  }

  /**
   * Esegue un'azione della camera (ruotare, spostarsi, zoom) prodotta da tastiera o
   * interfaccia: vedi `input/actions.ts` e `input/keyboard.ts`.
   */
  perform(action: CameraAction): void {
    if (this.cameraControls === undefined) {
      throw new Error('Engine.perform() requires the "camera" option');
    }
    if (this.state !== 'running') {
      throw new Error(`Engine.perform() called in state "${this.state}"`);
    }
    this.cameraControls.perform(action);
  }

  /** Il punto di interesse selezionato, o `undefined`. */
  get selectedPoi(): string | undefined {
    return this.poiMarkers.selected;
  }

  /**
   * Seleziona un punto di interesse (evidenzia il suo marcatore) o nessuno. Vale anche per un
   * POI la cui zona non è in scena: il marcatore comparirà già evidenziato. Non emette
   * `poi:selected`, che segnala solo le scelte fatte nella scena.
   */
  selectPoi(id: string | undefined): void {
    if (this.poiMarkers.select(id)) this.invalidate();
  }

  /** Posizione di un punto di interesse in scena, o `undefined` se la sua zona non c'è. */
  poiPosition(id: string): Vec3Tuple | undefined {
    return this.poiMarkers.positionOf(id)?.toArray();
  }

  /**
   * Dove appare un punto della scena sul canvas, in pixel CSS dall'angolo in alto a sinistra,
   * o `undefined` se è dietro la camera o il canvas non ha dimensioni. È il percorso inverso
   * del picking: proiezione con la camera (docs/glossary-3d.md#camera), poi da coordinate
   * normalizzate a pixel.
   */
  screenPosition(point: Vec3Tuple): [x: number, y: number] | undefined {
    const viewport = this.viewport;
    if (viewport === undefined) return undefined;
    this.camera.updateMatrixWorld();
    const ndc = new Vector3(...point).project(this.camera);
    // Oltre il piano lontano o dietro la camera la proiezione non corrisponde a un pixel.
    if (ndc.z > 1 || ndc.z < -1) return undefined;
    return [((ndc.x + 1) / 2) * viewport.width, ((1 - ndc.y) / 2) * viewport.height];
  }

  /** I punti di interesse in scena: per la sonda dei test e il debug. */
  describePois(): PoiDescription[] {
    return this.poiMarkers.describe();
  }

  /**
   * Il raggio dalla camera attraverso il punto toccato (coordinate normalizzate del
   * dispositivo): se colpisce un marcatore, lo seleziona e lo annuncia con `poi:selected`.
   * docs/glossary-3d.md#raycasting.
   */
  private pickPoi(ndcX: number, ndcY: number): void {
    if (this.state !== 'running') return;
    // Matrici del mondo aggiornate: il tocco può arrivare prima del frame che le calcola (una
    // zona appena entrata). Costa una visita della scena, una volta per tocco.
    this.scene.updateMatrixWorld();
    this.camera.updateMatrixWorld();
    this.pointer.set(ndcX, ndcY);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const id = this.poiMarkers.pick(this.raycaster);
    if (id === undefined) return;
    this.selectPoi(id);
    this.events.emit('poi:selected', { id });
  }

  /** Chiede di ridisegnare la scena al prossimo frame (rendering on demand). */
  invalidate(): void {
    this.loop.invalidate();
  }

  /**
   * Ferma il loop, libera i modelli in cache e distrugge i sottosistemi in ordine inverso.
   * Idempotente.
   *
   * I modelli si liberano prima dei sottosistemi: il renderer (l'ultimo a chiudersi) deve
   * essere ancora vivo quando geometrie e texture vengono tolte dalla GPU. Chi restituisce
   * un handle dopo questo punto non provoca nulla: la cache è già vuota.
   */
  dispose(): void {
    if (this.state === 'disposed') return;
    this.state = 'disposed';
    this.loop.dispose();
    try {
      this.assets.dispose();
      // Come i modelli: texture e materiali dei marcatori vanno tolti con il renderer vivo.
      this.poiMarkers.dispose();
    } finally {
      try {
        this.group.dispose();
      } finally {
        this.events.emit('disposed');
        this.events.clear();
      }
    }
  }

  private readonly handleViewportChange = (viewport: Viewport): void => {
    this.rendererSubsystem.applyViewport(viewport);
    applyAspect(this.camera, viewport.aspect);
    // I marcatori hanno una dimensione fissa in pixel: la scala dipende dall'altezza.
    this.poiMarkers.resize(viewport.height, this.camera);
    // Dopo un ridimensionamento il contenuto del canvas va ridisegnato: il browser
    // svuota il canvas quando cambiano i suoi attributi width/height.
    this.invalidate();
    this.events.emit('resized', viewport);
  };
}
