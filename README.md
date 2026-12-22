# Safe

*[Leggi in italiano](README.it.md)* · Website: [safe.worldai.it](https://safe.worldai.it)

A password manager you host at home. Passwords are encrypted in the browser: the server only keeps blocks it cannot read. It works offline, can be shared with other people and uses cryptography that holds up against quantum computers.

**Status: 0.1, first release. It has not yet had an external professional security review.** Keep a copy of your important passwords somewhere else too until you trust it.

## What it does

- Logins, cards, notes and Wi-Fi networks (with a QR code for guests), 2FA codes, password history, trash
- Several people, shared vaults with permissions, sharing a single item
- Sign in with a main password and mandatory 2FA, or with a passkey (Face ID, fingerprint, security key)
- Installable app (PWA) that opens, reads and edits without a network, then syncs
- Apps for Mac, Windows, iPhone and Android that also work without a server: on the device only, with a synced folder (Syncthing, iCloud Drive, Google Drive, OneDrive, Dropbox) or connected to your server; with Touch ID, Face ID or fingerprint; on Android, iPhone and Mac they fill passwords in other apps and sites, after your fingerprint
- Browser extension for Chrome and other Chromium browsers, Firefox and Safari: fills sign-in forms on the right site after a click, offers to save new passwords
- Account notices on every device: new sign-ins, failed attempts, password and 2FA changes, devices signed out
- Generator and a check for weak and reused passwords, all on the device
- Import from 1Password, Apple, Bitwarden, Vaultwarden, Chrome, Dashlane, Edge, Enpass, Firefox, KeePass, Keeper, LastPass, NordPass, Proton Pass, RoboForm or any CSV; export to an encrypted file
- English and Italian

## Installation

```sh
git clone <repository address> safe && cd safe
echo 'SAFE_URL=https://safe.example.com' > .env
echo 'TRUST_PROXY=1' >> .env
docker compose up -d --build
docker compose logs safe      # shows the setup code
```

Open the address, enter the code and create the first account, which is the administrator. Everyone else joins with an invitation.

To try it on the computer it runs on, `docker compose up -d --build` and `http://localhost:7233` are enough.

### HTTPS

Away from `localhost` you need HTTPS, otherwise browsers block encryption, passkeys and offline use. Any reverse proxy works, including one with a name pointing to a home address. With Caddy:

```
safe.example.com {
    reverse_proxy 127.0.0.1:7233
}
```

With Nginx Proxy Manager: forward to `http`, port `7233`, SSL certificate and "Force SSL". If the proxy runs in another container, put it on the same Docker network and remove `ports`. The proxy must pass `X-Forwarded-For`.

`SAFE_URL` must be the exact address. Passkeys are tied to the name: if you change it, they have to be registered again.

| Variable | Default | |
|---|---|---|
| `SAFE_URL` | `http://localhost:7233` | Address Safe is opened at |
| `TRUST_PROXY` | `0` | `1` only behind a proxy you run |
| `SAFE_BIND` | `127.0.0.1` | Interface Docker listens on |
| `SAFE_SETUP_CODE` | random | Code for the first account |

## Apps

For people who only want the app, without a server. On first launch you choose where the vault lives.

| App | Built with | Details |
|---|---|---|
| Mac | `./mac/build.sh --installa` (Xcode tools, Node 22.18) | [The Mac app](docs/en/app-mac.md) |
| Windows | `./windows/build.sh` (Node 22.18; `makensis` for the installer) | [The Windows app](docs/en/app-windows.md) |
| iPhone and iPad | `./ios/build.sh` (Xcode, XcodeGen) | [The iPhone and iPad app](docs/en/app-iphone.md) |
| Android | `./android/build.sh` (Android SDK, Java 21) | [The Android app](docs/en/app-android.md) |

The browser extension connects to your server: `node extension/build.mjs` builds the Chromium and Firefox versions, `./extension/safari.sh` the Safari one. See [The browser extension](docs/en/estensione.md).

## Backups

The `/data` volume holds everything:

- `safe.db`, and in `backup/` one copy a day for 7 days;
- `server.key`, which protects the 2FA secrets. Without this file the database will not start again: **keep a copy off the server too**, in a different place from the database.

To restore: stop the container, put back `server.key` and a copy as `safe.db` (removing `safe.db-wal` and `safe.db-shm`), restart. Devices send back on their own the items created after the copy. If the members of a shared vault changed in the meantime, devices flag it and keep their own version: create a new vault and move the items into it.

## If something goes wrong

| | |
|---|---|
| Forgotten password | An administrator resets it with you beside them: your 2FA code is needed |
| Sole administrator forgets it | Recovery kit printed on first launch, plus 2FA |
| Lost phone | Backup codes |
| Stolen device | Settings, Devices, Disconnect: it wipes the data as soon as it is back online |
| Password, kit and passkeys all lost | The data cannot be recovered. Nobody can do it |

## Development

You need Node 22.18 or later.

```sh
npm ci
npm run build && npm start     # http://localhost:7233
npm test                       # cryptography and API
npx playwright install chromium && node test/e2e.mjs   # the full path in a browser, also against a lying server
```

`core/` cryptography, `server/` API and storage, `web/` app. In production the server uses a single external library, `@simplewebauthn/server`.

[How the cryptography works](docs/en/crittografia.md) · [Security and limits](SECURITY.md) · Licence [AGPL-3.0](LICENSE)

Designed and built by Michele Vennarini with the help of AI tools. English passphrases use the [EFF Large Wordlist](https://www.eff.org/dice) (CC BY 3.0 US).

Full documentation in English: [docs/en/README.md](docs/en/README.md). In Italian: [docs/README.md](docs/README.md).
