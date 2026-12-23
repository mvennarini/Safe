# Architecture and API

*[Leggi in italiano](../architettura.md)*

This page is for anyone who wants to understand how Safe works inside, change it, or check how it behaves. Cryptography is described in [Cryptography](crittografia.md), the threat model in [Security](sicurezza.md).

## Components

```text
browser (app React, PWA)                       server (Node.js)                    disco
┌───────────────────────────────┐   HTTPS   ┌──────────────────────────┐   ┌───────────────────┐
│ interfaccia (web/src/*.tsx)   │  JSON +   │ http.ts  intestazioni,   │   │ safe.db (SQLite)  │
│ engine.ts  chiavi, sync, coda │  SSE      │          origine, limiti │   │ server.key        │
│ core/crypto.ts  cifratura     │ ────────> │ api.ts   regole, permessi│──>│ backup/*.db       │
│ core/roster.ts  registro      │ <──────── │ db.ts    archivio        │   └───────────────────┘
│ local.ts  IndexedDB           │           │ secure.ts TOTP, HMAC     │
│ sw.js  cache dell'app         │           │ fuori.ts icone, HIBP ────┼──> Internet (solo queste due)
└───────────────────────────────┘           └──────────────────────────┘
```

In the diagram: interfaccia = user interface; chiavi, sync, coda = keys, sync, queue; cifratura = encryption; registro = roster; cache dell'app = app cache; intestazioni, origine, limiti = headers, origin, limits; regole, permessi = rules, permissions; archivio = storage; icone = icons; disco = disk; solo queste due = only these two.

- **A single process** serves the web app and the API from the same address, on port 7233. No web framework: `node:http` and a small amount of code.
- **The server does not decrypt.** It stores encrypted blobs, checks who can read and write what, counts attempts and keeps sessions. All item cryptography lives in `core/` and runs in the browser.
- **The database** is SQLite through `node:sqlite`, the module built into Node (Node 22.18 or later is required). A single file, in WAL mode, with `secure_delete`. Attachments are stored there too, as encrypted blobs.
- **In the Mac app** the same server runs on the Mac, for the app only, with `SAFE_APP=1`: it listens on `127.0.0.1`, requires a token on every request and has a single user. See [The Mac app](app-mac.md).
- **The browser** keeps an encrypted local copy in IndexedDB and works on it: the network is used to sync.

## The code

