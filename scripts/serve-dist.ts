/**
 * Server statico per i test: serve `dist/` applicando gli header di `dist/_headers`,
 * come farà l'hosting in produzione. Usato da Playwright (playwright.config.ts).
 *
 * Perché non `astro preview`: non applica il file `_headers`, quindi non potremmo
 * verificare la Content Security Policy e gli altri header di sicurezza prima del deploy.
 *
 * Uso: node scripts/serve-dist.ts [--port 4329] [--dir dist]
 * NON è un server di produzione: niente compressione, niente cache, solo per test locali.
 */
import { createReadStream, existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { headersFor, parseHeadersFile, type HeaderRule } from './lib/headers-file.ts';
import { contentTypeFor, resolveRequest } from './lib/static-files.ts';

const { values } = parseArgs({
  options: {
    port: { type: 'string', default: '4329' },
    host: { type: 'string', default: '127.0.0.1' },
    dir: { type: 'string', default: 'dist' },
  },
});

const rootDir = values.dir;
if (!existsSync(join(rootDir, 'index.html'))) {
  console.error(`No build found in "${rootDir}". Run "npm run build" first.`);
  process.exit(1);
}

const headersPath = join(rootDir, '_headers');
const rules: HeaderRule[] = existsSync(headersPath)
  ? parseHeadersFile(readFileSync(headersPath, 'utf8'))
  : [];

const server = createServer((request, response) => {
  const pathname = new URL(request.url ?? '/', 'http://localhost').pathname;
  for (const [name, value] of headersFor(rules, pathname)) {
    response.setHeader(name, value);
  }

  // `_headers` e `_redirects` sono configurazione dell'hosting: non vanno mai serviti.
  if (pathname === '/_headers' || pathname === '/_redirects') {
    response.writeHead(404).end('Not found');
    return;
  }

  const resolution = resolveRequest(rootDir, pathname);
  switch (resolution.kind) {
    case 'file':
      response.writeHead(200, { 'Content-Type': contentTypeFor(resolution.filePath) });
      createReadStream(resolution.filePath).pipe(response);
      return;
    case 'redirect':
      response.writeHead(308, { Location: resolution.location }).end();
      return;
    case 'not-found':
      response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not found');
      return;
  }
});

server.listen(Number(values.port), values.host, () => {
  console.log(`Serving ${rootDir} at http://${values.host}:${values.port}`);
});
