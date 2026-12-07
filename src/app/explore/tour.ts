import type { CameraView, Vec3Tuple } from '../../engine';
import type { Place, Poi } from '../../content/schema/place.ts';
import { poiId } from './scenes.ts';

/**
 * Il percorso di visita della pagina Esplora (M4.5, ADR-0020): il luogo corrente, il punto di
 * interesse selezionato e che cosa succede quando cambiano.
 *
 * Il motore offre il meccanismo (selezionare un POI, conoscerne la posizione, spostare la
 * camera); qui sta la politica: scegliere un luogo porta la camera alla sua inquadratura
 * d'arrivo, scegliere un POI la porta davanti al POI, e ogni cambio aggiorna l'elenco della
 * pagina e lo annuncia. Le stesse regole valgono per un clic sul marcatore nella scena, per un
 * pulsante dell'elenco e per la tastiera: chi usa la scena e chi usa l'elenco arriva sempre
 * nello stesso stato (il "DOM parallelo" di architecture.md §10).
 *
 * Nessuna dipendenza dal DOM né dal motore: riceve funzioni (`TourActions`), così le regole si
 * verificano nei test con funzioni finte.
 */

/** Un punto di interesse nel percorso: `id` è quello del motore (`<luogo>/<poi>`). */
export interface TourPoi {
  readonly id: string;
  readonly kind: Poi['kind'];
}

export interface TourPlace {
  readonly slug: string;
  /** La zona del luogo: quando entra in scena, i suoi POI hanno una posizione. */
  readonly zone: string;
  /** La prima inquadratura del luogo (`bookmarks[0]`): quella d'arrivo. */
  readonly arrival: CameraView;
  readonly pois: readonly TourPoi[];
}

/** I luoghi dei contenuti come tappe del percorso, nell'ordine di visita (`order`). */
export function tourPlaces(places: readonly Place[]): TourPlace[] {
  return [...places]
    .sort((a, b) => a.order - b.order)
    .map((place) => {
      const [arrival] = place.bookmarks;
      if (arrival === undefined) throw new Error(`Place "${place.slug}" has no bookmark`);
      return {
        slug: place.slug,
        zone: place.zone,
        arrival: { position: arrival.position, target: arrival.target },
        pois: place.pois.map((poi) => ({ id: poiId(place.slug, poi.id), kind: poi.kind })),
      };
    });
}

/**
 * Distanza della camera da un POI, per tipo: l'edificio intero si guarda da più lontano di un
 * suo dettaglio. Valori scelti sulle due chiese (facciate di 22-26 m).
 */
export const POI_VIEW_DISTANCE_M: Readonly<Record<Poi['kind'], number>> = {
  monument: 70,
  detail: 30,
  viewpoint: 20,
};

/**
 * L'inquadratura di un POI: lo guarda dalla stessa direzione dell'inquadratura d'arrivo del
 * suo luogo, scelta a mano per mostrare la facciata, alla distanza adatta al tipo. Una
 * direzione fissa, invece di quella della camera in quel momento, dà sempre la stessa vista:
 * dall'alto della vista d'insieme si finirebbe a guardare il campanile dal cielo.
 */
export function poiView(position: Vec3Tuple, arrival: CameraView, kind: Poi['kind']): CameraView {
  const direction = arrival.position.map((value, axis) => value - (arrival.target[axis] ?? 0));
  const length = Math.hypot(...direction) || 1;
  const distance = POI_VIEW_DISTANCE_M[kind];
  const [x, y, z] = position;
  const [dx = 0, dy = 0, dz = 0] = direction.map((value) => (value / length) * distance);
  return { position: [x + dx, y + dy, z + dz], target: position };
}

/** Lo stato del percorso: indice del luogo corrente e POI selezionato. */
export interface TourState {
  readonly place: number | undefined;
  readonly poi: string | undefined;
}

/** Ciò che il percorso chiede all'esterno: camera e marcatori al motore, testi alla pagina. */
export interface TourActions {
  readonly goTo: (view: CameraView) => void;
  readonly selectPoi: (id: string | undefined) => void;
  /** La posizione del POI, se la sua zona è in scena. */
  readonly poiPosition: (id: string) => Vec3Tuple | undefined;
  /** Aggiorna l'elenco della pagina (luogo corrente, POI premuto). */
  readonly render: (state: TourState) => void;
  /** Annuncia un cambio ai lettori di schermo: il luogo raggiunto o il POI scelto. */
  readonly announce: (change: { readonly place: string } | { readonly poi: string }) => void;
}

