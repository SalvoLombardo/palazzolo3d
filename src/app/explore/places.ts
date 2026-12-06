/**
 * I luoghi dei contenuti (`content/places/<slug>/place.json`, M4.2) visti dal viewer.
 *
 * `import.meta.glob` è una funzione di Vite: in build trova i file che corrispondono al
 * percorso e li importa come moduli. Con `eager` i JSON finiscono nel chunk del viewer, come
 * il manifest del mondo: nessuna richiesta in più e nessun JSON da convalidare nel browser.
 * Il tipo `Place` è dichiarato, non verificato qui: la convalida con Zod avviene in build
 * (pagina Esplora, `PlaceSchema`), in `content:check` e nei test. L'import è di solo tipo,
 * così Zod non entra nel bundle.
 */
import type { Place } from '../../content/schema/place.ts';

const modules = import.meta.glob<Place>('../../../content/places/*/place.json', {
  eager: true,
  import: 'default',
});

/** I luoghi, nell'ordine del percorso consigliato (`order`). */
export const PLACES: readonly Place[] = Object.values(modules).sort((a, b) => a.order - b.order);
