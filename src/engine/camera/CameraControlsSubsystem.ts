import { MathUtils, type PerspectiveCamera } from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

import type { Subsystem } from '../core/Subsystem.ts';
import type { CameraAction } from '../input/actions.ts';
import { assertValidConstraints, type CameraSetup, type CameraView } from './cameraView.ts';
import { interpolateView, transitionDurationSeconds } from './transition.ts';

export interface CameraControlsOptions {
  readonly camera: PerspectiveCamera;
  /** Elemento che riceve mouse, touch e rotella (il canvas). */
  readonly element: HTMLElement;
  readonly setup: CameraSetup;
  /**
   * Movimento fluido consentito? `false` con `prefers-reduced-motion` o in modalità
   * deterministica: niente inerzia e transizioni istantanee. Letto a ogni uso, così segue
   * la preferenza anche se l'utente la cambia con la pagina aperta.
   */
  readonly smoothMotion: () => boolean;
  /**
   * Quota del suolo sotto (x, z), o `undefined` dove non c'è terreno (M2.4.2). Senza, la
   * camera è limitata solo dall'angolo polare, che la tiene sopra il piano del bersaglio.
   */
  readonly groundHeight?: (x: number, z: number) => number | undefined;
  /** Chiede un nuovo frame al render loop. */
  readonly invalidate: () => void;
}

export interface GoToOptions {
  /** Animare il salto (default `true`); ignorato se il movimento fluido non è consentito. */
  readonly animate?: boolean;
}

interface Transition {
  readonly from: CameraView;
  readonly to: CameraView;
  readonly durationS: number;
  elapsedS: number;
}

/** Quanto l'inerzia rallenta a ogni frame (0–1): più basso = scivola più a lungo. */
const DAMPING_FACTOR = 0.12;

/**
 * Ampiezza di un passo da tastiera. Con l'inerzia attiva il passo viene percorso in modo
 * graduale in alcuni frame; tenendo premuto il tasto la ripetizione automatica produce un
 * movimento continuo.
 */
const ORBIT_STEP_RAD = MathUtils.degToRad(8);
/** Pan in pixel dello schermo: `OrbitControls` lo converte in metri in base alla distanza. */
const PAN_STEP_PX = 40;
/** Ogni passo di zoom cambia la distanza del 20%: avvicinarsi resta proporzionale. */
const ZOOM_STEP_SCALE = 1.2;

/**
 * Altezza minima della camera sopra il suolo, in metri: poco più degli occhi di una persona.
 * Il near plane (0,5 m) resta così sempre ben sopra il terreno e non lo taglia.
 */
export const GROUND_CLEARANCE_M = 2;

/**
 * Navigazione in orbita attorno al luogo (ADR-0007): un dito o il tasto sinistro ruotano,
 * due dita o il tasto destro spostano (pan), pizzico o rotella avvicinano.
 *
 * Avvolge `OrbitControls` di Three.js, che gestisce i gesti, e ci aggiunge ciò che serve al
 * progetto: i limiti della scena, il rendering on demand e le transizioni tra bookmark.
 *
 * Rendering on demand: `OrbitControls` emette `change` quando l'utente muove la camera;
 * qui si traduce in `invalidate()`. Con l'inerzia attiva la camera continua a scivolare
 * dopo il rilascio: `update(dt)` restituisce `true` finché si muove, poi il loop si ferma.
 */
export class CameraControlsSubsystem implements Subsystem {
  readonly name = 'camera-controls';
  private readonly options: CameraControlsOptions;
  private controls: OrbitControls | undefined;
  private transition: Transition | undefined;

  constructor(options: CameraControlsOptions) {
    assertValidConstraints(options.setup.constraints);
    this.options = options;
  }

  /** Inquadratura attuale, o `undefined` prima di `init`. */
  get view(): CameraView | undefined {
    if (this.controls === undefined) return undefined;
    const { position } = this.options.camera;
    const { target } = this.controls;
    return {
      position: [position.x, position.y, position.z],
      target: [target.x, target.y, target.z],
    };
  }

  init(): void {
    const { camera, element, setup } = this.options;
    const { constraints } = setup;
    const controls = new OrbitControls(camera, element);

    controls.minDistance = constraints.minDistance;
    controls.maxDistance = constraints.maxDistance;
    // Angolo polare: 0 = camera allo zenit del bersaglio. Il limite massimo sotto 90° la
    // tiene sopra il bersaglio, quindi sopra il suolo. Vedi docs/glossary-3d.md#coordinate-sferiche.
    controls.maxPolarAngle = MathUtils.degToRad(constraints.maxPolarAngleDeg);
    // Il bersaglio non può allontanarsi più di `radius` dal centro del luogo.
    controls.cursor.set(...constraints.bounds.center);
    controls.maxTargetRadius = constraints.bounds.radius;
    // Pan parallelo al suolo (come una mappa) invece che al piano dello schermo: spostarsi
    // non cambia l'altezza del bersaglio, che resta a terra.
    controls.screenSpacePanning = false;
    controls.enableDamping = this.options.smoothMotion();
    controls.dampingFactor = DAMPING_FACTOR;

    controls.addEventListener('change', this.handleChange);
    controls.addEventListener('start', this.handleUserStart);
    this.controls = controls;
    this.applyView(setup.view);
  }

