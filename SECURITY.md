# Politica di sicurezza

## Versioni supportate

Il progetto è in sviluppo attivo: le correzioni di sicurezza si applicano solo al branch `main` e al sito pubblicato da esso.

## Segnalare una vulnerabilità

**Non aprire una issue pubblica.** Usa la segnalazione privata di GitHub:
scheda **Security** del repository → **Report a vulnerability**
(<https://github.com/SalvoLombardo/palazzolo3d/security/advisories/new>).

Indica, per quanto possibile:

- la parte interessata (sito, header HTTP, pipeline dati, workflow di CI…);
- i passi per riprodurre il problema e l'impatto;
- una proposta di correzione, se ne hai una.

Riceverai una prima risposta entro 7 giorni. Dopo la correzione la segnalazione viene resa pubblica come *security advisory*, con il tuo nome se lo desideri.

## Ambito

Il sito è statico: non ha account utente, non raccoglie dati personali, non usa cookie né tracciamento. Il modello delle minacce e le contromisure (CSP, header, supply chain, CI) sono descritti in [docs/security.md](docs/security.md).
