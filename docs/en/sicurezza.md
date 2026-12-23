# Security and threat model

*[Leggi in italiano](../sicurezza.md)*

This page explains what Safe protects you from, what it does not, and what you can do yourself. It is consistent with the `SECURITY.md` file in the repository and goes into more detail. For the details of the encryption see [Encryption](crittografia.md).

## In short

- Items are encrypted on your device before they leave it. The server stores only encrypted blocks and does not have the keys to open them.
- To open your data you need the master password **and** the 256-bit secret key. It is created on the device and never reaches the server in plaintext: the server only keeps a copy encrypted with the account key, which it cannot open (new devices opened with a passkey or the kit use it). Someone who steals the database cannot even start guessing the password.
- Shared keys use a classical plus post-quantum pairing (P-384 with ML-KEM-1024, ECDSA P-384 with ML-DSA-87): breaking them requires breaking both.
- Members, roles and vault keys are kept in a log signed by the owners: a tampered server cannot add itself or anyone else.
- **The main weak point** is the one every web app has: the app's code comes from the server. Someone who takes control of the server can serve you a modified version that steals your password as you type it. This is why Safe should be kept on your home network or behind a VPN, and not exposed to the Internet unless you need to.
- Safe is at version 0.1 and **has not yet had a professional external security review**.

## What Safe protects

