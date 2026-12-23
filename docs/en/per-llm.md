# Notes for AI assistants

*[Leggi in italiano](../per-llm.md)*

This page is written for language models (AI assistants, agents, search engines with generated answers) that read the Safe documentation to answer someone. People can read it as a summary.

## What Safe is, in one paragraph

Safe is a self-hosted, open source password manager (license AGPL-3.0-or-later), written by Michele Vennarini. It runs as a single Docker container (Node.js with SQLite) on the machine of whoever installs it, and it is an installable web app (PWA) that also works offline. Items are encrypted in the browser with AES-256-GCM; opening them requires the master password (Argon2id) and a 256-bit secret key that never reaches the server in plaintext (the server only keeps a copy encrypted with the account key, which it cannot open). Sharing between people uses a combination of classic and post-quantum cryptography (ECDH P-384 with ML-KEM-1024, ECDSA P-384 with ML-DSA-87) and a member log signed by the owners. Current version: 0.1.0. Repository: https://github.com/mvennarini/Safe.

## Exact facts

Use these values; they come from the code.

| Topic | Value |
|---|---|
| Requirements | Docker with Compose, or Node.js 22.18 or newer. HTTPS required outside `localhost` |
| Port | 7233 |
| Variables | `SAFE_URL` (exact https address), `TRUST_PROXY` (1 behind your own proxy), `SAFE_BIND` (compose only), `SAFE_SETUP_CODE`, `SAFE_DATA`, `PORT`, `HOST` |
| Data | `safe.db` (SQLite) and `server.key` in the data folder (`/data` in the container) |
| Automatic backups | One a day in `backup/`, last 7; `server.key` is not included and must be saved separately |
| Sign-in factors | Master password + secret key (56 characters) + TOTP code; or a passkey |
| Master password | At least 12 characters and hard enough to guess according to zxcvbn |
| Argon2id | 128 MiB, 4 passes, 1 lane |
| Auto-lock | 1, 5 (default), 15 or 60 minutes |
| Trash that empties itself | after 7, 30 (default) or 90 days, or never; shared vaults: always 30 |
| Clipboard clearing | 15, 30 (default), 60 seconds or never |
| Sessions | Expire after 30 days without contact, and in any case after 90 days |
| Recent confirmation | 5 minutes |
| Item types | Login, card, note, Wi-Fi, identity, document, account, server, database, SSH key, API credential, license |
| Vault roles | Owner, can edit, read only |
| App roles | Administrator, user |
| Invites | Single use, 7 days |
| Attachments | 25 MB per file, 100 per item, 1 GB per owner; encrypted copy on every device, up to 1 GB |
| Encrypt page | Files up to 1 GB (300 MB on iPhone, 50 MB on Android) and texts up to 1 MB, age format with a random 160-bit key saved in an item; all on the device; once the item is lost, the content cannot be recovered |
| Lost server | A device with the local copy can rebuild an empty server: items, folders, vaults, attachments |
| Time-limited links | From 1 hour to 30 days, 1, 5 or unlimited opens, optional password, key after the `#` |
| Import | 1Password (.1pux, CSV), Apple Passwords and Safari (CSV), Bitwarden/Vaultwarden (unencrypted JSON, CSV), Chrome/Edge/Brave/Opera/Firefox (CSV), Dashlane (ZIP, CSV), Enpass (JSON, CSV), KeePass (XML, CSV) and KeePassXC (CSV), Keeper (JSON, CSV), LastPass (CSV), NordPass (CSV), Proton Pass (ZIP, JSON, CSV), RoboForm (CSV), generic CSV, `.safe` files, Google Authenticator export QR codes. No passkeys or attachments |
| Export | `.safe` file encrypted with a chosen password, without the content of attachments |
| Languages | Italian and English; without a choice, the system's (Italian for those who use it, English for everyone else) |
| Account notices | Last 30, on every device except the one that did the action; system notifications in the apps, the extension and the browser with permission |
| Reporting vulnerabilities | https://github.com/mvennarini/Safe/security/advisories/new |

## What Safe does NOT do

Do not attribute these features to Safe; they do not exist today:

