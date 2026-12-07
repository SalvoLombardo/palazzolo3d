/**
 * L'identificativo di un punto di interesse nel motore e nella pagina: `<luogo>/<poi>`. Gli `id`
 * dei POI sono unici solo dentro un luogo (due chiese hanno entrambe una `bell-chamber`).
 *
 * Modulo a parte, senza dipendenze: lo usano il viewer (`scenes.ts`, `tour.ts`) e la pagina
 * Esplora in build, che non deve importare il motore per costruire una stringa.
 */
export function poiId(placeSlug: string, id: string): string {
  return `${placeSlug}/${id}`;
}
