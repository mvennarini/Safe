# L'app per Android

Safe per Android funziona come l'app per iPhone. Dentro l'app ci sono l'interfaccia di Safe e il suo nucleo, cioè lo stesso codice del server: l'app funziona anche **senza nessun server**.

Il codice sta nella cartella [`android/`](../android) del repository. Serve Android 11 o successivo.

## Installarla

L'app non è sul Play Store: si installa il file `Safe.apk`.

1. Copia `Safe.apk` sul telefono, per esempio con Google Drive o via cavo, e aprilo.
2. Android chiede di permettere l'installazione da quella app (File, Drive, Chrome...): consentila una volta.
3. Gli aggiornamenti si installano allo stesso modo, sopra la versione vecchia: i dati restano.

Ogni APK è firmato con la stessa chiave. Un APK firmato con un'altra chiave non si installa sopra: andrebbe prima disinstallata l'app, e con lei il caveau locale.

## Le modalità

Alla prima apertura l'app chiede dove vive il caveau. Si cambia in seguito da **Impostazioni > App > Modalità**.

| Modalità | Per chi | Cosa serve |
|---|---|---|
| **Solo su questo telefono** | Una persona | Niente: password principale e, se vuoi, l'impronta |
| **Con il tuo server Safe** | Famiglie e gruppi | Un server Safe già installato ([Installazione](installazione.md)) |

La modalità con una cartella sincronizzata per ora c'è solo su Mac, iPhone e Windows.

## Cosa fa l'app

- **L'impronta.** La chiave dell'account si chiude con una chiave che vive nel chip sicuro del telefono (Android Keystore) e si apre solo con un'impronta registrata. Se ne aggiungi una nuova, la chiave smette di valere e si torna alla password.
- **Gli appunti.** Una password copiata è segnata come sensibile, così Android non la mostra nell'anteprima. Si toglie dopo il tempo scelto, se nel frattempo non hai copiato altro.
- **Il blocco.** Il caveau si blocca se l'app resta in secondo piano più di un minuto.
- **Niente schermate.** Android non permette schermate di Safe e nelle app recenti ne mostra solo il riquadro vuoto.
- **I file.** Esportazioni, foglio di recupero e allegati si salvano dove scegli. L'importazione legge i file dal telefono o da Drive.
- **Niente backup di Google.** Il caveau non va nei backup automatici di Android: resta sul telefono, o sul tuo server.

## Come è fatta

- Il nucleo è `core.js`, lo stesso dell'app per iPhone (`ios/core/`). Gira in una vista web nascosta, che non carica nient'altro.
- Il database, la crittografia del server e i file li fornisce Kotlin:
  - SQLite è incluso nell'app, perché quello di sistema dei telefoni più vecchi non conosce le tabelle STRICT di Safe;
  - la crittografia è quella di Java.
- La pagina si apre su `http://127.0.0.1`. Ogni richiesta deve portare un gettone che cambia a ogni avvio.
- Le funzioni del telefono (impronta, appunti, salvataggio dei file) sono visibili solo alla pagina di Safe, su quell'indirizzo.
- In modalità server le pagine sono quelle dell'app, non quelle del server. Le chiamate all'API passano da un ponte in Kotlin, che tiene il cookie della sessione fuori dalla vista web, come su iPhone e Mac.

## Costruirla

Servono l'Android SDK (con Android Studio o i soli strumenti a riga di comando), Java 21 e Node 22.18 o successivo:

```sh
./android/build.sh              # android/build/Safe.apk
./android/build.sh --installa   # e lo installa sul telefono collegato con adb
./android/build.sh --prova      # versione di prova: si ispeziona con chrome://inspect e permette le schermate
```

La chiave di firma è `android/safe-rilascio.jks`, fuori dal repository. La sua password `build.sh` la prende dal Portachiavi del Mac, voce `safe-android-firma`. Senza la chiave, l'APK si firma con la chiave di debug.
