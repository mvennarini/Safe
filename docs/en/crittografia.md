# How the cryptography works

*[Leggi in italiano](../crittografia.md)*

Code: `core/crypto.ts` (primitives and formats), `core/roster.ts` (member roster), `web/src/engine.ts` (how the app uses the keys), `server/secure.ts` (server-side secrets). A published format never changes meaning: a change uses a new version number. Today all formats are at version 1.

All item encryption happens in the browser. The server never uses `core/crypto.ts` to decrypt: it stores blocks and checks permissions. What the server sees is listed in [Security](sicurezza.md).

## Primitives

| Use | Algorithm |
|---|---|
| Data | AES-256-GCM, with a key derived for each message |
| Key derivation | HKDF-SHA-512 |
| Passwords | Argon2id, 128 MiB, 4 passes, 1 lane, 32-byte salt |
| Key exchange | ML-KEM-1024 (FIPS 203) and ECDH P-384, combined |
| Signatures | ML-DSA-87 (FIPS 204) and ECDSA P-384, both must be valid |
| Hashes | SHA-512 |
| Randomness | The browser's `crypto.getRandomValues` |
| Server side | HMAC-SHA-512 and AES-256-GCM with the `server.key` key; SHA-512 for session and invite tokens |

Implementations: the browser's WebCrypto (AES-GCM, HKDF, SHA, ECDH and ECDSA P-384), `hash-wasm` for Argon2id (in a Web Worker, so the page stays responsive while the computation uses 128 MiB), `@noble/post-quantum` for ML-KEM-1024 and ML-DSA-87, `age-encryption` for the files of the Encrypt page.

The chosen level is that of the CNSA 2.0 suite (AES-256, SHA-512, ML-KEM-1024, ML-DSA-87), always paired with P-384: an attacker has to break both the classical and the post-quantum mathematics.

Conventions: bytes travel as unpadded base64url. `frame(a, b, ...)` concatenates the pieces, prefixing each one with its length in 4 bytes, so two different lists never produce the same bytes.

## Keys

```text
master password ─ Argon2id ─┐
secret key (256 bit) ───────┴─ HKDF ─┬─ sign-in proof ──> server (keeps an HMAC of it)
                                     └─ wraps ─┐
passkey (PRF) ─ HKDF ─ wraps ──────────────────┤
recovery kit ─ HKDF ─ wraps ───────────────────┼──> ACCOUNT KEY (256 bit, random)
administrators' recovery key ─ wraps ──────────┘            │
                                                            ├─ private identity (encryption and signing)
                                                            ├─ secret key (copy, for new devices opened with a passkey or kit)
                                                            ├─ profile: people's fingerprints, preferences
                                                            └─ pending offline changes
private identity ──> opens the VAULT KEY ──> items and vault name
item ──> KEY FOR EACH ATTACHMENT ──> file contents
```

### Full list

| Key | How it is created | Where it is stored | What it opens |
|---|---|---|---|
| Secret key | 32 random bytes, on the device, at sign-up | On the saved sheet, in plaintext in IndexedDB on every connected device, encrypted with the account key on the server | Together with the password, the account key |
| Wrapping key (`wrap`) and sign-in proof (`auth`) | From the password and secret key, see below | Never stored: they are recomputed | `wrap` opens the account key; `auth` is sent to the server |
| Account key | 32 random bytes, at sign-up. It never changes, not even with a reset | Only in memory while Safe is open; on the server and on the device only in wrapped form | Private identity, profile, secret key, offline queue |
| Identity | Two key pairs for encryption (ECDH P-384, ML-KEM-1024) and two for signing (ECDSA P-384, ML-DSA-87) | Public part on the server; private part wrapped with the account key | Vault keys; signs the roster |
| Vault key | 32 random bytes, at creation and at every rotation | Wrapped for each member with their identity | Items and vault name |
| Attachment key | 32 random bytes per file | Inside the item | The file |
| Key of an encrypted file (Encrypt page) | 160 random bits, written as 8 groups of 4 characters | Inside the item | A file or text outside Safe, in the age format |
| Link key | 32 random bytes per link | Only in the link, after `#` | The link's content |
| Recovery key | An identity created at first start | Public part on the server; private part wrapped for each administrator | Everyone's account keys, for the assisted reset |
| `server.key` | 32 random bytes, at the server's first start | In the server's data folder | 2FA secrets; hashes of sign-in proofs, backup codes, tokens and link gates |

