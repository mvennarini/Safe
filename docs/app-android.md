# L'app per Android

*[Read in English](en/app-android.md)*

Safe per Android funziona come l'app per iPhone. Dentro l'app ci sono l'interfaccia di Safe e il suo nucleo, cioè lo stesso codice del server: l'app funziona anche **senza nessun server**.

Il codice sta nella cartella [`android/`](../android) del repository. Serve Android 11 o successivo.

## Installarla

L'app non è sul Play Store: si installa il file `Safe.apk`.

1. Copia `Safe.apk` sul telefono, per esempio con Google Drive o via cavo, e aprilo.
2. Android chiede di permettere l'installazione da quella app (File, Drive, Chrome...): consentila una volta.
3. Gli aggiornamenti si installano allo stesso modo, sopra la versione vecchia: i dati restano.

Ogni APK è firmato con la stessa chiave. Un APK firmato con un'altra chiave non si installa sopra: andrebbe prima disinstallata l'app, e con lei il caveau locale.

## Le modalità

Alla prima apertura l'app chiede dove vive il caveau. Si cambia in seguito da **Impostazioni > I tuoi dati > App > Modalità**.

| Modalità | Per chi | Cosa serve |
|---|---|---|
| **Solo su questo telefono** | Una persona | Niente: password principale e, se vuoi, l'impronta |
| **Con una cartella** | Una persona, più dispositivi | Una cartella sincronizzata da un'altra app: Syncthing, Nextcloud, Google Drive, Dropbox |
| **Con il tuo server Safe** | Famiglie e gruppi | Un server Safe già installato ([Installazione](installazione.md)) |

## La cartella sincronizzata

