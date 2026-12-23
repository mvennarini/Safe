# The Windows app

*[Leggi in italiano](../app-windows.md)*

Safe for Windows works like the [Mac app](app-mac.md): it is a window that contains the Safe interface and the Safe server, which runs on the PC and answers only to the app. It also works **without any server**.

The code is in the [`windows/`](../../windows) folder of the repository. It is built with Electron: the server is the same code as `server/`, run by the Node that ships inside Electron.

## Installing it

There are two files. You build them as explained further down.

- **`Safe-Installa-x64.exe`**: the installer. It installs Safe for the current user only, without administrator rights, in `%LOCALAPPDATA%\Programs\Safe`. It adds a shortcut to the Start menu and the desktop, and an entry in **Settings > Installed apps** to uninstall it.
- **`Safe-Windows-x64.zip`**: the same app, to unzip and open (`Safe.exe`) without installing anything. Keep it in a folder of your own: whoever can write to that folder can replace the program.

The app is not signed with a Microsoft certificate. On first launch Windows SmartScreen shows "Windows protected your PC": choose **More info > Run anyway**.

## The three modes

The first time you open the app, it asks where the vault lives. You can change this later from **Settings > Your data > App > Mode**.

| Mode | For whom | What you need |
|---|---|---|
| **Only on this PC** | One person, one PC | Nothing: a master password |
| **With a folder** | One person, several devices | A synced folder: OneDrive, Google Drive, Dropbox, iCloud for Windows, a network drive |
| **With your Safe server** | Families and groups | A Safe server that is already installed ([Installation](installazione.md)) |

The modes work as they do on the Mac. The folder is compatible with the Mac app's: a vault can be on a Mac and a PC at the same time, if both use the same synced folder. Choose the folder that holds `safe.json`, `persona` and `casseforti`: if the files are still arriving Safe waits, and you can always change folder from the first screen.

## Where the data is

In `%APPDATA%\safe`:

- `locale\`: the local vault (SQLite, encrypted blocks only);
- `server\`: the local copy and the session for server mode;
- `impostazioni.json`: the mode, the folder and the server address, no secrets;
- `logs\server.log`: the log of the built-in server.

Uninstalling the app leaves the data in place. **Settings > Your data > App > Delete the vault** erases it.

## Security

- The built-in server listens only on `127.0.0.1`. Every request must carry a token that changes at every launch and is passed from the app to the server on standard input, never in the environment.
- The page has no access to Node: it talks to the app only through a few functions (clipboard, folder, mode), and only from the Safe page.
- Links in items open in the default browser, never inside Safe.
- The vault locks when the screen locks or the PC goes to sleep.
- A copied password is cleared from the clipboard after the time you chose, unless you have copied something else in the meantime, and it does not enter the clipboard history (Win+V) or the synced clipboard. If PowerShell is blocked on the PC, it is copied the normal way and the history, if on, keeps it.
- The executable accepts no Node options and no debugger from outside.

Windows Hello is not available yet: you sign in with the master password.

## Building it

From a Mac or Linux, with Node 22.18 or later:

```sh
./windows/build.sh            # windows/build/Safe-Installa-x64.exe and Safe-Windows-x64.zip
./windows/build.sh --arm64    # also for PCs with an ARM processor
./windows/build.sh --prova    # opens the app on the computer where you build it, to try it out
```

The installer is created only if `makensis` is available (on a Mac: `brew install makensis`).
