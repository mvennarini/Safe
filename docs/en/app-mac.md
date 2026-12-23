# The Mac app

*[Leggi in italiano](../app-mac.md)*

Safe for Mac is a real app, in `/Applications`, that also works **without any server**. Inside it has the same interface and the same cryptography as the web app. On top of that it has:

- the Safe server, which runs on the Mac and answers only the app;
- Touch ID;
- the macOS clipboard;
- automatic locking when the Mac goes to sleep.

The ready-made package (`Safe.dmg`, on the GitHub releases page) is for Macs with Apple silicon (M1 or later) running macOS 13 or later. The app's code is in the [`mac/`](../../mac) folder of the repository.

## The three modes

The first time you open it, the app asks where the vault lives. You can change this later from the **Safe > Change mode…** menu. The data of each mode stays on the Mac and is still there when you switch back.

| Mode | For whom | What you need |
|---|---|---|
| **Only on this Mac** | One person, one Mac | Nothing: a master password and, if you like, Touch ID |
| **On several Macs, with a folder** | One person, several Macs | A synced folder: iCloud Drive, Google Drive, Dropbox, Syncthing, a network drive |
| **With your Safe server** | Families and groups, phones | A Safe server that is already installed ([Installation](installazione.md)) |

### Only on this Mac

The vault is an SQLite database in `~/Library/Application Support/Safe/locale/`. It contains only encrypted blocks, as on a server.

These are the differences from the web app:

- **First launch.** No setup code, email or two-step verification: it only asks for your name and the master password.
- **The sheet to save.** It contains the **secret key** and the **recovery kit**. Keep it: without the password and without the kit nobody can open the vault again, not even you.
- **Missing features.** There is no sharing with other people, no time-limited links, passkeys, connected devices or administration. They need several people or a public address, which do not exist here.
- **Unchanged features.** Everything else works as on the web: items, folders, attachments, generator, password health, import and export. Breached passwords and site icons are also still there: the internal server fetches them from the network on your behalf.

### On several Macs, with a folder

This is the local mode plus a synced folder. You turn it on in two ways:

- the first time you open the app;
- later, in **Settings > Sync > Choose folder**.

It works with any service that syncs a folder on the Mac.

**The first Mac** creates the vault and copies it into the folder. **On the other Macs:**

1. install Safe and choose **the same folder**;
2. sign in with the master password and the secret key.

You do not need any account with Safe.

How the folder is chosen:

- **an empty folder**, or a folder that already contains `safe.json`: Safe uses it as it is;
- **a folder with other files:** Safe creates a `Safe` subfolder.

What is in the folder:

```
safe.json                  placeholder: says the folder belongs to Safe
persona/<id>.json          your encrypted boxes (as the server keeps them)
casseforti/<id>.json       one per vault, with the signed member log
voci/<id>.json             one per item, encrypted
allegati/<id>.json         one per attachment, encrypted
```

