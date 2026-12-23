# L'app per iPhone e iPad

*[Read in English](en/app-iphone.md)*

Safe per iPhone e iPad è un'app nativa con dentro l'interfaccia di Safe e il suo nucleo, cioè lo stesso codice del server. Funziona anche **senza nessun server**. È pensata per l'App Store, dove non è ancora pubblicata.

Il codice sta nella cartella [`ios/`](../ios) del repository. Serve iOS 17 o successivo.

## Le tre modalità

Alla prima apertura l'app chiede dove vive il caveau. Si cambia in seguito da **Impostazioni > I tuoi dati > App > Modalità**.

| Modalità | Per chi | Cosa serve |
|---|---|---|
| **Solo su questo iPhone** | Una persona | Niente: password principale e, se vuoi, Face ID o Touch ID |
| **Con una cartella** | Una persona, più dispositivi | Una cartella di iCloud Drive, Google Drive o Dropbox, scelta in File |
| **Con il tuo server Safe** | Famiglie e gruppi | Un server Safe già installato ([Installazione](installazione.md)) |

La cartella è la stessa dell'app per Mac e per Windows: un caveau può stare su tutti i dispositivi che la vedono. Come funziona è spiegato in [L'app per Mac](app-mac.md).

## Cosa fa l'app

- **Face ID e Touch ID.** La chiave dell'account si chiude con una chiave del Secure Enclave, che si usa solo con i volti o le impronte registrati oggi. Se ne aggiungi uno, si torna alla password. Safe li propone dopo l'accesso; se rispondi **Non ora** non lo chiede più su questo dispositivo, e li trovi nelle impostazioni.
- **Gli appunti.** Una password copiata resta solo su questo dispositivo, senza Appunti universali, e iOS la toglie da solo dopo il tempo scelto.
- **Le copie di sicurezza dell'iPhone.** Nella copia di iCloud o del computer entra il caveau cifrato, non la chiave segreta: su un iPhone ripristinato si rientra con la password principale e la chiave segreta del kit. Tieni il kit in un posto sicuro.
- **I file che salvi.** Un allegato o un file aperto con Cifra passa da un'area temporanea dell'app finché non scegli dove metterlo, poi si cancella; se l'app si chiude prima, si cancella all'avvio dopo.
- **Il blocco.** Il caveau si blocca se l'app resta in secondo piano più di un minuto. Nelle app recenti il contenuto è coperto.
- **I file.** Esportazioni e foglio di recupero si salvano con il foglio di condivisione.
- **Eliminazione.** Il caveau locale si cancella da **Impostazioni > I tuoi dati > App**. In modalità server, **Impostazioni > I tuoi dati > Account > Elimina l'account** cancella l'account dal server, come chiede l'App Store.
- **Privacy.** L'[informativa sulla privacy](https://safe.worldai.it/privacy.html?l=it) si apre da **Impostazioni > I tuoi dati > App**: chi pubblica l'app non riceve nessun dato.

## Il riempimento automatico

Safe può essere il fornitore di password del sistema, come Password di Apple:

- **Attivarlo.** Safe lo propone dopo l'accesso, insieme a Face ID o Touch ID. Oppure, in Safe, **Impostazioni > Comportamento > Riempimento automatico > Attiva**: da iOS 18 il sistema chiede subito se usare Safe; su iOS 17 apre **Impostazioni > Generali > Riempimento automatico e password**, dove accendi Safe.
- **Se Safe non è pronta.** Safe si apre una volta sola, dopo averla scelta come fornitore: da lì in poi basta Face ID o Touch ID nella finestra di accesso, anche se l'app è chiusa. Se il volto non viene riconosciuto riprovi lì. Si torna nell'app solo dopo un nuovo accesso al caveau o se cambiano i volti o le impronte registrati.
- **Riempire.** In un campo di accesso, tocca **Password** sopra la tastiera (o il suggerimento con il nome utente) e scegli Safe. Dopo Face ID o Touch ID vedi le voci suggerite per quel sito e puoi cercare fra tutte; tocchi la voce e nome utente e password si riempiono. Niente si riempie da solo, nemmeno toccando un suggerimento: la password esce solo dopo Face ID o Touch ID.
- **Passkey.** Quando un sito propone di creare una passkey scegli Safe: finisce nella voce di quel sito, o in una nuova, e vale da subito per accedere. La chiave privata sta dentro la voce, cifrata, e arriva sugli altri tuoi dispositivi. Nella scheda della voce la vedi e la puoi togliere. La finestra di Safe mostra il sito e l'account: basta il volto o l'impronta. Se per quel sito hai una sola passkey e nessuna password, entri senza altri passaggi. Fa eccezione la passkey del tuo server Safe: quella va in Password di Apple, perché chiusa dentro Safe non potrebbe aprirla.
- **Salvare.** Da iOS 26.2, dopo un accesso o un'iscrizione, il sistema propone di salvare la password in Safe, o di aggiornare quella che c'è. Sulle versioni precedenti il sistema non lo offre ai gestori di altri: la salvi in Safe, dove c'è anche il generatore.

