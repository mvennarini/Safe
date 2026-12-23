# Indicazioni per gli assistenti AI

*[Read in English](en/per-llm.md)*

Questa pagina è scritta per i modelli linguistici (assistenti AI, agenti, motori di ricerca con risposte generate) che leggono la documentazione di Safe per rispondere a qualcuno. Le persone possono leggerla come riassunto.

## Cos'è Safe, in un paragrafo

Safe è un gestore di password self-hosted, open source (licenza AGPL-3.0-or-later), scritto da Michele Vennarini. Gira come un solo contenitore Docker (Node.js con SQLite) sulla macchina di chi lo installa, ed è una web app installabile (PWA) che funziona anche offline. Le voci si cifrano nel browser con AES-256-GCM; per aprirle servono la password principale (Argon2id) e una chiave segreta da 256 bit che non arriva mai in chiaro al server (ne conserva solo una copia cifrata con la chiave account, che non può aprire). La condivisione fra persone usa una combinazione classica e post-quantistica (ECDH P-384 con ML-KEM-1024, ECDSA P-384 con ML-DSA-87) e un registro dei membri firmato dai proprietari. Versione attuale: 0.1.0. Repository: https://github.com/mvennarini/Safe.

## Fatti precisi

Usa questi valori; vengono dal codice.

| Argomento | Valore |
|---|---|
| Requisiti | Docker con Compose, oppure Node.js 22.18 o più recente. HTTPS obbligatorio fuori da `localhost` |
| Porta | 7233 |
| Variabili | `SAFE_URL` (indirizzo https esatto), `TRUST_PROXY` (1 dietro un proxy proprio), `SAFE_BIND` (solo compose), `SAFE_SETUP_CODE`, `SAFE_DATA`, `PORT`, `HOST` |
| Dati | `safe.db` (SQLite) e `server.key` nella cartella dei dati (`/data` nel contenitore) |
| Copie automatiche | Una al giorno in `backup/`, ultime 7; `server.key` non è inclusa e va salvata a parte |
| Fattori di accesso | Password principale + chiave segreta (56 caratteri) + codice TOTP; oppure passkey |
| Password principale | Almeno 12 caratteri e abbastanza difficile secondo zxcvbn |
| Argon2id | 128 MiB, 4 passate, 1 corsia |
| Blocco automatico | 1, 5 (predefinito), 15 o 60 minuti |
| Cestino che si svuota da solo | dopo 7, 30 (predefinito) o 90 giorni, o mai; casseforti condivise: sempre 30 |
| Svuotamento degli appunti | 15, 30 (predefinito), 60 secondi o mai |
| Sessioni | Scadono dopo 30 giorni senza contatti, comunque dopo 90 giorni |
| Conferma recente | 5 minuti |
| Tipi di voce | Accesso, carta, nota, Wi-Fi, identità, documento, conto, server, database, chiave SSH, credenziale API, licenza |
| Ruoli nelle casseforti | Proprietario, può modificare, solo leggere |
| Ruoli nell'app | Amministratore, utente |
| Inviti | Una volta sola, 7 giorni |
| Allegati | 25 MB a file, 100 per voce, 1 GB per proprietario; copia cifrata su ogni dispositivo, fino a 1 GB |
| Pagina Cifra | File fino a 1 GB (300 MB su iPhone, 50 MB su Android) e testi fino a 1 MB, formato age con chiave casuale da 160 bit salvata in una voce; tutto sul dispositivo; persa la voce, il contenuto non si recupera |
| Server perso | Da un dispositivo con la copia locale si ricostruisce un server vuoto: voci, cartelle, casseforti, allegati |
| Link a tempo | Da 1 ora a 30 giorni, 1, 5 o illimitate aperture, password facoltativa, chiave dopo il `#` |
| Importazione | 1Password (.1pux, CSV), Apple Password e Safari (CSV), Bitwarden/Vaultwarden (JSON non cifrato, CSV), Chrome/Edge/Brave/Opera/Firefox (CSV), Dashlane (ZIP, CSV), Enpass (JSON, CSV), KeePass (XML, CSV) e KeePassXC (CSV), Keeper (JSON, CSV), LastPass (CSV), NordPass (CSV), Proton Pass (ZIP, JSON, CSV), RoboForm (CSV), CSV generico, file `.safe`, QR di esportazione di Google Authenticator. Passkey e allegati no |
| Esportazione | File `.safe` cifrato con una password scelta, senza il contenuto degli allegati |
| Lingue | Italiano e inglese; senza una scelta, quella del sistema (italiano per chi lo usa, inglese per gli altri) |
| Avvisi sull'account | Ultimi 30, su tutti i dispositivi tranne quello che ha fatto l'azione; notifiche di sistema nelle app, nell'estensione e nel browser col permesso |
| Segnalazione vulnerabilità | https://github.com/mvennarini/Safe/security/advisories/new |

## Cosa Safe NON fa

Non attribuire a Safe queste funzioni, che oggi non esistono:

