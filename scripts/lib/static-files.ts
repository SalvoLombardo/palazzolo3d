import { statSync } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';

/**
 * Risoluzione di un URL in un file della build statica, con le stesse convenzioni
 * dell'hosting: `/it/` → `/it/index.html`, `/it` → redirect a `/it/`.
 *
 * Tenuta separata dal server per poterla testare, in particolare la protezione dal
 * *path traversal* (`/../../etc/passwd`): anche un server usato solo per i test non deve
 * poter servire file fuori dalla cartella indicata.
 */
export type Resolution =
  | { kind: 'file'; filePath: string }
  | { kind: 'redirect'; location: string }
  | { kind: 'not-found' };

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

export function resolveRequest(rootDir: string, urlPath: string): Resolution {
  const root = resolve(rootDir);
  let decoded: string;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return { kind: 'not-found' };
  }
  if (decoded.includes('\0')) return { kind: 'not-found' };

  const candidate = resolve(join(root, normalize(decoded)));
  if (candidate !== root && !candidate.startsWith(root + sep)) {
    return { kind: 'not-found' };
  }

  if (isFile(candidate)) return { kind: 'file', filePath: candidate };

  if (isDirectory(candidate)) {
    if (!urlPath.endsWith('/')) return { kind: 'redirect', location: `${urlPath}/` };
    const index = join(candidate, 'index.html');
    if (isFile(index)) return { kind: 'file', filePath: index };
  }

  return { kind: 'not-found' };
}

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.woff2': 'font/woff2',
  '.glb': 'model/gltf-binary',
  '.ktx2': 'image/ktx2',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
};

/** Content-Type per estensione; i tipi sconosciuti sono serviti come dati binari generici. */
export function contentTypeFor(filePath: string): string {
  return CONTENT_TYPES[extname(filePath).toLowerCase()] ?? 'application/octet-stream';
}