### From the password to the keys

```text
stretched = Argon2id(NFKC(password), 32-byte salt, m = 131072 KiB, t = 4, p = 1, 64 bytes)
root      = HKDF-SHA-512(stretched || secret key, salt, "safe/v1/root", 64 bytes)
auth      = HKDF-SHA-512(root, salt, "safe/v1/auth", 32 bytes)   -> sign-in proof, sent to the server
wrap      = HKDF-SHA-512(root, salt, "safe/v1/wrap", 32 bytes)   -> wraps the account key
```

The server stores the salt and the Argon2id parameters and sends them to the device before sign-in. The device rejects parameters below 64 MiB, 3 passes and 1 lane or above 1 GiB and 20 passes, and salts that are not 32 bytes long: a tampered server cannot ask for weak parameters. For an unknown email the server replies with a fake salt, always the same for that email, and the normal parameters.

The server receives only `auth` and stores `HMAC-SHA-512(server.key, "auth|<id persona>|" + auth)`. Since `auth` depends on the secret key, someone who has the database cannot try passwords.

### Passkeys and kit

The recovery kit and a passkey's PRF secret are already random: no Argon2id.

```text
auth = HKDF-SHA-512(secret, "safe/v1/kit" or "safe/v1/passkey", "auth", 32 bytes)
wrap = HKDF-SHA-512(secret, "safe/v1/kit" or "safe/v1/passkey", "wrap", 32 bytes)
```

The PRF secret is produced on the device by the passkey with the fixed input `safe/v1/passkey-prf`, never goes through the server and also works offline. For a passkey the server stores only the box with the account key (if the device supports PRF); passkey sign-in is verified by `@simplewebauthn/server`, with user verification required. For the kit the server stores the HMAC of `auth` (as for the password) and the box.

### Human-readable codes

The secret key and the kit are written in Crockford's alphabet (`0123456789ABCDEFGHJKMNPQRSTVWXYZ`): 32 bytes plus the first 3 bytes of their SHA-512 as a checksum, 56 characters in groups of 7. When they are read, `O` counts as `0` and `I` and `L` count as `1`; a typo is caught by the checksum.

## Encrypted message

`version(1) | salt(32) | commitment(32) | AES-GCM(padded text)`

The AES key, nonce and commitment are derived from the salt and the context:

```text
HKDF-SHA-512(key, salt, "safe/v1/aead|" + context, 76 bytes) = AES key (32) | nonce (12) | commitment (32)
```

This way a nonce is never repeated with the same key, and a block opens with only one key (the commitment checks this before decrypting: AES-GCM alone does not guarantee it). The context is also authenticated as AES-GCM additional data: the server cannot swap two blocks. The text is padded to multiples of 256 bytes (4 bytes of length, then the text, then zeros): the size does not reveal how long a password is.

### Contexts

Each block is valid in one place only:

| Context | Key | Content |
|---|---|---|
| `conto|<persona>|password` | The password's `wrap` | Account key |
| `conto|<persona>|passkey` | The passkey's `wrap` | Account key |
| `conto|<persona>|kit` | The kit's `wrap` | Account key |
| `segreta|<persona>` | Account key | Secret key |
| `privato|<persona>` | Account key | Private identity |
| `profilo|<persona>` | Account key | Profile |
| `uscita|<voce>` | Account key | Item waiting to be sent (offline queue) |
| `link-etichetta|<persona>|<link>` | Account key | Title of a link's item, for its creator's list |
| `voce|<cassaforte>|<voce>` | Vault key | Item |
| `cassaforte-meta|<cassaforte>` | Vault key | Name and colour |
| `allegato|<file>` | Attachment key | File |
| `link|<link>` | Link content key | Copy of the item |
| `esportazione` | Export file key | All items |
| `cassaforte|<cassaforte>|<versione>|<persona>` | Box for a person | Vault key |
| `recupero|<persona>` | Box for the recovery key | Account key |
| `quota|<amministratore>` | Box for an administrator | Private recovery key |
| `registro|<cassaforte>` | Signature | Page of the member roster |