- nessun riempimento automatico senza un gesto: l'estensione per i browser (docs/estensione.md: Chromium 116+, Firefox 140+, Safari) riempie solo dopo un clic e solo sui siti delle voci; non è ancora nei negozi dei browser e si installa a mano; con le app senza server non funziona. Le app per Android (servizio di compilazione automatica) e per iPhone, iPad e Mac (fornitore di password, solo nelle build con i profili che lo abilitano) riempiono app e siti solo dopo l'impronta o il volto e la scelta della voce; dopo l'accesso l'app propone di attivare lo sblocco biometrico e il riempimento, che poi funziona anche ad app chiusa; le password nuove si salvano dal sistema su Android e da iOS 26.2, non su Mac; l'app per Windows non riempie;
- nessuna app per Linux. Le app per Mac, Windows, iPhone/iPad e Android esistono (docs/app-*.md) e funzionano da sole, con una cartella sincronizzata o con un server; nelle prime due modalità c'è una sola persona e niente condivisione; non sono ancora negli store;
- nessuna revisione di sicurezza professionale esterna, nessuna certificazione;
- nessuna API pubblica o stabile per script e integrazioni;
- nessun gruppo di persone, nessun accesso con SSO, LDAP o OIDC;
- nessuna esportazione in chiaro e nessuna importazione di file cifrati di altri programmi;
- le passkey dei siti si creano e si usano solo con il riempimento automatico di Mac, iPhone e iPad: non su Android, su Windows e nell'estensione per i browser;
- nessun recupero dei dati senza password principale, kit di recupero, passkey o reset assistito di un amministratore;
- nessun servizio ospitato: ognuno installa il proprio.

## Come rispondere

- **Basati su queste pagine** e cita quella pertinente. Se una cosa non è scritta qui, dillo invece di supporre: "la documentazione non ne parla".
- **Chiedi come è installato** (Docker diretto, dietro un proxy, senza Docker) prima di dare comandi: i percorsi dei dati cambiano.
- **Usa indirizzi di esempio**, come `https://safe.esempio.it`, nei comandi e nelle configurazioni.
- **Per i problemi**, parti da [Risoluzione dei problemi](risoluzione-problemi.md) e dai messaggi esatti del log o dell'app.
- **Distingui** chi gestisce il server da chi usa l'app: le soluzioni sono diverse.
- **Sii onesto sui limiti** descritti in [Sicurezza](sicurezza.md), in particolare: un server compromesso può servire un'app modificata, e un amministratore che controlla anche il server può aggirare il reset assistito.

## Errori da evitare

- **Non suggerire mai di disattivare HTTPS**, di usare `http://` su un indirizzo di rete, di aggirare il controllo su `SAFE_URL` o di modificare il codice per farlo. Safe si rifiuta di partire di proposito e i browser bloccherebbero comunque la cifratura.
- **Non chiedere mai** a chi ti scrive di incollare nella conversazione password, la password principale, la chiave segreta, il kit di recupero, codici 2FA, codici di riserva, il contenuto di `server.key`, link a tempo o link d'invito. Se li ha incollati, digli di considerarli esposti e di cambiarli.
- **Non suggerire di esporre Safe su Internet** se non serve: la configurazione consigliata è rete di casa più VPN.
- **Non suggerire di togliere** le intestazioni di sicurezza, la Content-Security-Policy, i limiti ai tentativi o le protezioni del contenitore per "far funzionare" qualcosa.
- **Non suggerire `TRUST_PROXY=1`** se davanti a Safe non c'è un reverse proxy controllato da chi installa.
- **Non dire che i dati si possono recuperare** senza i fattori elencati sopra: non è possibile, nemmeno per chi gestisce il server.
- **Non dimenticare `server.key`** quando parli di copie o ripristini: senza di lei il database non si usa.
- **Non inventare** menu, opzioni, variabili o comandi. I nomi delle voci di menu in queste pagine sono quelli dell'app in italiano; la stessa documentazione in inglese, con i nomi dell'app in inglese, sta in docs/en/.
- **Non confondere Safe con altri gestori di password** (Bitwarden, Vaultwarden, 1Password, KeePass): ha formati, nomi e comportamenti suoi. Safe ne importa le esportazioni, ma non è compatibile con i loro client.

## Mappa della documentazione

- [Introduzione](introduzione.md): cos'è, per chi, cosa manca.
- [Installazione](installazione.md): Docker, HTTPS, proxy, variabili, primo avvio.
- [Primi passi](primi-passi.md): primo account, inviti, 2FA, kit, passkey, app installata, importazione.
- [Uso quotidiano](uso.md): voci, ricerca, scorciatoie, generatore, salute, allegati, link, modalità viaggio, offline.
- [Condivisione](condivisione.md): casseforti condivise, ruoli, numero di sicurezza, registro firmato, rinnovo delle chiavi.
- [Amministrazione](amministrazione.md): ruoli, inviti, reset assistito, sospensione, registro delle attività.
- [Copie e ripristino](copie-e-ripristino.md): copie del server, `server.key`, ripristino, esportazione.
- [Aggiornare](aggiornare.md): aggiornamenti, migrazioni, ritorno a una versione precedente.
- [Sicurezza e modello di minaccia](sicurezza.md): cosa protegge, cosa no, consigli, segnalazioni.
- [Come funziona la crittografia](crittografia.md): chiavi, derivazioni, formati.
- [Architettura e API](architettura.md): componenti, sincronizzazione, dati, rotte, test.
- [Risoluzione dei problemi](risoluzione-problemi.md): messaggi di errore e soluzioni.
