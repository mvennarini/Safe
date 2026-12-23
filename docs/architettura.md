# Architettura e API

*[Read in English](en/architettura.md)*

Questa pagina è per chi vuole capire com'è fatto Safe dentro, modificarlo o verificarne il comportamento. La crittografia è descritta in [Crittografia](crittografia.md), il modello di minaccia in [Sicurezza](sicurezza.md).

## Componenti

```text
browser (app React, PWA)                       server (Node.js)                    disco
┌───────────────────────────────┐   HTTPS   ┌──────────────────────────┐   ┌───────────────────┐
│ interfaccia (web/src/*.tsx)   │  JSON +   │ http.ts  intestazioni,   │   │ safe.db (SQLite)  │
│ engine.ts  chiavi, sync, coda │  SSE      │          origine, limiti │   │ server.key        │
│ core/crypto.ts  cifratura     │ ────────> │ api.ts   regole, permessi│──>│ backup/*.db       │
│ core/roster.ts  registro      │ <──────── │ db.ts    archivio        │   └───────────────────┘
│ local.ts  IndexedDB           │           │ secure.ts TOTP, HMAC     │
│ sw.js  cache dell'app         │           │ fuori.ts icone, HIBP ────┼──> Internet (solo queste due)
└───────────────────────────────┘           └──────────────────────────┘
```