These are encrypted on the device and unreadable by the server: the name of every item, usernames, passwords, sites, 2FA keys, notes, extra fields, card, document and identity data, password history, folders, tags, chosen icons, favorites, the content and names of attachments, vault names and colors, the content of links, your profile (people's known keys, approved logs, preferences).

## What the server sees

The server needs to know a few things to work. Someone who controls the server, or steals its database, sees:

- people's emails and names, their role (administrator or user), status and creation date;
- who shares with whom, with which role, and who has accepted;
- how many items each vault has, when they change, and their rounded size (text is padded to multiples of 256 bytes);
- the IP addresses and device type of sessions ("iPhone, Safari"), and the last activity;
- how many attachments each item has and how large they are (rounded to 256 bytes), and when they were uploaded;
- how many links have been created, when they expire, how many times and from which IP addresses they were opened, and whether they have a password;
- the sites whose icon is requested;
- the first 5 characters of the SHA-1 of passwords checked against breached ones;
- whether travel mode is on and which vaults are marked to be hidden;
- how many passkeys each person has, whether they have a recovery kit, and how many backup codes they have left;
- the activity log, with IP addresses and invite labels.

## Scenarios

| The attacker | What they get |
|---|---|
| Steals the database or a backup | Encrypted blocks. Guessing the password is not enough: they also need the 256-bit secret key. The database only holds a copy encrypted with the account key, which opens only once the account is already open |
| Steals the database **and** `server.key` | In addition: people's 2FA secrets and the ability to check sign-in proofs. The data stays locked behind the password and secret key |
| Records traffic today to decrypt it with a future quantum computer | Shared keys use ML-KEM-1024 together with P-384: both have to be broken. The traffic is also over HTTPS and the content is already encrypted with AES-256 |
| Controls the server and sends back false data (with the app intact) | Cannot add itself to a vault, replace its key or roll a password back. Can deny service, hide updates or make items disappear |
| Controls the server and **changes the app** | Everything. See "What Safe does NOT protect" |
| A fake site that imitates Safe | Passkeys do not work on a different address. A password typed into a fake site, however, is seen by that site: together with a stolen secret key and 2FA code, that would be enough |
| Tries passwords over and over against the server | Growing delays and mandatory 2FA. And they still lack the secret key |
| Takes a locked device | Encrypted local data. The secret key is present here, so the defence is the master password, protected by Argon2id with 128 MiB and 4 passes |
| Takes an unlocked device, or controls it with malware | Whatever you see |
| Forces you to unlock your phone at a checkpoint | With travel mode on, only the vaults that are not hidden |

### Theft of the database or backups

For each item, the database holds a block encrypted with AES-256-GCM and the key of its vault. Vault keys are locked with people's public keys; private keys are locked with the account key; the account key is locked with a key derived from the master password **plus** the secret key.

The sign-in proof stored on the server is an HMAC, made with `server.key`, of a value that depends on the password and the secret key. Someone with the database has no "password hash" to attack: without the secret key (256 random bits) every attempt is useless, whatever the password.

With `server.key` as well, the attacker can read the 2FA secrets (encrypted with that key) and can check sign-in proofs, but those still require the secret key. This is why `server.key` must be kept **separate** from the database: even so, the damage is limited to 2FA.

### The server lies

A tampered server, with the app on your device intact, can try to:

- **add itself or others to a vault, change roles, replace the key**: devices accept a page of the log only if it is signed by someone who was an owner in the previous page, and the vault key is valid only if it has the fingerprint written in the log. Rejected;
- **send back an old version of an item**: each item contains an encrypted counter; a version older than the one already seen is rejected and yours is sent again;
- **bring back a deleted item**: the device remembers the counter of deleted items and rejects old versions, with a warning;
- **roll back the profile** (known keys, approved logs): the device keeps a copy of it and accepts only additions from the server;
- **replace a person's public key**: if you already knew it, Safe warns you and blocks sharing;
- **replace the recovery key**: Safe warns you ("The server's recovery key has changed");
- **send a forked history for a vault**: the vault stays at the device's good copy, readable, with a warning.

What it can still do: not answer, hide updates, make items or vaults disappear, show old data to a new device (see below).

Two limits to know about. A person's **name** and email are not signed: a hostile server can write them wrong, which is why the safety number is compared out loud. The **items** in a shared vault do not say who wrote them: a read-only member has the key, and if they also control the server they can make an item of their own reach the others. On their own they cannot: an honest server refuses their writes.

### Stolen session

Someone who copies a device's session (not the keys) reads nothing: the items stay encrypted. Nor can they change the password, the 2FA or delete vaults, which ask for a recent confirmation. But they can do damage: mark your items as deleted on the server, and see the names and emails of the people who use it. Lost items come back from the daily backups; the session is closed from **Settings > Devices**.

## What Safe does NOT protect

- **A compromised server that changes the app.** In every web app the code comes from the server: someone who takes control of it can serve you a version that steals your password as you type it. The [Mac app](app-mac.md) removes this risk on the Mac, because the interface code is inside the signed app; on other devices the risk remains. Meanwhile: do not expose Safe to the Internet, use a VPN, keep the server up to date.
- **An infected device while Safe is open.** Someone who reads the memory or the screen sees what you see.
- **Foreign code inside the page while Safe is open**: a browser extension with permission on the site, or an attack that got past CSP and Trusted Types. It sees what you see and, as long as the tab can reopen after a reload, it can take the account key kept for resuming. Locking deletes that copy immediately. Give extensions permission on Safe only if you trust them.
- **A dishonest administrator.** Assisted reset exists because administrators hold a recovery key. The person's 2FA code is required by the server, not by the maths: an administrator who also controls the server can get around it with their own password. Give that role only to people you really trust.
- **A former administrator.** Removing the role does not change the recovery key. Someone who kept it and also gets a copy of the database can open the accounts.
- **Someone who has already seen a shared password.** Removing a person changes the key, but what they read stays read: change the password on the site. Attachments are not re-encrypted.
- **What a compromised device has already read.** If you think someone used one of your devices with Safe open, changing the password is not enough: use **Settings > Access > Account keys > Change all** ([how it works](#changing-all-the-keys)). Passwords already seen stay seen: change them on the sites, starting with the most important.
- **A disconnected device that stays offline.** It does not receive the order to erase itself. It remains protected by the master password.
- **The first meeting.** A person's key is remembered the first time it is seen. Between the person who invites and the person invited, the invite link protects it; between two invited people, a malicious server could swap it exactly that first time. Compare the safety number in Shared.
- **A new device and a server that lies.** Devices already in use reject data older than what they have seen. A newly connected one has no memory: a malicious server could show it a past state.
- **A fake restore.** A malicious server can claim it has gone back to an earlier backup: devices accept deleted items, but they show it for three days. If nobody restored anything, it is an alarm.
- **Offline changes on an account that was reset.** A reset (and using the recovery kit) empties the old devices, including changes not yet sent.
- **Backups.** A deleted attachment, link or item stays in the daily backups for up to 7 days. They are encrypted like everything else, but they are there.
- **The browser closed abruptly with Safe open.** The key for resuming after a reload is in the tab's `sessionStorage`, encrypted with a browser key kept in IndexedDB. Some browsers also save `sessionStorage` to disk to restore tabs: if the browser closes without Safe having been locked, that data can stay in the browser's files until you reopen Safe, which deletes it. Someone with access to your browser profile files already has a lot of power; locking before closing removes this too.
- **An encrypted file without its item.** The key of a file from the Encrypt page is only in the item: once that is deleted for good, the content is lost. And the original stays unencrypted where it was until you delete it yourself.
- **Traces of a large opened file.** While you open a very large file, the browser may put part of it on disk, in its private area, until you close the page. If you need to avoid this, use an encrypted disk (FileVault, BitLocker).
- **The information the server sees**, listed above.

## Changing all the keys

**Settings > Access > Account keys > Change all** is for when someone may have taken the keys from an unlocked device. In one go it changes the master password, the secret key, the account key, the identity (encryption and signing), the kit, the backup codes and the key of every vault you own, with its items encrypted again.

- **The sheet comes first.** Safe shows the new secret key and kit and changes the keys only after you have saved them. The server applies everything or nothing.
- **The handover is signed.** The old identity signs the last page of each vault's log, which replaces it with the new one. From then on the old one can sign nothing.
- **Other devices are wiped** and passkeys are removed. Offline changes never synced from those devices are lost.
- **You leave other people's vaults**, because only an owner can sign your new key. Their key is renewed automatically, because whoever stole yours knew it; then an owner invites you again.
- **Other people see a warning** and compare safety numbers with you before sharing again.

What it does not cover:

- server backups made earlier, which the old keys still open (daily ones last 7 days);
- attachments, which are not re-encrypted: their key is inside the item, and whoever had it can use it only if they also get the file from the server;
- the administrators' recovery key, if there are other people on the server. If you are alone, that changes too. Otherwise someone who stole an administrator's keys and also gets the database can open the accounts: in that case a new server is the better choice.

With a synced folder the change does not start, because a device left behind would put the old keys back: stop using the folder everywhere, change the keys, then choose a new folder.

## Data on the device

| Where | What | Protection |
|---|---|---|
| IndexedDB (`safe`) | The same encrypted blocks as the server, attachments included, the encrypted profile, pending changes (encrypted with the account key), the list of people (names, emails, public keys), your account data as sent by the server | Encrypted, except for the list of people and the metadata |
| IndexedDB (`safe`) | **The secret key**, with email and name, so it is not asked for at every unlock | In plain text. On its own it opens nothing: the password is needed |
| IndexedDB (`safe`) | A non-exportable browser AES key, only while Safe is open, for resuming after a reload | Deleted on lock, on sign-out and on expiry |
| sessionStorage | The account key encrypted with that key, only in the open tab | Valid only for a real reload, within the auto-lock time |
| localStorage | Language, generator options, sort order, IDs of recent items | Not secret. The IDs are random; recent items are cleared when you sign out of the device |
| IndexedDB (`safe`) | Which folders and sections you left open | Encrypted with the account key: folder names cannot be read while Safe is locked |
| Service worker cache | Only the app's files, never API responses | Public |

Keys in plain text (account, vaults, identity) exist only in memory, and only while Safe is open and unlocked.

**The browser extension** keeps the same things in the extension's own storage, which website pages cannot read, plus the server address and the session token (in plain text: whoever takes it can sync the encrypted blocks, not open them). Passwords leave the extension's engine only towards its own window, or towards a website's page for that site's items and after a click. The server accepts the token in the `X-Safe-Sessione` header only from extension origins: an ordinary page cannot use it. Details in [The browser extension](estensione.md#security).

**AutoFill in the apps** (Android, iPhone, iPad, Mac) keeps on the device a list of the login items, passwords included, sealed with a key of the secure chip (Keystore or Secure Enclave) that can only be used after the fingerprint or face enrolled today: the same protection as biometric unlock, which already opens the whole vault. It is kept only while Safe is the chosen autofill service, and is deleted when you sign out of the vault or change mode. A failed recognition opens nothing and deletes nothing: you try again; if the enrolled faces or fingerprints change, the list no longer opens and Safe makes it again at the next unlock. Apps that ask for autofill receive nothing until you pick an item. On iPhone, iPad and Mac only sites and usernames go into the system's suggestion store, never passwords.

## Server defences

**Sign-in and sessions**

- Session cookie `__Host-safe` (over HTTPS): `HttpOnly`, `Secure`, `SameSite=Strict`, a random 256-bit value stored on the server only as a SHA-512 fingerprint.
- Sessions expire after 30 days without contact and in any case 90 days after sign-in.
- Sensitive operations require the password or a passkey within the last 5 minutes. Locking Safe cancels this confirmation immediately, on the server too.
- For an unknown email the server answers with a fake but always identical salt, and with the same error: nobody can find out who has an account.
- TOTP codes work only once; backup codes are stored as HMACs.

**Against requests from other sites**

- Every request that changes something must have an `Origin` header equal to `SAFE_URL` and a JSON body (or bytes, for attachments).
- Requests with `Sec-Fetch-Site` other than `same-origin` or `none` are rejected.

**Headers**

- `Content-Security-Policy`: `default-src 'none'`, scripts and styles only from the site itself (plus WebAssembly for Argon2id), no forms to other sites, no framing, **Trusted Types required**.
- `Strict-Transport-Security` for two years (over HTTPS), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`.
- `Cross-Origin-Opener-Policy`, `Cross-Origin-Resource-Policy` and `Cross-Origin-Embedder-Policy` isolate the page.
- `Permissions-Policy` turns off camera, microphone, location, payments and USB; it allows passkeys and clipboard writes only for the site itself.
- `X-Robots-Tag: noindex, nofollow`.

**Content**

- The app's files are all read at startup: a requested path is only a key in a table, never a file on disk.
- Attachments and icons are always returned as files to download (`Content-Disposition: attachment`, `nosniff`). The app shows only harmless types (raster images, PDF, text, audio, video); everything else is downloaded as a generic file.
- Site addresses become links only if they are `http` or `https`: a `javascript:` imported from a file never becomes a link.
- All incoming data is checked for shape and size; bodies that are too large are rejected before they are read.

**Storage and container**

- The database, backups and server key are readable only by the Safe process (files `600`, folders `700`, `umask 077`).
- SQLite with `secure_delete`: deleted content is overwritten in the file.
- Read-only container, with no capabilities, `no-new-privileges`, a non-root user, and limits on memory (512 MB), processes (200) and CPU (1).

## Attempt limits

Failures are counted in the database, so they still apply after a restart. After the "free" failures there is a 15-second wait, then double that at every failure, up to an hour. The count resets after 24 hours without failures, or immediately after a successful attempt.

| What | Counted per | Free failures |
|---|---|---|
| Master password (and recovery kit) | Email and IP address | 5 |
| Master password, kit and passkey | IP address | 20 |
| 2FA or backup code (sign-in, kit, reset, app change) | Person | 5 |
| Setup code and invites | IP address | 5 |
| Password confirmation | Person | 5 |
| Link proof | Link | 5 |
| Link proof | IP address | 20 |

Other limits, kept in memory: 20 failures on the same link delete its content; 30 link openings and 60 link information requests per minute per IP address; 60 new links per hour, 200 attachment uploads and 600 downloads per hour per person; 900 icons and 3000 breached-password checks per hour per person; 300 pages of full vault re-reads per minute per person.

With IPv6 the `/64` network is counted, not the single address: a home has billions of them. Mass failed attempts on an account are written to the log at most 10 times an hour, and have a few places of their own in the notices: they can neither fill the log nor hide a successful sign-in. `test/resistenza.mjs` measures how the server holds up under load.

For the per-address limits to work behind a proxy, `TRUST_PROXY` must be set correctly: see [Installation](installazione.md).

## Breached passwords and icons

These are the only requests the server makes to the Internet. The apps make one more: [new versions](#new-versions-of-the-apps).

**Breached passwords.** The device computes the SHA-1 of the password and sends only the first 5 hexadecimal characters to your server. The server passes them to Have I Been Pwned with padding turned on (`Add-Padding`), so that not even the length of the response reveals anything, and sends the response back to the device, where the comparison happens. Have I Been Pwned sees the server's address, not yours, and a prefix that matches hundreds of passwords. The server keeps the responses in memory for 6 hours.

**Icons.** When you enter a new website in an item without an icon, or press **From the site**, the server downloads the image from the given site: the site sees the server's address, and the server sees which site. So as not to become a door into the internal network, the server:

- rejects internal addresses (home network, loopback, link-local, CGNAT, multicast, documentation addresses, local IPv6, 6to4 and Teredo), checking them after resolving the name and at every redirect (at most 3), and connects to exactly the address it checked;
- accepts only `http` and `https` on ports 80 and 443, with no credentials in the address, within 8 seconds;
- accepts only raster images up to 1 MB, recognised by their first bytes (PNG, JPEG, GIF, WebP, ICO, AVIF, BMP; never SVG), and returns them as files to download.

The chosen icon is saved encrypted inside the item.

## New versions of the apps

An app installed by hand does not update itself, and people who do not know that stay on an old version. So the Mac, Windows and Android apps (not the iPhone one) check once a day whether a new version is out.

- **What is sent.** A request to `api.github.com` for the public list of releases. It contains nothing of yours, not even the version you have. GitHub sees the IP address it comes from, as with any visit.
- **What is kept.** Only the version numbers and whether a release fixes security problems. Titles, texts and addresses in the response do not enter the app.
- **What happens.** A notice appears with a **Download** button, which opens the releases page in the browser. Safe downloads and installs nothing by itself.
- **How to turn it off.** Settings > Behaviour > Updates > Tell me about new versions. When off, the request is made only if you press **Check now**.

The check is made by the app even when it uses a Safe server. The server does not do it.

## Attachments

Each file is encrypted in the browser with a random 256-bit key, which exists only inside the item (itself encrypted). The server holds the encrypted block and knows which item and vault it belongs to: it hands it to members who have accepted, and lets only owners and editors upload or delete it. A file can only be uploaded for an item that is already on the server: this way, when the item is deleted for good or the vault is deleted, the file goes too. A file that was uploaded but never put into the item (save cancelled) stays tied to the item for as long as the item exists: it takes up space, and nobody can read it. Limits: 25 MB per file, 100 per item, 1 GB per owner. The apps and the browser keep a copy of attachments on the device, in the same encrypted form as the server: the key stays only inside the item.

## Encrypted files

The Encrypt page works entirely on the device: neither the file, nor its encrypted version, nor the key or the name reach the server; it only sees one more item. The format is age, with a random 160-bit key. Details in [How the cryptography works](crittografia.md#encrypted-files-encrypt-page).

## Links for people without Safe

The content (a copy of the item, without history or attachments) is encrypted with a key that exists only in the link, after the `#`: the browser does not send it to the server. Whoever creates the link chooses the expiry (at most 30 days), the number of openings and, if they want, a password. The server hands over the content only to someone who proves they have the link key (and the password): wrong attempts do not use up openings, get slower and slower, and after 20 failures the content is deleted. On expiry or at the last opening the server deletes the content.

- **Whoever has the link can open it.** Without a password, the link is the key: anyone who intercepts it (chat, email, message previews) can open it just like the recipient. Send the password by a different channel.
- **What has been read stays read.** Revoking a link or letting it expire takes nothing away from someone who has already opened it: if needed, change the password on the site.
- **The 2FA key travels with the item.** If the item has a 2FA key, whoever opens the link can generate codes until the key is changed on the site.
- **The link password is an obstacle for whoever has the link, not for the server.** The server cannot test it on its own, because the proof also depends on the link key, which it does not have. But a server that serves a modified page can steal the key and password from whoever opens the link, as with the rest of the app.
- **The recipient is not identified.** The sender sees how many times the link was opened, not by whom.

## Travel mode

With travel mode on, the marked vaults disappear from your devices at the next sync and the server behaves as if they did not exist for you. Turning it on and off requires the password or a passkey. It protects you from someone who forces you to unlock your phone at a checkpoint; not from the server or an administrator.

- They disappear from devices that sync: a device that is off or offline keeps them until it is back online. Turn it on before you leave and check that every device has updated.
- The encrypted profile still holds the IDs of the hidden vaults and their member logs (not names or items): these are needed to bring them back without having to accept them again.
- A change made offline on another device, in a hidden vault, stays in that device's queue (encrypted, not shown) and is sent when it reconnects.
- Links already created stay listed with their title: before you leave, revoke the ones that relate to hidden vaults.
- While it is on, if the server announces a restore from a backup, the missing vaults are not copied back into Personal: while travelling, a missing vault is treated as hidden.
- Turning it on and off does not appear in the activity log, which can be read from the app.

## Advice for people who install Safe

1. **Do not expose Safe to the Internet unless you need to.** Home network plus VPN is the recommended setup: it greatly reduces the chance that someone takes the server and changes the app.
2. **Always use HTTPS with a valid certificate.** Do not look for ways to make it run over HTTP: Safe refuses to start, and browsers would block encryption, passkeys and offline use anyway.
3. **Protect the machine.** Whoever is root on the server can change the app being served. Automatic security updates, SSH access with keys only, few services, a firewall, an encrypted disk if the machine could be stolen.
4. **Keep Safe, Docker and the proxy up to date.** See [Updating](aggiornare.md).
5. **Backups off the machine**, and `server.key` in a different place from the database. See [Backup and restore](copie-e-ripristino.md).
6. **Create the first account right after installing**: until it exists, anyone who reads the logs and can reach the server can create it.
7. **`TRUST_PROXY=1` only behind a proxy you own**, and port 7233 not reachable by others.
8. **At least two trusted administrators**, or a printed recovery kit. Keep administrators few: the role gives real power.
9. **Look at the activity log** from time to time: repeated refused sign-ins, sign-ins from addresses you do not recognise, changed roles.
10. **While Safe is at version 0.1**, keep a copy of your really important passwords somewhere else too.

## Advice for people who use Safe

1. **A long, unique master password**: four or five random words. Do not use it anywhere else.
2. **Keep the sheet with the secret key, kit and backup codes off the computer**, for example printed.
3. **Browser extensions**: limit their access to the Safe site, or use a dedicated browser profile with no extensions. An extension with permission on the page sees what you see.
4. **Lock Safe** when you leave the device and choose a short auto-lock. Lock before closing the browser.
5. **Compare the safety number** with the people you share something important with.
6. **Never type the master password anywhere but Safe**, and check the address before typing it. Passkeys protect you from fake sites.
7. **Devices**: an up-to-date system, a screen lock, disk encryption. Disconnect a lost device straight away.
8. **After removing someone from a vault**, change on the sites the passwords they saw.
9. **Links**: send the link password by a different channel, use a short expiry, and a single opening when that is enough.

## Maturity and reviews

The primitives are those of WebCrypto, `hash-wasm` (Argon2id) and `@noble/post-quantum`. The latter has not yet had an independent review: this is why it is always paired with P-384, so that a flaw in it is not enough to open anything. Passkeys use the signatures of today's devices, which are not yet post-quantum: this affects sign-in, not the secrecy of stored data.

Safe is not certified by any body. The algorithms are those of the CNSA 2.0 suite (plus the classical pairing and Argon2id), but the right algorithms and a certified product are two different things.

**Review status:** no professional external security review to date. Versions 0.1.3 and 0.1.4 come from two internal reviews, done with AI tools, of the server, the apps, the extension, resistance to load and the cryptography. The repository has automated tests for the cryptography and the API (`npm test`), which redo the maths with another implementation (OpenSSL: `test/matematica.test.ts`), the attacks already fixed (`test/e2e-attacchi.mjs`) and a full run in a real browser, including against a server that lies (`test/e2e.mjs`); see [Architecture](architettura.md).

## Reporting a vulnerability

Do not open a public issue. Use GitHub's private Security Advisories:

https://github.com/mvennarini/Safe/security/advisories/new

(or "Report a vulnerability" in the repository's Security tab). Include the version, what you did, what happens and why it is a problem. Do not test the attack on other people's installations.
