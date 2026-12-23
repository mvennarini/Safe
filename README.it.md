<p align="center"><a href="https://safe.worldai.it"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/logo/safe-scritta-bianco.svg"><img src="docs/logo/safe-scritta-nero.svg" alt="Safe" width="340"></picture></a></p>

<p align="center"><b>Il gestore di password che tieni a casa tua.</b><br>Tutto si cifra sul tuo dispositivo. Il server conserva solo dati che non può leggere.</p>

<p align="center"><a href="https://safe.worldai.it">Sito</a> · <a href="https://safe.worldai.it/docs.html?l=it"><b>Documentazione</b></a> · <a href="docs/crittografia.md">Crittografia</a> · <a href="SECURITY.it.md">Sicurezza e limiti</a> · <a href="https://github.com/mvennarini/Safe/releases/latest">Scarica</a> · <a href="README.md">English</a></p>

![La home di Safe: il caveau con un puntino per ogni voce, la salute delle password e le voci usate di recente](docs/img/home-it.jpg)

> [!IMPORTANT]
> **Safe è giovane e nessun esperto umano l'ha ancora esaminata.** Buona parte del lavoro è stata fatta con strumenti di IA, e con strumenti di IA sono state fatte anche le revisioni di sicurezza. Tieni una copia delle password importanti anche altrove finché non ti fidi. Le critiche tecniche sono benvenute.

Safe è un progetto personale, gratuito e open source (AGPL-3.0). Non c'è un'azienda, non ci sono abbonamenti né un servizio online: la fai girare su una tua macchina, oppure usi le app senza nessun server.

| | |
|---|---|
| ![Una voce con nome utente, password nascosta e codice 2FA](docs/img/password-it.jpg) | ![Il generatore di password](docs/img/generatore-it.jpg) |
| Voci, cartelle e codici 2FA | Generatore di password |

## Cosa fa

<img src="docs/img/telefono-it.jpg" alt="Safe su un telefono" width="170" align="right">

- **Conserva** accessi, carte, note, documenti e reti Wi-Fi, con codici 2FA, allegati e cronologia delle password
- **Funziona offline:** si apre, si legge e si modifica senza rete, poi si sincronizza; allegati compresi
- **Ogni dispositivo è una riserva:** se il server si rompe, ne avvii uno vuoto e lo ricostruisci da lì
- **Condivide** una voce sola o una cassaforte intera, con permessi per ogni persona
- **Riempie** i moduli di accesso con l'estensione per i browser, solo sul sito giusto e solo dopo un clic
- **Cifra** un file o un testo da tenere altrove, nel formato aperto age: la chiave resta nel caveau
- **Controlla** le password deboli, ripetute e finite in un furto di dati
- **Fa accedere** con password principale e 2FA obbligatoria, oppure con una passkey
- **Importa** da 1Password, Apple, Bitwarden, Chrome, Dashlane, Edge, Enpass, Firefox, KeePass, Keeper, LastPass, NordPass, Proton Pass, RoboForm, Vaultwarden o da un CSV qualsiasi
- In **italiano e inglese**