export class Tour {
  private readonly places: readonly TourPlace[];
  private readonly actions: TourActions;
  private current: TourState = { place: undefined, poi: undefined };
  /** Un POI scelto quando la sua zona non era in scena: la camera lo raggiunge all'arrivo. */
  private pendingPoi: string | undefined;

  constructor(places: readonly TourPlace[], actions: TourActions) {
    this.places = places;
    this.actions = actions;
  }

  get state(): TourState {
    return this.current;
  }

  /** Va al luogo `index`: inquadratura d'arrivo, nessun POI selezionato. */
  goToPlace(index: number): void {
    const place = this.places[index];
    if (place === undefined) return;
    this.pendingPoi = undefined;
    this.update({ place: index, poi: undefined });
    this.actions.goTo(place.arrival);
    this.actions.announce({ place: place.slug });
  }

  /**
   * Luogo successivo (`+1`) o precedente (`−1`). Il percorso è un anello: dopo l'ultimo luogo
   * si torna al primo, così nessun pulsante si disattiva mentre ha il focus. Senza luogo
   * corrente, "successivo" porta al primo e "precedente" all'ultimo.
   */
  step(delta: 1 | -1): void {
    const count = this.places.length;
    if (count === 0) return;
    const { place } = this.current;
    const next =
      place === undefined ? (delta === 1 ? 0 : count - 1) : (place + delta + count) % count;
    this.goToPlace(next);
  }

  /**
   * Sceglie un POI, da un pulsante dell'elenco o da un clic sul marcatore: diventa corrente il
   * suo luogo, il marcatore si evidenzia e la camera lo inquadra. Se la sua zona non è in
   * scena, la camera va al luogo e raggiunge il POI quando la zona arriva (`zoneLoaded`).
   */
  focusPoi(id: string): void {
    const index = this.places.findIndex((place) => place.pois.some((poi) => poi.id === id));
    const place = this.places[index];
    const poi = place?.pois.find((candidate) => candidate.id === id);
    if (place === undefined || poi === undefined) return;
    this.update({ place: index, poi: id });
    this.actions.selectPoi(id);
    const position = this.actions.poiPosition(id);
    if (position === undefined) {
      this.pendingPoi = id;
      this.actions.goTo(place.arrival);
    } else {
      this.pendingPoi = undefined;
      this.actions.goTo(poiView(position, place.arrival, poi.kind));
    }
    this.actions.announce({ poi: id });
  }

  /** Una zona è entrata in scena: se aspettavamo un suo POI, ora la camera lo inquadra. */
  zoneLoaded(zoneId: string): void {
    const id = this.pendingPoi;
    if (id === undefined) return;
    const place = this.places.find((candidate) => candidate.pois.some((poi) => poi.id === id));
    const poi = place?.pois.find((candidate) => candidate.id === id);
    const position = this.actions.poiPosition(id);
    if (place?.zone !== zoneId || poi === undefined || position === undefined) return;
    this.pendingPoi = undefined;
    this.actions.goTo(poiView(position, place.arrival, poi.kind));
  }

  private update(state: TourState): void {
    this.current = state;
    this.actions.render(state);
  }
}

/** Un tasto premuto con la scena a fuoco, come lo vede il percorso. */
export interface TourKey {
  readonly key: string;
  readonly ctrlKey: boolean;
  readonly altKey: boolean;
  readonly metaKey: boolean;
}

/**
 * `[` luogo precedente, `]` successivo (architecture.md §9). Si guarda il carattere prodotto
 * (`key`), non il tasto fisico: sulle tastiere italiane le parentesi si scrivono con Option + è
 * (Mac) o AltGr + è (Windows, che il browser vede come Ctrl + Alt), e quei modificatori vanno
 * accettati. Restano al browser Cmd (Cmd + [ è "indietro") e Ctrl da solo.
 *
 * La mappatura sta qui e non nel motore, che non conosce i luoghi: sono contenuti.
 */
export function tourStepForKey(event: TourKey): 1 | -1 | undefined {
  if (event.metaKey || (event.ctrlKey && !event.altKey)) return undefined;
  if (event.key === ']') return 1;
  if (event.key === '[') return -1;
  return undefined;
}