- **Un solo processo** serve l'app web e l'API dallo stesso indirizzo, sulla porta 7233. Nessun framework web: `node:http` e poco codice.
- **Il server non decifra.** Conserva blocchi cifrati, controlla chi può leggere e scrivere cosa, conta i tentativi, tiene le sessioni. Tutta la crittografia delle voci sta in `core/` ed è eseguita nel browser.
- **Il database** è SQLite tramite `node:sqlite`, il modulo incluso in Node (serve Node 22.18 o più recente). Un solo file, in modalità WAL, con `secure_delete`. Anche gli allegati stanno lì dentro, come blocchi cifrati.
- **Nell'app per Mac** lo stesso server gira sul Mac, solo per l'app, con `SAFE_APP=1`: ascolta su `127.0.0.1`, vuole un gettone a ogni richiesta e ha un solo utente. Vedi [L'app per Mac](app-mac.md).
- **Il browser** tiene una copia locale cifrata in IndexedDB e lavora su quella: la rete serve a sincronizzare.

## Il codice

| Cartella o file | Contenuto |
|---|---|
| `core/crypto.ts` | Primitive e formati: derivazioni, messaggi cifrati, scatole ibride, firme doppie, impronte, codici leggibili, chiavi dei link |
| `core/roster.ts` | Registro firmato dei membri: costruzione, firma, verifica della catena |
| `server/main.ts` | Avvio: configurazione, permessi dei file, copie giornaliere, codice di avvio |
| `server/http.ts` | HTTP: intestazioni di sicurezza, controllo dell'origine, limiti dei corpi, file statici, indirizzo del visitatore |
| `server/api.ts` | Tutte le rotte dell'API, i permessi, le quote, il registro delle attività |
| `server/db.ts` | Schema, migrazioni, accesso a SQLite |
| `server/secure.ts` | TOTP, HMAC, cifratura dei segreti 2FA, limiti ai tentativi |
| `server/cartella.ts` | Solo nelle app: copia il caveau in una cartella sincronizzata e lo rilegge, con fusione a tre vie e copie in conflitto |
| `server/ponte.ts` | Solo nell'app per Mac, modalità server: serve l'interfaccia dell'app e inoltra `/api` al server scelto |
| `web/src/import.ts` | Importazione dagli altri gestori: riconosce il formato dal contenuto e lo traduce in voci |
| `web/src/siti.ts` | Quando una voce vale per un sito: stesso proprietario, `https` e `http` |
| `server/fuori.ts` | Le sole richieste verso Internet: icone e password violate, con le difese contro SSRF; nelle app anche le versioni uscite |
| `server/versioni.ts` | Nelle app: legge l'elenco delle release e ne tiene solo i numeri |
| `web/src/engine.ts` | Il cuore dell'app: accesso, chiavi in memoria, sincronizzazione, coda offline, conflitti, condivisione, rinnovo delle chiavi |
| `web/src/local.ts` | IndexedDB (`safe`: `kv`, `items`, `outbox`, `files` con gli allegati cifrati) |
| `web/src/trust.ts` | Fiducia nelle chiavi delle persone e nei registri |
| `web/src/passkey.ts` | Passkey con estensione PRF |
| `web/src/notices.tsx`, `notice-text.ts` | Avvisi sull'account: riquadro, elenco, notifiche di sistema |
| `extension/src/host.ts` | L'estensione per i browser: il motore di Safe (`engine.ts`) collegato al server, che risponde al popup e alle pagine |
| `extension/src/content.ts`, `popup.tsx`, `bg-chrome.ts` | Serratura nei campi e proposta di salvataggio; finestra dell'estensione; service worker di Chrome che apre il documento offscreen |
| `extension/build.mjs`, `extension/safari.sh` | Costruiscono le versioni per Chromium (MV3), Firefox (MV2) e Safari (app per Mac) |
| `web/src/argon.worker.ts` | Argon2id in un Web Worker |
| `web/src/cifra.ts`, `cifra.worker.ts`, `cifra.tsx` | Pagina Cifra: chiave casuale, formato age in un Web Worker, riconoscimento del file dalla testata |
| `web/src/voci.ts`, `nomi.ts` | Funzioni pure: quando due voci sono copie, forma della chiave di un file, nomi di file, siti e cartelle |
| `web/src/tools.ts` | Chiavi SSH, esportazioni di Google Authenticator, QR dalle immagini, icone |
| `web/src/util.ts` | Tipi di voce e loro campi, TOTP, ricerca, importazione |
| `web/src/*.tsx` | Interfaccia: accesso (`gate`), home, voci (`items`, `library`), generatore, salute, impostazioni e amministrazione (`pages`), ricerca rapida (`palette`), pagina dei link (`send`) |
| `web/src/app.ts` | Ponte con le app (Mac, Windows, iPhone, Android): modalità, Touch ID, appunti, scelta della cartella |
| `web/src/autofill.ts` | Riempimento automatico nelle app: manda all'app le voci di accesso da sigillare (`riempimento`), ne legge lo stato, riceve le password da salvare proposte dal sistema |
| `web/src/comodo.tsx` | Nelle app, dopo l'accesso: propone lo sblocco con il volto o l'impronta e poi il riempimento automatico |
| `mac/Sources/Safe/Riempimento.swift`, `mac/Estensione/` | Riempimento su Mac, iPhone e iPad: elenco sigillato dal Secure Enclave nel gruppo di app, estensione "Riempimento" |
| `web/src/ritmo.ts` | Quanto spesso e quanto fitto disegnare: sui telefoni il caveau a riposo dimezza i fotogrammi, e si ferma se il telefono non ce la fa |
| `android/.../Specchio.kt`, `Cartella.kt` | Cartella sincronizzata su Android: una copia locale con la sua coda, così il nucleo non aspetta mai la rete |
| `android/.../Riempimento.kt`, `ServizioRiempimento.kt`, `SceltaRiempimento.kt` | Riempimento su Android: elenco sigillato dal Keystore, servizio di compilazione, scelta con l'impronta |
| `mac/` | L'app per Mac in Swift: finestra, avvio del server interno, Touch ID, menu. Vedi [L'app per Mac](app-mac.md) |
| `web/src/i18n.ts` | Italiano e inglese |
| `web/sw.js` | Service worker: solo i file dell'app |
| `test/` | Test automatici (vedi sotto) |
| `scripts/pubblica.sh` | Pubblicazione su un server, vedi [Aggiornare](aggiornare.md) |

## Accesso e sblocco

Primo accesso su un dispositivo, con password:

1. `POST /api/accesso/inizio` con l'email: il server risponde con sale e parametri di Argon2id (finti ma stabili, se l'email non esiste).
2. Il browser calcola Argon2id su password e chiave segreta, ne ricava `auth` e `wrap` ([Crittografia](crittografia.md)).
3. `POST /api/accesso` con email e `auth`: il server confronta l'HMAC e risponde con un gettone temporaneo (5 minuti) per il secondo passo.
4. `POST /api/accesso/codice` con il gettone e il codice 2FA (o un codice di riserva): il server apre la sessione (cookie `__Host-safe`) e manda le scatole dell'account.
5. Il browser apre la chiave account con `wrap`, poi identità e profilo, e salva in IndexedDB la chiave segreta e i blocchi cifrati.

