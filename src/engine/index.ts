/**
 * API pubblica del motore 3D: l'unico punto da cui il resto dell'applicazione
 * può importare il motore (la regola è verificata dal lint).
 *
 * Si esporta solo ciò che serve a chi usa il motore; tutto il resto (gruppo dei
 * sottosistemi, render loop, adattatori del browser) resta un dettaglio interno,
 * libero di cambiare senza toccare `app/`.
 */
export { Engine, type EngineEvents, type EngineOptions } from './core/Engine.ts';
export { EventBus, type Listener } from './core/EventBus.ts';
export type { FrameScheduler, VisibilitySource } from './core/RenderLoop.ts';
export type { Subsystem } from './core/Subsystem.ts';
