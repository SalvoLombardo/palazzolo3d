import type { Vector3 } from 'three';
import {
  DataTexture,
  LinearMipmapLinearFilter,
  RGBAFormat,
  SRGBColorSpace,
  Sprite,
  SpriteMaterial,
  type PerspectiveCamera,
  type Raycaster,
} from 'three';

/**
 * Marcatori dei punti di interesse (M4.5.1, ADR-0020): un dischetto sopra ogni POI, sempre
 * della stessa dimensione sullo schermo e sempre visibile, anche dietro un edificio.
 *
 * Ogni marcatore è uno **sprite** (docs/glossary-3d.md#sprite-e-billboard): un quadrato che la GPU gira
 * sempre verso la camera, con una texture. Con `sizeAttenuation: false` non rimpicciolisce
 * con la distanza: un POI lontano resta cliccabile quanto uno vicino.
 *
 * Questa classe è il **registro** dei marcatori in scena, condiviso fra chi li crea (le zone,
 * `poiLayer.ts`) e chi li cerca (il picking, `Engine.pickPoi`). Possiede le risorse comuni a
 * tutti i marcatori, una texture e due materiali (normale e selezionato), e le libera con
 * `dispose()`. Ricorda anche il POI selezionato quando il suo marcatore non c'è: se la zona
 * esce di scena e poi rientra, il marcatore torna evidenziato.
 */

/** Lato del marcatore in pixel CSS: sopra i 24 px minimi di WCAG 2.5.8 per un bersaglio. */
export const MARKER_SIZE_PX = 28;
/** Il marcatore selezionato è più grande, oltre che di un altro colore (WCAG 1.4.1). */
export const SELECTED_SCALE = 1.35;
/**
 * Disegnati per ultimi: con il depth test spento coprirebbero comunque la scena, ma l'ordine
 * evita che un oggetto trasparente disegnato dopo li sbiadisca.
 */
const MARKER_RENDER_ORDER = 10;
const MARKER_COLOR = '#fff4dc';
const SELECTED_COLOR = '#f2a23a';
const TEXTURE_SIZE = 64;

/**
 * Texture del dischetto, calcolata pixel per pixel: riempimento chiaro e anello scuro, con il
 * bordo sfumato su un pixel (antialiasing). Niente `<canvas>` né immagini da scaricare: la
 * stessa funzione gira nel browser e nei test in Node. Il materiale moltiplica questi colori
 * per il proprio, così una sola texture serve a entrambi gli stati.
 */
export function discTexture(size = TEXTURE_SIZE): DataTexture {
  const data = new Uint8Array(size * size * 4);
  const centre = size / 2;
  const radius = size / 2 - 1;
  const ring = size * 0.14;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const distance = Math.hypot(x + 0.5 - centre, y + 0.5 - centre);
      const alpha = Math.min(1, Math.max(0, radius - distance + 0.5));
      const inRing = distance > radius - ring;
      const shade = inRing ? 58 : 255;
      const offset = (y * size + x) * 4;
      data[offset] = shade;
      data[offset + 1] = inRing ? 42 : 255;
      data[offset + 2] = inRing ? 26 : 255;
      data[offset + 3] = Math.round(alpha * 255);
    }
  }
  const texture = new DataTexture(data, size, size, RGBAFormat);
  texture.colorSpace = SRGBColorSpace;
  // Mipmap: il dischetto da 64 px si vede a 28-56 px reali (docs/glossary-3d.md#texture-e-mipmap).
  texture.generateMipmaps = true;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/** Dove si trova un POI e se è selezionato: per la sonda dei test e per il debug. */
export interface PoiDescription {
  readonly id: string;
  readonly position: readonly [x: number, y: number, z: number];
  readonly selected: boolean;
}

export class PoiMarkers {
  private readonly texture = discTexture();
  private readonly material = this.createMaterial(MARKER_COLOR);
  private readonly selectedMaterial = this.createMaterial(SELECTED_COLOR);
  private readonly sprites = new Map<string, Sprite>();
  private selectedId: string | undefined;
  /** Scala che dà a uno sprite `MARKER_SIZE_PX` pixel di lato: dipende da camera e viewport. */
  private baseScale = 0.04;
  private disposed = false;

  /** Il POI selezionato, anche se il suo marcatore ora non è in scena. */
  get selected(): string | undefined {
    return this.selectedId;
  }

