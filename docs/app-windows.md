# L'app per Windows

*[Read in English](en/app-windows.md)*

Safe per Windows funziona come l'[app per Mac](app-mac.md): è una finestra con dentro l'interfaccia di Safe e il server di Safe, che gira sul PC e risponde solo all'app. Funziona anche **senza nessun server**.

Il codice sta nella cartella [`windows/`](../windows) del repository. È fatta con Electron: il server è lo stesso codice di `server/`, eseguito dal Node che sta dentro Electron.

## Installarla

Ci sono due file. Si costruiscono come spiegato più sotto.

- **`Safe-Installa-x64.exe`**: il programma d'installazione. Installa Safe solo per l'utente, senza permessi di amministratore, in `%LOCALAPPDATA%\Programs\Safe`. Mette il collegamento nel menu Start e sul desktop, e la voce in **Impostazioni > App installate** per disinstallarla.
- **`Safe-Windows-x64.zip`**: la stessa app da scompattare e aprire (`Safe.exe`), senza installare niente. Tienila in una cartella tua: chi può scrivere in quella cartella può sostituire il programma.

L'app non è firmata con un certificato Microsoft. Al primo avvio Windows SmartScreen mostra "Windows ha protetto il PC": scegli **Ulteriori informazioni > Esegui comunque**.

## Le tre modalità

Alla prima apertura l'app chiede dove vive il caveau. Si cambia in seguito da **Impostazioni > I tuoi dati > App > Modalità**.

| Modalità | Per chi | Cosa serve |
|---|---|---|
| **Solo su questo PC** | Una persona, un PC | Niente: password principale |
| **Con una cartella** | Una persona, più dispositivi | Una cartella sincronizzata: OneDrive, Google Drive, Dropbox, iCloud per Windows, un disco di rete |
| **Con il tuo server Safe** | Famiglie e gruppi | Un server Safe già installato ([Installazione](installazione.md)) |

Le modalità funzionano come sul Mac. La cartella è compatibile con quella dell'app per Mac: un caveau può stare su un Mac e su un PC insieme, scegliendo la stessa cartella sincronizzata. Scegli la cartella che contiene `safe.json`, `persona` e `casseforti`: se i file stanno ancora arrivando Safe aspetta, e dalla prima schermata puoi sempre cambiare cartella.

## Dove stanno i dati

In `%APPDATA%\safe`:

- `locale\`: il caveau locale (SQLite, solo blocchi cifrati);
- `server\`: la copia locale e la sessione della modalità server;
- `impostazioni.json`: la modalità, la cartella e l'indirizzo del server, niente segreti;
- `logs\server.log`: il registro del server interno.

Disinstallando l'app i dati restano. **Impostazioni > I tuoi dati > App > Elimina il caveau** li cancella.

## Sicurezza

- Il server interno ascolta solo su `127.0.0.1`. Ogni richiesta deve portare un gettone che cambia a ogni avvio e passa dall'app al server sullo standard input, mai nell'ambiente.
- La pagina non ha accesso a Node: parla con l'app solo attraverso poche funzioni (appunti, cartella, modalità), e solo dalla pagina di Safe.
- I link delle voci si aprono nel browser predefinito, mai dentro Safe.
- Il caveau si blocca quando si blocca lo schermo o il PC va in sospensione.
- Una password copiata si toglie dagli appunti dopo il tempo scelto, se nel frattempo non hai copiato altro, e non entra nella cronologia degli appunti (Win+V) né negli appunti sincronizzati. Se PowerShell è bloccato sul PC, si copia nel modo normale e la cronologia, se accesa, la tiene.
- L'eseguibile non accetta opzioni di Node né debugger dall'esterno.

Windows Hello per ora non c'è: si entra con la password principale.

## Costruirla

Dal Mac o da Linux, con Node 22.18 o successivo:

```sh
./windows/build.sh            # windows/build/Safe-Installa-x64.exe e Safe-Windows-x64.zip
./windows/build.sh --arm64    # anche per i PC con processore ARM
./windows/build.sh --prova    # apre l'app sul computer dove la costruisci, per provarla
```

Il programma d'installazione si crea solo se c'è `makensis` (sul Mac: `brew install makensis`).
