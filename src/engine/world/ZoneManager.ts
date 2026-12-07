import { Group } from 'three';

import type { AssetHandle } from '../assets/AssetManager.ts';
import type { ModelAsset } from '../assets/gltf.ts';
import type { EngineContext, SubsystemFactory } from '../core/Engine.ts';
import type { Subsystem } from '../core/Subsystem.ts';
import { placeDraped, placeSolid } from './modelLayers.ts';
import { placeMonument, type MonumentServices, type WorldMonument } from './monumentLayer.ts';
import { placePois, type WorldPoi } from '../poi/poiLayer.ts';
import { placeTerrain, type PlacedLayer } from './terrainLayer.ts';
import { ZoneStreamer, type StreamingRadii, type ZoneBounds } from './zoneStreaming.ts';

/**
 * Streaming delle zone del mondo (M2.5, ADR-0012): carica le zone vicine alla camera e
 * scarica quelle lontane, mentre ci si muove. Vedi docs/glossary-3d.md#streaming-delle-zone.
 *
 * Ogni zona ha uno stato, come in una piccola macchina a stati:
 *
 *   unloaded ──(entra nel raggio)──▶ loading ──(file arrivati)──▶ loaded
 *       ▲                               │                           │
 *       └──(file arrivati, ma la zona   │                           │
 *           non serve più: annullata)───┘                           │
 *       └────────────────(oltre il raggio di scaricamento)──────────┘
 *
 * Un download già partito non si può interrompere (l'AssetManager lo condivide con chiunque
 * chieda lo stesso file). "Annullare" vuol dire quindi: quando i file arrivano e la zona non
 * serve più, si restituiscono subito alla cache senza metterli in scena. Se invece la camera
 * torna indietro prima dell'arrivo, si usa lo stesso download: nessuna richiesta doppia.
 *
 * Il motore non sa nulla di Palazzolo: zone, file e raggi arrivano da chi lo usa (`app/`).
 */

/**
 * Come il motore tratta un layer (M3.6): `terrain` va anche nella quota del suolo (M2.4.2),
 * `solid` si disegna così com'è, `draped` è una superficie posata su un'altra (polygon
 * offset, vedi `modelLayers.ts`). Il motore non sa che cosa contengano i file.
 */
export type ZoneLayerKind = 'terrain' | 'solid' | 'draped';

export interface ZoneLayerSource {
  readonly kind: ZoneLayerKind;
  /** Nome dell'oggetto in scena (`terrain`, `buildings`…): per i test e il debug. */
  readonly name: string;
  /** Indirizzo completo del GLB: il motore non conosce la struttura del sito. */
  readonly url: string;
}

/** Una zona del mondo con i file dei suoi layer. */
export interface WorldZone {
  readonly id: string;
  /** Scatola che contiene la zona, in coordinate di scena: decide quando caricarla. */
  readonly bounds: ZoneBounds;
  /** I layer della zona; la zona è in scena quando sono arrivati tutti. */
  readonly layers: readonly ZoneLayerSource[];
  /**
   * I monumenti della zona (M4.3, M4.4): il segnaposto, generato in memoria, e se esiste il
   * modello GLB che lo sostituisce. Vanno in scena con la zona, dopo i layer, perché si
   * posano sul terreno.
   */
  readonly monuments?: readonly WorldMonument[] | undefined;
  /**
   * I punti di interesse della zona (M4.5.1): marcatori sopra i monumenti o sulla mappa, in
   * scena con la zona, dopo il terreno su cui si appoggiano.
   */
  readonly pois?: readonly WorldPoi[] | undefined;
}

/** Cosa succede alle zone: per l'interfaccia (annunci, pannello di debug) e per i test. */
export type ZoneEvent =
  | { readonly type: 'loading' | 'loaded' | 'cancelled' | 'unloaded'; readonly zoneId: string }
  | { readonly type: 'failed'; readonly zoneId: string; readonly error: unknown }
  /** Il modello di un monumento non si è caricato: resta il segnaposto, la zona è in scena. */
  | {
      readonly type: 'model-failed';
      readonly zoneId: string;
      readonly monumentId: string;
      readonly error: unknown;
    };

export interface ZoneManagerOptions {
  readonly zones: readonly WorldZone[];
  readonly radii: StreamingRadii;
  /** Chiamata a ogni cambio di stato di una zona. */
  readonly onEvent?: ((event: ZoneEvent) => void) | undefined;
}

type ZoneStatus = 'unloaded' | 'loading' | 'loaded' | 'failed';

