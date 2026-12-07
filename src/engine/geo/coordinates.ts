/**
 * Conversioni di coordinate del motore (ADR-0003): da UTM 33N (metri) alla scena e ritorno.
 *
 * Stessa convenzione di `pipeline/palazzolo_pipeline/geo.py`; le due implementazioni sono
 * verificate con gli stessi vettori di test (`tests/fixtures/geo-vectors.json`).
 *
 * Il motore non contiene librerie di proiezione: da longitudine/latitudine a UTM converte la
 * pipeline, in build. Qui restano solo sottrazioni, perché i dati arrivano già in UTM.
 *
 * Perché un'origine locale: la GPU lavora in `float32` (circa 7 cifre significative). Una
 * coordinata UTM come 4 101 732 m perderebbe mezzo metro di precisione e i vertici
 * "tremerebbero"; vicino all'origine, entro pochi km, la precisione è sub-millimetrica.
 * Vedi glossario: [sistema di coordinate](../../../docs/glossary-3d.md#sistema-di-coordinate).
 */

/** Punto UTM 33N (metri) che diventa (0, 0, 0) nella scena (`content/world.json`). */
export interface SceneOrigin {
  readonly easting: number;
  readonly northing: number;
  readonly elevation: number;
}

/** Punto UTM 33N con quota, in metri. */
export interface UtmPoint {
  readonly easting: number;
  readonly northing: number;
  readonly elevation: number;
}

export type Vector3Tuple = readonly [x: number, y: number, z: number];

/**
 * Da UTM a scena: x verso Est, y verso l'alto, z verso **Sud**. Three.js è destrorso con Y in
 * alto: se X punta a Est, il Nord cade su −Z (un punto a Nord dell'origine ha z < 0).
 */
export function utmToScene(origin: SceneOrigin, point: UtmPoint): Vector3Tuple {
  return [
    point.easting - origin.easting,
    point.elevation - origin.elevation,
    -(point.northing - origin.northing),
  ];
}

/** Inversa di `utmToScene`. */
export function sceneToUtm(origin: SceneOrigin, [x, y, z]: Vector3Tuple): UtmPoint {
  return {
    easting: origin.easting + x,
    northing: origin.northing - z,
    elevation: origin.elevation + y,
  };
}

const DEGREES_TO_RADIANS = Math.PI / 180;
const FULL_TURN = 2 * Math.PI;

/**
 * Da azimut geografico (gradi, 0 = Nord, senso orario) alla rotazione attorno a Y da
 * assegnare a `object.rotation.y` (radianti), per un oggetto che a rotazione zero guarda
 * verso −Z, cioè verso Nord.
 *
 * In Three.js una rotazione positiva attorno a Y è antioraria vista dall'alto, mentre
 * l'azimut cresce in senso orario: da qui il segno meno. Il risultato è in (−π, π], così
 * ogni orientamento ha un solo valore (−π e π sono la stessa direzione: si sceglie π).
 */
export function azimuthToYaw(azimuthDeg: number): number {
  const yaw = -azimuthDeg * DEGREES_TO_RADIANS;
  const normalized = yaw - FULL_TURN * Math.round(yaw / FULL_TURN);
  return normalized <= -Math.PI + 1e-9 ? Math.PI : normalized;
}

/**
 * Come `azimuthToYaw`, ma per un **modello** che a rotazione zero guarda verso **+Z**: è il
 * "davanti" di un asset glTF secondo la specifica, cioè −Y in Blender (docs/asset-pipeline.md).
 * Monumenti, segnaposto e in futuro arredi usano questa (M4.3, ADR-0018). Il modello va girato
 * di mezzo giro in più: il suo retro guarda dove guarderebbe un oggetto rivolto a −Z.
 */
export function modelYaw(azimuthDeg: number): number {
  return azimuthToYaw(azimuthDeg + 180);
}

/** Vettore unitario orizzontale nella direzione dell'azimut: Nord = (0, 0, −1). */
export function azimuthToDirection(azimuthDeg: number): Vector3Tuple {
  const radians = azimuthDeg * DEGREES_TO_RADIANS;
  return [Math.sin(radians), 0, -Math.cos(radians)];
}

/**
 * Vettore unitario verso un punto del cielo dato come azimut (gradi da nord, in senso orario) ed
 * elevazione (gradi sopra l'orizzonte): è il modo in cui gli astronomi danno la posizione del
 * sole. Elevazione 0 = sull'orizzonte, come `azimuthToDirection`; 90 = allo zenit (+Y).
 * docs/glossary-3d.md#sistema-di-coordinate.
 */
export function skyDirection(azimuthDeg: number, elevationDeg: number): Vector3Tuple {
  const [x, , z] = azimuthToDirection(azimuthDeg);
  const elevation = elevationDeg * DEGREES_TO_RADIANS;
  const horizontal = Math.cos(elevation);
  return [x * horizontal, Math.sin(elevation), z * horizontal];
}
