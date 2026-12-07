import { gzipSync } from 'node:zlib';

import { WorldManifestSchema } from '../../src/content/schema/worldManifest.ts';

import { glbDrawStats } from './glb.ts';
import type { ModelLimits } from './optimize-model.ts';

/**
 * Verifica dei budget di peso sulla build (docs/performance.md).
 *
 * Il modulo lavora su una "fotografia" in memoria della cartella dist/ (percorso → byte),
 * così la logica si testa senza toccare il disco. Lo script check-budgets.ts legge i file
 * veri e stampa il resoconto.
 *
 * Cosa controlla:
 * - per ogni pagina HTML, il JavaScript e il CSS che carica subito (gzip);
 * - nessun singolo file JS oltre il budget dei "chunk" caricati in modo differito
 *   (es. il motore 3D, importato dinamicamente solo nella pagina Esplora);
 * - nessuna libreria "pesante" nel JavaScript iniziale di una pagina (es. Three.js: deve
 *   arrivare solo con l'import dinamico della pagina Esplora). Si riconosce da un marcatore
 *   testuale che la libreria inserisce sempre nel proprio codice e che sopravvive alla
 *   minificazione;
 * - moduli "isolati" (es. il pannello di debug): il loro codice deve stare SOLO nel proprio
 *   chunk, caricato su richiesta, e mai nel motore scaricato da tutti. Anche qui un marcatore
 *   testuale; se il marcatore non compare in nessun file la regola fallisce, perché vorrebbe
 *   dire che il controllo non sta più controllando nulla;
 * - il peso dei dati del mondo: per ogni zona del manifest (`world/manifest.json`), la somma
 *   dei suoi file, e il totale di tutte le zone. Si misurano i file veri in dist/ e non i
 *   pesi dichiarati, senza compressione: i GLB sono già binari compatti e il CDN potrebbe
 *   non comprimerli, quindi è la stima prudente di ciò che si scarica;
 * - draw call e triangoli di ogni zona (M3.4), letti dal blocco JSON dei suoi GLB: la zona
 *   deve stare nella sua quota del budget di rendering per frame (docs/performance.md);
 * - peso, draw call e triangoli di ogni modello 3D in `models/` (M4.4): anche un GLB copiato a
 *   mano nella cartella, senza passare da `assets:build`, non può superare il budget di un
 *   monumento (docs/asset-pipeline.md#budget-per-asset);
 * - il peso totale della build;
 * - nessuno script o stile inline: la CSP (`script-src 'self'`, `style-src 'self'`)
 *   li bloccherebbe, quindi trovarli in build significa una pagina rotta in produzione.
 */

export interface PageBudget {
  maxJsGzipKiB: number;
  maxCssGzipKiB: number;
}

export interface ForbiddenInitialJs {
  /** Testo che identifica la libreria nel codice compilato. */
  marker: string;
  /** Nome leggibile, per il messaggio di errore. */
  name: string;
}

export interface IsolatedModule {
  /** Testo presente solo nel codice del modulo. */
  marker: string;
  name: string;
  /** Prefisso del file (in dist/) che può contenerlo, es. `_astro/DebugPanel.`. */
  onlyIn: string;
}

export interface WorldBudget {
  /** Percorso del manifest in dist/; i file delle zone sono relativi alla sua cartella. */
  manifest: string;
  maxZoneMiB: number;
  maxTotalMiB: number;
  /** Draw call di tutti i layer di una zona (una per primitiva di ogni GLB). */
  maxZoneDrawCalls: number;
  maxZoneTriangles: number;
}

/**
 * Budget dei modelli 3D. Peso, draw call e triangoli si verificano qui su ogni GLB di dist/
 * (anche uno copiato a mano); materiali e texture solo da `npm run assets:build`, che legge il
 * sorgente esportato da Blender (`lib/optimize-model.ts`).
 */
export interface ModelBudget extends ModelLimits {
  /** Cartella dei modelli in dist/, con la barra finale (`models/`). */
  folder: string;
}

export interface Budgets {
  pages: { default: PageBudget; overrides: ({ pathPrefix: string } & PageBudget)[] };
  /** Facoltativo solo per i test della logica; in budgets.json c'è sempre. */
  world?: WorldBudget;
  /** Facoltativo solo per i test della logica; in budgets.json c'è sempre. */
  models?: ModelBudget;
  maxLazyChunkGzipKiB: number;
  forbiddenInitialJs: ForbiddenInitialJs[];
  isolatedModules: IsolatedModule[];
  maxTotalDistMiB: number;
  forbidInlineScripts: boolean;
  forbidInlineStyles: boolean;
}

export type DistFiles = ReadonlyMap<string, Uint8Array>;

export interface PageReport {
  page: string;
  jsGzipKiB: number;
  cssGzipKiB: number;
  budget: PageBudget;
}

export interface ChunkReport {
  file: string;
  gzipKiB: number;
}

export interface ZoneReport {
  zone: string;
  mib: number;
  drawCalls: number;
  triangles: number;
}

