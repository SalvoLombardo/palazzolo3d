import type { CameraView, Vec3Tuple } from './cameraView.ts';

/**
 * Transizioni animate della camera tra due inquadrature (bookmark). Funzioni pure: il
 * sottosistema dei controlli le chiama a ogni frame con il tempo trascorso.
 *
 * Si interpolano separatamente la posizione della camera e il punto guardato: a metà
 * transizione la camera è a metà strada e guarda un punto a metà strada. Il percorso è
 * una linea retta: per le piazze del prototipo basta; con gli edifici veri si valuterà
 * un arco che passi più in alto. Vedi docs/glossary-3d.md#interpolazione-ed-easing.
 */

const MIN_DURATION_S = 0.6;
const MAX_DURATION_S = 2;
/** Metri percorsi al secondo, oltre la durata minima: i salti lunghi durano di più. */
const SPEED_M_PER_S = 60;

/**
 * Easing "ease-in-out" cubico: parte piano, accelera, rallenta all'arrivo. Un movimento
 * a velocità costante parte e si ferma di colpo, ed è più faticoso da seguire con lo
 * sguardo. Riceve e restituisce un valore tra 0 e 1.
 */
export function easeInOutCubic(t: number): number {
  const x = Math.min(Math.max(t, 0), 1);
  return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
}

function lerp(a: Vec3Tuple, b: Vec3Tuple, t: number): Vec3Tuple {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function distance(a: Vec3Tuple, b: Vec3Tuple): number {
  return Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
}

/**
 * Inquadratura al progresso `progress` (0 = partenza, 1 = arrivo, già normalizzato sul
 * tempo). L'easing è applicato qui.
 */
export function interpolateView(from: CameraView, to: CameraView, progress: number): CameraView {
  const t = easeInOutCubic(progress);
  return { position: lerp(from.position, to.position, t), target: lerp(from.target, to.target, t) };
}

/**
 * Durata della transizione, in secondi: cresce con lo spostamento più lungo (della camera
 * o del punto guardato), entro limiti che la tengono percepibile ma mai noiosa.
 * Un salto nullo dura 0: non c'è nulla da animare.
 */
export function transitionDurationSeconds(from: CameraView, to: CameraView): number {
  const travel = Math.max(distance(from.position, to.position), distance(from.target, to.target));
  if (travel === 0) return 0;
  return Math.min(MAX_DURATION_S, MIN_DURATION_S + travel / SPEED_M_PER_S);
}
