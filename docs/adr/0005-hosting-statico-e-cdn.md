# ADR-0005: Hosting statico e CDN

- **Stato:** Proposto — **richiede la tua approvazione** (servizio esterno, account)
- **Data:** 2026-12-04
- **Collegati:** [security.md](../security.md#header-http), [ricerca §11](../research/best-practices.md#11-hosting-statico-e-header-di-sicurezza)

## Contesto

Il sito è interamente statico (HTML, JS, GLB, KTX2). Requisiti:

- gratuito o quasi nella fase prototipo;
- **header HTTP personalizzati** (CSP, HSTS, Permissions-Policy…) — requisito di sicurezza non negoziabile;
- CDN con buona latenza in Italia, compressione brotli/gzip, cache configurabile per asset con hash;
- deploy di anteprima per ogni PR;
- percorso documentato verso un'infrastruttura più strutturata (competenze AWS).

## Opzioni considerate

1. **GitHub Pages** — gratuito, integrato. **Escluso**: non consente header HTTP personalizzati.
2. **Cloudflare (Workers static assets / Pages)** — piano gratuito con banda generosa, file `_headers`, anteprime per branch, rete con nodi in Italia. Contro: dipendenza da un fornitore USA (dati di log; nessun dato personale raccolto da noi).
3. **Netlify** — funzioni simili (`_headers`, anteprime), limiti di banda gratuiti più stretti.
4. **AWS S3 + CloudFront** (+ Response Headers Policy) — massimo controllo, regione UE, costi bassi ma non nulli, più configurazione (IaC). È la destinazione naturale se il progetto viene adottato.

## Decisione (proposta)

**Cloudflare** per prototipo e demo, deploy da GitHub Actions con token a privilegi minimi; **build agnostica**: l'output è `dist/` + `_headers` (formato supportato anche da Netlify; traducibile in una Response Headers Policy CloudFront). Nessuna funzionalità proprietaria (Workers con codice, KV, ecc.) nel prototipo.

**Percorso di migrazione verso AWS** (quando il progetto passa al Comune o a uno studio):

1. S3 (bucket privato, regione `eu-south-1` Milano) + CloudFront con OAC;
2. header di sicurezza tramite CloudFront Response Headers Policy, generata dallo stesso file sorgente degli header;
3. infrastruttura come codice (Terraform o AWS CDK in Python);
4. dominio istituzionale con DNS gestito dal Comune.

## Conseguenze

- Serve un account Cloudflare (gratuito) e un token API salvato in **GitHub Secrets**. Da creare in M0/M8 dopo la tua approvazione.
- Gli header sono definiti in un unico file versionato (`public/_headers`) e verificati da un test e2e sulla build di anteprima.
- Se il Comune richiede hosting in UE o su infrastruttura qualificata ACN per la PA, si anticipa la migrazione ad AWS (o altro fornitore qualificato): la build non cambia.
