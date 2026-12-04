/**
 * Cache degli asset con conteggio dei riferimenti (reference counting). Vedi ADR-0008 e
 * docs/glossary-3d.md#dispose.
 *
 * Il problema: un modello caricato occupa memoria della GPU, che il garbage collector di
 * JavaScript non libera. Se due parti della scena usano lo stesso modello, scaricarlo due
 * volte spreca rete e memoria; liberarlo quando la prima parte non serve più lo romperebbe
 * per la seconda. È lo stesso problema di un pool di connessioni condiviso in un backend.
 *
 * La soluzione:
 * - `acquire(url)` restituisce un *handle*; richieste dello stesso URL, anche in contemporanea,
 *   condividono un solo download e un solo oggetto in memoria;
 * - ogni handle va restituito con `release()`; quando l'ultimo è restituito, l'asset viene
 *   liberato subito (`free` del loader), in modo deterministico;
 * - `dispose()` libera tutto, anche ciò che è ancora in caricamento.
 *
 * Il caricamento vero è delegato a un `AssetLoader` iniettato: qui c'è solo la logica, che si
 * verifica in Node con un loader finto (test unitari), senza GPU né rete.
 */

/** Sa caricare e liberare un tipo di asset (es. i modelli glTF, `gltf.ts`). */
export interface AssetLoader<T> {
  load(url: string): Promise<T>;
  /** Libera le risorse (GPU, memoria) di un asset caricato da questo loader. */
  free(asset: T): void;
  /** Libera il loader stesso (es. i Web Worker dei decoder). */
  dispose(): void;
}

/** Un riferimento a un asset condiviso. `release()` è idempotente. */
export interface AssetHandle<T> {
  readonly asset: T;
  release(): void;
}

interface Entry<T> {
  /** Handle consegnati o in attesa del caricamento. */
  refs: number;
  /** Si risolve con l'asset, o rifiuta se il caricamento fallisce o il manager viene chiuso. */
  readonly ready: Promise<T>;
  /** L'asset, appena caricato: serve a liberarlo in modo sincrono. */
  asset: T | undefined;
  /** Interrompe l'attesa di chi ha chiesto l'asset (chiusura del manager). */
  readonly abort: (reason: Error) => void;
  /** Il caricamento vero, che non si può interrompere: a chiusura avvenuta si libera il risultato. */
  readonly loading: Promise<T>;
}

export class AssetManager<T> {
  private readonly entries = new Map<string, Entry<T>>();
  private readonly createLoader: () => AssetLoader<T>;
  private loader: AssetLoader<T> | undefined;
  private disposed = false;

  /**
   * Il loader si crea al primo `acquire`, non prima: quello dei modelli ha bisogno del
   * renderer (per scegliere il formato di texture supportato dalla GPU), che nasce durante
   * `Engine.init()`.
   */
  constructor(createLoader: () => AssetLoader<T>) {
    this.createLoader = createLoader;
  }

  /** URL in cache (caricati o in caricamento): per i test e il pannello di debug. */
  get size(): number {
    return this.entries.size;
  }

  /** Quanti handle sono in circolazione per un URL (0 se non è in cache). */
  refCount(url: string): number {
    return this.entries.get(url)?.refs ?? 0;
  }

  async acquire(url: string): Promise<AssetHandle<T>> {
    if (this.disposed) throw new Error('AssetManager.acquire() called after dispose()');
    const entry = this.entries.get(url) ?? this.startLoading(url);
    entry.refs += 1;

    let asset: T;
    try {
      asset = await entry.ready;
    } catch (error) {
      // Caricamento fallito: si toglie la voce, così una nuova richiesta riprova da capo.
      if (this.entries.get(url) === entry) this.entries.delete(url);
      throw error;
    }

    let released = false;
    return {
      asset,
      release: () => {
        if (released) return;
        released = true;
        this.release(url, entry);
      },
    };
  }

  /** Libera tutti gli asset e il loader. Idempotente; dopo, `acquire` lancia un errore. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const closed = new Error('AssetManager disposed while loading');
    for (const entry of this.entries.values()) {
      if (entry.asset === undefined) {
        // Ancora in caricamento: chi aspetta riceve un errore subito; il risultato, se mai
        // arriverà, viene liberato appena arriva.
        entry.abort(closed);
        entry.loading.then(
          (asset) => {
            this.loader?.free(asset);
          },
          () => undefined,
        );
      } else {
        this.loader?.free(entry.asset);
      }
    }
    this.entries.clear();
    this.loader?.dispose();
  }

  private startLoading(url: string): Entry<T> {
    this.loader ??= this.createLoader();
    const aborted = Promise.withResolvers<T>();
    const loading = this.loader.load(url);
    const entry: Entry<T> = {
      refs: 0,
      asset: undefined,
      abort: aborted.reject,
      loading,
      ready: Promise.race([
        loading.then((asset) => {
          entry.asset = asset;
          return asset;
        }),
        aborted.promise,
      ]),
    };
    // Nessuno ascolta `loading` se il manager viene chiuso prima: evita l'errore
    // "unhandled rejection" per un fallimento che non interessa più a nessuno.
    loading.catch(() => undefined);
    this.entries.set(url, entry);
    return entry;
  }

  private release(url: string, entry: Entry<T>): void {
    // Dopo `dispose()` (o se la voce è già stata sostituita) non c'è più nulla da fare: la
    // chiusura ha già liberato tutto.
    if (this.disposed || this.entries.get(url) !== entry) return;
    entry.refs -= 1;
    if (entry.refs > 0) return;
    this.entries.delete(url);
    if (entry.asset !== undefined) this.loader?.free(entry.asset);
  }
}