export interface ModelReport {
  file: string;
  mib: number;
  drawCalls: number;
  triangles: number;
}

export interface BudgetReport {
  pages: PageReport[];
  /** Peso dei file di ogni zona del mondo, nell'ordine del manifest. */
  zones: ZoneReport[];
  /** I modelli 3D, in ordine alfabetico. */
  models: ModelReport[];
  /** Tutti i file JavaScript della build, dal più pesante. */
  chunks: ChunkReport[];
  totalDistMiB: number;
  violations: string[];
}

const KIB = 1024;
const MIB = KIB * KIB;

function gzipKiB(bytes: Uint8Array): number {
  return gzipSync(bytes, { level: 9 }).byteLength / KIB;
}

/** URL locali (`/_astro/x.js`) referenziati da un attributo in un tag che soddisfa `tagFilter`. */
function referencedUrls(html: string, tag: RegExp, attribute: string): string[] {
  const urls: string[] = [];
  for (const match of html.matchAll(tag)) {
    const value = new RegExp(`${attribute}="([^"]+)"`).exec(match[0])?.[1];
    if (value?.startsWith('/')) urls.push(value);
  }
  return urls;
}

function budgetFor(page: string, budgets: Budgets): PageBudget {
  const override = budgets.pages.overrides.find((o) => page.startsWith(o.pathPrefix));
  return override ?? budgets.pages.default;
}

/** Converte `it/index.html` nel percorso URL `/it/`. */
function pagePath(file: string): string {
  return `/${file.replace(/index\.html$/, '')}`;
}

function isRedirectPage(html: string): boolean {
  return /<meta http-equiv="refresh"/i.test(html);
}