| Folder or file | Contents |
|---|---|
| `core/crypto.ts` | Primitives and formats: derivations, encrypted messages, hybrid boxes, dual signatures, fingerprints, readable codes, link keys |
| `core/roster.ts` | Signed member roster: building, signing, verifying the chain |
| `server/main.ts` | Startup: configuration, file permissions, daily backups, setup code |
| `server/http.ts` | HTTP: security headers, origin check, body limits, static files, visitor address |
| `server/api.ts` | All API routes, permissions, quotas, the activity log |
| `server/db.ts` | Schema, migrations, SQLite access |
| `server/secure.ts` | TOTP, HMAC, encryption of 2FA secrets, attempt limits |
| `server/cartella.ts` | Apps only: copies the vault to a synced folder and reads it back, with three-way merge and conflicting copies |
| `server/ponte.ts` | Mac app only, server mode: serves the app's interface and forwards `/api` to the chosen server |
| `web/src/import.ts` | Import from other managers: recognises the format from the content and turns it into items |
| `web/src/siti.ts` | When an item is valid for a site: same owner, `https` and `http` |
| `server/fuori.ts` | The only requests to the Internet: icons and breached passwords, with defences against SSRF; in the apps also the released versions |
| `server/versioni.ts` | In the apps: reads the list of releases and keeps only the numbers |
| `web/src/engine.ts` | The heart of the app: sign-in, keys in memory, sync, offline queue, conflicts, sharing, key renewal |
| `web/src/local.ts` | IndexedDB (`safe`: `kv`, `items`, `outbox`, `files` with the encrypted attachments) |
| `web/src/trust.ts` | Trust in people's keys and in rosters |
| `web/src/passkey.ts` | Passkeys with the PRF extension |
| `web/src/notices.tsx`, `notice-text.ts` | Account notices: banner, list, system notifications |
| `extension/src/host.ts` | The browser extension: Safe's engine (`engine.ts`) connected to the server, answering the popup and the pages |
| `extension/src/content.ts`, `popup.tsx`, `bg-chrome.ts` | Keyhole in fields and save offer; extension window; Chrome service worker that opens the offscreen document |
| `extension/build.mjs`, `extension/safari.sh` | Build the Chromium (MV3), Firefox (MV2) and Safari (Mac app) versions |
| `web/src/argon.worker.ts` | Argon2id in a Web Worker |
| `web/src/cifra.ts`, `cifra.worker.ts`, `cifra.tsx` | Encrypt page: random key, age format in a Web Worker, recognising the file from its header |
| `web/src/voci.ts`, `nomi.ts` | Pure functions: when two items are copies, shape of a file's key, names of files, sites and folders |
| `web/src/tools.ts` | SSH keys, Google Authenticator exports, QR codes from images, icons |
| `web/src/util.ts` | Item types and their fields, TOTP, search, import |
| `web/src/*.tsx` | Interface: sign-in (`gate`), home, items (`items`, `library`), generator, health, settings and administration (`pages`), quick search (`palette`), link page (`send`) |
| `web/src/app.ts` | Bridge to the apps (Mac, Windows, iPhone, Android): mode, Touch ID, clipboard, folder selection |
| `web/src/autofill.ts` | AutoFill in the apps: sends the login items to the app to be sealed (`riempimento`), reads its state, receives the passwords to save offered by the system |
| `web/src/comodo.tsx` | In the apps, after signing in: offers face or fingerprint unlock, then AutoFill |
| `mac/Sources/Safe/Riempimento.swift`, `mac/Estensione/` | AutoFill on Mac, iPhone and iPad: list sealed by the Secure Enclave in the app group, "Riempimento" extension |
| `web/src/ritmo.ts` | How often and how densely to draw: on phones the vault at rest halves its frames, and stops if the phone cannot keep up |
| `android/.../Specchio.kt`, `Cartella.kt` | Synced folder on Android: a local copy with its own queue, so the core never waits for the network |
| `android/.../Riempimento.kt`, `ServizioRiempimento.kt`, `SceltaRiempimento.kt` | AutoFill on Android: list sealed by the Keystore, autofill service, choice with the fingerprint |
| `mac/` | The Mac app in Swift: window, starting the internal server, Touch ID, menus. See [The Mac app](app-mac.md) |
| `web/src/i18n.ts` | Italian and English |
| `web/sw.js` | Service worker: app files only |
| `test/` | Automated tests (see below) |
| `scripts/pubblica.sh` | Deploying to a server, see [Updating](aggiornare.md) |

## Sign-in and unlock

First sign-in on a device, with a password:

1. `POST /api/accesso/inizio` with the email: the server replies with the Argon2id salt and parameters (fake but stable, if the email does not exist).
2. The browser runs Argon2id on the password and the secret key, and derives `auth` and `wrap` from the result ([Cryptography](crittografia.md)).
3. `POST /api/accesso` with email and `auth`: the server compares the HMAC and replies with a temporary token (5 minutes) for the second step.
4. `POST /api/accesso/codice` with the token and the 2FA code (or a backup code): the server opens the session (cookie `__Host-safe`) and sends the account's boxes.
5. The browser opens the account key with `wrap`, then the identity and the profile, and saves the secret key and the encrypted blobs in IndexedDB.

With a passkey: `POST /api/passkey/accesso` returns the challenge, the device signs it and computes the PRF secret, `POST /api/passkey/accesso/fine` verifies the signature and opens the session. The passkey counts as the second factor on its own (user verification is required).

