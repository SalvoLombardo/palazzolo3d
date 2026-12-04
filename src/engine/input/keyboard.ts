import type { CameraAction } from './actions.ts';

/** Le sole proprietà di un `KeyboardEvent` che servono: si testa senza browser. */
export interface KeyInput {
  readonly key: string;
  readonly shiftKey: boolean;
  readonly ctrlKey: boolean;
  readonly altKey: boolean;
  readonly metaKey: boolean;
}

const ORBIT_KEYS: Readonly<Record<string, CameraAction>> = {
  ArrowLeft: { type: 'orbit', direction: 'left' },
  ArrowRight: { type: 'orbit', direction: 'right' },
  ArrowUp: { type: 'orbit', direction: 'up' },
  ArrowDown: { type: 'orbit', direction: 'down' },
};

const PAN_ARROWS: Readonly<Record<string, CameraAction>> = {
  ArrowLeft: { type: 'pan', direction: 'left' },
  ArrowRight: { type: 'pan', direction: 'right' },
  ArrowUp: { type: 'pan', direction: 'forward' },
  ArrowDown: { type: 'pan', direction: 'backward' },
};

/** WASD: la disposizione dei videogiochi, comoda con la mano sinistra mentre la destra usa il mouse. */
const PAN_LETTERS: Readonly<Record<string, CameraAction>> = {
  a: { type: 'pan', direction: 'left' },
  d: { type: 'pan', direction: 'right' },
  w: { type: 'pan', direction: 'forward' },
  s: { type: 'pan', direction: 'backward' },
};

/**
 * `+` e `-` con e senza Shift: su molte tastiere (anche italiane) `+` richiede Shift, e chi
 * preme il tasto "=" / "+" senza Shift si aspetta comunque di avvicinarsi.
 */
const ZOOM_KEYS: Readonly<Record<string, CameraAction>> = {
  '+': { type: 'zoom', direction: 'in' },
  '=': { type: 'zoom', direction: 'in' },
  '-': { type: 'zoom', direction: 'out' },
  _: { type: 'zoom', direction: 'out' },
};

/**
 * Traduce un tasto in un'azione della camera, o `undefined` se il tasto non è nostro.
 *
 * - frecce: ruotano; Shift + frecce o W A S D: spostano; `+` / `-`: zoom;
 * - con Ctrl, Alt o Cmd non si fa nulla: sono scorciatoie del browser o del sistema
 *   (es. Cmd + freccia per tornare indietro) e non vanno mai intercettate.
 *
 * Elenco mostrato all'utente nella finestra di aiuto della pagina Esplora (WCAG 2.1.4:
 * scorciatoie attive solo quando la scena ha il focus).
 */
export function cameraActionForKey(input: KeyInput): CameraAction | undefined {
  if (input.ctrlKey || input.altKey || input.metaKey) return undefined;
  const { key } = input;
  if (Object.hasOwn(ORBIT_KEYS, key)) {
    return input.shiftKey ? PAN_ARROWS[key] : ORBIT_KEYS[key];
  }
  const letter = key.toLowerCase();
  if (Object.hasOwn(PAN_LETTERS, letter)) return PAN_LETTERS[letter];
  if (Object.hasOwn(ZOOM_KEYS, key)) return ZOOM_KEYS[key];
  return undefined;
}
