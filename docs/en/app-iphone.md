# The iPhone and iPad app

*[Leggi in italiano](../app-iphone.md)*

Safe for iPhone and iPad is a native app that contains the Safe interface and its core, that is, the same code as the server. It also works **without any server**. It is meant for the App Store, where it is not published yet.

The code is in the [`ios/`](../../ios) folder of the repository. It requires iOS 17 or later.

## The three modes

The first time you open the app, it asks where the vault lives. You can change this later from **Settings > Your data > App > Mode**.

| Mode | For whom | What you need |
|---|---|---|
| **Only on this iPhone** | One person | Nothing: a master password and, if you like, Face ID or Touch ID |
| **With a folder** | One person, several devices | An iCloud Drive, Google Drive or Dropbox folder, chosen in Files |
| **With your Safe server** | Families and groups | A Safe server that is already installed ([Installation](installazione.md)) |

The folder is the same one used by the Mac and Windows apps: a vault can be on every device that can see it. How it works is explained in [The Mac app](app-mac.md).

## What the app does

- **Face ID and Touch ID.** The account key is locked with a Secure Enclave key, which can only be used with the faces or fingerprints enrolled today. If you add a new one, you go back to the password. Safe offers them after you sign in; if you answer **Not now** it does not ask again on this device, and you find them in the settings.
- **The clipboard.** A copied password stays only on this device, without Universal Clipboard, and iOS clears it on its own after the time you chose.
- **iPhone backups.** The iCloud or computer backup includes the encrypted vault, not the secret key: on a restored iPhone you sign in with the master password and the secret key from the kit. Keep the kit in a safe place.
- **The files you save.** An attachment or a file opened with Encrypt goes through the app's temporary area until you choose where to put it, then it is deleted; if the app closes before that, it is deleted at the next launch.
- **Locking.** The vault locks if the app stays in the background for more than a minute. In the app switcher the content is covered.
- **Files.** Exports and the recovery sheet are saved through the share sheet.
- **Deletion.** The local vault is erased from **Settings > Your data > App**. In server mode, **Settings > Your data > Account > Delete account** erases the account from the server, as the App Store requires.
- **Privacy.** The [privacy policy](https://safe.worldai.it/privacy.html?l=en) opens from **Settings > Your data > App**: whoever publishes the app receives no data.

## AutoFill

Safe can be the system's password provider, like Apple's Passwords:

- **Turning it on.** Safe offers it after you sign in, together with Face ID or Touch ID. Or, in Safe, **Settings > Behaviour > AutoFill > Turn on**: from iOS 18 the system asks right away whether to use Safe; on iOS 17 it opens **Settings > General > AutoFill & Passwords**, where you turn Safe on.
- **If Safe is not ready.** You open Safe only once, after choosing it as the provider: from then on Face ID or Touch ID in the sign-in window is enough, even with the app closed. If your face is not recognised you try again right there. You go back to the app only after signing in to the vault again, or if the enrolled faces or fingerprints change.
- **Filling.** In a sign-in field, tap **Passwords** above the keyboard (or the suggestion with the username) and choose Safe. After Face ID or Touch ID you see the suggested items for that site and can search all of them; tap the item and the username and password are filled in. Nothing is filled on its own, not even by tapping a suggestion: the password leaves only after Face ID or Touch ID.
- **Passkeys.** When a website offers to create a passkey, choose Safe: it goes into that site's item, or into a new one, and works for signing in right away. The private key is inside the item, encrypted, and reaches your other devices. You can see it and remove it in the item's card. Safe's window shows the site and the account: your face or fingerprint is enough. If you have a single passkey and no password for that site, you sign in with no further steps. The passkey for your own Safe server is the exception: keep that one in Apple Passwords, because locked inside Safe it could not open it.
- **Saving.** From iOS 26.2, after signing in or signing up, the system offers to save the password in Safe, or to update the one already there. Earlier versions do not offer this to other managers: you save it in Safe, where the generator already is.

**How it works.** While the vault is open, the app keeps a list of the login items (name, username, password, sites, passkeys) sealed like biometric unlock: AES-256-GCM with a key born from an ECDH exchange with a Secure Enclave key that can only be used with the faces or fingerprints enrolled today. The list lives in the container shared by the app and its "Riempimento" extension, updates on every change and is kept only while Safe is the chosen provider. Only sites and usernames go into the system's suggestion store, never passwords or passkey keys. Signing out of the vault or changing mode deletes everything.

**What is created outside the app.** The extension does not have the vault's keys. It seals a new passkey or password for a key that can only be reopened with the vault unlocked, and leaves it waiting: it joins your items the next time you open Safe. Until then it is only on this device, so after creating a passkey open Safe as soon as you can. Details in [Cryptography](crittografia.md).

**Builds with AutoFill.** The extension needs a capability Apple grants only with a developer account profile (App Group and "AutoFill Credential Provider"). In builds without it the row does not appear in the settings and the rest of the app is the same. See below for how to build it.

## How it is built

- The core is `core.js`: the code in `server/`, bundled by `ios/core/` and run by JavaScriptCore. The database, the server's encryption and files are provided by Swift (iOS SQLite, CryptoKit, FileManager).
- The page opens at `http://127.0.0.1`, served by a small server written in Swift. Every request must carry a token that changes at every launch.
- All the JavaScript is inside the app: no code is downloaded from anywhere.
- In server mode the pages are the app's own. API calls go through a bridge in Swift, which keeps the session cookie out of the web view.

## Building it

You need Xcode, [XcodeGen](https://github.com/yonaskolb/XcodeGen) and Node 22.18 or later:

```sh
./ios/build.sh                                  # in the simulator
SAFE_TEAM=<team> ./ios/build.sh --iphone        # on the connected iPhone, signed by your team
SAFE_STORE_TEAM=<team> ./ios/build.sh --ipa     # archive for the App Store
```

The App Store build uses the identifier `io.github.mvennarini.safe.ios`, the "Apple Distribution" certificate and a profile named "Safe App Store".

**AutoFill** lives in `ios/riempimento.yml`, which adds the `Riempimento` extension to the project (code in `mac/Sources/Safe/Riempimento.swift` and `mac/Estensione/`, the same as the Mac's). `build.sh` always uses it in the simulator, for the App Store when it finds the "Safe AutoFill App Store" profile, and on the phone with `SAFE_RIEMPIMENTO=1`. The team needs the group `group.io.github.mvennarini.safe` and the "AutoFill Credential Provider" capability on `io.github.mvennarini.safe.ios` and `io.github.mvennarini.safe.ios.autofill`, with their profiles.
