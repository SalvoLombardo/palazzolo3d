import { PerspectiveCamera } from 'three';

/**
 * Camera prospettica: gli oggetti lontani appaiono più piccoli, come per l'occhio.
 * Vedi docs/glossary-3d.md#camera.
 *
 * Valori scelti per una città vista a piedi o da un drone basso, in metri (ADR-0003):
 * - FOV verticale 50°: vicino a quello di un obiettivo "normale"; valori alti deformano
 *   le facciate ai bordi.
 * - near 0,5 m / far 4000 m: il disegno avviene solo tra questi due piani (il frustum,
 *   docs/glossary-3d.md#frustum-e-frustum-culling). Il centro storico sta in circa 1 km;
 *   4 km includono il paesaggio intorno. Il rapporto far/near (8000) resta moderato: la
 *   precisione del depth buffer si concentra vicino al piano near, e un near troppo
 *   piccolo farebbe sfarfallare superfici vicine come strada e terreno
 *   (docs/glossary-3d.md#depth-buffer-e-z-fighting).
 */
export const CAMERA_FOV_DEG = 50;
export const CAMERA_NEAR_M = 0.5;
export const CAMERA_FAR_M = 4000;

export function createCamera(): PerspectiveCamera {
  // Aspetto provvisorio 1: quello vero arriva dal primo viewport misurato.
  return new PerspectiveCamera(CAMERA_FOV_DEG, 1, CAMERA_NEAR_M, CAMERA_FAR_M);
}

/**
 * Aggiorna l'aspetto della camera. Three.js non ricalcola da solo la matrice di proiezione
 * (la "lente" che trasforma il 3D in 2D) quando cambiano i parametri: va chiesto
 * esplicitamente, altrimenti l'immagine resta schiacciata o stirata.
 */
export function applyAspect(camera: PerspectiveCamera, aspect: number): void {
  camera.aspect = aspect;
  camera.updateProjectionMatrix();
}
