# Sicurezza

> Si applica fin dal prototipo. Anche un sito statico ha superfici di attacco: dipendenze, contenuti, hosting, CI, account.

## 1. Threat model leggero

### Beni da proteggere

| Bene | Perché conta |
|---|---|
| **Integrità del sito** | Un sito defacciato o che distribuisce malware danneggia il Comune e lo studio |
| **Fiducia/reputazione istituzionale** | È un prodotto destinato alla PA |
| **Privacy dei visitatori** | Obblighi GDPR; nessun dato personale dovrebbe uscire verso terzi |
| **Segreti della CI** (token di deploy) | Chi li ottiene può pubblicare qualsiasi cosa |
| **Account** (GitHub, hosting, dominio/DNS) | Controllo totale del progetto |
| **Integrità dei dati e delle attribuzioni** | Violare le licenze (ODbL, CC BY) è un rischio legale |

### Superfici e minacce (STRIDE semplificato)

| # | Superficie | Minaccia | Mitigazioni |
|---|---|---|---|
| T1 | Dipendenze npm/PyPI | Pacchetto compromesso o malevolo (script di installazione, codice iniettato nel bundle) | Lockfile; `npm ci`; dipendenze minime e motivate; Dependabot; `npm audit`/`pip-audit`; revisione dei diff delle dipendenze nelle PR; valutare `ignore-scripts` (§4) |
| T2 | GitHub Actions | Azione di terzi compromessa (tag spostati), injection da titoli/branch delle PR | Actions fissate a SHA completo; zizmor; `permissions` minimi; nessun `pull_request_target` con checkout del codice della PR; nessun input non fidato interpolato in `run:` |
| T3 | Contenuti (Markdown/JSON) | XSS tramite testo malevolo (oggi da PR, domani da CMS) | Validazione con schema; niente HTML grezzo nel Markdown; sanificazione in build; niente `innerHTML` a runtime; CSP restrittiva come seconda linea |
| T4 | Asset GLB/KTX2 | File malformato che sfrutta bug dei parser/decoder | Solo asset dal nostro repository, generati dalla nostra pipeline e validati (glTF-Validator); decoder aggiornati con Three.js; il decoder Basis gira in un worker senza rete e con CSP propria (ADR-0008) |
| T5 | Hosting | Takeover dell'account, deploy non autorizzato | 2FA obbligatoria; token di deploy a privilegi minimi, con scadenza; deploy solo da CI su `main` |
| T6 | DNS/dominio | Dirottamento del dominio, sottodomini orfani | 2FA sul registrar; HSTS; rimozione record DNS non usati |
| T7 | Browser dell'utente | Clickjacking, mixed content, sniffing di MIME, fughe di referrer | Header di sicurezza (§2) |
| T8 | Risorse di terze parti | Tracciamento involontario (font/CDN esterni), script di terzi compromessi | Tutto auto-ospitato; CSP `default-src 'self'` |
| T9 | Repository | Segreti committati per errore | Secret scanning + push protection; `.gitignore`; nessun segreto necessario in locale per il prototipo |
| T10 | Disponibilità | Picchi di traffico / DoS | CDN; sito statico (nessuna risorsa da esaurire lato server) |

<a id="header-http"></a>

## 2. Header HTTP

Definiti in un unico file versionato (`public/_headers`), applicati in locale e in CI dal server di test `scripts/serve-dist.ts` e verificati da `tests/e2e/security-headers.spec.ts` (da M0.5 anche sulla URL di anteprima). Il test verifica anche che uno script inline iniettato venga **bloccato** dalla CSP.

**In vigore da M1.6** (M0.4.5 per la parte statica):

```text
/*
  Content-Security-Policy: default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'; frame-ancestors 'none'
  Strict-Transport-Security: max-age=86400
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()
  Cross-Origin-Opener-Policy: same-origin
  Cross-Origin-Resource-Policy: same-origin

/_astro/*
  Cache-Control: public, max-age=31536000, immutable

/_astro/basis-worker.*
  ! Content-Security-Policy
  Content-Security-Policy: default-src 'none'; script-src 'unsafe-eval'
```

