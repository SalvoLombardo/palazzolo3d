import type { Engine } from '../core/Engine.ts';
import { debugRows, FrameStats } from './frameStats.ts';
// Foglio di stile come URL (`?url`), collegato a mano con un `<link>` quando il pannello si apre.
// Un `import './debugPanel.css'` normale verrebbe portato da Astro nell'HTML della pagina, per
// tutti; `<style>` o stili inline invece li bloccherebbe la CSP (`style-src 'self'`).
import stylesheetUrl from './debugPanel.css?url';

/** Ogni quanto si aggiornano i valori mostrati: abbastanza per leggerli, senza costo. */
const REFRESH_MS = 500;

export interface DebugPanel {
  dispose(): void;
}

/**
 * Pannello di debug (M1.7, ADR-0009): FPS, durata del frame, draw call, triangoli, memoria GPU,
 * modelli in cache e inquadratura, più l'opzione "rendering continuo" per misurare quanti
 * frame regge il dispositivo (con il rendering on demand, a scena ferma gli FPS sono 0).
 *
 * Costruito con il DOM (`createElement`, `textContent`): nessun HTML come stringa, quindi
 * nessun rischio di iniezione e compatibile con Trusted Types. Questo modulo è caricato con un
 * import dinamico (`loadDebugPanel.ts`): non fa parte del motore scaricato da chi visita il
 * sito senza `?debug` (verificato dallo script di budget).
 */
export function createDebugPanel(engine: Engine, container: HTMLElement): DebugPanel {
  const frames = new FrameStats();
  let continuous = false;

  const stylesheet = document.createElement('link');
  stylesheet.rel = 'stylesheet';
  stylesheet.href = stylesheetUrl;
  document.head.append(stylesheet);

  const root = document.createElement('section');
  root.className = 'debug-panel';
  root.dataset.debugPanel = '';
  root.setAttribute('aria-label', 'Debug');

  const title = document.createElement('h2');
  title.className = 'debug-panel-title';
  title.textContent = 'Debug';

  const list = document.createElement('dl');
  const values = new Map<string, HTMLElement>();
  const refresh = (): void => {
    const rows = debugRows({
      fps: frames.fps(performance.now()),
      frameMs: frames.lastFrameMs,
      renderStats: engine.renderStats,
      cachedModels: engine.assets.size,
      cameraView: engine.cameraView,
    });
    for (const row of rows) {
      let value = values.get(row.key);
      if (value === undefined) {
        const entry = document.createElement('div');
        const term = document.createElement('dt');
        term.textContent = row.label;
        value = document.createElement('dd');
        value.dataset.debugStat = row.key;
        entry.append(term, value);
        list.append(entry);
        values.set(row.key, value);
      }
      value.textContent = row.value;
    }
  };

  const toggle = document.createElement('input');
  toggle.type = 'checkbox';
  toggle.dataset.debugContinuous = '';
  const toggleLabel = document.createElement('label');
  toggleLabel.append(toggle, ' Continuous rendering');
  const onToggle = (): void => {
    continuous = toggle.checked;
    if (continuous) engine.invalidate();
  };
  toggle.addEventListener('change', onToggle);

  // Ogni frame disegnato viene contato; in modalità continua se ne chiede subito un altro.
  const unsubscribe = engine.events.on('rendered', () => {
    frames.record(performance.now());
    if (continuous) engine.invalidate();
  });

  root.append(title, list, toggleLabel);
  container.append(root);
  refresh();
  const timer = window.setInterval(refresh, REFRESH_MS);

  let disposed = false;
  return {
    dispose: () => {
      if (disposed) return;
      disposed = true;
      window.clearInterval(timer);
      unsubscribe();
      toggle.removeEventListener('change', onToggle);
      root.remove();
      stylesheet.remove();
    },
  };
}