[Tutte le funzioni](https://safe.worldai.it/docs.html?p=uso&l=it)

## Come protegge i tuoi dati

1. La tua **password principale** (Argon2id, 128 MiB) e una **chiave segreta** casuale da 256 bit, creata sul tuo dispositivo, insieme aprono l'account. Chi ruba il database non può nemmeno cominciare a indovinare la password.
2. Ogni voce si cifra con **AES-256-GCM**, ogni volta con una chiave nuova, prima di lasciare il dispositivo.
3. Le chiavi delle casseforti sono chiuse con **P-384 e ML-KEM-1024 insieme**: bisognerebbe rompere sia l'algoritmo classico sia quello post-quantistico.

Il limite principale, come in ogni app web: chi controlla il server può servire una pagina modificata che ruba la password mentre la scrivi. Le app per computer e telefono portano con sé il codice dell'interfaccia, quindi non hanno questo problema.

Il cuore è breve e fatto per essere letto: [`core/crypto.ts`](core/crypto.ts). Poi: [come funziona la crittografia](docs/crittografia.md), [modello delle minacce](docs/sicurezza.md), [da cosa Safe non protegge](SECURITY.it.md).

## Come averla

**Con un server**, per più dispositivi o più persone:

```sh
git clone https://github.com/mvennarini/Safe.git safe && cd safe
docker compose up -d --build
docker compose logs safe      # mostra il codice di avvio
```

Apri `http://localhost:7233`, scrivi il codice e crea il primo account. Per raggiungerla da altri dispositivi servono HTTPS e due impostazioni: vedi [Installazione](https://safe.worldai.it/docs.html?p=installazione&l=it).

**Senza server:** le app funzionano anche da sole, con il caveau sul dispositivo o in una cartella che sincronizzi tu (iCloud Drive, Google Drive, Syncthing e altri).

| | Scarica | Da sapere |
|---|---|---|
| **Mac** | [Safe.dmg](https://github.com/mvennarini/Safe/releases/latest/download/Safe.dmg) | Processore Apple, macOS 13 o successivo. Firmata e notarizzata: [guida](docs/app-mac.md) |
| **Windows** | [Installazione](https://github.com/mvennarini/Safe/releases/latest/download/Safe-Installa-x64.exe) | Non è ancora firmata, quindi SmartScreen avvisa: [dettagli](docs/app-windows.md) |
| **Android** | [Safe.apk](https://github.com/mvennarini/Safe/releases/latest/download/Safe.apk) | Android 11 o successivo. Riempie le password nelle altre app: [dettagli](docs/app-android.md) |
| **iPhone, iPad** | Non è ancora nell'App Store | [Si costruisce con Xcode](docs/app-iphone.md) |
| **Browser** | [Chromium](https://github.com/mvennarini/Safe/releases/latest/download/Safe-chrome.zip) · [Firefox](https://github.com/mvennarini/Safe/releases/latest/download/Safe-firefox.xpi) · [Safari](https://github.com/mvennarini/Safe/releases/latest/download/Safe-safari.zip) | Si installa a mano, serve un server: [come si fa](docs/estensione.md) |

## Prima di affidarle le tue password

- **Salva il foglio** che Safe mostra quando crei l'account: contiene la chiave segreta e il kit di recupero.
- **Fai una copia di `/data`**, e tieni una copia di `server.key` in un posto diverso dal database: senza quel file il database non si riavvia. [Copie e ripristino](docs/copie-e-ripristino.md)
- **Se perdi password, kit e passkey, i dati non si recuperano.** Nessuno può farlo. Su un server con più persone, un amministratore può reimpostare un account con il proprietario accanto.
- **Meglio una VPN** che esporre il server a Internet. [Consigli per chi installa](docs/sicurezza.md#consigli-per-chi-installa)

## Sviluppo

Serve Node 22.18 o successivo.

```sh
npm ci
npm run build && npm start     # http://localhost:7233
npm test                       # crittografia e API
npx playwright install chromium && node test/e2e.mjs   # percorso completo in un browser, anche contro un server che mente
```

`core/` crittografia, `server/` API e archivio, `web/` app, `extension/` estensione per i browser, `mac/` `windows/` `ios/` `android/` app. In produzione il server usa una sola libreria esterna, `@simplewebauthn/server`. Il resto è in [Architettura e API](docs/architettura.md).

**Hai trovato una vulnerabilità?** Non aprire una segnalazione pubblica: [segnalala in privato](https://github.com/mvennarini/Safe/security/advisories/new). Per gli errori, [apri una segnalazione](https://github.com/mvennarini/Safe/issues); per domande, idee e pareri ci sono le [Discussions](https://github.com/mvennarini/Safe/discussions).

---

Safe è un progetto aperto, non un servizio: nessuno, a parte te, gestisce il tuo caveau o conserva i tuoi dati. È fornito "così com'è", senza garanzie e, nei limiti consentiti dalla legge, senza responsabilità per gli autori e per chi lo distribuisce (articoli 15 e 16 della licenza). La password principale, il kit di recupero, le copie di sicurezza e il server sono sotto la tua responsabilità.

Ideato e realizzato da Michele Vennarini con il supporto di strumenti di IA. Licenza [AGPL-3.0](LICENSE). Le password a parole in inglese usano la [EFF Large Wordlist](https://www.eff.org/dice) (CC BY 3.0 US).
