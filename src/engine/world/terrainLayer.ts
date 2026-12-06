import { Group, type Object3D } from 'three';

import type { AssetHandle } from '../assets/AssetManager.ts';
import { instantiateModel, type ModelAsset } from '../assets/gltf.ts';
import type { EngineContext, SubsystemFactory } from '../core/Engine.ts';
import type { Subsystem } from '../core/Subsystem.ts';

/**
 * Layer del terreno (M2.4.1): mette in scena il GLB del terreno di ogni zona.
 *
 * I GLB li genera la pipeline (`palazzolo-pipeline build`, ADR-0010 e ADR-0011) già in
 * coordinate di scena: X = Est, Y = quota rispetto all'origine, Z = Sud (ADR-0003). Il
 * motore non sposta né ruota nulla: un terreno al posto sbagliato sarebbe un errore della
 * pipeline, e lo coglierebbero i suoi test. Normali e materiale (opaco, color terra) sono
 * dentro i file.
 *
 * Il motore non sa nulla di Palazzolo né del manifest: riceve l'elenco dei file da chi lo
 * usa (`src/app/`), già validato. Per ora carica tutte le zone all'avvio; lo streaming per
 * distanza dalla camera arriverà con M2.5.
 */

/** Un pezzo di terreno da caricare: di solito una zona del mondo. */
export interface TerrainTile {
  /** Identificativo della zona, usato per dare un nome al nodo in scena. */
  readonly id: string;
  /** Indirizzo completo del GLB: il motore non conosce la struttura del sito. */
  readonly url: string;
}

export interface TerrainLayerOptions {
  readonly tiles: readonly TerrainTile[];
}

interface PlacedTile {
  readonly handle: AssetHandle<ModelAsset>;
  readonly instance: Object3D;
}

class TerrainLayerSubsystem implements Subsystem {
  readonly name = 'terrain';
  private readonly context: EngineContext;
  private readonly tiles: readonly TerrainTile[];
  /** Nodo che raccoglie tutte le zone: un solo `remove` per togliere il terreno. */
  private readonly root = new Group();
  private placed: PlacedTile[] = [];
  private disposed = false;

  constructor(context: EngineContext, options: TerrainLayerOptions) {
    this.context = context;
    this.tiles = options.tiles;
    this.root.name = 'terrain';
  }

  async init(): Promise<void> {
    if (this.isDisposed()) return;
    this.context.scene.add(this.root);

    // Le zone si scaricano in parallelo. `allSettled` e non `all`: se una fallisce, quelle già
    // arrivate vanno comunque restituite alla cache, altrimenti resterebbero in memoria.
    const results = await Promise.allSettled(
      this.tiles.map((tile) => this.context.assets.acquire(tile.url)),
    );
    const handles = results.flatMap((result) =>
      result.status === 'fulfilled' ? [result.value] : [],
    );
    const failure = results.find((result) => result.status === 'rejected');
    if (this.isDisposed() || failure !== undefined) {
      for (const handle of handles) handle.release();
      if (failure !== undefined) throw failure.reason;
      return;
    }

    this.placed = handles.map((handle, index) => {
      // Una copia con nodi propri: geometria e materiale restano della cache (AssetManager).
      const instance = instantiateModel(handle.asset);
      instance.name = `terrain-${this.tiles[index]?.id ?? String(index)}`;
      this.root.add(instance);
      return { handle, instance };
    });
    this.context.invalidate();
  }

  /**
   * Metodo e non lettura diretta del campo: dopo un `await` TypeScript lo considererebbe
   * ancora falso, ma nel frattempo il layer può essere stato chiuso.
   */
  private isDisposed(): boolean {
    return this.disposed;
  }

  dispose(): void {
    this.disposed = true;
    // Le geometrie appartengono alla cache: si tolgono le copie e si restituiscono gli handle,
    // sarà l'AssetManager a liberare la GPU quando nessuno le usa più.
    for (const { handle, instance } of this.placed) {
      instance.removeFromParent();
      handle.release();
    }
    this.placed = [];
    this.root.removeFromParent();
  }
}

/** Da passare all'Engine: `subsystems: [environment(), terrainLayer({ tiles })]`. */
export function terrainLayer(options: TerrainLayerOptions): SubsystemFactory {
  return (context) => new TerrainLayerSubsystem(context, options);
}
