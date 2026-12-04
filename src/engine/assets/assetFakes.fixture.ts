import type { AssetLoader } from './AssetManager.ts';

/** Asset finto: ricorda da quale URL arriva. */
export interface FakeAsset {
  readonly url: string;
  readonly id: number;
}

/**
 * Loader finto per i test (convenzione `*.fixture.ts`): registra download e liberazioni e
 * lascia al test decidere quando ogni caricamento finisce, per riprodurre le gare tra
 * richieste, rilasci e chiusura.
 */
export class FakeAssetLoader implements AssetLoader<FakeAsset> {
  readonly loads: string[] = [];
  readonly freed: FakeAsset[] = [];
  disposed = 0;
  /** Se vero, ogni caricamento si risolve subito. */
  autoResolve = false;
  private nextId = 1;
  private readonly pending = new Map<string, PromiseWithResolvers<FakeAsset>[]>();

  load(url: string): Promise<FakeAsset> {
    this.loads.push(url);
    if (this.autoResolve) return Promise.resolve(this.create(url));
    const deferred = Promise.withResolvers<FakeAsset>();
    this.pending.set(url, [...(this.pending.get(url) ?? []), deferred]);
    return deferred.promise;
  }

  free(asset: FakeAsset): void {
    this.freed.push(asset);
  }

  dispose(): void {
    this.disposed += 1;
  }

  /** Completa il caricamento più vecchio ancora in corso per `url`. */
  resolve(url: string): FakeAsset {
    const asset = this.create(url);
    this.take(url).resolve(asset);
    return asset;
  }

  reject(url: string, error: Error): void {
    this.take(url).reject(error);
  }

  private create(url: string): FakeAsset {
    const asset = { url, id: this.nextId };
    this.nextId += 1;
    return asset;
  }

  private take(url: string): PromiseWithResolvers<FakeAsset> {
    const [first, ...rest] = this.pending.get(url) ?? [];
    if (first === undefined) throw new Error(`No pending load for ${url}`);
    this.pending.set(url, rest);
    return first;
  }
}