**Decoder degli asset (M1.6, [ADR-0008](adr/0008-caricamento-degli-asset.md)):**

- `script-src 'wasm-unsafe-eval'`: i decoder **meshopt** e **Basis Universal (KTX2)** sono WebAssembly. Permette di compilare WebAssembly, **non** abilita `eval()` di JavaScript.
- `worker-src 'self'`: i Web Worker solo da file del nostro dominio, **mai da URL `blob:`**. `KTX2Loader` di Three.js creerebbe il worker da un blob; noi lo serviamo come file (`/_astro/basis-worker.<hash>.js`).
- Il decoder Basis (compilato con Emscripten/embind) genera funzioni con `new Function(…)`, cioè un eval. Un worker `blob:` erediterebbe la CSP della pagina, obbligando a mettere `'unsafe-eval'` su tutto il sito. Un worker caricato da URL riceve invece la CSP della **propria** risposta: solo quel file ha `script-src 'unsafe-eval'`, con `default-src 'none'` (nessuna richiesta di rete, nessun altro script; un worker non ha DOM). `! Content-Security-Policy` stacca la politica della pagina: senza, Cloudflare unirebbe le due politiche e varrebbe la più restrittiva.
- Verificato da `tests/e2e/assets.spec.ts` su Chromium e WebKit (CI) e a mano su Firefox; i test unitari di `scripts/lib/headers-file.test.ts` controllano che nessun altro percorso riceva la politica permissiva.

**Aggiunte previste**, ciascuna solo quando serve davvero e con test:

- `img-src blob:` e `media-src 'self'` se le texture o l'audio li richiederanno.
- `upgrade-insecure-requests` e HSTS con `max-age=31536000; includeSubDomains` in produzione (M0.5/M8): in anteprima si usa un `max-age` breve; il *preload* solo quando il dominio è definitivo.

Note per lo studio:

- `style-src 'self'` senza `'unsafe-inline'`: Astro è configurato con `build.inlineStylesheets: 'never'`, così tutto il CSS è in file esterni; lo script di budget fallisce se nella build compaiono `<script>` o `<style>` inline. Lo stesso vale per il CSS creato da script: il pannello di debug collega il suo foglio di stile (file del nostro dominio) con un `<link>`, invece di iniettare `<style>` come fa lil-gui ([ADR-0009](adr/0009-pannello-di-debug.md)).
- Cache `immutable` solo su `/_astro/*`: quei file hanno l'hash del contenuto nel nome, quindi una versione nuova ha sempre un URL nuovo. Le pagine HTML invece non vanno messe in cache a lungo, altrimenti un aggiornamento non arriverebbe.
- Il file `_headers` stesso non viene servito (Cloudflare lo consuma; il server di test risponde 404, verificato dal test).
- Obiettivo di irrobustimento successivo: **Trusted Types** (`require-trusted-types-for 'script'`), che rende impossibile per costruzione l'uso di `innerHTML` non controllato.

## 3. Segreti

- **Nessun segreto nel repository**, mai. Il prototipo non ne richiede in locale.
- Segreti della CI (es. token Cloudflare) in **GitHub Secrets**, preferibilmente legati a un *environment* (`production`, `preview`) con regole di protezione.
- Token con **privilegi minimi** (solo deploy di quel progetto) e scadenza; rotazione documentata.
- **Secret scanning** e **push protection** attivi sul repository.
- `.gitignore` copre `.env*`, chiavi, file di credenziali; file `.env.example` senza valori reali se mai servisse.

<a id="impostazioni-del-repository"></a>

### Impostazioni del repository GitHub (M0.4.6, applicate il 2026-12-04 con `gh api`)