  update(dtSeconds: number): boolean {
    const controls = this.controls;
    if (controls === undefined) return false;
    if (this.transition !== undefined) return this.advanceTransition(dtSeconds);
    // Inerzia: `update` restituisce true finché la camera si sta ancora muovendo.
    const moving = controls.update();
    this.keepAboveGround();
    return moving;
  }

  /** Porta la camera su un'inquadratura, con una transizione se consentita. */
  goTo(view: CameraView, options: GoToOptions = {}): void {
    const current = this.view;
    if (current === undefined) throw new Error('Camera controls are not initialized');
    const animate = (options.animate ?? true) && this.options.smoothMotion();
    const durationS = animate ? transitionDurationSeconds(current, view) : 0;
    if (durationS === 0) {
      this.transition = undefined;
      this.applyView(view);
      return;
    }
    this.transition = { from: current, to: view, durationS, elapsedS: 0 };
    this.options.invalidate();
  }

  /**
   * Esegue un'azione discreta (tastiera, pulsanti). Usa i metodi pubblici di
   * `OrbitControls`, così valgono gli stessi limiti e la stessa inerzia dei gesti; come un
   * gesto, interrompe una transizione in corso.
   */
  perform(action: CameraAction): void {
    const controls = this.controls;
    if (controls === undefined) throw new Error('Camera controls are not initialized');
    this.transition = undefined;
    switch (action.type) {
      case 'orbit':
        if (action.direction === 'left') controls.rotateLeft(ORBIT_STEP_RAD);
        else if (action.direction === 'right') controls.rotateLeft(-ORBIT_STEP_RAD);
        // Verso l'alto = la camera sale e guarda più dall'alto (angolo polare minore).
        else if (action.direction === 'up') controls.rotateUp(ORBIT_STEP_RAD);
        else controls.rotateUp(-ORBIT_STEP_RAD);
        break;
      case 'pan':
        if (action.direction === 'left') controls.pan(PAN_STEP_PX, 0);
        else if (action.direction === 'right') controls.pan(-PAN_STEP_PX, 0);
        // Con il pan parallelo al suolo, lo spostamento verticale sullo schermo diventa
        // "avanti/indietro" nella direzione in cui guarda la camera.
        else if (action.direction === 'forward') controls.pan(0, PAN_STEP_PX);
        else controls.pan(0, -PAN_STEP_PX);
        break;
      case 'zoom':
        // Attenzione: `dollyIn(s)` moltiplica la distanza per `s` (la rotella gli passa valori
        // < 1) e `dollyOut(s)` la divide. Per avvicinarsi del 20% si passa quindi 1/1,2.
        // Scoperto dal test unitario: con `dollyIn(1.2)` la camera si allontanava.
        if (action.direction === 'in') controls.dollyIn(1 / ZOOM_STEP_SCALE);
        else controls.dollyOut(1 / ZOOM_STEP_SCALE);
        break;
    }
    this.options.invalidate();
  }

  dispose(): void {
    const controls = this.controls;
    if (controls === undefined) return;
    controls.removeEventListener('change', this.handleChange);
    controls.removeEventListener('start', this.handleUserStart);
    // Rimuove i listener sul canvas e sul documento e ripristina `touch-action`.
    controls.dispose();
    this.controls = undefined;
    this.transition = undefined;
  }

  private advanceTransition(dtSeconds: number): boolean {
    const transition = this.transition;
    if (transition === undefined) return false;
    transition.elapsedS += dtSeconds;
    const progress = Math.min(transition.elapsedS / transition.durationS, 1);
    this.applyView(interpolateView(transition.from, transition.to, progress));
    if (progress < 1) return true;
    this.transition = undefined;
    return false;
  }

  /**
   * Posiziona camera e bersaglio, poi `controls.update()` applica i limiti (un bookmark
   * fuori dai limiti viene riportato dentro) e orienta la camera verso il bersaglio.
   */
  private applyView(view: CameraView): void {
    const controls = this.controls;
    if (controls === undefined) return;
    this.options.camera.position.set(...view.position);
    controls.target.set(...view.target);
    controls.update();
    this.keepAboveGround();
    this.options.invalidate();
  }

  /**
   * Se la camera è scesa sotto `GROUND_CLEARANCE_M` dal suolo (zoom o rotazione vicino a un
   * pendio), la si alza in verticale e la si rivolge di nuovo al bersaglio. Il bersaglio non
   * cambia: al prossimo `update()` `OrbitControls` ricalcola distanza e angolo dalla nuova
   * posizione, quindi l'utente continua a girare attorno allo stesso punto, solo un po' più
   * dall'alto. Si corregge dopo `controls.update()` e prima del disegno: il frame con la
   * camera dentro il terreno non arriva mai sullo schermo.
   */
  private keepAboveGround(): void {
    const { camera, groundHeight } = this.options;
    const controls = this.controls;
    if (groundHeight === undefined || controls === undefined) return;
    const ground = groundHeight(camera.position.x, camera.position.z);
    if (ground === undefined) return;
    const minimum = ground + GROUND_CLEARANCE_M;
    if (camera.position.y >= minimum) return;
    camera.position.y = minimum;
    camera.lookAt(controls.target);
  }

  private readonly handleChange = (): void => {
    this.options.invalidate();
  };

  // L'utente prende il controllo: una transizione in corso si interrompe lì dov'è.
  private readonly handleUserStart = (): void => {
    this.transition = undefined;
  };
}
