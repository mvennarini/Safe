# Introduction

*[Leggi in italiano](../introduzione.md)*

Safe is a password manager that you install on your own server: a computer at home, a NAS with Docker, a small virtual machine. It is meant for one person, a family or a small team that wants to keep its passwords at home instead of handing them to an outside service.

The code is open, under the AGPL-3.0 license. The author is Michele Vennarini.

## The idea in three sentences

- Passwords are encrypted in the browser before they leave it. The server only holds unreadable blocks and never sees passwords, item names, sites or notes.
- The app installs on your phone and computer like a regular application (PWA). It opens and can be edited without a network too, then syncs on its own.
- The encryption uses classic algorithms side by side with post-quantum ones (ML-KEM-1024 and ML-DSA-87 together with P-384): to open anything, both have to be broken.

## Who it is for

- People who want a password manager that runs on their own hardware, reachable from home or through a VPN.
- Families and small groups who want to share some passwords (the Wi-Fi network, household accounts, subscriptions) and keep others private.
- People who already have a server with Docker and a reverse proxy with HTTPS, or are willing to set one up.

Today it is not meant for large organizations: there are no groups, no central policies, no integration with company directories and no single sign-on (SSO).

## What it does

- **12 item types**: logins, cards, notes, Wi-Fi networks, identities, documents, bank accounts, servers, databases, SSH keys, API credentials, licenses. Details in [Everyday use](uso.md).
- **2FA codes inside items**: Safe shows the code (6 to 8 digits, usually every 30 seconds), and can read the key from a screenshot of the QR code too. It imports all your Google Authenticator codes from screenshots of its export.
- **Folders, favorites, tags, quick search** with Cmd+K or Ctrl+K, keyboard shortcuts.
- **Generator** for random passwords, memorable words (in English or Italian) and PINs, all on the device.
- **Health page**: weak passwords, reused ones, ones unchanged for more than two years, ones that appeared in known data breaches (Have I Been Pwned, without ever sending the password), expiry dates of cards and documents, duplicates.
- **History** of the last 20 passwords of each item, **trash**, encrypted **attachments** up to 25 MB.
- **Encrypts** files and texts to keep outside Safe, in the open age format, with the key in the vault.
- **Several people**: shared vaults with three roles (owner, can edit, read only), sharing of a single item, time-limited links for people who do not have Safe.
- **Sign-in** with a master password, a secret key and mandatory two-step verification, or with a passkey (Face ID, fingerprint, security key).
- **Recovery**: backup codes, recovery kit, reset assisted by an administrator with the person present.
- **Browser extension** (Chrome and the other Chromium browsers, Firefox, Safari): fills sign-in forms on the right sites and offers to save new passwords. See [The browser extension](estensione.md).
- **Account notices** on all devices: new sign-ins, failed attempts, password and 2FA changes, devices signed out.
- **Travel mode**: removes the vaults you choose from your devices, for border checks.
- **Import** from 1Password, Apple, Bitwarden, Vaultwarden, Chrome and the other browsers, Dashlane, Enpass, KeePass, Keeper, LastPass, NordPass, Proton Pass, RoboForm, any CSV and a Safe file ([list of formats](primi-passi.md#importing-passwords-from-other-managers)); **export** to a file encrypted with a password of your choice.
- **Automatic backups** of the database every day, keeping the last 7.
- **Italian and English**.

## What it does not do yet

These things do not exist today. If you need them, Safe is not the right tool yet.

- **Extension and apps not in the stores yet.** The browser extension is installed by hand (see [The browser extension](estensione.md)); the Mac, Windows, iPhone and Android apps are downloaded from the releases or built from the source. No Linux app: there you use the installable web app.
- **AutoFill, but never on its own**: on Android Safe is the system's autofill service; on iPhone, iPad and Mac it is the password provider, in builds signed with the profiles that enable it. Always after your fingerprint or face and your choice of item. On Windows you copy and paste (the clipboard clears itself), or use the extension.
- **No professional external security review.** The code has automated tests, but no outside party has examined it yet. Keep a copy of your important passwords somewhere else too until you trust it.
- **No certification** from any body.
- No user groups, no SSO, no documented public API for outside integrations (the API exists, but it is the app's internal one, described in [Architecture](architettura.md)).
- No import from encrypted files of other managers (Bitwarden's encrypted export, Proton Pass's PGP one, KeePass's `.kdbx` database): Safe recognises them and tells you how to export again. Passkeys and attachments from other managers are not imported.
- Website passkeys are created and used with the iPhone, iPad and Mac apps; on Android, on Windows and in the browser extension they are shown but cannot be used yet. The passkey PRF extension is not supported.

## Project status

Version 0.1.0, the first public release. It works and is in use, but it is young: expect changes. The format of the encrypted data is versioned and a published format does not change meaning (see [Encryption](crittografia.md)); the database updates itself at startup (see [Updating](aggiornare.md)).

## How it is built, in short

- **Server**: Node.js 22.18 or later, no web framework, a single SQLite file. In production it uses only one external library, `@simplewebauthn/server`, for passkeys. It serves the app and the API from the same address, on port 7233.
- **App**: React, built with Vite into static files. All the cryptography happens here, with WebCrypto, `hash-wasm` (Argon2id) and `@noble/post-quantum`.
- **Data**: a `/data` folder with `safe.db`, the server key `server.key` and the daily backups in `backup/`.
- **Distribution**: a Docker image built from the repository, with a read-only container, no privileges, and limits on memory and processes.

More details in [Architecture](architettura.md).

## Where to go next

1. [Installation](installazione.md): setting up the server with HTTPS.
2. [First steps](primi-passi.md): creating the first account, installing the app, importing your passwords.
3. [Security](sicurezza.md): understanding what it protects you from and what it does not.