| Impostazione | Valore | Perché |
|---|---|---|
| Secret scanning + push protection | attivi | un token committato per errore viene bloccato prima del push |
| Dependabot alerts + security updates | attivi | PR automatiche per le vulnerabilità note, anche fuori dal ciclo settimanale |
| Segnalazione privata delle vulnerabilità | attiva | canale indicato in [SECURITY.md](../SECURITY.md) |
| Permessi predefiniti del `GITHUB_TOKEN` | sola lettura; i workflow non possono approvare PR | un workflow compromesso non può scrivere nel repository |
| Pinning delle Actions a SHA | obbligatorio (policy del repository) | un'Action referenziata con un tag spostabile non parte |
| Metodi di merge | solo merge commit; branch eliminato dopo il merge | coerente con [contributing.md](contributing.md) |
| Ruleset `main` ([`.github/rulesets/main.json`](../.github/rulesets/main.json)) | niente push diretti, niente force-push né cancellazione; PR obbligatoria con i 5 job della CI verdi e aggiornata rispetto a `main`; discussioni risolte | nessuna modifica arriva su `main` senza CI verde |

Il ruleset non richiede approvazioni (`required_approving_review_count: 0`): con un solo maintainer GitHub non permette di approvare le proprie PR. La revisione è la self-review documentata nella PR; quando entrerà un secondo sviluppatore si passerà a 1 approvazione. Nessun utente può aggirare il ruleset (`bypass_actors` vuoto): in emergenza l'amministratore lo modifica esplicitamente, lasciando traccia nel registro di audit.

Il file `.github/rulesets/main.json` è la copia versionata del ruleset attivo. Per riapplicarlo: `gh api -X PUT repos/SalvoLombardo/palazzolo3d/rulesets/<id> --input .github/rulesets/main.json`. `tests/unit/ci-consistency.test.ts` verifica che i controlli richiesti coincidano con i job di `ci.yml`.

<a id="supply-chain"></a>

## 4. Supply chain

