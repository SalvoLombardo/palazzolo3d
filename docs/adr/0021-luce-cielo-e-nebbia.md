# ADR-0021: Luce, cielo e nebbia

- **Stato:** Accettato (2026-12-07)
- **Data:** 2026-12-07
- **Decisori:** proprietario (ora del giorno: mattina d'estate verso le 8, 2026-12-07); sviluppo (realizzazione: decisione non bloccante, nessuna dipendenza nuova, reversibile)
- **Collegati:** [roadmap M5.2](../roadmap.md), [guida di stile §2](../art-direction.md#2-luce-e-ora-del-giorno), [ADR-0002](0002-renderer-webgl2-con-percorso-webgpu.md), [ADR-0020](0020-punti-di-interesse-e-percorso-di-visita.md), [glossario: cielo e nebbia](../glossary-3d.md#cielo-e-nebbia), [testing §3](../testing.md#3-regressione-visiva)

## Contesto

Fino a M5.1 la scena aveva un cielo azzurro in tinta unita e un sole da sud-ovest, scelto in M2 per mostrare il rilievo del terreno. La guida di stile (M5.1) ha mostrato due problemi:

- **il sole non era plausibile**: illuminava da dietro la facciata di San Sebastiano, che guarda a nord, cosa che a 37° di latitudine non succede mai;
- **nella vista d'insieme le zone "galleggiavano"** su un fondo azzurro: guardando in basso, dietro al terreno si vedeva il cielo.

Il proprietario ha scelto la mattina d'estate verso le 8: il 21 giugno alle 8:00 ora solare il sole è a 87° di azimut e 37° di elevazione, e prende luce anche la facciata nord di San Sebastiano, radente.

Restavano da decidere: chi sceglie i valori (motore o app), come disegnare un cielo a gradiente che segua l'inclinazione della camera, come sfumare il lontano.

## Opzioni considerate

**Chi sceglie i valori**

1. **Costanti nel motore**, come prima.
   - Contro: l'ora del giorno e i colori sono scelte di stile su un luogo preciso, non meccanismo. Un altro luogo, o un'altra ora, richiederebbe di modificare il motore.
2. **`EnvironmentSettings` passato dall'app** (scelta): il motore riceve sole (azimut, elevazione, colore, intensità), luce del cielo, colori del cielo e distanze della nebbia; i valori di Palazzolo stanno in `src/app/explore/atmosphere.ts`, con il rimando alla guida di stile. È la stessa divisione dei POI (ADR-0020): meccanismo nel motore, valori nell'app.

**Cielo a gradiente**

1. **Gradiente CSS dietro un canvas trasparente.**
   - Pro: nessun costo sulla GPU.
   - Contro: non segue la camera. Guardando in basso, in cima allo schermo resterebbe il cielo; e un canvas trasparente costa in composizione.
2. **Cupola (una sfera grande) con colori per vertice, che segue la camera.**
   - Contro: una mesh in più da tenere centrata sulla camera e fuori dalla nebbia, con il raggio legato al piano lontano.
3. **`Sky` degli esempi di Three.js** (modello fisico di Preetham).
   - Contro: uno shader pesante e parametri fisici (torbidità, Rayleigh) difficili da legare a una palette; colori meno controllabili.
4. **Texture equirettangolare come `scene.background`** (scelta): una texture di 2 × 64 pixel disegnata in codice, dal colore dell'orizzonte sotto l'orizzonte al colore dello zenit in alto.
   - Pro: Three.js la usa in ogni direzione in cui guarda la camera, quindi il gradiente segue l'inclinazione. Nessun file, nessuno shader nostro.
   - Costo: Three.js la converte una volta in una cube map di 6 × 64 × 64 pixel (circa 100 KB) e la disegna su un cubo attorno alla camera: una draw call e 12 triangoli. Il `dispose` della texture libera anche la cube map.

**Nebbia**

1. **`FogExp2`** (esponenziale): un solo parametro, ma agisce anche vicino alla camera, e quindi velerebbe i luoghi.
2. **`Fog` lineare** (scelta), da 800 a 3000 m, con il colore dell'orizzonte: nessun effetto sui luoghi, che si guardano da poche centinaia di metri; il terreno più lontano della vista d'insieme sfuma. Con lo stesso colore sotto l'orizzonte nello sfondo, i bordi delle zone si perdono nella foschia invece di staccarsi sul cielo.

I marcatori dei POI non ricevono la nebbia (`fog: false`): sono interfaccia, e sfumati perderebbero il contrasto.

## Decisione

`environment(settings)` nel motore, con i valori di Palazzolo in `app/explore/atmosphere.ts`: sole a 87° di azimut e 37° di elevazione (colore `#ffecc8`, intensità 2,8), luce del cielo invariata, sfondo equirettangolare dallo zenit `#8fb6d9` all'orizzonte `#dfe0d8`, nebbia lineare da 800 a 3000 m dello stesso colore. Tone mapping Khronos PBR Neutral invariato (ADR-0002).

## Conseguenze

- Positive:
  - la luce è plausibile per il luogo e illumina entrambe le facciate;
  - nella vista d'insieme le zone stanno su un fondo di foschia, non più sospese nel cielo;
  - cambiare ora, colori o distanze è una modifica di dati dell'app, verificata dai test visivi.
- Negative / costi accettati:
  - una draw call, 12 triangoli e due texture in più (cielo e cube map) in ogni scena: i conteggi esatti negli e2e li includono (`SKY_BACKGROUND`);
  - la facciata di San Sebastiano riceve una luce radente debole: resta leggibile soprattutto grazie alla luce del cielo;
  - le immagini di riferimento di tutte le viste 3D sono cambiate.
- Emerso durante il lavoro: la soglia di colore predefinita dei test visivi (0,2) lasciava passare questo cambio di luce in due immagini. Ora è a zero, con una sola eccezione misurata per la vista d'insieme ([testing.md §3](../testing.md#3-regressione-visiva)).
- Cosa ci farebbe rivedere la decisione:
  - le foto del luogo (colore della foschia, del cielo, della luce del mattino);
  - le ombre di M5.3: la direzione del sole decide anche dove cadono e quanto è grande l'area da coprire con la shadow map.
