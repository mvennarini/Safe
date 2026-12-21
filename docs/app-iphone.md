# L'app per iPhone e iPad

*[Read in English](en/app-iphone.md)*

Safe per iPhone e iPad è un'app nativa con dentro l'interfaccia di Safe e il suo nucleo, cioè lo stesso codice del server. Funziona anche **senza nessun server**. È pensata per l'App Store, dove non è ancora pubblicata.

Il codice sta nella cartella [`ios/`](../ios) del repository. Serve iOS 17 o successivo.

## Le tre modalità

Alla prima apertura l'app chiede dove vive il caveau. Si cambia in seguito da **Impostazioni > App > Modalità**.

| Modalità | Per chi | Cosa serve |
|---|---|---|
| **Solo su questo iPhone** | Una persona | Niente: password principale e, se vuoi, Face ID o Touch ID |
| **Con una cartella** | Una persona, più dispositivi | Una cartella di iCloud Drive, Google Drive o Dropbox, scelta in File |
| **Con il tuo server Safe** | Famiglie e gruppi | Un server Safe già installato ([Installazione](installazione.md)) |

La cartella è la stessa dell'app per Mac e per Windows: un caveau può stare su tutti i dispositivi che la vedono. Come funziona è spiegato in [L'app per Mac](app-mac.md).

## Cosa fa l'app

- **Face ID e Touch ID.** La chiave dell'account si chiude con una chiave del Secure Enclave, che si usa solo con i volti o le impronte registrati oggi. Se ne aggiungi uno, si torna alla password.
- **Gli appunti.** Una password copiata resta solo su questo dispositivo, senza Appunti universali, e iOS la toglie da solo dopo il tempo scelto.
- **Il blocco.** Il caveau si blocca se l'app resta in secondo piano più di un minuto. Nelle app recenti il contenuto è coperto.
- **I file.** Esportazioni e foglio di recupero si salvano con il foglio di condivisione.
- **Eliminazione.** Il caveau locale si cancella da **Impostazioni > App**. In modalità server, **Impostazioni > Account > Elimina l'account** cancella l'account dal server, come chiede l'App Store.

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