## Box for a person

`version(1) | ephemeral P-384(97) | ML-KEM(1568) | encrypted message`

The key is `HKDF(ML-KEM shared secret, ECDH shared secret; salt = SHA-512 of the whole exchange and of the recipient's keys)`. In full:

```text
ECDH secret   = ECDH(ephemeral P-384 key, recipient's ECDH key), 384 bit
ML-KEM secret = ML-KEM-1024.encapsulate(recipient's ML-KEM key)
salt          = SHA-512(frame(ML-KEM ciphertext, ephemeral point, recipient's ML-KEM key, recipient's ECDH key))
key           = HKDF-SHA-512(frame(ML-KEM secret, ECDH secret), salt, "safe/v1/ibrido", 32 bytes)
```

The key then encrypts a normal message, with its own context. To read it one has to break both ML-KEM-1024 and ECDH P-384, and changing any part of the exchange changes the key.

## Identities, signatures and fingerprints

- **Public part**: ECDH P-384 key (97 bytes), ML-KEM-1024 (1568 bytes), ECDSA P-384 (97 bytes), ML-DSA-87 (2592 bytes).
- **Private part**: the P-384 keys in PKCS#8 and the ML-KEM (64 bytes) and ML-DSA (32 bytes) seeds, plus the public part. When loading it, the device recomputes the public keys from the seeds and checks that they match; on opening it also checks that the fingerprint matches the one the server shows.
- **Dual signature**: `frame("safe/v1/firma|" + context, message)` is signed with ECDSA P-384 over SHA-384 (96 bytes) and with ML-DSA-87, and the two are concatenated. It is valid only if both are valid.
- **Full fingerprint** (for automatic checks): `SHA-512("safe/v1/id" || frame(chiavi pubbliche))`.
- **Safety number** (for people): `SHA-512("safe/v1/impronta" || frame(chiavi pubbliche))`, read as six 64-bit numbers, each modulo 100,000: 30 digits in 6 groups of 5.

## Sharing

Every vault has a **member roster** (`core/roster.ts`). Each page contains: the members with their public key fingerprint and role, the version and fingerprint of the vault key, the fingerprint of the previous page, and who wrote it. It is signed with the dual signature.

A page is a JSON object:

```json
{ "v": 1, "vault": "<id>", "seq": 3, "prev": "<impronta della pagina 2>", "version": 2,
  "key": "<impronta della chiave di cassaforte>", "by": "<chi firma>",
  "members": [ { "id": "<persona>", "hash": "<impronta intera della sua identità>", "role": "owner" } ] }
```

A page's fingerprint is `SHA-512("safe/v1/registro" || testo della pagina)`; the vault key's fingerprint is `SHA-512(frame("safe/v1/chiave", id cassaforte, chiave))`. Every page must have at least one owner and no repeated person.

Clients follow the roster page by page from the one already approved, and accept a page only if:

- it was signed by someone who was an **owner in the previous page**;
- it continues the chain, with no gaps and no going back;
- with the same key, nobody has been removed; with a new key, the version goes up by one.

The vault key arrives wrapped for each member and is valid only if its fingerprint is the one in the roster. The server stores the pages but cannot write them. It does, however, check that what a page says matches what it is about to save (page number, key version, members and roles), so a faulty client cannot leave the roster inconsistent. A vault's roster cannot exceed 16 MB.

