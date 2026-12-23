# The Android app

*[Leggi in italiano](../app-android.md)*

Safe for Android works like the iPhone app. The app contains the Safe interface and its core, that is, the same code as the server: the app also works **without any server**.

The code is in the [`android/`](../../android) folder of the repository. It requires Android 11 or later.

## Installing it

The app is not on the Play Store: you install the `Safe.apk` file.

1. Copy `Safe.apk` to the phone, for example with Google Drive or over a cable, and open it.
2. Android asks you to allow installs from that app (Files, Drive, Chrome...): allow it once.
3. Updates are installed the same way, over the old version: the data stays.

Every APK is signed with the same key. An APK signed with a different key cannot be installed over it: the app would have to be uninstalled first, and the local vault with it.

## The modes

The first time you open the app, it asks where the vault lives. You can change this later from **Settings > Your data > App > Mode**.

| Mode | For whom | What you need |
|---|---|---|
| **Only on this phone** | One person | Nothing: a master password and, if you like, your fingerprint |
| **With a folder** | One person, several devices | A folder synced by another app: Syncthing, Nextcloud, Google Drive, Dropbox |
| **With your Safe server** | Families and groups | A Safe server that is already installed ([Installation](installazione.md)) |

## The synced folder

It works as on the Mac (see [The Mac app](app-mac.md)) and it is the same folder: a vault can be on a Mac, a PC, an iPhone and an Android phone at the same time.

On Android the folder is chosen with the system picker. Safe does not connect to any service: it reads and writes the files through the app that provides the folder, and it only sees that folder.

- **Syncthing** (recommended): open source, free and with no cloud. It keeps a real folder on the phone in sync with the Mac and the PC. On Android you choose it under **Internal storage**, in the folder that Syncthing syncs.
- **Nextcloud**: its app appears in the picker; it works well.
- **Google Drive, Dropbox, OneDrive**: they appear in the picker, but their Android apps do not keep an always up-to-date copy. Changes made on other devices may arrive a few minutes late; if two devices change the same item in the meantime, the losing version is kept as a "conflicting copy". For everyday use, Syncthing or the server is better.

**If you use Google Drive or another cloud**, check in its app that it may upload without Wi-Fi and that there is space left: otherwise the other devices receive empty folders while the files stay on the phone, and Safe has no way to notice.

**Safe does not wait for the network.** It keeps a copy of the folder's encrypted files on the phone and works on that; a separate thread sends changes out and re-reads the folder every 30 seconds. Without a network the changes stay queued and leave later, even if you close the app in the meantime.

On a new phone you choose the folder that already holds the vault: Safe asks for the master password and the secret key, then downloads everything. From **Settings > Sync** you can change folder or stop syncing: the vault stays on the phone.

## What the app does

- **Fingerprint.** The account key is locked with a key that lives in the phone's secure chip (Android Keystore) and only opens with an enrolled fingerprint. If you add a new one, the key stops working and you go back to the password.
- **The clipboard.** A copied password is marked as sensitive, so Android does not show it in the preview. It is cleared after the time you chose, if you have not copied anything else in the meantime.
- **Locking.** The vault locks if the app stays in the background for more than a minute.
- **No screenshots.** Android does not allow screenshots of Safe, and in recent apps it shows only an empty frame.
- **Files.** Exports, the recovery sheet and attachments are saved where you choose. Import reads files from the phone or from Drive.
- **No Google backup.** The vault is not included in Android's automatic backups: it stays on the phone, or on your server.

## AutoFill

Safe can be Android's autofill service, like Google's:

- **Turning it on.** Safe offers it after you sign in, together with fingerprint unlock. Or, in Safe, **Settings > Behaviour > AutoFill > Turn on**: Android opens the service picker; choose Safe. Or from the phone's settings: **Passwords & accounts** (or **System > Languages & input > Autofill service**).
- **Filling.** Tap a sign-in field, in an app or on a website: **Fill with Safe** appears below it. After your fingerprint you see the suggested items for that app or site, and you can search all of them. Tap the item and the username and password are filled in. Nothing is filled on its own.
- **Generating.** Where there is a password field, the **Generate a new password** button writes one for you: after you sign in, Android offers to save it in Safe.
- **Saving.** After you sign in with a password Safe does not know, Android asks **Save to Safe?** Safe opens on a new item already filled in: you check it and save.

**Which items are suggested.** In known browsers (Chrome, Firefox, Samsung Internet, Edge, Brave, Opera, Vivaldi, DuckDuckGo) Safe compares the page's site with the items' sites. In apps it compares the package name: an item saved from an app has the site `androidapp://<package>`, which is a sure match; otherwise it suggests the items whose site appears in the package name (`it.example.app` for `example.it`). You find the others with search.

**How it works.** While the vault is open, the app keeps a list of the login items (name, username, password, sites) sealed with AES-256-GCM; the key of that box is sealed in turn with a Keystore RSA key that can only be used after a fingerprint and stops working if you add one. The list updates itself on every change, lives only in the app's private storage and is kept only while Safe is the chosen service. If you change service, sign out of the vault or change mode, it is deleted. Asking an app to autofill gives it nothing: the service only answers with the button, and passwords leave only after your fingerprint and your choice.

## How it is built

- The core is `core.js`, the same as the iPhone app's (`ios/core/`). It runs in a hidden web view that loads nothing else.
- The database, the server's encryption and the files are provided by Kotlin:
  - the core sees the folder chosen with the picker as a normal folder, so syncing is the same code as in the other apps;
  - SQLite is bundled with the app, because the system SQLite on older phones does not know Safe's STRICT tables;
  - the encryption is Java's.
- The page opens at `http://127.0.0.1`. Every request must carry a token that changes at every launch.
- The phone's features (fingerprint, clipboard, saving files) are visible only to the Safe page, at that address.
- AutoFill is an `AutofillService` (`ServizioRiempimento.kt`): it recognises the fields, offers **Fill with Safe** and opens `SceltaRiempimento.kt` (fingerprint, choice of item). The sealed list is handled by `Riempimento.kt`.
- In server mode the pages are the app's own, not the server's. API calls go through a bridge in Kotlin, which keeps the session cookie out of the web view, as on iPhone and Mac.

## Building it

You need the Android SDK (with Android Studio or just the command-line tools), Java 21 and Node 22.18 or later:

```sh
./android/build.sh              # android/build/Safe.apk
./android/build.sh --installa   # and installs it on the phone connected with adb
./android/build.sh --prova      # test build: can be inspected with chrome://inspect and allows screenshots
```

The signing key is `android/safe-rilascio.jks`, outside the repository. `build.sh` gets its password from the Mac Keychain, item `safe-android-firma`. Without the key, the APK is signed with the debug key.
