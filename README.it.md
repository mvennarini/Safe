# Safe

*[Read in English](README.md)* · Sito: [safe.worldai.it](https://safe.worldai.it)

Password manager da ospitare in casa propria. Le password si cifrano nel browser: il server custodisce solo blocchi illeggibili. Funziona anche offline, si condivide con altre persone e usa crittografia resistente ai computer quantistici.

**Stato: 0.1, prima versione. Non ha ancora ricevuto una revisione di sicurezza professionale esterna.** Tieni una copia delle password importanti anche altrove finché non ti fidi.

## Cosa fa

- Accessi, carte, note e reti Wi-Fi (con QR per gli ospiti), codici 2FA, cronologia delle password, cestino
- Più persone, casseforti condivise con permessi, condivisione di una singola voce
- Accesso con password principale e 2FA obbligatoria, oppure passkey (Face ID, impronta, chiave fisica)
- App installabile (PWA) che si apre, legge e modifica senza rete, poi si sincronizza
- App per Mac, Windows, iPhone e Android che funzionano anche senza server: solo sul dispositivo, con una cartella sincronizzata (Syncthing, iCloud Drive, Google Drive, OneDrive, Dropbox) o collegate al tuo server; con Touch ID, Face ID o l'impronta; su Android, iPhone e Mac riempiono le password nelle altre app e nei siti, dopo l'impronta
- Estensione per Chrome e gli altri Chromium, Firefox e Safari: riempie i moduli di accesso sul sito giusto dopo un clic, propone di salvare le password nuove
- Avvisi sull'account su ogni dispositivo: nuovi accessi, tentativi falliti, password e 2FA cambiati, dispositivi scollegati
- Generatore, controllo di password deboli e ripetute, tutto sul dispositivo
- Importa da 1Password, Apple, Bitwarden, Vaultwarden, Chrome, Dashlane, Edge, Enpass, Firefox, KeePass, Keeper, LastPass, NordPass, Proton Pass, RoboForm o da un CSV qualsiasi; esporta in un file cifrato
- Italiano e inglese

## Installazione

```sh
git clone <indirizzo del repository> safe && cd safe
echo 'SAFE_URL=https://safe.esempio.it' > .env
echo 'TRUST_PROXY=1' >> .env
docker compose up -d --build
docker compose logs safe      # mostra il codice di avvio
```

Apri l'indirizzo, inserisci il codice e crea il primo account, che è l'amministratore. Gli altri entrano con un invito.

Per provarlo sul computer dove gira basta `docker compose up -d --build` e `http://localhost:7233`.

### HTTPS

Fuori da `localhost` serve HTTPS, altrimenti i browser bloccano cifratura, passkey e uso offline. Va bene qualsiasi reverse proxy, anche con un nome che punta a un indirizzo di casa. Con Caddy:

```
safe.esempio.it {
    reverse_proxy 127.0.0.1:7233
}
```

Con Nginx Proxy Manager: inoltra a `http`, porta `7233`, certificato SSL e "Force SSL". Se il proxy è in un altro container, mettilo nella stessa rete Docker e togli `ports`. Il proxy deve passare `X-Forwarded-For`.

`SAFE_URL` deve essere l'indirizzo esatto. Le passkey sono legate al nome: se lo cambi, vanno registrate di nuovo.

| Variabile | Predefinito | |
|---|---|---|
| `SAFE_URL` | `http://localhost:7233` | Indirizzo con cui si apre Safe |
| `TRUST_PROXY` | `0` | `1` solo dietro un proxy tuo |
| `SAFE_BIND` | `127.0.0.1` | Interfaccia su cui ascolta Docker |
| `SAFE_SETUP_CODE` | casuale | Codice per il primo account |

## App

Per chi vuole solo l'app, senza server. Alla prima apertura si sceglie dove vive il caveau.

| App | Si costruisce con | Dettagli |
|---|---|---|
| Mac | `./mac/build.sh --installa` (strumenti di Xcode, Node 22.18) | [L'app per Mac](docs/app-mac.md) |
| Windows | `./windows/build.sh` (Node 22.18; `makensis` per il programma d'installazione) | [L'app per Windows](docs/app-windows.md) |
| iPhone e iPad | `./ios/build.sh` (Xcode, XcodeGen) | [L'app per iPhone e iPad](docs/app-iphone.md) |
| Android | `./android/build.sh` (Android SDK, Java 21) | [L'app per Android](docs/app-android.md) |

L'estensione per i browser si collega al tuo server: `node extension/build.mjs` costruisce le versioni per Chromium e Firefox, `./extension/safari.sh` quella per Safari. Vedi [L'estensione per i browser](docs/estensione.md).

## Copie di sicurezza

Il volume `/data` contiene tutto:

- `safe.db`, e in `backup/` una copia al giorno per 7 giorni;
- `server.key`, che protegge i segreti 2FA. Senza questo file il database non si riavvia: **conserva una copia anche fuori dal server**, in un posto diverso dal database.

Per ripristinare: ferma il container, rimetti `server.key` e una copia come `safe.db` (togliendo `safe.db-wal` e `safe.db-shm`), riavvia. I dispositivi rimandano da soli le voci create dopo la copia. Se nel frattempo erano cambiati i membri di una cassaforte condivisa, i dispositivi la segnalano e tengono la loro versione: creane una nuova e spostaci le voci.

## Se qualcosa va storto

| | |
|---|---|
| Password dimenticata | Un amministratore la reimposta con te accanto: serve il tuo codice 2FA |
| Amministratore unico che la dimentica | Kit di recupero stampato al primo avvio, più 2FA |
| Telefono perso | Codici di riserva |
| Dispositivo rubato | Impostazioni, Dispositivi, Scollega: cancella i dati appena torna in rete |
| Password, kit e passkey tutti persi | I dati non si recuperano. Nessuno può farlo |

## Sviluppo

Serve Node 22.18 o successivo.

```sh
npm ci
npm run build && npm start     # http://localhost:7233
npm test                       # crittografia e API
npx playwright install chromium && node test/e2e.mjs   # percorso completo in un browser, anche contro un server che mente
```

`core/` crittografia, `server/` API e archivio, `web/` app. In produzione il server usa una sola libreria esterna, `@simplewebauthn/server`.

[Come funziona la crittografia](docs/crittografia.md) · [Sicurezza e limiti](SECURITY.it.md) · Licenza [AGPL-3.0](LICENSE)

Ideato e realizzato da Michele Vennarini con il supporto di strumenti di IA. Le password a parole in inglese usano la [EFF Large Wordlist](https://www.eff.org/dice) (CC BY 3.0 US).

Documentazione completa in italiano: [docs/README.md](docs/README.md). In inglese: [docs/en/README.md](docs/en/README.md).
