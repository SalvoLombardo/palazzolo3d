# ADR-0009: Pannello di debug proprio invece di lil-gui

- **Stato:** Accettato (2026-12-04)
- **Data:** 2026-12-04
- **Decisori:** sviluppo (decisione non bloccante: nessuna dipendenza, nessun servizio, strumento solo per chi sviluppa)
- **Collegati:** [roadmap M1.7](../roadmap.md), [sicurezza](../security.md), [prestazioni](../performance.md), [ADR-0008](0008-caricamento-degli-asset.md)

## Contesto

M1.7 chiede un pannello aperto con `?debug` che mostri FPS, draw call, triangoli e memoria GPU, assente dal JavaScript scaricato da chi visita il sito. La roadmap indicava **lil-gui**, lo strumento più usato negli esempi di Three.js.

Esaminandolo (sia la copia inclusa in Three.js, v0.17, sia il pacchetto npm, v0.21), sono emersi due problemi:

- **inietta il proprio CSS** creando un elemento `<style>`, che la nostra CSP (`style-src 'self'`, senza `'unsafe-inline'`) blocca. L'alternativa sarebbe disattivare l'iniezione e servire a parte il suo CSS, che nella copia di Three.js non esiste come file: si dovrebbe aggiungere il pacchetto npm come dipendenza di runtime;
- **imposta nomi e titoli con `innerHTML`** (cinque punti nel codice). Con le nostre etichette costanti non è pericoloso, ma contraddice la regola del progetto e renderebbe impossibile attivare **Trusted Types**, l'irrobustimento previsto in docs/security.md.

Ciò che serve oggi è poco: una decina di valori in sola lettura e un interruttore.

## Opzioni considerate

1. **lil-gui da npm** (MIT, ~10 KiB compressi), con `injectStyles: false` e il suo `lil-gui.css` caricato a parte.
   - Pro: controlli pronti (cursori, colori, cartelle) per le messe a punto future.
   - Contro: dipendenza di runtime in più; `innerHTML` incompatibile con Trusted Types; per ora ne useremmo una minima parte.
2. **lil-gui incluso in Three.js**: nessuna dipendenza nuova, ma CSS iniettato con `<style>` (bloccato) e stesso uso di `innerHTML`.
3. **Pannello proprio**, ~100 righe: DOM costruito con `createElement` e `textContent`, CSS in un file del nostro dominio, caricato con un import dinamico solo con `?debug`.
   - Pro: nessuna dipendenza; nessun HTML come stringa; CSP invariata; accessibile (sezione con nome, lista di definizioni, casella con etichetta); 1,1 KiB compressi.
   - Contro: i controlli interattivi vanno scritti quando serviranno (elementi nativi `<input type="range">`, `<input type="color">`).

## Decisione

Opzione 3: `src/engine/debug/` (`frameStats.ts` per la logica, testata in Node; `DebugPanel.ts` per il DOM; `loadDebugPanel.ts` con l'import dinamico, unico punto esportato dal motore).

- **Caricamento**: il foglio di stile si importa come URL (`?url`) e si collega con un `<link>` all'apertura. Un normale `import './debugPanel.css'` verrebbe portato da Astro nell'HTML della pagina, quindi scaricato da tutti (verificato in build).
- **Rendering continuo**: con il rendering on demand, a scena ferma gli FPS sono 0. L'opzione "Continuous rendering" chiede un nuovo frame dopo ogni frame disegnato, per misurare quanti frame regge il dispositivo.
- **Etichette**: in inglese tecnico, non tradotte. È uno strumento per chi sviluppa, non parte dell'interfaccia del sito.

## Conseguenze

- Positive:
  - CSP invariata;
  - nessuna dipendenza;
  - compatibile con Trusted Types;
  - lo script di budget verifica che il codice del pannello stia **solo** nel suo chunk (regola `isolatedModules`, che fallisce anche se il marcatore sparisce);
  - e2e su caricamento, contatori, rendering continuo, bfcache e axe.
- Negative / costi accettati: i controlli di messa a punto (luci, materiali, qualità) andranno aggiunti a mano quando servono, con elementi HTML nativi.
- Cosa ci farebbe rivedere la decisione: un bisogno di molti controlli interattivi; una versione di lil-gui senza `innerHTML` e con il CSS distribuito come file.
