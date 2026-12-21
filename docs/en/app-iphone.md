# The iPhone and iPad app

*[Leggi in italiano](../app-iphone.md)*

Safe for iPhone and iPad is a native app that contains the Safe interface and its core, that is, the same code as the server. It also works **without any server**. It is meant for the App Store, where it is not published yet.

The code is in the [`ios/`](../../ios) folder of the repository. It requires iOS 17 or later.

## The three modes

The first time you open the app, it asks where the vault lives. You can change this later from **Settings > App > Mode**.

| Mode | For whom | What you need |
|---|---|---|
| **Only on this iPhone** | One person | Nothing: a master password and, if you like, Face ID or Touch ID |
| **With a folder** | One person, several devices | An iCloud Drive, Google Drive or Dropbox folder, chosen in Files |
| **With your Safe server** | Families and groups | A Safe server that is already installed ([Installation](installazione.md)) |

The folder is the same one used by the Mac and Windows apps: a vault can be on every device that can see it. How it works is explained in [The Mac app](app-mac.md).

## What the app does

- **Face ID and Touch ID.** The account key is locked with a Secure Enclave key, which can only be used with the faces or fingerprints enrolled today. If you add a new one, you go back to the password.
- **The clipboard.** A copied password stays only on this device, without Universal Clipboard, and iOS clears it on its own after the time you chose.
- **Locking.** The vault locks if the app stays in the background for more than a minute. In the app switcher the content is covered.
- **Files.** Exports and the recovery sheet are saved through the share sheet.
- **Deletion.** The local vault is erased from **Settings > App**. In server mode, **Settings > Account > Delete account** erases the account from the server, as the App Store requires.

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
