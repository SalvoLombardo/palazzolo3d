# `src/i18n/` — lingue e stringhe dell'interfaccia

- [`locales.ts`](locales.ts): elenco delle lingue (unica fonte di verità, usata anche da `astro.config.ts`) e funzioni di supporto.
- [`ui/it.ts`](ui/it.ts): dizionario di riferimento dell'interfaccia.
- [`ui/en.ts`](ui/en.ts): deve avere le stesse chiavi dell'italiano. Lo controlla il compilatore (`satisfies`), quindi una traduzione mancante è un errore di build.
- [`index.ts`](index.ts): `useTranslations(locale)` restituisce la funzione `t(chiave)`.

I testi dei luoghi **non** stanno qui: sono contenuti, con un file per lingua in `content/places/<slug>/`.

Aggiungere una lingua: codice in `LOCALES`, nuovo file `ui/<codice>.ts`, file di contenuto. Nessuna modifica al motore.
