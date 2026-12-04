/**
 * Contratto comune dei sottosistemi del motore (renderer, camera, input, asset, mondo…).
 *
 * Perché un'interfaccia unica: il motore possiede risorse che il garbage collector di
 * JavaScript NON libera da solo (memoria della GPU, event listener sul `window`, timer).
 * Come le connessioni a un database in un servizio backend, vanno aperte in un ordine
 * preciso e chiuse esplicitamente in ordine inverso. Se ogni sottosistema rispetta lo
 * stesso ciclo di vita, l'`Engine` può orchestrarli senza conoscerne i dettagli.
 * Vedi docs/glossary-3d.md#dispose e docs/architecture.md#52-ciclo-di-vita.
 *
 * Ciclo di vita: `init` → `update(dt)` a ogni frame → `dispose`.
 */
export interface Subsystem {
  /** Nome univoco e leggibile, usato nei messaggi di errore. */
  readonly name: string;

  /**
   * Alloca le risorse. Può essere asincrono (es. caricamento di un file). I sottosistemi
   * vengono inizializzati uno alla volta, nell'ordine in cui sono registrati: chi viene
   * dopo può contare su chi viene prima (la camera esiste prima dei controlli).
   */
  init?(): void | Promise<void>;

  /**
   * Avanza lo stato di `dtSeconds` secondi (animazioni, smorzamento della camera).
   *
   * Restituisce `true` se il sottosistema ha ancora bisogno di frame (sta animando),
   * `false` se è fermo. Serve al rendering on demand: quando nessuno anima, il motore
   * smette di ridisegnare e la batteria del telefono ringrazia.
   * Vedi docs/glossary-3d.md#render-loop.
   */
  update?(dtSeconds: number): boolean;

  /**
   * Libera TUTTE le risorse: memoria GPU, listener, timer. Deve essere idempotente e
   * funzionare anche se `init` non è mai stato chiamato o è fallito a metà.
   */
  dispose(): void;
}
