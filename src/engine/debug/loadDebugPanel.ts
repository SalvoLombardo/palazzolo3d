import type { Engine } from '../core/Engine.ts';
import type { DebugPanel } from './DebugPanel.ts';

/**
 * Carica e mostra il pannello di debug (ADR-0009). L'`import()` dinamico è il punto chiave:
 * il bundler mette il pannello (e il suo CSS) in un file separato, scaricato solo quando
 * questa funzione viene chiamata. Il motore che riceve chi visita il sito non lo contiene.
 */
export async function loadDebugPanel(engine: Engine, container: HTMLElement): Promise<DebugPanel> {
  const { createDebugPanel } = await import('./DebugPanel.ts');
  return createDebugPanel(engine, container);
}
