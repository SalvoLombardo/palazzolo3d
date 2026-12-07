import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import type { Plugin } from 'vite';

import { glbDrawStats } from './glb.ts';

/**
 * Manifest dei modelli 3D (M4.4.1, ADR-0019): quali GLB esistono in `public/models/`, con
 * impronta, peso, draw call e triangoli.
 *
 * Il viewer deve sapere **prima di fare richieste** se un monumento ha il suo modello: una
 * richiesta a un file che non c'è darebbe un 404 in console e un'attesa inutile. Il manifest
 * non è un file da tenere aggiornato a mano: lo genera la build leggendo la cartella, e lo
 * consegna al viewer come modulo virtuale di Vite (`virtual:palazzolo/asset-manifest`).
 * Così basta mettere `public/models/<assetId>.glb` e ricostruire il sito: il monumento
 * compare al posto del segnaposto, senza toccare codice né contenuti
 * (docs/asset-pipeline.md).
 *
 * Un file con un nome sbagliato o che non è un GLB ferma la build con un messaggio chiaro:
 * meglio che un modello ignorato in silenzio.
 */

/** Un modello del manifest. `file` è relativo alla radice del sito. */
export interface ModelEntry {
  readonly file: string;
  /** SHA-256 del file: entra nell'URL come chiave di cache, come per i GLB del mondo. */
  readonly sha256: string;
  readonly bytes: number;
  readonly drawCalls: number;
  readonly triangles: number;
}

export interface AssetManifest {
  /** Modelli per `assetId` (il nome del file senza `.glb`), in ordine alfabetico. */
  readonly models: Readonly<Record<string, ModelEntry>>;
}

export interface ModelFile {
  readonly name: string;
  readonly bytes: Uint8Array;
}

/** Lo stesso formato degli `assetId` dei contenuti (`SlugSchema`): kebab-case. */
const MODEL_NAME = /^([a-z0-9]+(?:-[a-z0-9]+)*)\.glb$/;

/**
 * L'`assetId` di un file di modello (`san-sebastiano.glb` → `san-sebastiano`), o `undefined`
 * se il nome non segue la convenzione. Lo usa anche `assets:build` per gli export di Blender.
 */
export function assetIdOf(fileName: string): string | undefined {
  return MODEL_NAME.exec(fileName)?.[1];
}

/** Il manifest di un elenco di file. Lancia un errore per file inattesi o GLB illeggibili. */
export function buildAssetManifest(files: readonly ModelFile[], folder = 'models'): AssetManifest {
  const models: Record<string, ModelEntry> = {};
  for (const { name, bytes } of [...files].sort((a, b) => a.name.localeCompare(b.name))) {
    // File nascosti del sistema (`.DS_Store` del Finder): non sono contenuti.
    if (name.startsWith('.')) continue;
    const assetId = assetIdOf(name);
    if (assetId === undefined) {
      throw new Error(
        `${folder}/${name}: only models named <assetId>.glb in kebab-case belong here (e.g. san-sebastiano.glb)`,
      );
    }
    const stats = glbDrawStats(bytes);
    if (stats === undefined) throw new Error(`${folder}/${name}: not a readable GLB file`);
    models[assetId] = {
      file: `${folder}/${name}`,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      bytes: bytes.byteLength,
      ...stats,
    };
  }
  return { models };
}

/** Il manifest della cartella dei modelli (vuoto se la cartella non esiste). */
export function readAssetManifest(directory: string): AssetManifest {
  if (!existsSync(directory)) return { models: {} };
  const files = readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => ({
      name: entry.name,
      bytes: new Uint8Array(readFileSync(join(directory, entry.name))),
    }));
  return buildAssetManifest(files);
}

export const ASSET_MANIFEST_MODULE = 'virtual:palazzolo/asset-manifest';
/** Il prefisso `\0` dice agli altri plugin di Vite che il modulo non è un file su disco. */
const RESOLVED_MODULE = `\0${ASSET_MANIFEST_MODULE}`;

/**
 * Plugin di Vite (in `astro.config.mjs`, quindi anche nei test Vitest) che fornisce il
 * manifest come modulo: `import manifest from 'virtual:palazzolo/asset-manifest'`.
 * In sviluppo (`npm run dev`) un GLB aggiunto, cambiato o tolto ricarica la pagina.
 */
export function assetManifestPlugin(directory = 'public/models'): Plugin {
  const absolute = resolve(directory);
  return {
    name: 'palazzolo-asset-manifest',
    resolveId: (id) => (id === ASSET_MANIFEST_MODULE ? RESOLVED_MODULE : undefined),
    load: (id) =>
      id === RESOLVED_MODULE
        ? `export default ${JSON.stringify(readAssetManifest(absolute))};`
        : undefined,
    configureServer(server) {
      server.watcher.add(absolute);
      const reload = (path: string): void => {
        if (!path.startsWith(absolute)) return;
        for (const environment of Object.values(server.environments)) {
          const module = environment.moduleGraph.getModuleById(RESOLVED_MODULE);
          if (module !== undefined) environment.moduleGraph.invalidateModule(module);
        }
        server.ws.send({ type: 'full-reload' });
      };
      server.watcher.on('add', reload).on('change', reload).on('unlink', reload);
    },
  };
}