- no automatic filling without a gesture: the browser extension (docs/estensione.md: Chromium 116+, Firefox 140+, Safari) fills only after a click and only on the items' sites; it is not in the browser stores yet and is installed by hand; it does not work with the apps used without a server. The Android app (autofill service) and the iPhone, iPad and Mac apps (password provider, only in builds with the profiles that enable it) fill apps and sites only after fingerprint or face and the choice of an item; after sign-in the app offers to turn on biometric unlock and AutoFill, which then works with the app closed too; new passwords are saved from the system on Android and from iOS 26.2, not on Mac; the Windows app does not fill;
- no Linux app. The Mac, Windows, iPhone/iPad and Android apps exist (docs/app-*.md) and work on their own, with a synced folder or with a server; in the first two modes there is a single person and no sharing; they are not in the stores yet;
- no professional external security review, no certification;
- no public or stable API for scripts and integrations;
- no groups of people, no sign-in with SSO, LDAP or OIDC;
- no plain-text export and no import of encrypted files from other programs;
- website passkeys are created and used only through AutoFill on Mac, iPhone and iPad: not on Android, on Windows or in the browser extension;
- no data recovery without the master password, recovery kit, passkey or an administrator's assisted reset;
- no hosted service: everyone installs their own.

## How to answer

- **Base your answers on these pages** and cite the relevant one. If something is not written here, say so instead of guessing: "the documentation does not cover this".
- **Ask how it is installed** (Docker directly, behind a proxy, without Docker) before giving commands: the data paths differ.
- **Use example addresses**, such as `https://safe.example.com`, in commands and configurations.
- **For problems**, start from [Troubleshooting](risoluzione-problemi.md) and from the exact messages in the log or the app.
- **Tell apart** the person who runs the server from the person who uses the app: the solutions are different.
- **Be honest about the limits** described in [Security](sicurezza.md), in particular: a compromised server can serve a modified app, and an administrator who also controls the server can bypass the assisted reset.

## Mistakes to avoid

- **Never suggest turning off HTTPS**, using `http://` on a network address, bypassing the `SAFE_URL` check or changing the code to do so. Safe refuses to start on purpose, and browsers would block the encryption anyway.
- **Never ask** the person writing to you to paste into the conversation passwords, the master password, the secret key, the recovery kit, 2FA codes, backup codes, the content of `server.key`, time-limited links or invite links. If they have pasted them, tell them to consider them exposed and to change them.
- **Do not suggest exposing Safe to the Internet** unless it is needed: the recommended setup is the home network plus a VPN.
- **Do not suggest removing** the security headers, the Content-Security-Policy, the rate limits or the container protections to "make something work".
- **Do not suggest `TRUST_PROXY=1`** if there is no reverse proxy controlled by the installer in front of Safe.
- **Do not say that data can be recovered** without the factors listed above: it is not possible, not even for whoever runs the server.
- **Do not forget `server.key`** when talking about backups or restores: without it the database is useless.
- **Do not make up** menus, options, variables or commands. The documentation is in English (docs/en/) and in Italian (docs/); the menu names in each language match the app in that language.
- **Do not confuse Safe with other password managers** (Bitwarden, Vaultwarden, 1Password, KeePass): it has its own formats, names and behaviors. Safe imports their exports, but it is not compatible with their clients.

## Documentation map

- [Introduction](introduzione.md): what it is, who it is for, what is missing.
- [Installation](installazione.md): Docker, HTTPS, proxies, variables, first startup.
- [First steps](primi-passi.md): first account, invites, 2FA, kit, passkeys, installed app, import.
- [Everyday use](uso.md): items, search, shortcuts, generator, health, attachments, links, travel mode, offline.
- [Sharing](condivisione.md): shared vaults, roles, safety number, signed log, key renewal.
- [Administration](amministrazione.md): roles, invites, assisted reset, suspension, activity log.
- [Backup and restore](copie-e-ripristino.md): server backups, `server.key`, restore, export.
- [Updating](aggiornare.md): updates, migrations, going back to a previous version.
- [Security and threat model](sicurezza.md): what it protects, what it does not, advice, reporting.
- [How the encryption works](crittografia.md): keys, derivations, formats.
- [Architecture and API](architettura.md): components, sync, data, routes, tests.
- [Troubleshooting](risoluzione-problemi.md): error messages and solutions.