Con una passkey: `POST /api/passkey/accesso` dà la sfida, il dispositivo firma e calcola il segreto PRF, `POST /api/passkey/accesso/fine` verifica la firma e apre la sessione. La passkey vale da sola come secondo fattore (verifica dell'utente obbligatoria).

**Sblocco** su un dispositivo già collegato: nessuna richiesta al server. Il browser ricalcola `wrap` dalla password e dalla chiave segreta locale (o dal PRF della passkey) e apre la chiave account dalla copia locale. Per questo lo sblocco funziona offline.

**Estensione per i browser**: gli stessi passi, ma la sessione non viaggia in un cookie. Le richieste dell'estensione (origine `chrome-extension://`, `moz-extension://` o `safari-web-extension://`) mandano il gettone nell'intestazione `X-Safe-Sessione` e lo ricevono nel campo `sessione` della risposta JSON. Il server accetta l'intestazione solo da quelle origini, o da richieste senza `Origin`; per tutte le altre vale solo il cookie.

**Avvisi sull'account**: ogni riga del registro (`audit`) ricorda la sessione che l'ha prodotta. `GET /api/sync` restituisce in `notices` gli ultimi 30 eventi che riguardano la persona (accessi, tentativi falliti, cambi di password, 2FA, passkey, dispositivi, azioni di un amministratore), tolti quelli della sessione che chiede, e fin dove li ha letti (`users.notices_seen`). `POST /api/avvisi/visti` li segna come letti; il canale `/api/live` avvisa gli altri dispositivi.

**Conferma recente**: `POST /api/conferma` (o con passkey) segna la sessione come confermata per 5 minuti. Le operazioni delicate la richiedono; `POST /api/blocco` la annulla.

## Sincronizzazione

Il server ha un contatore globale di revisione. Ogni scrittura (voce, cassaforte, membri, profilo) lo fa crescere.

- **Lettura**: `GET /api/sync?since=<rev>&epoca=<epoca>` restituisce le voci cambiate dopo quella revisione nelle casseforti accettate e non nascoste, più i dati dell'account, le persone e le casseforti. Le pagine successive si chiedono con `dopo=<cursore>`.
- **Epoche**: a ogni avvio il server apre un'epoca nuova. Se il dispositivo dice un'epoca e una revisione che non esistono (database ripristinato), il server risponde con `full: true, rewound: true` e il dispositivo rilegge tutto, rimanda le voci mancanti e avvisa.
- **Scrittura**: `PUT /api/voci/:id` con il blocco cifrato, la cassaforte, la versione della chiave e `baseRev`, la revisione da cui il dispositivo è partito. Se nel frattempo la voce è cambiata, il server risponde `409 conflitto`: il dispositivo riprende la versione del server e salva la propria come "(copia in conflitto)", salvo che siano identiche.
- **Chiave vecchia**: se la cassaforte è "da rinnovare" o la versione della chiave non è quella attuale, il server risponde `409 chiave` e la modifica resta in coda.
- **Avvisi in tempo reale**: `GET /api/live` è un flusso Server-Sent Events. Il server manda un avviso quando qualcosa di tuo cambia; il dispositivo allora sincronizza. Un segnale ogni 25 secondi tiene viva la connessione; al massimo 20 flussi per persona. Se cade, il dispositivo riprova ogni 30 secondi. Dietro un proxy il buffering va spento (`X-Accel-Buffering: no` lo chiede già a Nginx).

**Coda offline** (`outbox`): ogni modifica è salvata prima in IndexedDB, cifrata con la chiave account, poi mandata. La coda si svuota quando torna la rete, all'apertura dell'app e dopo ogni avviso dal server.

**Contatori contro i ritorni indietro**: dentro ogni voce cifrata c'è un contatore; il dispositivo rifiuta versioni con contatore più basso di quello visto (anche per le voci eliminate). Lo stesso vale per il profilo.

## Modello dei dati

Tabelle principali di `safe.db` (il resto delle colonne è nello schema in `server/db.ts`):

| Tabella | Contenuto | Leggibile dal server |
|---|---|---|
| `users` | Email, nome, ruolo, stato, sale e parametri di Argon2id, HMAC di `auth`, scatole cifrate (chiave account, chiave segreta, identità privata, recupero, profilo), identità pubblica, segreto 2FA cifrato con `server.key`, kit, modalità viaggio | Solo email, nome, ruolo, stato, identità pubblica, date |
| `recovery_codes` | HMAC dei codici di riserva | No |
| `passkeys` | Chiave pubblica WebAuthn, contatore, nome, scatola della chiave account | Solo metadati |
| `sessions` | SHA-512 del cookie, dispositivo, IP, date, motivo di chiusura | Sì (metadati) |
| `invites` | SHA-512 del gettone, etichetta, chi l'ha creato, scadenza | Sì |
| `recovery`, `recovery_shares` | Chiave di recupero pubblica; la privata chiusa per ogni amministratore | No (le scatole) |
| `vaults` | Tipo (personale o condivisa), nome e colore cifrati, versione della chiave, numero di pagine del registro, "da rinnovare" | Solo i numeri |
| `members` | Persona, ruolo, scatola con la chiave della cassaforte, accettata, nascosta in viaggio | Ruolo e stati sì, la chiave no |
| `rosters` | Pagine del registro firmato | Sì (impronte e ruoli; il server le legge ma non può firmarle) |
| `items` | Blocco cifrato della voce, cassaforte, versione della chiave, revisione, eliminata, dimensione | Solo i metadati |
| `files` | Blocco cifrato dell'allegato, cassaforte, voce, dimensione | Solo i metadati |
| `sends` | Link: titolo cifrato, contenuto cifrato, HMAC del cancello, scadenza, aperture, errori | Solo i metadati |
| `audit` | Registro delle attività | Sì |
| `limits` | Errori contati e attese | Sì |
| `epochs`, `meta` | Epoche e contatore di revisione | Sì |

Le voci eliminate per sempre restano come riga con `deleted = 1` e senza blocco, così gli altri dispositivi sanno di toglierle.

## Limiti e quote

| Cosa | Limite |
|---|---|
| Una voce cifrata | 300.000 caratteri base64 (circa 220 KB) |
| Voci per cassaforte | 20.000 |
| Dati cifrati per cassaforte | 16 MB |
| Dati cifrati per proprietario (somma delle sue casseforti) | 64 MB |
| Casseforti di cui si è proprietari | 100 |
| Persone per cassaforte | 200 |
| Proposte di condivisione in attesa per persona | 50 |
| Registro di una cassaforte | 16 MB |
| Allegato | 25 MB |
| Allegati per voce | 100 |
| Spazio allegati per proprietario | 1 GB |
| Passkey per persona | 30 |
| Link per persona | 200, al massimo 60 nuovi all'ora |
| Durata di un link | da 1 minuto a 30 giorni (l'app offre 1 ora, 1 giorno, 7 giorni, 30 giorni) |
| Aperture di un link | da 1 a 1000, o senza limite (l'app offre 1, 5, senza limite) |
| Corpo di una richiesta | 64 KB di base; 256 KB per la registrazione; 400 KB per voci, link e profilo; 1 MB per le operazioni sui membri; 24 MB per il rinnovo di una chiave; 25 MB più 4 KB per un allegato |
| Rinnovi di chiave contemporanei | 4 in tutto, 1 per persona |
| Caricamenti contemporanei | 4 in tutto, 2 per persona |
| Tempi | 15 secondi per ricevere le intestazioni, 120 secondi per una richiesta intera |

I limiti sui tentativi sono in [Sicurezza](sicurezza.md).

## API

Tutte le rotte stanno sotto `/api`, parlano JSON e usano il cookie di sessione. Ogni richiesta che non è `GET` deve avere `Origin` uguale a `SAFE_URL`; fa eccezione l'estensione per i browser, che usa l'intestazione `X-Safe-Sessione` (vedi sopra). Gli errori hanno la forma `{"error": "<codice>"}` con lo stato HTTP adatto (per esempio `429` con `{"error":"attendi","secondi":30}`).

L'API serve l'app di Safe: **non è un'API pubblica stabile** e può cambiare fra una versione e l'altra. Non c'è un modo previsto per usarla da script o da altri programmi; anche volendo, i dati arrivano cifrati e vanno aperti con le chiavi dell'account.

"Conferma" vuol dire che serve una conferma recente (password o passkey negli ultimi 5 minuti).

### Stato e accesso

| Metodo e percorso | A cosa serve | Note |
|---|---|---|
| `GET /stato` | `{setup, version}`: se serve il primo account, e la versione | Pubblica |
| `GET /salute` | `{ok: true}` se il database risponde | Pubblica, usata dal controllo di salute del contenitore |
| `POST /registrazione` | Inizio della registrazione con codice di avvio o invito | Limite per IP |
| `POST /registrazione/fine` | Fine della registrazione: chiavi pubbliche, scatole, 2FA | |
| `POST /accesso/inizio` | Sale e parametri di Argon2id per un'email | |
| `POST /accesso` | Prova di accesso con password | Limiti per email e IP |
| `POST /accesso/codice` | Secondo passo: codice 2FA o di riserva | Limite per persona |
| `POST /passkey/accesso`, `POST /passkey/accesso/fine` | Accesso con passkey | |
| `POST /kit`, `POST /kit/fine` | Accesso con il kit di recupero e scelta della password nuova | |
| `POST /uscita` | Chiude la sessione | |
| `POST /conferma`, `POST /conferma/passkey`, `POST /conferma/passkey/fine` | Conferma recente | |
| `POST /blocco` | Annulla la conferma recente | |

### Dati

| Metodo e percorso | A cosa serve | Note |
|---|---|---|
| `GET /sync` | Sincronizzazione | |
| `GET /live` | Avvisi in tempo reale (SSE) | |
| `PUT /voci/:id` | Crea, modifica o elimina una voce | Proprietario o editor |
| `PUT /profilo` | Salva il profilo cifrato | Con revisione, `409` se cambiato |
| `PUT /nome` | Cambia il nome visibile | |

### Casseforti

| Metodo e percorso | A cosa serve | Note |
|---|---|---|
| `POST /casseforti` | Crea una cassaforte con i suoi membri e la prima pagina del registro | |
| `GET /casseforti/:id/voci` | Tutte le voci di una cassaforte | Membro |
| `GET /casseforti/:id/registro` | Pagine del registro, a blocchi di 50 | |
| `POST /casseforti/:id/accetta` | Accetta una proposta | |
| `PUT /casseforti/:id` | Nome e colore | Proprietario |
| `DELETE /casseforti/:id` | Elimina la cassaforte (non la Personale) | Proprietario e conferma |
| `POST /casseforti/:id/persone` | Aggiunge persone o cambia ruoli, con la nuova pagina del registro | Proprietario |
| `DELETE /casseforti/:id/persone/:persona` | Toglie una persona, o esce dalla cassaforte se la persona è chi chiama | Proprietario, o sé stessi |
| `POST /casseforti/:id/chiave` | Rinnovo della chiave: tutte le voci ricifrate, nuove scatole, nuova pagina | Proprietario |
| `PUT /casseforti/:id/nascosta` | Segna la cassaforte da nascondere in viaggio | |
| `PUT /viaggio` | Attiva o spegne la modalità viaggio | Conferma |

### Allegati, link, servizi esterni

| Metodo e percorso | A cosa serve | Note |
|---|---|---|
| `PUT /allegati/:id` | Carica un allegato cifrato (byte grezzi) | Proprietario o editor |
| `GET /allegati/:id` | Scarica un allegato cifrato | Membro |
| `DELETE /allegati/:id` | Toglie un allegato | Proprietario o editor |
| `POST /allegati/sposta` | Passa gli allegati alla voce nuova quando una voce cambia cassaforte | Scrittura su entrambe |
| `POST /link`, `GET /link` | Crea un link, elenca i propri | |
| `DELETE /link/:id` | Chiude un link | |
| `GET /link/:id` | Informazioni pubbliche di un link (serve una password? parametri) | Pubblica, limite per IP |
| `POST /link/:id/apri` | Apre un link con il cancello | Pubblica, limiti per link e IP |
| `GET /violate/:prefisso` | Risposta di Have I Been Pwned per un prefisso SHA-1 | |
| `GET /icona` | Scarica l'icona di un sito | |
| `GET /aggiornamento` | Le versioni uscite, dall'elenco pubblico su GitHub | Solo nelle app |

### Account

| Metodo e percorso | A cosa serve | Note |
|---|---|---|
| `POST /password` | Cambia la password principale | Conferma |
| `POST /kit/nuovo` | Crea o rinnova il kit di recupero | Conferma |
| `POST /codici` | Nuovi codici di riserva | Conferma |
| `POST /2fa`, `POST /2fa/fine` | Cambia l'app 2FA | Conferma |
| `POST /passkey`, `POST /passkey/fine` | Aggiunge una passkey | Conferma |
| `DELETE /passkey/:id` | Toglie una passkey | Conferma |
| `GET /dispositivi` | Elenco delle sessioni | |
| `DELETE /dispositivi/:id` | Scollega un dispositivo | |
| `POST /avvisi/visti` | Segna come letti gli avvisi fino a un numero | |

### Amministrazione

| Metodo e percorso | A cosa serve | Note |
|---|---|---|
| `GET /admin` | Persone, inviti, registro, versione, numeri | Amministratore |
| `POST /admin/inviti` | Nuovo invito | Conferma |
| `DELETE /admin/inviti/:id` | Annulla un invito | |
| `POST /admin/persone/:id/ruolo` | Cambia il ruolo | Conferma |
| `POST /admin/persone/:id/stato` | Sospende o riattiva | Conferma |
| `DELETE /admin/persone/:id` | Elimina un account | Conferma |
| `POST /admin/persone/:id/reset` | Inizio del reset assistito con il codice 2FA della persona | Conferma |
| `POST /admin/reset` | Fine del reset: password nuova | |

## Dipendenze

Poche, con versioni fissate:

- **Server**: solo `@simplewebauthn/server` (verifica delle passkey). Tutto il resto è Node: `node:http`, `node:sqlite`, `node:crypto`.
- **App web** (incluse nel pacchetto compilato, non scaricate dai browser da altri siti): React, `hash-wasm` (Argon2id), `@noble/post-quantum` (ML-KEM, ML-DSA), `@noble/curves`, `@zxcvbn-ts` (forza delle password, dizionari italiano e inglese), `jsqr` (lettura dei QR), `uqr` (disegno dei QR), `age-encryption` (file della pagina Cifra).
- **Sviluppo**: Vite, TypeScript, Playwright.

## Sviluppare

```bash
npm install
npm start          # server, su http://localhost:7233
npm run dev        # in un altro terminale: app web con Vite su http://localhost:5179, che gira /api al server
npm run build      # controllo dei tipi e app compilata in dist/
npm test           # test automatici
npm run typecheck
```

In locale (`SAFE_URL` non impostato o `http://localhost:7233`) il server accetta HTTP e ascolta solo su 127.0.0.1.

## Test

- `test/crypto.test.ts`: formati e primitive, derivazioni, scatole, firme, registro, link.
- `test/api.test.ts`: le regole del server, rotta per rotta (permessi, quote, limiti, conferme, registro, modalità viaggio, reset).
- `test/tools.test.ts`: chiavi SSH, importazioni, QR.
- `test/permessi.test.ts`: ogni operazione dell'API provata da anonimo, da estraneo, da persona non amministratrice e con dati storti. Legge l'elenco vero delle rotte: una rotta nuova entra da sola nella prova.
- `test/cifra.test.ts`: file e testi cifrati, alterati, troncati, e scambiati con il programma `age` ufficiale (se installato).
- `test/mittente.test.ts`: chi scrive all'estensione è una sua pagina o un sito.
- `test/e2e-firefox.mjs`: l'estensione caricata in un Firefox vero (popup, salvataggio, riempimento, un altro sito che non vede niente).
- `test/e2e-telefono.mjs`: sul telefono cambiare pagina è immediato e la sfumatura sotto la barra resta al suo posto.
- `test/voci.test.ts`: doppioni, importazioni ripetute, chiavi scritte da altri, nomi di file.
- `test/debugger.test.ts`: il server delle app non lascia accendere il debugger dall'esterno.
- `test/e2e.mjs`: una prova completa in un browser vero con Playwright, dalla registrazione alla condivisione, all'uso offline, anche contro un server che mente.
- `test/e2e-comodo.mjs`: la proposta di Face ID e riempimento dopo l'accesso, e l'elenco per l'estensione che si riscrive quando manca.
- `test/e2e-estensione.mjs`: gli avvisi fra due dispositivi e l'estensione per Chrome, dal collegamento al riempimento, contro un server vero.
- `test/e2e-attacchi.mjs`: gli attacchi già corretti, provati contro app ed estensione vere.
- `test/e2e-chiavi.mjs`: il cambio di tutte le chiavi, con due persone, tre dispositivi e chi ha rubato le chiavi vecchie.
- `test/e2e-aggiornamento.mjs`: una copia vecchia dell'app rimasta nel browser, che si rompe e passa alla versione nuova.
- `test/e2e-cestino.mjs`: il cestino che si svuota da solo, con il tempo spostato in avanti.
- `test/e2e-cifra.mjs`: la pagina Cifra in un browser vero, e la prova che al server non arrivano file, chiave e nomi.
- `test/resistenza.mjs`: il server sotto carico, con richieste rotte e connessioni lasciate a metà.

I `*.test.ts` girano con `npm test` (il test runner di Node). Le prove end-to-end si lanciano a parte con `node test/e2e.mjs` dopo `npm run build`, e con `node test/e2e-estensione.mjs` dopo anche `node extension/build.mjs`.