interface ZoneSlot {
  readonly zone: WorldZone;
  /** La camera è abbastanza vicina perché la zona serva (deciso dallo `ZoneStreamer`). */
  wanted: boolean;
  status: ZoneStatus;
  /** Il caricamento in corso: si conclude sempre, senza mai rifiutare. */
  pending: Promise<void> | undefined;
  /** Con la zona in scena: il nodo che la contiene, i suoi layer e gli handle dei file. */
  node: Group | undefined;
  layers: PlacedLayer[];
  handles: AssetHandle<ModelAsset>[];
  /** L'ultimo errore di caricamento, per far fallire l'avvio se la zona era fra le iniziali. */
  error: unknown;
  /** Con la zona in scena: si risolve quando i modelli dei monumenti sono arrivati (o no). */
  monumentsSettled: Promise<void> | undefined;
}

class ZoneManagerSubsystem implements Subsystem {
  readonly name = 'zones';
  private readonly context: EngineContext;
  private readonly options: ZoneManagerOptions;
  private readonly streamer: ZoneStreamer;
  private readonly slots: Map<string, ZoneSlot>;
  /** Nodo che raccoglie le zone: un solo `remove` per togliere il mondo. */
  private readonly root = new Group();
  private started = false;
  private disposed = false;

  constructor(context: EngineContext, options: ZoneManagerOptions) {
    this.context = context;
    this.options = options;
    this.streamer = new ZoneStreamer(options.zones, options.radii);
    this.slots = new Map(
      options.zones.map((zone) => [
        zone.id,
        {
          zone,
          wanted: false,
          status: 'unloaded',
          pending: undefined,
          node: undefined,
          layers: [],
          handles: [],
          error: undefined,
          monumentsSettled: undefined,
        },
      ]),
    );
    if (this.slots.size !== options.zones.length) throw new Error('Duplicate zone ids');
    this.root.name = 'world';
  }

  /**
   * Carica le zone vicine alla posizione iniziale della camera (già impostata dai controlli,
   * che si inizializzano prima) e si dichiara pronto solo quando sono in scena, con i modelli
   * dei loro monumenti (M4.4): il primo frame mostra già il mondo completo, senza un
   * segnaposto che poco dopo cambia (e i test visivi vedono sempre la stessa scena). Se una di
   * queste zone non si carica, l'avvio fallisce; un modello che non si carica no, resta il
   * segnaposto. Le zone caricate dopo mostrano subito il segnaposto e poi il modello.
   */
  async init(): Promise<void> {
    if (this.isDisposed()) return;
    this.context.scene.add(this.root);
    this.started = true;
    this.applyChanges();
    const initial = [...this.slots.values()].filter((slot) => slot.wanted);
    await Promise.all(initial.flatMap((slot) => slot.pending ?? []));
    const failed = initial.find((slot) => slot.status === 'failed');
    if (failed !== undefined && !this.isDisposed()) throw failed.error;
    await Promise.all(initial.flatMap((slot) => slot.monumentsSettled ?? []));
  }

  /**
   * A ogni frame: la camera si è mossa? Il calcolo costa una distanza per zona e nessuna
   * allocazione se nulla cambia. Restituisce sempre `false`: i caricamenti non animano, e
   * quando finiscono chiedono loro un nuovo frame.
   */
  update(): boolean {
    if (this.started && !this.disposed) this.applyChanges();
    return false;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    // I caricamenti ancora in corso restituiranno i file appena arrivano (vedi `load`).
    for (const slot of this.slots.values()) this.unmount(slot);
    this.root.removeFromParent();
  }

  /** Metodo e non lettura del campo: dopo un `await` il sottosistema può essere stato chiuso. */
  private isDisposed(): boolean {
    return this.disposed;
  }

  private applyChanges(): void {
    for (const { zoneId, wanted } of this.streamer.update(this.context.camera.position)) {
      const slot = this.slots.get(zoneId);
      if (slot === undefined) continue;
      slot.wanted = wanted;
      this.reconcile(slot);
    }
  }

  /** Porta la zona verso lo stato che serve, partendo da quello in cui si trova. */
  private reconcile(slot: ZoneSlot): void {
    if (slot.wanted && slot.status === 'unloaded') {
      slot.pending = this.load(slot);
    } else if (!slot.wanted && slot.status === 'loaded') {
      this.unmount(slot);
      slot.status = 'unloaded';
      this.emit({ type: 'unloaded', zoneId: slot.zone.id });
      this.context.invalidate();
    } else if (!slot.wanted && slot.status === 'failed') {
      // Si riproverà solo al prossimo ingresso, non a ogni frame.
      slot.status = 'unloaded';
    }
    // `loading`: decide l'arrivo dei file (vedi `load`).
  }

