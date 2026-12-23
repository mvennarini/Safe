# Introduzione

*[Read in English](en/introduzione.md)*

Safe è un gestore di password da installare su un server tuo: un computer di casa, un NAS con Docker, una piccola macchina virtuale. È pensato per una persona, una famiglia o un piccolo gruppo di lavoro che vuole tenere le proprie password in casa, senza affidarle a un servizio esterno.

Il codice è aperto, con licenza AGPL-3.0. L'autore è Michele Vennarini.

## L'idea in tre frasi

- Le password si cifrano nel browser, prima di partire. Il server custodisce solo blocchi illeggibili e non vede mai password, nomi delle voci, siti o note.
- L'app si installa sul telefono e sul computer come una normale applicazione (PWA), si apre e si modifica anche senza rete, poi si sincronizza da sola.
- La cifratura usa algoritmi classici affiancati ad algoritmi post-quantistici (ML-KEM-1024 e ML-DSA-87 insieme a P-384): per aprire qualcosa bisogna romperli entrambi.

## Per chi è

- Chi vuole un gestore di password che giri sul proprio hardware, raggiungibile da casa o tramite VPN.
- Famiglie e piccoli gruppi che vogliono condividere alcune password (la rete Wi-Fi, i conti di casa, gli abbonamenti) e tenerne private altre.
- Chi ha già un server con Docker e un reverse proxy con HTTPS, o è disposto a configurarne uno.

Non è pensato, oggi, per grandi organizzazioni: non ci sono gruppi, criteri centralizzati, integrazione con directory aziendali o accesso unico (SSO).

## Cosa fa

- **Voci di 12 tipi**: accessi, carte, note, reti Wi-Fi, identità, documenti, conti bancari, server, database, chiavi SSH, credenziali API, licenze. Dettagli in [Uso quotidiano](uso.md).
- **Codici 2FA dentro le voci**: Safe mostra il codice (da 6 a 8 cifre, di solito ogni 30 secondi), con la chiave letta anche da una schermata del QR. Importa tutti i codici di Google Authenticator dalle schermate della sua esportazione.
- **Cartelle, preferiti, etichette, ricerca rapida** con Cmd+K o Ctrl+K, scorciatoie da tastiera.
- **Generatore** di password casuali, di parole da ricordare (in italiano o in inglese) e di PIN, tutto sul dispositivo.
- **Pagina Salute**: password deboli, ripetute, ferme da più di due anni, comparse nei furti di dati noti (Have I Been Pwned, senza mai mandare la password), scadenze di carte e documenti, doppioni.
- **Cronologia** delle ultime 20 password di ogni voce, **cestino**, **allegati** cifrati fino a 25 MB.
- **Cifra** file e testi da tenere fuori da Safe, nel formato aperto age, con la chiave nel caveau.
- **Più persone**: casseforti condivise con tre ruoli (proprietario, può modificare, solo leggere), condivisione di una singola voce, link a tempo per chi non ha Safe.
- **Accesso** con password principale, chiave segreta e verifica in due passaggi obbligatoria, oppure con passkey (Face ID, impronta, chiave fisica).
- **Recupero**: codici di riserva, kit di recupero, reset assistito da un amministratore con la persona presente.
- **Estensione per i browser** (Chrome e gli altri Chromium, Firefox, Safari): riempie i moduli di accesso dei siti giusti e propone di salvare le password nuove. Vedi [L'estensione per i browser](estensione.md).
- **Avvisi sull'account** su tutti i dispositivi: nuovi accessi, tentativi falliti, password e 2FA cambiati, dispositivi scollegati.
- **Modalità viaggio**: fa sparire dai dispositivi le casseforti scelte, per i controlli alla frontiera.
- **Importa** da 1Password, Apple, Bitwarden, Vaultwarden, Chrome e gli altri browser, Dashlane, Enpass, KeePass, Keeper, LastPass, NordPass, Proton Pass, RoboForm, da un CSV qualsiasi e da un file di Safe ([elenco dei formati](primi-passi.md#importare-le-password-da-altri-gestori)); **esporta** in un file cifrato con una password a tua scelta.
- **Copie automatiche** del database ogni giorno, le ultime 7.
- **Italiano e inglese**.

## Cosa non fa ancora

Queste cose oggi non ci sono. Se ti servono, Safe non è ancora lo strumento giusto.

- **Estensione e app non ancora nei negozi.** L'estensione per i browser si installa a mano (vedi [L'estensione per i browser](estensione.md)); le app per Mac, Windows, iPhone e Android si scaricano dalle release o si costruiscono dal codice. Nessuna app per Linux: lì c'è la web app installabile.
- **Riempimento automatico, ma mai da solo**: su Android Safe è il servizio di compilazione automatica del sistema; su iPhone, iPad e Mac il fornitore di password, nelle build firmate con i profili che lo abilitano. Sempre dopo l'impronta o il volto e la tua scelta della voce. Su Windows si copia e incolla (gli appunti si svuotano da soli), o si usa l'estensione.
- **Nessuna revisione di sicurezza professionale esterna.** Il codice ha test automatici, ma nessuno esterno lo ha ancora esaminato. Tieni una copia delle password importanti anche altrove finché non ti fidi.
- **Nessuna certificazione** di alcun ente.
- Nessun gruppo di utenti, nessun SSO, nessuna API pubblica documentata per integrazioni esterne (l'API esiste ma è quella interna dell'app, descritta in [Architettura](architettura.md)).
- Nessuna importazione da file cifrati di altri gestori (l'esportazione cifrata di Bitwarden, quella PGP di Proton Pass, il database `.kdbx` di KeePass): Safe li riconosce e dice come rifare l'esportazione. Le passkey e gli allegati degli altri gestori non si importano.
- Le passkey dei siti si creano e si usano con le app per iPhone, iPad e Mac; su Android, su Windows e nell'estensione per i browser si vedono ma non si usano ancora. L'estensione PRF delle passkey non è supportata.

## Stato del progetto

Versione 0.1.0, prima versione pubblica. Funziona ed è in uso, ma è giovane: aspettati cambiamenti. Il formato dei dati cifrati è versionato e un formato pubblicato non cambia significato (vedi [Crittografia](crittografia.md)); il database si aggiorna da solo all'avvio (vedi [Aggiornare](aggiornare.md)).

## Come è fatto, in breve

- **Server**: Node.js 22.18 o successivo, senza framework web, un solo file SQLite. In produzione usa una sola libreria esterna, `@simplewebauthn/server`, per le passkey. Serve l'app e l'API dallo stesso indirizzo, sulla porta 7233.
- **App**: React, compilata con Vite in file statici. Tutta la crittografia avviene qui, con WebCrypto, `hash-wasm` (Argon2id) e `@noble/post-quantum`.
- **Dati**: una cartella `/data` con `safe.db`, la chiave del server `server.key` e le copie giornaliere in `backup/`.
- **Distribuzione**: un'immagine Docker costruita dal repository, con contenitore in sola lettura, senza privilegi e con limiti di memoria e processi.

Più dettagli in [Architettura](architettura.md).

## Da dove continuare

1. [Installazione](installazione.md): mettere in piedi il server con HTTPS.
2. [Primi passi](primi-passi.md): creare il primo account, installare l'app, importare le password.
3. [Sicurezza](sicurezza.md): capire da cosa ti protegge e da cosa no.