The files contain only what a server would see ([Security](sicurezza.md#what-the-server-sees)):

- **blocks encrypted on the Mac:** item names, passwords, sites, notes and attachments stay unreadable;
- **a few metadata in plain text:** how many items there are, when they change, how large they are;
- **keys:** never in plain text. To open the vault you always need the master password **and** the 256-bit secret key: the folder only holds an encrypted copy of it, which opens only once the account is already open.

Someone who gets into your iCloud or Google Drive finds blocks they cannot open.

**What Safe does if files disappear.** A folder can be emptied, moved or not downloaded yet, so a missing file is not enough to delete anything from the device:

- if the folder is empty or gone, Safe stops, says so in the settings and deletes nothing; **Fill it again** puts back what is here;
- if you choose another folder, the vault is copied there and merged with what it finds;
- if an item's file is missing or damaged, Safe writes it again (a deleted item leaves a file that says so);
- a vault deleted on another device is removed here only when all of its files are gone, and first Safe keeps a copy for 30 days in `backup/prima-di-eliminare.db`, in the data folder.

Whoever can write to the folder can still remove an attachment, or a whole vault by deleting every one of its files. They can also put back the file of an earlier master password, or damage it, and lock you out on that device; the items stay encrypted and the app keeps one copy a day, for 7 days, in the data folder. So give access only to your own devices.

**How it syncs.** Each Mac keeps its own database and compares it with the folder:

- right after every change;
- when a file in the folder changes;
- in any case every 30 seconds.

For each file it remembers the last version the Mac and the folder agreed on. From there:

- **changed only on the Mac:** it is written to the folder;
- **changed only in the folder:** it is read on the Mac, and the open app updates by itself;
- **changed on two Macs before they synced:** the most recent version takes the item's place. The other one **is not lost**: it appears next to it as "*name* (conflicting copy)", on all Macs. Check the copy and delete the one you do not need;
- **gone from the folder:** this counts as a deletion only if nothing has changed on the Mac in the meantime. Otherwise the change wins and the file comes back.

**Copies created by the services.** If two Macs write the same file at the same time, iCloud and Google Drive create copies such as `abc 2.json`. Safe recognises them from the id written inside, merges them and removes them.

**Files not downloaded yet.** With "Optimise Mac Storage", iCloud may leave only a placeholder in the folder. Safe asks macOS to download the file and reads it on the next round.

**If the folder has only half arrived.** Services often bring the folders first and the files later. If the folder you chose already has a vault's folders but `safe.json` is missing, Safe does not create another one: it says **Your vault is on its way**, and once the files are there it moves on to signing in by itself. If the folder is empty it says so above **Create your vault**: if you already have one on another device, wait or press **Change folder**.

**The recovery sheet does not belong in the folder.** If `safe-kit.txt` ends up there, anyone who gets into your cloud storage finds the vault together with the keys to open it. Safe points it out in **Settings > Sync**, but does not touch the file: move it to paper or a USB stick, then empty the service's bin.

**"Folder updated"** means Safe has written and read the folder. Carrying it to your other devices is up to the service that syncs it, and Safe cannot know how far it has got.

**A folder from another vault** is never mixed with yours. If you choose a folder that contains someone else's vault, Safe does not read or write anything, and says so in the settings.

**Password changed or kit used on one Mac.** The other Macs receive the change: the old password no longer opens them. After the recovery kit, the secret key changes too. On the other Macs you get back in from **Can't get in?** with the new password and the new secret key.

### With your Safe server

The app connects to a Safe server that is already installed. Enter its `https` address, and before saving it the app checks that it answers like a Safe server.

It works like the web app, with three differences:

- **The interface code comes from the app, not from the server.** It is signed and the same at every launch. A compromised server **cannot change the code that reads your password**, which in the web app is the main weak point ([Security](sicurezza.md#what-safe-does-not-protect)).
- **The session cookie stays in the app.** It is in a file readable only by your user, not in the web view.
- **The site's passkeys do not work here**, because macOS grants them only to apps tied to the domain. To open Safe on the Mac there is Touch ID; passkeys can still be used from the browser and the phone.

The app and the server must be the same version of Safe, or close versions. Update the app when you update the server.

## Touch ID

Safe offers it after you first sign in with the password; you can also turn it on in **Settings > Access > Touch ID**. If you answer **Not now** it does not ask again on this Mac. When the app opens, it asks for your fingerprint straight away. **Use password** is always available.

**How it works.** The account key (256 bits) is sealed with AES-256-GCM. The sealing key comes from an ECDH P-256 exchange with a key in the Mac's **Secure Enclave**. That key has three properties:

- it never leaves the chip;
- it can be used only after a fingerprint;
- it is valid only with the fingerprints enrolled **today**.

The `touchid.json` file in the data folder contains three things:

- the chip's key in encrypted form, which only that chip can use;
- an ephemeral public key;
- the encrypted box.

Copying the file to another Mac is of no use. It is not enough for another program on this Mac either: opening the box also needs a secret in the Keychain (item "Safe Touch ID"), which macOS gives only to Safe; for anyone else it first asks for the Mac's password.

**When Touch ID turns off.** If you add or remove a fingerprint, the chip's key is no longer valid. The app tells you and you go back to the password; then you turn it on again. Changing the master password does not turn off Touch ID, because the account key stays the same.

**Leaving the vault** from the settings also deletes Touch ID.

## AutoFill

Safe can be the system's password provider, like Apple's Passwords:

- **Turning it on.** Safe offers it after you sign in, together with Touch ID. Or, in Safe, **Settings > Behaviour > AutoFill > Turn on**: from macOS 15 the system asks right away whether to use Safe; before that it opens **System Settings > General > AutoFill & Passwords**, where you turn Safe on.
- **Filling.** In a sign-in field, in the browser or in an app, choose Safe from the menu that appears under the field. After Touch ID you see the suggested items for that site and can search all of them; tap the item and the username and password are filled in. Nothing is filled on its own, not even by tapping a suggestion: the password leaves only after Touch ID. If your fingerprint is not recognised you try again in the same window.
- **Passkeys.** When a website offers to create a passkey, choose Safe: it goes into that site's item, or into a new one, and works for signing in right away. The private key is inside the item, encrypted, and reaches your other devices. You can see it and remove it in the item's card. Safe's window shows the site and the account: your fingerprint is enough. If you have a single passkey and no password for that site, you sign in with no further steps. Up to 0.1.10, Chromium-based browsers (Chrome, Dia, Edge) discarded the passkey just created: you need 0.1.11 or later. The passkey for your own Safe server is the exception: keep that one in Apple Passwords, because locked inside Safe it could not open it.
- **Saving.** macOS does not offer other managers the save prompt: you save a new password in Safe, where the generator already is.

**How it works.** While the vault is open, the app keeps a list of the login items (name, username, password, sites, passkeys) sealed like biometric unlock: AES-256-GCM with a key born from an ECDH exchange with a Secure Enclave key that can only be used with the fingerprints enrolled today. The list lives in the container shared by the app and its "Riempimento" extension, updates on every change and is kept only while Safe is the chosen provider. Only sites and usernames go into the system's suggestion store, never passwords or passkey keys. Signing out of the vault or changing mode deletes everything.

**What is created outside the app.** The extension does not have the vault's keys. It seals a new passkey or password for a key that can only be reopened with the vault unlocked, and leaves it waiting: it joins your items the next time you open Safe. Until then it is only on this device, so after creating a passkey open Safe as soon as you can. Details in [Cryptography](crittografia.md).

**Builds with AutoFill.** The extension needs a capability Apple grants only with a developer account profile (App Group and "AutoFill Credential Provider"). In builds without it the row does not appear in the settings and the rest of the app is the same. See below for how to build it.

## The app's other safeguards

- **The internal server answers only the app.** It listens only on `127.0.0.1`. Every request, pages included, must carry a random 256-bit token that the app generates at every launch and puts in its cookie. The token reaches the server through standard input, not the environment, which other processes can read. Without the token the server answers `403` and nothing else. Node's debugger is off for the Mac's other programs too.
- **The server shuts down with the app.** If the app quits or crashes, the server notices and shuts down too.
- **Automatic locking** when the Mac goes to sleep, the screen turns off or locks, or you switch to another user. It also locks with **Cmd+L**.
- **Clipboard.** A copied password is marked as *concealed*: clipboard managers and Handoff do not keep it. It is cleared after the time chosen in the settings, even if the app is in the background. It is cleared only if that password is still on the clipboard: anything you copied afterwards stays.
- **External links** (the items' websites) open in the browser, never inside Safe.
- **Exports and the recovery sheet** are saved with the macOS save dialog.
- **Cmd+R reloads** without closing the vault, as in the web app.

## Files and folders

| Where | What |
|---|---|
| `/Applications/Safe.app` | The app. It also contains Node.js, to run the server |
| `~/Library/Application Support/Safe/locale/` | Vault for the local mode: `safe.db`, `server.key`, daily backups in `backup/` (the last 7), `touchid.json` |
| `~/Library/Application Support/Safe/server/` | Server mode: only the session file and `touchid.json` |
| `~/Library/WebKit/io.github.mvennarini.safe.mac/` (without `.mac` up to 0.1.7: it moves here by itself on first launch) | Web view data: the device's copy (as in the browser) |
| `~/Library/Logs/Safe/server.log` | Internal server log (no secrets) |
| Preferences `io.github.mvennarini.safe` | Mode, folder, server address |

All data folders are readable only by your user (permissions 700 and 600).

**Backups in local mode.** The internal server makes a copy of the database every day in `backup/`. Time Machine is enough to also have copies off the Mac. With the synced folder, every Mac has the whole vault anyway.

## Building the app from source

You need macOS 13 or later, the Xcode tools (`xcode-select --install`) and Node.js 22.18 or later.

```bash
git clone https://github.com/mvennarini/Safe.git && cd Safe
npm ci
./mac/build.sh             # creates mac/build/Safe.app
./mac/build.sh --installa  # and copies it to /Applications
./mac/build.sh --dmg       # also creates mac/build/Safe.dmg
```

What the script does, in order:

1. builds the interface (`npm run build`) and the Swift app;
2. puts your system's Node.js, the server files and only the production dependencies into the app;
3. draws the icon;
4. signs the app with your "Apple Development" certificate, if there is one, otherwise with a local signature.

The app is about 120 MB, almost all of it Node.js.

**Distributing it to others.** The app on the releases page is signed and notarized. An app built this way is not notarized by Apple. On other Macs, on first launch, it has to be opened with a right-click and then **Open**. To distribute it to everyone you need a "Developer ID" certificate and notarization.

**AutoFill.** The `Riempimento.appex` extension goes into the app only with two Developer ID profiles (for the app `io.github.mvennarini.safe.mac` and the extension `io.github.mvennarini.safe.mac.autofill`) that have the App Group `<team>.io.github.mvennarini.safe` and the "AutoFill Credential Provider" capability. Put them in `mac/profili/Safe.provisionprofile` and `mac/profili/Riempimento.provisionprofile` (outside the repository), or point to them with `SAFE_PROFILO_APP` and `SAFE_PROFILO_RIEMPIMENTO`. With the profiles the app takes the identifier `io.github.mvennarini.safe.mac` and picks up the choices of the version without them (mode, folder, server) by itself; the vault lives in Application Support anyway. Without them, `build.sh` builds the app without AutoFill.

## Current limits

- **One person only in the local and folder modes.** To share vaults with other people you need a Safe server.
- **No phone without a server.** The synced folder works for Macs: the web app on the phone does not read iCloud Drive or Google Drive.
- **AutoFill only in builds with the profiles** (see above); in the others you copy and paste, or use the browser extension with a server.
- **No external review.** Like the rest of Safe, the app has not yet had a professional external security review.