  private async load(slot: ZoneSlot): Promise<void> {
    const { id, layers } = slot.zone;
    slot.status = 'loading';
    this.emit({ type: 'loading', zoneId: id });
    // I file della zona si scaricano in parallelo. `allSettled` aspetta anche quelli che
    // arrivano dopo un errore: così ogni handle ottenuto viene restituito, nessuno si perde.
    const results = await Promise.allSettled(
      layers.map((layer) => this.context.assets.acquire(layer.url)),
    );
    slot.pending = undefined;
    const handles = results.flatMap((result) =>
      result.status === 'fulfilled' ? [result.value] : [],
    );
    const failure = results.find((result) => result.status === 'rejected');
    if (failure !== undefined) {
      for (const handle of handles) handle.release();
      if (this.isDisposed()) return;
      const error: unknown = failure.reason;
      slot.status = slot.wanted ? 'failed' : 'unloaded';
      slot.error = error;
      this.emit({ type: 'failed', zoneId: id, error });
      return;
    }

    if (this.isDisposed()) {
      for (const handle of handles) handle.release();
      return;
    }
    if (!slot.wanted) {
      // Annullata: la camera si è allontanata mentre i file arrivavano.
      for (const handle of handles) handle.release();
      slot.status = 'unloaded';
      this.emit({ type: 'cancelled', zoneId: id });
      return;
    }
    this.mount(slot, handles);
    slot.status = 'loaded';
    this.emit({ type: 'loaded', zoneId: id });
    this.context.invalidate();
  }

  /**
   * `handles` è nello stesso ordine dei layer della zona. Prima i layer, nel loro ordine (il
   * terreno registra la quota del suolo), poi i monumenti, che su quella quota si posano.
   */
  private mount(slot: ZoneSlot, handles: AssetHandle<ModelAsset>[]): void {
    const node = new Group();
    node.name = `zone-${slot.zone.id}`;
    const placed = slot.zone.layers.flatMap((layer, index) => {
      const handle = handles[index];
      if (handle === undefined) return [];
      return [this.place(layer, handle.asset)];
    });
    const services: MonumentServices = {
      ground: this.context.ground,
      assets: this.context.assets,
      invalidate: () => {
        this.context.invalidate();
      },
    };
    const monuments = (slot.zone.monuments ?? []).map((monument) => {
      const placedMonument = placeMonument(monument, services);
      placed.push(placedMonument);
      return placedMonument.settled.then((outcome) => {
        if (outcome.status === 'failed' && !this.isDisposed()) {
          this.emit({
            type: 'model-failed',
            zoneId: slot.zone.id,
            monumentId: monument.id,
            error: outcome.error,
          });
        }
      });
    });
    slot.monumentsSettled = Promise.all(monuments).then(() => undefined);
    const pois = slot.zone.pois ?? [];
    if (pois.length > 0) placed.push(placePois(pois, this.context.pois, this.context.ground));
    for (const layer of placed) node.add(layer.object);
    this.root.add(node);
    slot.node = node;
    slot.layers = placed;
    slot.handles = handles;
  }

  private place(layer: ZoneLayerSource, asset: ModelAsset): PlacedLayer {
    switch (layer.kind) {
      case 'terrain':
        return placeTerrain(asset, this.context.ground, layer.name);
      case 'solid':
        return placeSolid(asset, layer.name);
      case 'draped':
        return placeDraped(asset, layer.name);
    }
  }

  /** Toglie la zona dalla scena e restituisce i file alla cache. Nessun effetto se non c'è. */
  private unmount(slot: ZoneSlot): void {
    for (const layer of slot.layers) layer.dispose();
    for (const handle of slot.handles) handle.release();
    slot.node?.removeFromParent();
    slot.node = undefined;
    slot.layers = [];
    slot.handles = [];
    slot.monumentsSettled = undefined;
  }

  private emit(event: ZoneEvent): void {
    this.options.onEvent?.(event);
  }
}

/** Da passare all'Engine: `subsystems: [environment(settings), zoneManager({ zones, radii })]`. */
export function zoneManager(options: ZoneManagerOptions): SubsystemFactory {
  return (context) => new ZoneManagerSubsystem(context, options);
}