export function checkBudgets(files: DistFiles, budgets: Budgets): BudgetReport {
  const violations: string[] = [];
  const pages: PageReport[] = [];
  const decoder = new TextDecoder();
  const sizeOf = (url: string): number => {
    const bytes = files.get(url.replace(/^\//, ''));
    if (bytes === undefined) {
      violations.push(`Referenced file not found in dist: ${url}`);
      return 0;
    }
    return gzipKiB(bytes);
  };

  for (const [file, bytes] of files) {
    if (!file.endsWith('.html')) continue;
    const html = decoder.decode(bytes);
    if (isRedirectPage(html)) continue;
    const page = pagePath(file);

    const scripts = [
      ...referencedUrls(html, /<script\b[^>]*\bsrc="[^"]+"[^>]*>/g, 'src'),
      ...referencedUrls(html, /<link\b[^>]*rel="modulepreload"[^>]*>/g, 'href'),
    ];
    const styles = referencedUrls(html, /<link\b[^>]*rel="stylesheet"[^>]*>/g, 'href');

    const report: PageReport = {
      page,
      jsGzipKiB: [...new Set(scripts)].reduce((sum, url) => sum + sizeOf(url), 0),
      cssGzipKiB: [...new Set(styles)].reduce((sum, url) => sum + sizeOf(url), 0),
      budget: budgetFor(page, budgets),
    };
    pages.push(report);

    if (report.jsGzipKiB > report.budget.maxJsGzipKiB) {
      violations.push(
        `${page}: initial JS ${report.jsGzipKiB.toFixed(1)} KiB > ${report.budget.maxJsGzipKiB} KiB`,
      );
    }
    for (const url of new Set(scripts)) {
      const source = files.get(url.replace(/^\//, ''));
      if (source === undefined) continue;
      const code = decoder.decode(source);
      for (const library of budgets.forbiddenInitialJs) {
        if (code.includes(library.marker)) {
          violations.push(`${page}: initial JS ${url} contains ${library.name} (load it lazily)`);
        }
      }
    }
    if (report.cssGzipKiB > report.budget.maxCssGzipKiB) {
      violations.push(
        `${page}: CSS ${report.cssGzipKiB.toFixed(1)} KiB > ${report.budget.maxCssGzipKiB} KiB`,
      );
    }
    // Script inline: <script> senza src (gli script JSON, es. JSON-LD, non sono eseguibili).
    if (budgets.forbidInlineScripts) {
      for (const match of html.matchAll(/<script\b([^>]*)>/g)) {
        const attributes = match[1] ?? '';
        if (!/\bsrc=/.test(attributes) && !/type="application\/(ld\+)?json"/.test(attributes)) {
          violations.push(`${page}: inline <script> found (blocked by the CSP)`);
        }
      }
    }
    if (budgets.forbidInlineStyles && /<style\b|\sstyle="/.test(html)) {
      violations.push(`${page}: inline style found (blocked by the CSP)`);
    }
  }

  const chunks: ChunkReport[] = [];
  const isolatedFound = new Set<string>();
  for (const [file, bytes] of files) {
    if (!file.endsWith('.js')) continue;
    const code = decoder.decode(bytes);
    for (const module of budgets.isolatedModules) {
      if (!code.includes(module.marker)) continue;
      isolatedFound.add(module.name);
      if (!file.startsWith(module.onlyIn)) {
        violations.push(`${file} contains ${module.name}, allowed only in ${module.onlyIn}*`);
      }
    }
    const size = gzipKiB(bytes);
    chunks.push({ file, gzipKiB: size });
    if (size > budgets.maxLazyChunkGzipKiB) {
      violations.push(
        `${file}: ${size.toFixed(1)} KiB > ${budgets.maxLazyChunkGzipKiB} KiB per chunk`,
      );
    }
  }

  for (const module of budgets.isolatedModules) {
    if (!isolatedFound.has(module.name)) {
      violations.push(`${module.name} not found in any JS file: update its marker in budgets.json`);
    }
  }

  const zones = budgets.world ? checkWorld(files, budgets.world, violations) : [];
  const models = budgets.models ? checkModels(files, budgets.models, violations) : [];

  const totalBytes = [...files.values()].reduce((sum, bytes) => sum + bytes.byteLength, 0);
  const totalDistMiB = totalBytes / MIB;
  if (totalDistMiB > budgets.maxTotalDistMiB) {
    violations.push(`dist/ total ${totalDistMiB.toFixed(2)} MiB > ${budgets.maxTotalDistMiB} MiB`);
  }

  pages.sort((a, b) => a.page.localeCompare(b.page));
  chunks.sort((a, b) => b.gzipKiB - a.gzipKiB);
  return { pages, zones, models, chunks, totalDistMiB, violations };
}

function checkModels(files: DistFiles, budget: ModelBudget, violations: string[]): ModelReport[] {
  const models: ModelReport[] = [];
  for (const [file, bytes] of files) {
    if (!file.startsWith(budget.folder) || !file.endsWith('.glb')) continue;
    const stats = glbDrawStats(bytes);
    if (stats === undefined) {
      violations.push(`${file} is not a readable GLB`);
      continue;
    }
    const report = { file, mib: bytes.byteLength / MIB, ...stats };
    models.push(report);
    if (report.mib > budget.maxModelMiB) {
      violations.push(`${file}: ${report.mib.toFixed(2)} MiB > ${budget.maxModelMiB} MiB`);
    }
    if (report.drawCalls > budget.maxModelDrawCalls) {
      violations.push(`${file}: ${report.drawCalls} draw calls > ${budget.maxModelDrawCalls}`);
    }
    if (report.triangles > budget.maxModelTriangles) {
      violations.push(`${file}: ${report.triangles} triangles > ${budget.maxModelTriangles}`);
    }
  }
  return models.sort((a, b) => a.file.localeCompare(b.file));
}

function checkWorld(files: DistFiles, budget: WorldBudget, violations: string[]): ZoneReport[] {
  const bytes = files.get(budget.manifest);
  if (bytes === undefined) {
    // Come per i moduli isolati: se il manifest sparisce, il controllo non controlla più nulla.
    violations.push(`World manifest not found in dist: ${budget.manifest}`);
    return [];
  }
  let raw: unknown;
  try {
    raw = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    raw = undefined;
  }
  const parsed = WorldManifestSchema.safeParse(raw);
  if (!parsed.success) {
    violations.push(`${budget.manifest} does not match WorldManifestSchema`);
    return [];
  }

  const folder = budget.manifest.replace(/[^/]*$/, '');
  const zones = parsed.data.zones.map((zone) => {
    const report: ZoneReport = { zone: zone.id, mib: 0, drawCalls: 0, triangles: 0 };
    // I layer facoltativi (edifici) mancano nelle zone che non li hanno.
    for (const layer of Object.values(zone.layers)) {
      if (layer === undefined) continue;
      const path = folder + layer.file;
      const file = files.get(path);
      if (file === undefined) {
        violations.push(`World file not found in dist: ${path}`);
        continue;
      }
      report.mib += file.byteLength / MIB;
      const stats = glbDrawStats(file);
      if (stats === undefined) {
        violations.push(`${path} is not a readable GLB`);
        continue;
      }
      report.drawCalls += stats.drawCalls;
      report.triangles += stats.triangles;
    }
    return report;
  });
  for (const { zone, mib, drawCalls, triangles } of zones) {
    if (mib > budget.maxZoneMiB) {
      violations.push(`zone ${zone}: ${mib.toFixed(2)} MiB > ${budget.maxZoneMiB} MiB`);
    }
    if (drawCalls > budget.maxZoneDrawCalls) {
      violations.push(`zone ${zone}: ${drawCalls} draw calls > ${budget.maxZoneDrawCalls}`);
    }
    if (triangles > budget.maxZoneTriangles) {
      violations.push(`zone ${zone}: ${triangles} triangles > ${budget.maxZoneTriangles}`);
    }
  }
  const total = zones.reduce((sum, zone) => sum + zone.mib, 0);
  if (total > budget.maxTotalMiB) {
    violations.push(`world total ${total.toFixed(2)} MiB > ${budget.maxTotalMiB} MiB`);
  }
  return zones;
}