The Personal vault always has exactly one member, and its first page must be signed by its owner. Someone else's vault remains a **proposal** until you accept it; only then does its roster join the approved ones, kept in the encrypted profile.

When a person leaves, an owner's client creates a new key and re-encrypts all items in a single operation. It delivers it only to those who were already in the roster, with the public key the roster states. A vault left without owners can be read and edited, but not shared with others. Until the key is rotated, the server rejects writes made with the old key, which the person who left also knows.

People's keys are remembered on first contact; the inviter's key travels in the invite link, in the part after `#` that the browser does not send to the server. If one changes, Safe warns you and blocks sharing.

## Attachments

Each file has its own key, `F` (256 random bits), and an id chosen by the device. The block is a normal encrypted message with context `allegato|<id>`: the server cannot swap two files or move one under another name. `F`, the name, type and size are stored in the item (`files`), so they travel encrypted with the vault key. Moving an item to another vault does not re-encrypt the files: on the server they are reassigned to the new item (with write permission on both), then the old one is deleted. Rotating a vault's key does not re-encrypt the files either.

## Encrypted files (Encrypt page)

The format here is not Safe's own but [age v1](https://age-encryption.org/v1), public and read by several programs: a file must still open years from now and without Safe. Safe uses `age-encryption`, the library by the author of the format, in a Web Worker.

- **Key**: 160 bits from the browser's cryptographic generator, written with 32 symbols without look-alike letters. age receives it as a passphrase: scrypt (work factor 16, 64 MB), then HKDF-SHA-256 and ChaCha20-Poly1305 in 64 KB chunks, each one authenticated and tied to its position. Removing, moving, cutting or changing a chunk is detected.
- **How strong it is**: inside the file age uses a random 128-bit key, and that is the limit. There is no public-key cryptography, so there is nothing for a quantum computer to break apart: only guessing would remain, which is out of reach. The key does not come from a password: trying words is useless.
- **Recognising the file**: the item keeps the SHA-256 hash of the age header, which contains a random salt and is therefore different for every file. It says nothing about the content.
- **Order**: encrypt, open again and compare with the original, save the item, then hand over the file. This way no file is ever handed over without its key.
- **Files from others**: an age file with a scrypt work factor above 18 is refused before trying it, and files for public keys are recognised and refused.
- Whoever finds the file sees that it is an age file and roughly how large it is; not its name, type or item.

## Links for people without Safe

```text
K (256 random bits, only in the link: /#s=<id>.<K>)
password ─ Argon2id(32-byte salt, 128 MiB) ─ P        (only if there is a password)
HKDF(K | P) ─┬─ gate ──> server (keeps an HMAC of it)
             └─ content ─> encrypted message, context link|<id>
```

The two derivations use different info strings (`safe/v1/link|aperto` or `|password`, then `cancello` and `contenuto`). The gate also depends on `K`: the server uses it to turn away anyone who does not have the key (or gets the password wrong) without using up views, but it cannot try passwords on its own. The item's title, for its creator's list, is encrypted with the account key (context `link-etichetta|<persona>|<id>`). Code: `linkKeys` in `core/crypto.ts`.

The link id is 16 random bytes. The content is a copy of the item without history, attachments, folder, favourite, tags and reminder.

## Breached passwords

The device computes the SHA-1 of the password and sends only the first 5 hex characters; the response (padded, `Add-Padding`) contains the suffixes with their occurrence counts, and the comparison is done on the device.

## Travel mode

It does not change the encryption: the server stops sending the marked vaults and the device deletes their items and the vault from the local copy. The approved roster stays in the encrypted profile, so when you return the vault is picked up again from the same signature chain, without trusting the server any more than before.

## Rollback protection

- Every item contains an encrypted counter. If the server sends one with a lower counter, the device keeps its own and sends it back.
- The profile (known keys, approved rosters) has a counter and a local copy: the server's copy can only add to it.
- The device remembers the counter of a deleted item: an old version that reappears is rejected, with a warning.
- Every time it starts, the server opens a new epoch. The device says how far it had got and in which epoch; if that point does not exist, the database has been restored. Everything is then read again, missing items come back from the devices, and an item changed on both sides remains as two copies.
- The server sends the fingerprint of the last page of each roster. If two different histories have the same length, the vault stays at the device's good copy, readable, until the items are moved to a new one.

