<p align="center"><a href="https://safe.worldai.it"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/logo/safe-scritta-bianco.svg"><img src="docs/logo/safe-scritta-nero.svg" alt="Safe" width="340"></picture></a></p>

<p align="center"><b>A password manager you run yourself.</b><br>Everything is encrypted on your device. The server only keeps data it cannot read.</p>

<p align="center"><a href="https://safe.worldai.it">Website</a> · <a href="https://safe.worldai.it/docs.html?l=en"><b>Documentation</b></a> · <a href="docs/en/crittografia.md">Cryptography</a> · <a href="SECURITY.md">Security and limits</a> · <a href="https://github.com/mvennarini/Safe/releases/latest">Download</a> · <a href="README.it.md">Italiano</a></p>

![Safe home page: the vault with one dot per item, password health and recently used items](docs/img/home-en.jpg)

> [!IMPORTANT]
> **Safe is young and no human expert has audited it yet.** AI tools did a large part of the work, and the security reviews so far were done with AI tools too. Keep a copy of your important passwords somewhere else until you trust it. Technical criticism is welcome.

Safe is a personal project, free and open source (AGPL-3.0). There is no company, no paid plan and no hosted service: you run it on your own machine, or use the apps without any server.

| | |
|---|---|
| ![An item with username, hidden password and 2FA code](docs/img/password-en.jpg) | ![The password generator](docs/img/generatore-en.jpg) |
| Items, folders and 2FA codes | Password generator |

## What it does

<img src="docs/img/telefono-en.jpg" alt="Safe on a phone" width="170" align="right">

- **Stores** logins, cards, notes, documents and Wi-Fi networks, with 2FA codes, attachments and password history
- **Works offline:** opens, reads and edits without a network, then syncs; attachments included
- **Every device is a fallback:** if the server breaks, start an empty one and rebuild it from there
- **Shares** a single item or a whole vault, with permissions for each person
- **Fills** sign-in forms with the browser extension, only on the right site and only after a click
- **Encrypts** a file or a text you keep elsewhere, in the open age format: the key stays in the vault
- **Checks** for weak, reused and breached passwords
- **Signs in** with a master password and mandatory 2FA, or with a passkey
- **Imports** from 1Password, Apple, Bitwarden, Chrome, Dashlane, Edge, Enpass, Firefox, KeePass, Keeper, LastPass, NordPass, Proton Pass, RoboForm, Vaultwarden or any CSV
- In **English and Italian**

[All the features](https://safe.worldai.it/docs.html?p=uso&l=en)

## How it protects your data

1. Your **master password** (Argon2id, 128 MiB) and a random 256-bit **secret key**, created on your device, are combined to open your account. Whoever steals the database cannot even start guessing the password.
2. Every item is encrypted with **AES-256-GCM**, using a fresh key each time, before it leaves the device.
3. Vault keys are locked with **P-384 and ML-KEM-1024 together**: both the classical and the post-quantum algorithm would have to be broken.

The main limit, as in every web app: whoever controls the server can serve a modified page that steals the password as you type it. The desktop and phone apps carry their own interface code, so they do not have this problem.

The core is short and meant to be read: [`core/crypto.ts`](core/crypto.ts). Then: [how the cryptography works](docs/en/crittografia.md), [threat model](docs/en/sicurezza.md), [what Safe does not protect against](SECURITY.md#what-it-does-not-protect-against).

## Get it

**With a server**, for several devices or people:

```sh
git clone https://github.com/mvennarini/Safe.git safe && cd safe
docker compose up -d --build
docker compose logs safe      # shows the setup code
```

Open `http://localhost:7233`, enter the code and create the first account. To reach it from other devices you need HTTPS and two settings: see [Installation](https://safe.worldai.it/docs.html?p=installazione&l=en).

**Without a server:** the apps also work on their own, with the vault on the device or in a folder you sync yourself (iCloud Drive, Google Drive, Syncthing and others).

| | Download | Good to know |
|---|---|---|
| **Mac** | [Safe.dmg](https://github.com/mvennarini/Safe/releases/latest/download/Safe.dmg) | Apple silicon, macOS 13 or later. Signed and notarised: [guide](docs/en/app-mac.md) |
| **Windows** | [Installer](https://github.com/mvennarini/Safe/releases/latest/download/Safe-Installa-x64.exe) | Not signed yet, so SmartScreen warns you: [details](docs/en/app-windows.md) |
| **Android** | [Safe.apk](https://github.com/mvennarini/Safe/releases/latest/download/Safe.apk) | Android 11 or later. Fills passwords in other apps: [details](docs/en/app-android.md) |
| **iPhone, iPad** | Not in the App Store yet | [Build it with Xcode](docs/en/app-iphone.md) |
| **Browsers** | [Chromium](https://github.com/mvennarini/Safe/releases/latest/download/Safe-chrome.zip) · [Firefox](https://github.com/mvennarini/Safe/releases/latest/download/Safe-firefox.xpi) · [Safari](https://github.com/mvennarini/Safe/releases/latest/download/Safe-safari.zip) | Installed by hand, needs a server: [how to](docs/en/estensione.md) |

## Before you rely on it

- **Save the sheet** Safe shows when you create the account: it holds the secret key and the recovery kit.
- **Back up `/data`**, and keep a copy of `server.key` in a different place from the database: without it the database will not start again. [Backups and restore](docs/en/copie-e-ripristino.md)
- **If the password, the kit and the passkeys are all lost, the data cannot be recovered.** Nobody can do it. On a server with several people, an administrator can reset an account with its owner present.
- **Prefer a VPN** to exposing the server to the Internet. [Advice for people who install Safe](docs/en/sicurezza.md#advice-for-people-who-install-safe)

## Development

You need Node 22.18 or later.

```sh
npm ci
npm run build && npm start     # http://localhost:7233
npm test                       # cryptography and API
npx playwright install chromium && node test/e2e.mjs   # the full path in a browser, also against a lying server
```

`core/` cryptography, `server/` API and storage, `web/` app, `extension/` browser extension, `mac/` `windows/` `ios/` `android/` apps. In production the server uses a single external library, `@simplewebauthn/server`. More in [Architecture and API](docs/en/architettura.md).

**Found a vulnerability?** Please do not open a public issue: [report it privately](https://github.com/mvennarini/Safe/security/advisories/new). For bugs, [open an issue](https://github.com/mvennarini/Safe/issues); for questions, ideas and opinions there are the [Discussions](https://github.com/mvennarini/Safe/discussions).

---

Safe is an open project, not a service: nobody but you runs your vault or keeps your data. It is provided "as is", without warranty and, to the extent permitted by law, without liability for the authors or for whoever distributes it (sections 15 and 16 of the licence). Your master password, recovery kit, backups and server are your responsibility.

Designed and built by Michele Vennarini with the help of AI tools. Licence [AGPL-3.0](LICENSE). English passphrases use the [EFF Large Wordlist](https://www.eff.org/dice) (CC BY 3.0 US).
