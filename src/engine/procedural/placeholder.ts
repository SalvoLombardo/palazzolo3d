import type { BufferGeometry } from 'three';

import {
  churchBaroqueFootprint,
  churchBaroqueGeometry,
  type ChurchBaroqueParams,
  type LocalRect,
  type PlaceholderOptions,
} from './churchBaroque.ts';

/**
 * I segnaposto procedurali che il motore sa costruire (M4.3, ADR-0018): un'unione con `kind`
 * come discriminante, come `PlaceholderSpecSchema` nei contenuti. Un nuovo tipo (campanile
 * isolato, fontana) è un nuovo membro dell'unione e una nuova voce di `GENERATORS`:
 * TypeScript segnala la voce mancante.
 */
export type PlaceholderParams = ChurchBaroqueParams;

interface PlaceholderGenerator<P> {
  footprint(params: P): LocalRect;
  geometry(params: P, options: PlaceholderOptions): BufferGeometry;
}

/** Un generatore per ogni `kind`: come una tabella di dispatch, invece di uno `switch`. */
const GENERATORS: {
  readonly [K in PlaceholderParams['kind']]: PlaceholderGenerator<
    Extract<PlaceholderParams, { kind: K }>
  >;
} = {
  'church-baroque': { footprint: churchBaroqueFootprint, geometry: churchBaroqueGeometry },
};

/** Impronta a terra del segnaposto, nello spazio locale (facciata verso −Z). */
export function placeholderFootprint(params: PlaceholderParams): LocalRect {
  return GENERATORS[params.kind].footprint(params);
}

/** Geometria del segnaposto, nello spazio locale. Chi la riceve la libera con `dispose()`. */
export function placeholderGeometry(
  params: PlaceholderParams,
  options: PlaceholderOptions,
): BufferGeometry {
  return GENERATORS[params.kind].geometry(params, options);
}