- Lockfile committati (`package-lock.json`, `uv.lock`); in CI `npm ci` e `uv sync --frozen`.
- **Dipendenze minime**: ogni nuova dipendenza va giustificata nella PR (cosa fa, alternative, peso, manutenzione, licenza). Preferire la libreria standard e il codice proprio per funzioni piccole.
- Versioni esatte (`save-exact=true`).
- **Dependabot** (`.github/dependabot.yml`) per `npm`, `uv` e `github-actions`, settimanale, con raggruppamento degli aggiornamenti minori e un **cooldown di 7 giorni**: una versione appena pubblicata non viene proposta subito, perché i pacchetti compromessi vengono di solito scoperti e ritirati in pochi giorni.
- `npm audit --audit-level=high` e `pip-audit` nel job `security` della CI (bloccanti per vulnerabilità alte/critiche). Verificato una volta che una dipendenza vulnerabile fa fallire il job ([testing.md](testing.md#ci)).
- **GitHub Actions**: fissate a SHA completo con commento della versione (`uses: actions/checkout@<sha> # v7.0.1`), verificato anche da `tests/unit/ci-consistency.test.ts`; immagine Docker dei test fissata per digest; `permissions: contents: read` di default, permessi aggiuntivi solo nel job che li richiede; `persist-credentials: false` nel checkout; analisi statica con **zizmor** in CI; policy del repository che impone il pinning (M0.4.6).
- Script di installazione npm disattivati (`ignore-scripts=true` in `.npmrc`): un pacchetto non può eseguire codice durante `npm install`. Per i browser di Playwright in locale si usa il comando dedicato `npx playwright install`; in CI i browser sono già nell'immagine Docker.
- Verifica delle licenze delle dipendenze in CI (solo licenze compatibili; elenco nella pagina crediti): prevista con la pagina crediti (M6.5).
- Segnalazione delle vulnerabilità: [SECURITY.md](../SECURITY.md) (segnalazione privata di GitHub).

## 5. Contenuti come dati non fidati

- Tutti i file di contenuto sono validati con schema in build ([ADR-0004](adr/0004-contenuti-data-driven-validati-da-schema.md)).
- Markdown → HTML **in build**, con HTML grezzo disabilitato e sanificazione (allow-list di tag e attributi); link esterni con `rel="noopener noreferrer"`.
- Prima difesa, già attiva (M4.1, [ADR-0017](adr/0017-modello-dei-contenuti-dei-luoghi.md)): `npm run content:check`, in CI, rifiuta l'HTML grezzo nel Markdown e i link con schemi diversi da `http:`, `https:`, `mailto:`. Il controllo decodifica prima le entità (`javascript&#58;`) e toglie i caratteri che il browser ignora (`scripts/lib/markdown-safety.ts`). È volutamente più severo del Markdown: un falso positivo costa un `\<`.
- A runtime: testo inserito con `textContent`, elementi creati con `document.createElement`; **vietato** `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write` con dati non costanti (regola ESLint `no-restricted-properties` / `no-unsanitized`).
- URL nei contenuti validati (solo `https:` o percorsi relativi). I file del manifest del mondo (`public/world/manifest.json`) ammettono solo percorsi relativi del tipo `terrain/<zona>.glb`: niente URL, percorsi assoluti o `..` ([ADR-0011](adr/0011-output-della-pipeline.md)).
- Parametri dell'URL (es. `?test` / `?test=live` / `?scene=test` della pagina Esplora, `src/app/explore/options.ts`): solo flag confrontati con valori fissi, mai valori interpretati come codice, HTML o percorsi (`?scene` vale `test` oppure si mostra il mondo vero, qualunque cosa contenga). Allo stesso modo gli attributi `data-bookmark` dei pulsanti sono confrontati con le chiavi note (`Object.hasOwn`, niente accesso a proprietà ereditate come `__proto__`). `?test` non concede nulla in più: rende la scena deterministica e carica una sonda di **sola lettura** (`window.__palazzolo3dTest.snapshot()` restituisce numeri, nessun accesso all'`Engine`), in un chunk che senza il flag non viene scaricato.

<a id="privacy-by-design"></a>

## 6. Privacy by design

- **Nessun tracciamento nel prototipo**: nessun cookie, nessun analytics, nessun pixel.
- **Nessuna risorsa di terzi**: font (Titillium Web, OFL) auto-ospitati, decoder auto-ospitati, nessuna mappa o video incorporato da terzi.
- I log del CDN contengono IP (dato personale): si documenta nell'informativa il fornitore e la conservazione; nessun uso da parte nostra.
- `localStorage` usato solo per preferenze tecniche (es. lingua, qualità grafica), senza identificativi: non richiede consenso, va citato nell'informativa.
- Futuro analytics: solo soluzioni senza cookie, IP anonimizzati, self-hosted in UE, dopo valutazione con il Comune (titolare del trattamento) e aggiornamento dell'informativa.

<a id="requisiti-per-un-futuro-backend"></a>

## 7. Requisiti per un futuro backend

Se si aggiungeranno CMS self-hosted, raccolta di feedback (es. il meccanismo obbligatorio della dichiarazione di accessibilità) o analytics:

- riferimento: **OWASP Top 10** e **OWASP ASVS** livello 2;
- autenticazione forte per l'area redazionale (SSO del Comune/SPID per gli operatori se richiesto, altrimenti MFA obbligatoria), sessioni sicure, principio del privilegio minimo per i ruoli;
- **rate limiting** e protezione anti-abuso sugli endpoint pubblici (es. form di feedback: limiti per IP, honeypot, nessun CAPTCHA di terzi che tracci);
- validazione di ogni input con schema (gli stessi JSON Schema), output encoding, query parametrizzate;
- CORS ristretto ai domini del sito; CSP aggiornata con l'endpoint (`connect-src`);
- segreti in un secret manager (AWS Secrets Manager / SSM Parameter Store), mai in variabili committate;
- log strutturati senza dati personali in chiaro, conservazione limitata; backup cifrati;
- hosting in UE; valutazione dei requisiti ACN per i servizi cloud della PA;
- dipendenze e immagini container scansionate (pip-audit, Trivy/Grype) e aggiornate;
- DPIA se si trattano dati personali in modo non banale.

## 8. Checklist di sicurezza per la review

Inclusa nella checklist di [contributing.md](contributing.md#checklist-di-self-review).