**Unlock** on a device that is already connected: no request to the server. The browser recomputes `wrap` from the password and the local secret key (or from the passkey's PRF) and opens the account key from the local copy. This is why unlocking works offline.

**Browser extension**: the same steps, but the session does not travel in a cookie. The extension's requests (origin `chrome-extension://`, `moz-extension://` or `safari-web-extension://`) send the token in the `X-Safe-Sessione` header and get it back in the `sessione` field of the JSON answer. The server accepts the header only from those origins, or from requests with no `Origin`; for everything else only the cookie counts.

**Account notices**: every row of the activity log (`audit`) records the session that produced it. `GET /api/sync` returns in `notices` the last 30 events about the person (sign-ins, failed attempts, password, 2FA and passkey changes, devices, an administrator's actions), minus those of the asking session, and how far they have been read (`users.notices_seen`). `POST /api/avvisi/visti` marks them as read; the `/api/live` channel tells the other devices.

**Recent confirmation**: `POST /api/conferma` (or with a passkey) marks the session as confirmed for 5 minutes. Sensitive operations require it; `POST /api/blocco` cancels it.

## Sync

The server has a global revision counter. Every write (item, vault, members, profile) increments it.

- **Reading**: `GET /api/sync?since=<rev>&epoca=<epoca>` returns the items changed after that revision in vaults that are accepted and not hidden, plus account data, people and vaults. Further pages are requested with `dopo=<cursore>`.
- **Epochs**: every time the server starts it opens a new epoch. If the device reports an epoch and revision that do not exist (restored database), the server replies with `full: true, rewound: true` and the device reads everything again, sends back the missing items and shows a warning.
- **Writing**: `PUT /api/voci/:id` with the encrypted blob, the vault, the key version and `baseRev`, the revision the device started from. If the item changed in the meantime, the server replies `409 conflitto`: the device takes the server's version and saves its own as "(conflicting copy)", unless they are identical.
- **Old key**: if the vault "needs renewal" or the key version is not the current one, the server replies `409 chiave` and the change stays in the queue.
- **Real-time notifications**: `GET /api/live` is a Server-Sent Events stream. The server sends a notification when something of yours changes; the device then syncs. A heartbeat every 25 seconds keeps the connection alive; at most 20 streams per person. If it drops, the device retries every 30 seconds. Behind a proxy, buffering must be turned off (`X-Accel-Buffering: no` already asks Nginx to do so).

**Offline queue** (`outbox`): every change is first saved in IndexedDB, encrypted with the account key, then sent. The queue is emptied when the network comes back, when the app opens and after every notification from the server.

**Counters against rollback**: each encrypted item contains a counter; the device rejects versions with a counter lower than the one it has seen (deleted items included). The same applies to the profile.

## Data model

Main tables in `safe.db` (the remaining columns are in the schema in `server/db.ts`):

| Table | Contents | Readable by the server |
|---|---|---|
| `users` | Email, name, role, status, Argon2id salt and parameters, HMAC of `auth`, encrypted boxes (account key, secret key, private identity, recovery, profile), public identity, 2FA secret encrypted with `server.key`, kit, travel mode | Only email, name, role, status, public identity, dates |
| `recovery_codes` | HMAC of the backup codes | No |
| `passkeys` | WebAuthn public key, counter, name, box holding the account key | Metadata only |
| `sessions` | SHA-512 of the cookie, device, IP, dates, reason for closing | Yes (metadata) |
| `invites` | SHA-512 of the token, label, who created it, expiry | Yes |
| `recovery`, `recovery_shares` | Public recovery key; the private one sealed for each administrator | No (the boxes) |
| `vaults` | Type (personal or shared), encrypted name and colour, key version, number of roster pages, "needs renewal" | Only the numbers |
| `members` | Person, role, box with the vault key, accepted, hidden while travelling | Role and statuses yes, the key no |
| `rosters` | Signed roster pages | Yes (fingerprints and roles; the server reads them but cannot sign them) |
| `items` | Encrypted item blob, vault, key version, revision, deleted, size | Metadata only |
| `files` | Encrypted attachment blob, vault, item, size | Metadata only |
| `sends` | Links: encrypted title, encrypted content, HMAC of the gate, expiry, opens, failures | Metadata only |
| `audit` | Activity log | Yes |
| `limits` | Counted failures and waits | Yes |
| `epochs`, `meta` | Epochs and revision counter | Yes |

Permanently deleted items remain as a row with `deleted = 1` and no blob, so other devices know to remove them.

## Limits and quotas

| What | Limit |
|---|---|
| One encrypted item | 300,000 base64 characters (about 220 KB) |
| Items per vault | 20,000 |
| Encrypted data per vault | 16 MB |
| Encrypted data per owner (sum of their vaults) | 64 MB |
| Vaults owned | 100 |
| People per vault | 200 |
| Pending share proposals per person | 50 |
| Roster of a vault | 16 MB |
| Attachment | 25 MB |
| Attachments per item | 100 |
| Attachment space per owner | 1 GB |
| Passkeys per person | 30 |
| Links per person | 200, at most 60 new ones per hour |
| Link lifetime | from 1 minute to 30 days (the app offers 1 hour, 1 day, 7 days, 30 days) |
| Link opens | from 1 to 1000, or unlimited (the app offers 1, 5, unlimited) |
| Request body | 64 KB by default; 256 KB for sign-up; 400 KB for items, links and profile; 1 MB for member operations; 24 MB for a key renewal; 25 MB plus 4 KB for an attachment |
| Concurrent key renewals | 4 in total, 1 per person |
| Concurrent uploads | 4 in total, 2 per person |
| Timeouts | 15 seconds to receive the headers, 120 seconds for a whole request |

Attempt limits are in [Security](sicurezza.md).

## API

All routes are under `/api`, speak JSON and use the session cookie. Every request that is not a `GET` must have an `Origin` equal to `SAFE_URL`; the browser extension is the exception, using the `X-Safe-Sessione` header (see above). Errors have the form `{"error": "<codice>"}` with the appropriate HTTP status (for example `429` with `{"error":"attendi","secondi":30}`).

The API serves the Safe app: **it is not a stable public API** and may change between versions. There is no supported way to use it from scripts or other programs; even if you tried, the data arrives encrypted and has to be opened with the account's keys.

"Confirmation" means a recent confirmation is required (password or passkey in the last 5 minutes).

### Status and sign-in

| Method and path | Purpose | Notes |
|---|---|---|
| `GET /stato` | `{setup, version}`: whether the first account is needed, and the version | Public |
| `GET /salute` | `{ok: true}` if the database responds | Public, used by the container health check |
| `POST /registrazione` | Start of sign-up with a setup code or invite | Per-IP limit |
| `POST /registrazione/fine` | End of sign-up: public keys, boxes, 2FA | |
| `POST /accesso/inizio` | Argon2id salt and parameters for an email | |
| `POST /accesso` | Password sign-in attempt | Per-email and per-IP limits |
| `POST /accesso/codice` | Second step: 2FA code or backup code | Per-person limit |
| `POST /passkey/accesso`, `POST /passkey/accesso/fine` | Sign-in with a passkey | |
| `POST /kit`, `POST /kit/fine` | Sign-in with the recovery kit and choice of a new password | |
| `POST /uscita` | Ends the session | |
| `POST /conferma`, `POST /conferma/passkey`, `POST /conferma/passkey/fine` | Recent confirmation | |
| `POST /blocco` | Cancels the recent confirmation | |

### Data

| Method and path | Purpose | Notes |
|---|---|---|
| `GET /sync` | Sync | |
| `GET /live` | Real-time notifications (SSE) | |
| `PUT /voci/:id` | Creates, edits or deletes an item | Owner or editor |
| `PUT /profilo` | Saves the encrypted profile | With revision, `409` if changed |
| `PUT /nome` | Changes the display name | |

### Vaults

| Method and path | Purpose | Notes |
|---|---|---|
| `POST /casseforti` | Creates a vault with its members and the first roster page | |
| `GET /casseforti/:id/voci` | All items in a vault | Member |
| `GET /casseforti/:id/registro` | Roster pages, in batches of 50 | |
| `POST /casseforti/:id/accetta` | Accepts a proposal | |
| `PUT /casseforti/:id` | Name and colour | Owner |
| `DELETE /casseforti/:id` | Deletes the vault (not the Personal one) | Owner and confirmation |
| `POST /casseforti/:id/persone` | Adds people or changes roles, with the new roster page | Owner |
| `DELETE /casseforti/:id/persone/:persona` | Removes a person, or leaves the vault if the person is the caller | Owner, or yourself |
| `POST /casseforti/:id/chiave` | Key renewal: all items re-encrypted, new boxes, new page | Owner |
| `PUT /casseforti/:id/nascosta` | Marks the vault to be hidden while travelling | |
| `PUT /viaggio` | Turns travel mode on or off | Confirmation |

### Attachments, links, external services

| Method and path | Purpose | Notes |
|---|---|---|
| `PUT /allegati/:id` | Uploads an encrypted attachment (raw bytes) | Owner or editor |
| `GET /allegati/:id` | Downloads an encrypted attachment | Member |
| `DELETE /allegati/:id` | Removes an attachment | Owner or editor |
| `POST /allegati/sposta` | Moves attachments to the new item when an item changes vault | Write access to both |
| `POST /link`, `GET /link` | Creates a link, lists your own | |
| `DELETE /link/:id` | Closes a link | |
| `GET /link/:id` | Public information about a link (is a password needed? parameters) | Public, per-IP limit |
| `POST /link/:id/apri` | Opens a link through the gate | Public, per-link and per-IP limits |
| `GET /violate/:prefisso` | Have I Been Pwned response for a SHA-1 prefix | |
| `GET /icona` | Downloads a site's icon | |
| `GET /aggiornamento` | The released versions, from the public list on GitHub | Apps only |

### Account

| Method and path | Purpose | Notes |
|---|---|---|
| `POST /password` | Changes the master password | Confirmation |
| `POST /kit/nuovo` | Creates or renews the recovery kit | Confirmation |
| `POST /codici` | New backup codes | Confirmation |
| `POST /2fa`, `POST /2fa/fine` | Changes the 2FA app | Confirmation |
| `POST /passkey`, `POST /passkey/fine` | Adds a passkey | Confirmation |
| `DELETE /passkey/:id` | Removes a passkey | Confirmation |
| `GET /dispositivi` | List of sessions | |
| `DELETE /dispositivi/:id` | Disconnects a device | |
| `POST /avvisi/visti` | Marks notices as read up to a number | |

### Administration

| Method and path | Purpose | Notes |
|---|---|---|
| `GET /admin` | People, invites, log, version, figures | Administrator |
| `POST /admin/inviti` | New invite | Confirmation |
| `DELETE /admin/inviti/:id` | Cancels an invite | |
| `POST /admin/persone/:id/ruolo` | Changes the role | Confirmation |
| `POST /admin/persone/:id/stato` | Suspends or reactivates | Confirmation |
| `DELETE /admin/persone/:id` | Deletes an account | Confirmation |
| `POST /admin/persone/:id/reset` | Start of an assisted reset with the person's 2FA code | Confirmation |
| `POST /admin/reset` | End of the reset: new password | |

## Dependencies

Few, with pinned versions:

- **Server**: only `@simplewebauthn/server` (passkey verification). Everything else is Node: `node:http`, `node:sqlite`, `node:crypto`.
- **Web app** (bundled in the build, not downloaded by browsers from other sites): React, `hash-wasm` (Argon2id), `@noble/post-quantum` (ML-KEM, ML-DSA), `@noble/curves`, `@zxcvbn-ts` (password strength, Italian and English dictionaries), `jsqr` (reading QR codes), `uqr` (drawing QR codes), `age-encryption` (files of the Encrypt page).
- **Development**: Vite, TypeScript, Playwright.

## Development

```bash
npm install
npm start          # server, on http://localhost:7233
npm run dev        # in another terminal: web app with Vite on http://localhost:5179, which forwards /api to the server
npm run build      # type check and built app in dist/
npm test           # automated tests
npm run typecheck
```

Locally (`SAFE_URL` not set or `http://localhost:7233`) the server accepts HTTP and listens only on 127.0.0.1.

## Tests

- `test/crypto.test.ts`: formats and primitives, derivations, boxes, signatures, roster, links.
- `test/api.test.ts`: the server's rules, route by route (permissions, quotas, limits, confirmations, roster, travel mode, reset).
- `test/tools.test.ts`: SSH keys, imports, QR codes.
- `test/permessi.test.ts`: every API operation tried anonymously, as a stranger, as a non-administrator and with malformed data. It reads the real list of routes: a new route joins the test by itself.
- `test/cifra.test.ts`: encrypted files and texts, altered, truncated, and exchanged with the official `age` program (if installed).
- `test/mittente.test.ts`: whether a message to the extension comes from one of its pages or from a site.
- `test/e2e-firefox.mjs`: the extension loaded in a real Firefox (popup, saving, filling, another site that sees nothing).
- `test/e2e-telefono.mjs`: on a phone, changing page is immediate and the fade under the bar stays in place.
- `test/voci.test.ts`: duplicates, repeated imports, keys written by others, file names.
- `test/debugger.test.ts`: the apps' server does not let its debugger be turned on from outside.
- `test/e2e.mjs`: a full run in a real browser with Playwright, from sign-up to sharing to offline use, including against a server that lies.
- `test/e2e-comodo.mjs`: the offer of Face ID and AutoFill after signing in, and the extension's list being rewritten when it is missing.
- `test/e2e-estensione.mjs`: notices between two devices and the Chrome extension, from connecting to filling, against a real server.
- `test/e2e-attacchi.mjs`: the attacks already fixed, tried against the real app and extension.
- `test/e2e-chiavi.mjs`: changing all the keys, with two people, three devices and someone who stole the old keys.
- `test/e2e-aggiornamento.mjs`: an old copy of the app left in the browser, which breaks and moves to the new version.
- `test/e2e-cestino.mjs`: the trash that empties itself, with time moved forward.
- `test/e2e-cifra.mjs`: the Encrypt page in a real browser, with proof that file, key and names never reach the server.
- `test/resistenza.mjs`: the server under load, with broken requests and connections left halfway.

The `*.test.ts` files run with `npm test` (Node's test runner). The end-to-end runs are started separately with `node test/e2e.mjs` after `npm run build`, and with `node test/e2e-estensione.mjs` after `node extension/build.mjs` as well.
