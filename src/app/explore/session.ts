import type { Viewer } from './viewer.ts';

/** Stato visibile della pagina Esplora (attributo `data-state` del contenitore). */
export type ExploreState = 'loading' | 'ready' | 'unsupported' | 'error';

export interface ExploreSessionOptions {
  /** Il browser può disegnare la scena? (WebGL2, vedi `webgl.ts`) */
  readonly isSupported: () => boolean;
  /** Scarica il viewer (import dinamico) e lo crea. */
  readonly loadViewer: () => Promise<Viewer>;
  readonly setState: (state: ExploreState) => void;
  readonly reportError: (error: unknown) => void;
}

/**
 * Una "sessione" della vista 3D: dall'apertura della pagina alla sua chiusura.
 *
 * La parte delicata sono le gare: l'utente può lasciare la pagina mentre il motore si
 * sta ancora scaricando o avviando. In quel caso non si deve né mostrare "pronto" né
 * lasciare un motore vivo senza proprietario (contesto WebGL e memoria GPU sprecati).
 * Chiusa la sessione, ogni risultato in ritardo viene ignorato e il viewer liberato.
 *
 * Le dipendenze dal browser sono iniettate: la logica si verifica con test unitari,
 * il cablaggio vero (`boot.ts`) negli e2e.
 */
export class ExploreSession {
  private readonly options: ExploreSessionOptions;
  private viewer: Viewer | undefined;
  private closed = false;

  constructor(options: ExploreSessionOptions) {
    this.options = options;
  }

  async start(): Promise<void> {
    if (!this.options.isSupported()) {
      this.options.setState('unsupported');
      return;
    }
    this.options.setState('loading');
    try {
      const viewer = await this.options.loadViewer();
      if (this.isClosed()) {
        viewer.dispose();
        return;
      }
      this.viewer = viewer;
      await viewer.ready;
      if (!this.isClosed()) this.options.setState('ready');
    } catch (error) {
      if (this.isClosed()) return;
      this.viewer?.dispose();
      this.viewer = undefined;
      this.options.setState('error');
      this.options.reportError(error);
    }
  }

  /**
   * Letto con un metodo e non con `this.closed` direttamente: dopo un `await` TypeScript
   * continuerebbe a considerare valido il controllo fatto prima dell'attesa, ma nel
   * frattempo `close()` può essere stato chiamato.
   */
  private isClosed(): boolean {
    return this.closed;
  }

  /** Chiude la sessione e libera il viewer. Idempotente. */
  close(): void {
    this.closed = true;
    this.viewer?.dispose();
    this.viewer = undefined;
  }
}
