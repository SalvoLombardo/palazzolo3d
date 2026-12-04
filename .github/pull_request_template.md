## Cosa e perché

<!-- Descrizione in italiano: cosa cambia e perché. Titolo della PR in Conventional Commits (inglese). -->

## Sottotappe

<!-- Link alle voci di docs/roadmap.md completate da questa PR. -->

## Decisioni

<!-- Scelte tecniche prese, con link all'ADR se architetturali. -->

## Screenshot

<!-- Prima/dopo per le modifiche visive; n/a altrimenti. -->

## Checklist di self-review

<!-- Copia della checklist di docs/contributing.md (tests/unit/ci-consistency.test.ts verifica che coincidano). Voce non applicabile: `n/a` con il motivo. -->

**Correttezza**
- [ ] Il codice fa ciò che la sottotappa richiede; i criteri di completamento della roadmap sono verificati.
- [ ] Casi limite considerati (input vuoti, errori di rete, WebGL assente, contenuti mancanti).
- [ ] Nessun errore o warning in console.

**Test**
- [ ] Test nuovi o aggiornati per ogni comportamento introdotto; falliscono senza la modifica.
- [ ] `npm run verify` (e `uv run pytest` se tocca la pipeline) verde in locale.
- [ ] Riferimenti visivi aggiornati solo se il cambiamento è voluto, con prima/dopo nella PR.

**Risorse 3D**
- [ ] Ogni geometria, materiale, texture, render target creato ha un proprietario che ne chiama `dispose()`.
- [ ] Listener, timer, observer rimossi al `dispose()`.
- [ ] Test di memoria verde se si toccano caricamento/scaricamento.

**Prestazioni**
- [ ] Budget rispettati (`npm run check:budgets`); draw call e triangoli invariati o motivati.
- [ ] Nessun lavoro costoso nel render loop (allocazioni per frame, ricerche lineari, `new Vector3()` a ogni frame).
- [ ] Nuove dipendenze: peso misurato e giustificato.

**Sicurezza**
- [ ] Nessun segreto, token o dato personale nel diff.
- [ ] Nessun `innerHTML`/`insertAdjacentHTML` con dati non costanti; contenuti validati.
- [ ] Nessuna risorsa di terze parti aggiunta; CSP invariata o modifica motivata.
- [ ] Nuove dipendenze: licenza compatibile, manutenzione attiva, `npm audit`/`pip-audit` puliti.
- [ ] GitHub Actions nuove o modificate fissate a SHA e con permessi minimi.

**Accessibilità**
- [ ] Utilizzabile da tastiera, focus visibile, etichette e ruoli corretti.
- [ ] axe pulito; `prefers-reduced-motion` rispettato; contrasti verificati.
- [ ] Testi alternativi per le immagini; stringhe UI tradotte in tutte le lingue.

**Documentazione**
- [ ] Commenti sul perché; concetti 3D spiegati con rimando al glossario.
- [ ] Glossario, architettura, roadmap (spunte), CHANGELOG (`Unreleased`) aggiornati.
- [ ] ADR scritto se è stata presa una decisione architetturale.
- [ ] Attribuzioni aggiornate per nuovi dati/asset.
