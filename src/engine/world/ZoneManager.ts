import { Group } from 'three';

import type { AssetHandle } from '../assets/AssetManager.ts';
import type { ModelAsset } from '../assets/gltf.ts';
import type { EngineContext, SubsystemFactory } from '../core/Engine.ts';
import type { Subsystem } from '../core/Subsystem.ts';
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

/** Una zona del mondo con i file dei suoi layer (per ora solo il terreno). */
export interface WorldZone {
  readonly id: string;
  /** Scatola che contiene la zona, in coordinate di scena: decide quando caricarla. */
  readonly bounds: ZoneBounds;
  /** Indirizzo completo del GLB del terreno: il motore non conosce la struttura del sito. */
  readonly terrainUrl: string;
}

/** Cosa succede alle zone: per l'interfaccia (annunci, pannello di debug) e per i test. */
export type ZoneEvent =
  | { readonly type: 'loading' | 'loaded' | 'cancelled' | 'unloaded'; readonly zoneId: string }
  | { readonly type: 'failed'; readonly zoneId: string; readonly error: unknown };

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
        },
      ]),
    );
    if (this.slots.size !== options.zones.length) throw new Error('Duplicate zone ids');
    this.root.name = 'world';
  }

  /**
   * Carica le zone vicine alla posizione iniziale della camera (già impostata dai controlli,
   * che si inizializzano prima) e si dichiara pronto solo quando sono in scena: il primo
   * frame mostra già il terreno. Se una di queste zone non si carica, l'avvio fallisce.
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
    const { id, terrainUrl } = slot.zone;
    slot.status = 'loading';
    this.emit({ type: 'loading', zoneId: id });
    let handle: AssetHandle<ModelAsset>;
    try {
      handle = await this.context.assets.acquire(terrainUrl);
    } catch (error) {
      if (this.isDisposed()) return;
      slot.status = slot.wanted ? 'failed' : 'unloaded';
      slot.error = error;
      this.emit({ type: 'failed', zoneId: id, error });
      return;
    } finally {
      slot.pending = undefined;
    }

    if (this.isDisposed()) {
      handle.release();
      return;
    }
    if (!slot.wanted) {
      // Annullata: la camera si è allontanata mentre il file arrivava.
      handle.release();
      slot.status = 'unloaded';
      this.emit({ type: 'cancelled', zoneId: id });
      return;
    }
    this.mount(slot, handle);
    slot.status = 'loaded';
    this.emit({ type: 'loaded', zoneId: id });
    this.context.invalidate();
  }

  private mount(slot: ZoneSlot, handle: AssetHandle<ModelAsset>): void {
    const node = new Group();
    node.name = `zone-${slot.zone.id}`;
    const terrain = placeTerrain(handle.asset, this.context.ground);
    node.add(terrain.object);
    this.root.add(node);
    slot.node = node;
    slot.layers = [terrain];
    slot.handles = [handle];
  }

  /** Toglie la zona dalla scena e restituisce i file alla cache. Nessun effetto se non c'è. */
  private unmount(slot: ZoneSlot): void {
    for (const layer of slot.layers) layer.dispose();
    for (const handle of slot.handles) handle.release();
    slot.node?.removeFromParent();
    slot.node = undefined;
    slot.layers = [];
    slot.handles = [];
  }

  private emit(event: ZoneEvent): void {
    this.options.onEvent?.(event);
  }
}

/** Da passare all'Engine: `subsystems: [environment(), zoneManager({ zones, radii })]`. */
export function zoneManager(options: ZoneManagerOptions): SubsystemFactory {
  return (context) => new ZoneManagerSubsystem(context, options);
}