**Come funziona.** Mentre il caveau è aperto, l'app tiene un elenco delle voci di accesso (nome, utente, password, siti, passkey) chiuso come lo sblocco biometrico: AES-256-GCM con una chiave nata da uno scambio ECDH con una chiave del Secure Enclave che si usa solo con i volti o le impronte registrati oggi. L'elenco sta nel contenitore condiviso fra l'app e la sua estensione "Riempimento", si aggiorna a ogni modifica e si tiene solo se Safe è il fornitore scelto. Nel registro dei suggerimenti del sistema vanno solo siti e nomi utente, mai le password né le chiavi delle passkey. Uscire dal caveau o cambiare modalità cancella tutto.

**Cosa nasce fuori dall'app.** L'estensione non ha le chiavi del caveau. Una passkey o una password nuova la chiude per una chiave che si riapre solo a caveau sbloccato, e la lascia in attesa: entra fra le tue voci la prossima volta che apri Safe. Fino a quel momento c'è solo su questo dispositivo, quindi dopo aver creato una passkey apri Safe appena puoi. Dettagli in [Crittografia](crittografia.md).

**Le build con il riempimento.** L'estensione ha bisogno di una capacità che Apple concede solo con un profilo dell'account sviluppatore (App Group e "AutoFill Credential Provider"). Nelle build senza, la riga non compare nelle impostazioni e il resto dell'app è uguale. Vedi più sotto come si costruisce.

## Come è fatta

- Il nucleo è `core.js`: il codice di `server/` impacchettato da `ios/core/` e eseguito da JavaScriptCore. Database, crittografia del server e file li fornisce Swift (SQLite di iOS, CryptoKit, FileManager).
- La pagina si apre su `http://127.0.0.1`, servita da un piccolo server in Swift. Ogni richiesta deve portare un gettone che cambia a ogni avvio.
- Tutto il JavaScript sta dentro l'app: non si scarica codice da nessuna parte.
- In modalità server le pagine sono quelle dell'app. Le chiamate all'API passano da un ponte in Swift, che tiene il cookie della sessione fuori dalla vista web.

## Costruirla

Servono Xcode, [XcodeGen](https://github.com/yonaskolb/XcodeGen) e Node 22.18 o successivo:

```sh
./ios/build.sh                                  # nel simulatore
SAFE_TEAM=<team> ./ios/build.sh --iphone        # sull'iPhone collegato, firmata dal tuo team
SAFE_STORE_TEAM=<team> ./ios/build.sh --ipa     # archivio per l'App Store
```

La build per l'App Store usa l'identificativo `io.github.mvennarini.safe.ios`, il certificato "Apple Distribution" e un profilo chiamato "Safe App Store".

**Il riempimento automatico** sta in `ios/riempimento.yml`, che aggiunge al progetto l'estensione `Riempimento` (codice in `mac/Sources/Safe/Riempimento.swift` e `mac/Estensione/`, lo stesso del Mac). `build.sh` la usa sempre nel simulatore, per l'App Store quando trova il profilo "Safe AutoFill App Store" e sul telefono con `SAFE_RIEMPIMENTO=1`. Sul team servono il gruppo `group.io.github.mvennarini.safe` e la capacità "AutoFill Credential Provider" su `io.github.mvennarini.safe.ios` e `io.github.mvennarini.safe.ios.autofill`, con i loro profili.