## Assisted reset

At first start a recovery key pair is created. The private part is wrapped for each administrator, who checks its fingerprint against the one remembered since day one. Each person wraps their own account key to the public key, whose fingerprint is in the invite. For a reset the server asks for a recent confirmation from the administrator and the person's 2FA code, then hands over the box; the administrator's client opens it, checks that the identity inside really is that person's, and the person chooses a new password. The secret key is replaced and all sessions are closed; the account key stays the same, so vaults and items do not need to be re-encrypted. The recovery kit follows the same path, with the kit in place of the recovery key.

## Resuming after a reload

To avoid asking for the password on every page reload:

1. On opening, the device creates (or reuses) a **non-extractable** 256-bit AES-GCM key, kept in IndexedDB.
2. It encrypts the account key with it (12-byte nonce) and puts the result in the tab's `sessionStorage`, with an expiry equal to the auto-lock time, renewed on every use.
3. On the next load, resuming is allowed only if the browser reports a real **reload** (not a tab that was closed and reopened or restored) and the expiry has not passed. Otherwise everything is deleted and the password is requested.

Neither piece is enough on its own. Locking, signing out or letting the time run out deletes both.

## Export

The `.safe` file is a JSON object `{ "app": "Safe", "v": 1, "salt": ..., "kdf": ..., "box": ... }`. The key is derived from the file's password with the same derivation as the master password (Argon2id 128 MiB, then HKDF), but with 32 zero bytes in place of the secret key: the file's password is all that is needed, so it must be a strong one. The block has the context `esportazione` and contains all items, with the name of the vault each one came from.

## Server side

The server has its own key, `server.key` (32 random bytes). It uses it to:

- encrypt 2FA secrets with AES-256-GCM (12-byte nonce, context `totp|<persona>`);
- store as HMAC-SHA-512 the sign-in proofs (password and kit), backup codes, link gates and passkey challenge tokens;
- derive the fake salts for unknown emails.

Session tokens (256 random bits) and invite tokens are stored as SHA-512. 2FA is TOTP per RFC 6238: SHA-1, 6 digits, 30 seconds, 160-bit secret; the current interval and the adjacent ones are accepted, and each code works once.

## Offline

IndexedDB holds the same encrypted blocks as the server, attachments included, plus the device's secret key. Pending changes are encrypted with the account key. If the same item changes in two places, the server's version is kept and the other becomes a copy.

While a server is being rebuilt, the device keeps the list of what is left to upload in a block encrypted with the new account key (context `ricostruzione|<persona>`). Every attachment is re-encrypted with a new key and id.

## Website passkeys and arrivals

A website passkey is an ECDSA P-256 (ES256) pair created on the device. The private key is stored in the item (`passkeys`) and encrypted with it; it never goes into links. Attestation is `none` and the counter stays at zero, because the same passkey works on several devices.

The system extension on iPhone and Mac does not have the vault's keys. What it creates is sealed for an X25519 key whose secret is `HKDF-SHA-512(account key, "safe/v1/arrivi", "seme", 32 bytes)`: an exchange with a throwaway key, HKDF-SHA-256, AES-256-GCM. The secret reaches the app only while the vault is open; the app saves the arrivals as items and then deletes them. If the account key changes, the previous secret stays in the encrypted profile, so waiting arrivals can still be opened. This step stays on the device and is classical only: it does not have the post-quantum part used for sharing. Code: `mac/Sources/Safe/Arrivi.swift`.

## What the server sees

In short: who the people are, who shares with whom, how many items there are and how large (rounded), when they change, IP addresses. Never passwords, item names, sites, notes or files in plaintext. The full list is in [Security](sicurezza.md).
