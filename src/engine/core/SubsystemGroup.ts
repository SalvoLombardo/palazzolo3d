import type { Subsystem } from './Subsystem.ts';

type GroupState = 'idle' | 'initializing' | 'ready' | 'disposed';

/**
 * Inizializza, aggiorna e distrugge un insieme ordinato di sottosistemi.
 *
 * Regole (le stesse di un container di dipendenze o dei context manager annidati):
 * - `init` in ordine di registrazione, uno alla volta;
 * - `dispose` in ordine INVERSO: si chiude prima chi dipende dagli altri;
 * - se un `init` fallisce, si distruggono il sottosistema fallito e quelli già pronti,
 *   poi si propaga l'errore: niente risorse orfane sulla GPU;
 * - se `dispose` arriva mentre `init` è ancora in corso (l'utente cambia pagina durante
 *   il caricamento), l'inizializzazione si interrompe e tutto viene liberato.
 */
export class SubsystemGroup {
  private readonly subsystems: readonly Subsystem[];
  private readonly initialized: Subsystem[] = [];
  private state: GroupState = 'idle';

  constructor(subsystems: readonly Subsystem[]) {
    const names = new Set<string>();
    for (const { name } of subsystems) {
      if (names.has(name)) throw new Error(`Duplicate subsystem name: "${name}"`);
      names.add(name);
    }
    this.subsystems = [...subsystems];
  }

  get isReady(): boolean {
    return this.state === 'ready';
  }

  get isDisposed(): boolean {
    return this.state === 'disposed';
  }

  async init(): Promise<void> {
    if (this.state !== 'idle') {
      throw new Error(`Cannot initialize subsystems in state "${this.state}"`);
    }
    this.state = 'initializing';

    for (const subsystem of this.subsystems) {
      try {
        await subsystem.init?.();
      } catch (error) {
        // Il sottosistema fallito può aver allocato qualcosa prima dell'errore: anche lui
        // va distrutto (per contratto il suo dispose regge un init a metà).
        if (this.isDisposed) {
          // `dispose()` era già arrivato durante l'await (spesso è proprio la causa
          // dell'errore, es. un caricamento interrotto): gli altri sono già stati distrutti.
          subsystem.dispose();
        } else {
          this.initialized.push(subsystem);
          this.dispose();
        }
        throw new Error(`Subsystem "${subsystem.name}" failed to initialize`, { cause: error });
      }
      this.initialized.push(subsystem);
      // `dispose()` chiamato durante l'await: chi è già in lista è stato distrutto,
      // resta da distruggere solo il sottosistema appena inizializzato.
      if (this.isDisposed) {
        subsystem.dispose();
        return;
      }
    }
    this.state = 'ready';
  }

  /**
   * Chiama `update` di tutti i sottosistemi, in ordine. Restituisce `true` se almeno uno
   * sta ancora animando. Tutti vengono aggiornati anche quando il primo risponde `true`:
   * ognuno deve avanzare lo stesso `dt`.
   */
  update(dtSeconds: number): boolean {
    if (!this.isReady) return false;
    let animating = false;
    for (const subsystem of this.initialized) {
      if (subsystem.update?.(dtSeconds) === true) animating = true;
    }
    return animating;
  }

  /**
   * Distrugge i sottosistemi inizializzati in ordine inverso. Idempotente. Un errore in un
   * `dispose` non impedisce di distruggere gli altri: gli errori vengono raccolti e
   * rilanciati alla fine.
   */
  dispose(): void {
    if (this.isDisposed) return;
    this.state = 'disposed';

    const errors: unknown[] = [];
    while (this.initialized.length > 0) {
      const subsystem = this.initialized.pop();
      try {
        subsystem?.dispose();
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length > 0) {
      throw new AggregateError(errors, 'One or more subsystems failed to dispose');
    }
  }
}