Funziona come sul Mac (vedi [L'app per Mac](app-mac.md)) ed è la stessa cartella: un caveau può stare su Mac, PC, iPhone e Android insieme.

Su Android la cartella si sceglie con il selettore di sistema. Safe non si collega a nessun servizio: legge e scrive i file attraverso l'app che fornisce la cartella, e vede solo quella cartella.

- **Syncthing** (consigliato): open source, gratuito e senza cloud. Tiene in pari una cartella vera del telefono con il Mac e il PC. Su Android si sceglie in **Spazio di archiviazione interno**, nella cartella che Syncthing sincronizza.
- **Nextcloud**: la sua app compare nel selettore; funziona bene.
- **Google Drive, Dropbox, OneDrive**: compaiono nel selettore, ma le loro app su Android non tengono una copia sempre aggiornata. Le modifiche fatte sugli altri dispositivi possono arrivare con qualche minuto di ritardo; se due dispositivi cambiano la stessa voce nel frattempo, la versione che perde resta come "copia in conflitto". Per l'uso di ogni giorno meglio Syncthing o il server.

**Se usi Google Drive o un altro cloud**, controlla nella sua app che possa caricare anche senza Wi-Fi e che ci sia spazio: altrimenti sugli altri dispositivi arrivano le cartelle vuote e i file restano fermi sul telefono, senza che Safe possa accorgersene.

**Safe non aspetta la rete.** Tiene sul telefono una copia dei file cifrati della cartella e lavora su quella; un filo a parte porta fuori le modifiche e rilegge la cartella ogni 30 secondi. Se la rete manca, le modifiche restano in coda e partono dopo, anche se nel frattempo chiudi l'app.

Su un nuovo telefono si sceglie la cartella dove c'è già il caveau: Safe chiede la password principale e la chiave segreta, poi scarica tutto. Da **Impostazioni > Sincronizzazione** si cambia cartella o si smette: il caveau resta sul telefono.

## Cosa fa l'app

- **L'impronta.** La chiave dell'account si chiude con una chiave che vive nel chip sicuro del telefono (Android Keystore) e si apre solo con un'impronta registrata. Se ne aggiungi una nuova, la chiave smette di valere e si torna alla password.
- **Gli appunti.** Una password copiata è segnata come sensibile, così Android non la mostra nell'anteprima. Si toglie dopo il tempo scelto, se nel frattempo non hai copiato altro.
- **Il blocco.** Il caveau si blocca se l'app resta in secondo piano più di un minuto.
- **Niente schermate.** Android non permette schermate di Safe e nelle app recenti ne mostra solo il riquadro vuoto.
- **I file.** Esportazioni, foglio di recupero e allegati si salvano dove scegli. L'importazione legge i file dal telefono o da Drive.
- **Niente backup di Google.** Il caveau non va nei backup automatici di Android: resta sul telefono, o sul tuo server.

## Il riempimento automatico

Safe può essere il servizio di compilazione automatica di Android, come quello di Google:

- **Attivarlo.** Safe lo propone dopo l'accesso, insieme allo sblocco con l'impronta. Oppure, in Safe, **Impostazioni > Comportamento > Riempimento automatico > Attiva**: Android apre la scelta del servizio; scegli Safe. Oppure dalle impostazioni del telefono: **Password e account** (o **Sistema > Lingue e immissione > Servizio di compilazione automatica**).
- **Riempire.** Tocca un campo di accesso, in un'app o in un sito: sotto compare **Riempi con Safe**. Dopo l'impronta vedi le voci suggerite per quell'app o quel sito, e puoi cercare fra tutte. Tocchi la voce, e nome utente e password si riempiono. Niente si riempie da solo.
- **Generare.** Dove c'è un campo password, il pulsante **Genera una password nuova** la scrive al posto tuo: dopo l'accesso Android propone di salvarla in Safe.
- **Salvare.** Dopo un accesso con una password che Safe non conosce, Android chiede **Salvare in Safe?** Safe si apre su una voce nuova già compilata: controlli e salvi.

**Quali voci vengono suggerite.** Nei browser conosciuti (Chrome, Firefox, Samsung Internet, Edge, Brave, Opera, Vivaldi, DuckDuckGo) Safe confronta il sito della pagina con i siti delle voci. Nelle app confronta il nome del pacchetto: una voce salvata da un'app ha il sito `androidapp://<pacchetto>`, che vale con certezza; altrimenti suggerisce le voci il cui sito compare nel nome del pacchetto (`it.esempio.app` per `esempio.it`). Le altre si trovano con la ricerca.

**Come funziona.** Mentre il caveau è aperto, l'app tiene un elenco delle voci di accesso (nome, utente, password, siti) chiuso con AES-256-GCM; la chiave di quella scatola è chiusa a sua volta con una chiave RSA del Keystore che si usa solo dopo un'impronta e smette di valere se ne aggiungi una. L'elenco si aggiorna da solo a ogni modifica, sta solo nella memoria privata dell'app e si tiene solo se Safe è il servizio scelto. Se cambi servizio, esci dal caveau o cambi modalità, si cancella. Chiedere la compilazione a un'app non le dà niente: il servizio risponde solo con il pulsante, e le password escono solo dopo l'impronta e la tua scelta.

## Come è fatta

- Il nucleo è `core.js`, lo stesso dell'app per iPhone (`ios/core/`). Gira in una vista web nascosta, che non carica nient'altro.
- Il database, la crittografia del server e i file li fornisce Kotlin:
  - la cartella scelta con il selettore il nucleo la vede come una cartella normale, quindi la sincronizzazione è lo stesso codice delle altre app;
  - SQLite è incluso nell'app, perché quello di sistema dei telefoni più vecchi non conosce le tabelle STRICT di Safe;
  - la crittografia è quella di Java.
- La pagina si apre su `http://127.0.0.1`. Ogni richiesta deve portare un gettone che cambia a ogni avvio.
- Le funzioni del telefono (impronta, appunti, salvataggio dei file) sono visibili solo alla pagina di Safe, su quell'indirizzo.
- Il riempimento automatico è un `AutofillService` (`ServizioRiempimento.kt`): riconosce i campi, offre **Riempi con Safe** e apre `SceltaRiempimento.kt` (impronta, scelta della voce). L'elenco sigillato lo gestisce `Riempimento.kt`.
- In modalità server le pagine sono quelle dell'app, non quelle del server. Le chiamate all'API passano da un ponte in Kotlin, che tiene il cookie della sessione fuori dalla vista web, come su iPhone e Mac.

## Costruirla

Servono l'Android SDK (con Android Studio o i soli strumenti a riga di comando), Java 21 e Node 22.18 o successivo:

```sh
./android/build.sh              # android/build/Safe.apk
./android/build.sh --installa   # e lo installa sul telefono collegato con adb
./android/build.sh --prova      # versione di prova: si ispeziona con chrome://inspect e permette le schermate
```

La chiave di firma è `android/safe-rilascio.jks`, fuori dal repository. La sua password `build.sh` la prende dal Portachiavi del Mac, voce `safe-android-firma`. Senza la chiave, l'APK si firma con la chiave di debug.
