# Security and limits

*[Leggi in italiano](SECURITY.it.md)*

## What it protects against

| Attacker | What they get |
|---|---|
| Steals the database or a backup | Encrypted blocks. Guessing the password is not enough: the 256-bit secret key is also needed, and the database only holds a copy of it encrypted with the account key, which is no help without the key itself |
| Records traffic today to decrypt it with a future quantum computer | Shared keys use ML-KEM-1024 together with P-384: both have to be broken |
| Controls the server and answers with false data (with the app intact) | Cannot add itself to a vault, replace its key or roll a password back: members, roles and keys live in a log signed by the owners. It can deny service, hide updates or make items disappear |
| Fake site imitating Safe | Passkeys do not work on another address |
| Tries passwords over and over | Growing delays, mandatory 2FA |
| Takes a locked device | Local data is encrypted. The secret key is present here, so the defence is the main password with Argon2id at 128 MB |

## What it does NOT protect against

- **A compromised server that changes the app.** In every web app the code comes from the server: whoever controls it can serve you a version that steals the password as you type it. On the Mac the [Mac app](docs/en/app-mac.md) removes this, because it carries the interface code with it. Elsewhere: do not expose Safe to the Internet, use a VPN.
- **An infected device while Safe is open.** Whoever reads memory or the screen sees what you see.
- **Foreign code inside the page while Safe is open** (an extension with permission on the site, or an attack that got past CSP and Trusted Types). It sees what you see and, as long as the tab can reopen after a reload, it can take the account key kept for resuming. Locking deletes that copy at once. Give browser extensions permission on Safe only if you trust them.
- **A dishonest administrator.** Assisted reset exists because administrators hold a recovery key. The person's 2FA code is required by the server, not by the maths: an administrator who also controls the server, with their own password, can get around it. Give that role only to people you really trust.
- **Someone who has already seen a shared password.** Removing a person changes the key, but what they read stays read: change the password on the site.
- **An unlinked device that stays offline.** It never receives the order to wipe itself. It stays protected by the main password.
- **The first meeting.** A person's key is remembered the first time it is seen. Between the inviter and the invitee the invitation link protects it; between two invitees, a malicious server could swap it exactly that first time. Compare the safety number in Shared.
- **A new device and a lying server.** Devices already in use refuse data older than what they have seen. A newly connected one has no memory: a malicious server could show it a past state.
- **A fake restore.** A malicious server can claim it went back to an earlier copy: devices accept deleted items, but show it for three days. If nobody restored anything, it is an alarm.
- **A former administrator.** Removing the role does not change the recovery key. Someone who kept it and also gets a copy of the database can open the accounts.
- **Offline changes on a reset account.** The reset wipes the old devices, including changes not yet sent.
- **Information the server sees**: people's emails and names, who shares with whom, how many items there are, when they change, their rounded size, IP addresses. Also: how many attachments each item has and how big they are (rounded to 256 bytes), how many links were created, when they expire and how many times and from which IP addresses they were opened, the sites whose icon is requested, the first 5 characters of the SHA-1 of checked passwords, whether travel mode is on and which vaults are marked to be hidden.
- **Backups.** A deleted attachment, link or item stays in the daily copies for up to 7 days. They are encrypted like everything else, but they are there.

## Attachments

Each file is encrypted in the browser with a random 256-bit key, which lives only inside the item (itself encrypted). The server keeps the encrypted block and knows which item and vault it belongs to: it hands it to members who have accepted, and lets only owners and editors upload or delete it. A file can only be uploaded for an item already on the server: that way, when the item is deleted for good or the vault is removed, the file goes too. A file uploaded and then not put in the item (save cancelled) stays tied to the item as long as the item exists: it takes up space and nobody can read it. Limits: 25 MB per file, 1 GB per owner.

## Links for people without Safe

The content (a copy of the item, without history or attachments) is encrypted with a key that lives only in the link, after the `#`: the browser does not send it to the server. Whoever creates the link chooses the expiry (30 days at most), the number of opens and, optionally, a password. The server hands the content only to someone who proves they have the link key (and the password): wrong attempts do not use up opens, slow down more and more, and after 20 failures the content is deleted. On expiry or at the last open the server deletes the content.

- **Whoever has the link opens it.** Without a password, the link is the key: whoever intercepts it (chat, email, message previews) opens it like the recipient. Send the password by another route.
- **What was read stays read.** Revoking a link or letting it expire takes nothing away from someone who already opened it: if needed, change the password on the site.
- **The link password is an obstacle for whoever has the link, not for the server.** The server cannot try it on its own, because the check also depends on the link key, which it does not have. But a server serving a modified page can steal key and password from whoever opens it, as with the rest of the app.
- **The recipient is not identified.** The sender sees how many times it was opened, not by whom.

## Breached passwords and icons

These are the only requests the server makes to the Internet. The Mac, Windows and Android apps also ask GitHub, once a day, for the latest version number: nothing of yours, and [it can be turned off](docs/en/sicurezza.md#new-versions-of-the-apps). To find out whether a password appeared in a breach, the device computes its SHA-1 and sends only the first 5 characters to its own server; the server forwards them to Have I Been Pwned with padding enabled, and the comparison happens on the device. HIBP sees the server's address, not yours, and a prefix that matches hundreds of passwords.

For icons the server downloads the image from the given site: the site sees the server's address, and the server sees which site. The server refuses internal addresses (home network, loopback, link-local, CGNAT, local IPv6), checking them after resolving the name and at every redirect, and connects to exactly the address it checked. It only accepts raster images up to 1 MB, recognised by their first bytes (never SVG), and returns them as files to download. The chosen icon is saved encrypted inside the item.

## Travel mode

With travel mode on, the marked vaults disappear from your devices at the next sync and the server behaves as if they did not exist for you. Turning it on and off asks for the password or the passkey. It protects against someone forcing you to unlock your phone at a checkpoint; not against the server or an administrator.

- They disappear from devices that sync: one that is off or offline keeps them until it is back online. Turn it on before you leave and check that every device has updated.
- The encrypted profile keeps the identifiers of the hidden vaults and their member logs (not names or items): they are needed to bring the vaults back without accepting them again.
- A change made offline on another device, in a hidden vault, stays in its queue (encrypted, not shown) and is sent when it returns.
- Links already created stay listed with their title: before leaving, revoke those that concern the hidden vaults.
- While it is on, if the server reports a restore from a copy, the missing vaults are not copied back into Personal: while travelling, a missing vault is taken to be hidden.
- Turning it on and off does not appear in the activity log, which can be read from the app.

## Maturity

The primitives are those of WebCrypto, `hash-wasm` (Argon2id) and `@noble/post-quantum`. The latter has not yet had an independent review: that is why it is always paired with P-384, so a flaw in it is not enough to open anything. Passkeys use today's device signatures, not yet post-quantum: this concerns signing in, not the secrecy of the stored data.

Safe is not certified by any body. The algorithms are those of the CNSA 2.0 suite (plus the classical pairing and Argon2id), but the right algorithms and a certified product are two different things.

## Reporting a problem

Do not open a public issue: use "Report a vulnerability" in the repository's Security tab.