  /**
   * Crea il marcatore di un POI in `position` (coordinate di scena). Lo aggiunge chi lo
   * chiede al proprio nodo: il marcatore segue così la zona.
   */
  create(id: string, position: Vector3): Sprite {
    if (this.disposed) throw new Error('PoiMarkers used after dispose()');
    if (this.sprites.has(id)) throw new Error(`POI "${id}" is already in the scene`);
    const sprite = new Sprite(this.material);
    sprite.name = `poi-${id}`;
    sprite.userData.poiId = id;
    sprite.position.copy(position);
    sprite.renderOrder = MARKER_RENDER_ORDER;
    // Nessun movimento: la matrice si calcola una volta (docs/glossary-3d.md#trasformazioni).
    sprite.matrixAutoUpdate = false;
    this.sprites.set(id, sprite);
    this.applyStyle(id, sprite);
    return sprite;
  }

  /** Dimentica il marcatore (la zona lo toglie dalla scena). Il materiale resta: è condiviso. */
  delete(id: string): void {
    this.sprites.delete(id);
  }

  /** Posizione di un POI in scena, o `undefined` se la sua zona non è caricata. */
  positionOf(id: string): Vector3 | undefined {
    return this.sprites.get(id)?.position.clone();
  }

  /** Seleziona un POI (o nessuno); restituisce `true` se qualcosa è cambiato. */
  select(id: string | undefined): boolean {
    if (id === this.selectedId) return false;
    const previous = this.selectedId;
    this.selectedId = id;
    for (const changed of [previous, id]) {
      const sprite = changed === undefined ? undefined : this.sprites.get(changed);
      if (changed !== undefined && sprite !== undefined) this.applyStyle(changed, sprite);
    }
    return true;
  }

  /**
   * Il POI colpito da un raggio, il più vicino alla camera se sono più d'uno sovrapposti, o
   * `undefined`. Il raggio deve venire da `raycaster.setFromCamera`: per gli sprite che non
   * rimpiccioliscono con la distanza Three.js ha bisogno di sapere da quale camera si guarda.
   */
  pick(raycaster: Raycaster): string | undefined {
    const [hit] = raycaster.intersectObjects([...this.sprites.values()], false);
    const id: unknown = hit?.object.userData.poiId;
    return typeof id === 'string' ? id : undefined;
  }

  /**
   * Ricalcola la scala degli sprite per la nuova altezza del viewport (pixel CSS).
   *
   * Con `sizeAttenuation: false` lo shader moltiplica la scala per la distanza, che la
   * proiezione poi divide: resta `altezza sullo schermo = scala × P[1][1] / 2` in coordinate
   * normalizzate (da −1 a 1 sull'altezza). `P[1][1]` è il termine della matrice di proiezione
   * che dipende dal campo visivo verticale (docs/glossary-3d.md#camera).
   */
  resize(viewportHeight: number, camera: PerspectiveCamera): void {
    const focal = camera.projectionMatrix.elements[5];
    this.baseScale = (2 * MARKER_SIZE_PX) / (focal * Math.max(1, viewportHeight));
    for (const [id, sprite] of this.sprites) this.applyStyle(id, sprite);
  }

  /** Posizione e stato dei marcatori in scena, ordinati per `id`. */
  describe(): PoiDescription[] {
    return [...this.sprites]
      .map(([id, sprite]) => ({
        id,
        position: sprite.position.toArray(),
        selected: id === this.selectedId,
      }))
      .sort((a, b) => a.id.localeCompare(b.id));
  }

  /** Libera texture e materiali. I marcatori li tolgono le zone. Idempotente. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.sprites.clear();
    this.material.dispose();
    this.selectedMaterial.dispose();
    this.texture.dispose();
  }

  private createMaterial(color: string): SpriteMaterial {
    return new SpriteMaterial({
      map: this.texture,
      color,
      sizeAttenuation: false,
      // Sempre visibili: un POI dentro la navata (la basilica) o dietro un palazzo resta
      // raggiungibile. Il depth test confronta la distanza di ogni pixel con quella già
      // disegnata (docs/glossary-3d.md#depth-buffer-e-z-fighting): spento, il marcatore copre tutto.
      depthTest: false,
      depthWrite: false,
      transparent: true,
      // Niente nebbia: il marcatore è interfaccia, non paesaggio. Sfumato nella foschia della
      // vista d'insieme perderebbe il contrasto con lo sfondo (docs/art-direction.md §3).
      fog: false,
    });
  }

  private applyStyle(id: string, sprite: Sprite): void {
    const selected = id === this.selectedId;
    sprite.material = selected ? this.selectedMaterial : this.material;
    sprite.scale.setScalar(this.baseScale * (selected ? SELECTED_SCALE : 1));
    sprite.updateMatrix();
  }
}
