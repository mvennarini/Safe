# Getting started

*[Leggi in italiano](../primi-passi.md)*

This page starts from a freshly installed Safe (see [Installation](installazione.md)) and ends with an account ready to use, the app on your phone and your passwords imported.

## The three things you need to sign in

Safe uses three different things. It helps to understand them before you start.

| Item | What it is | Where it lives | If you lose it |
|---|---|---|---|
| **Master password** | You choose it. At least 12 characters and hard enough to guess (Safe measures it as you type) | Only in your head | Recovery kit, or a reset with an administrator |
| **Secret key** | 256 random bits created by your device, written as 56 characters in 8 groups of 7 (`XXXXXXX-XXXXXXX-...`) | On the sheet you save when you create the account, and on every device already connected | Read it again from a device already connected (Settings, Devices) |
| **Two-step verification (2FA)** | A 6-digit code from an authenticator app | On your phone | Backup codes |

The password and the secret key are needed **together** to decrypt your data. The secret key never reaches the server in plaintext, and the server only keeps an encrypted copy it cannot open: this is why someone who steals the database cannot try to guess your password, because they are still missing 256 random bits. 2FA, on the other hand, is a check the server makes before letting you in.

On a device that is already connected, the secret key is remembered: to unlock Safe you only need the master password, or a passkey. You need the secret key again only on a new device.

## Creating the first account (administrator)

1. Open the Safe address. You see "Create your vault".
2. Enter the **setup code** you find in the server logs (`docker compose logs safe`), in the form `XXXX-XXXX`, including the hyphen.
3. Enter your name, email and the master password twice. Short or predictable passwords are refused with "Too easy to guess": four or five random words work well.
4. **Two-step verification.** Scan the QR code with an authenticator app (any app that handles 6-digit, 30-second TOTP codes) or, if you are already on your phone, copy the key shown under the QR code. Enter the 6 digits the app shows.
5. **Save this sheet.** Safe shows you, all together and only this once:
   - the **secret key**;
   - the **recovery kit** (only for the first administrator): a second code in the same format, which lets you back in if you forget your password;
   - **10 backup codes** in the form `XXXX-XXXX-XXXX`, to use instead of the 6 digits if you lose your phone.

   You can download the sheet as `safe-kit.txt` or print it. Keep it off this computer: printed in a drawer, or in a safe place other than Safe itself, never in the synced folder that holds the vault. Tick "I have saved it somewhere safe" and press "Open Safe".

The account creation process is valid for 30 minutes: if too much time passes between the first step and the 2FA code, Safe asks you to start over.

Together with the account, Safe creates your **Personal** vault and the administrators' **recovery key**, which allows assisted password resets for other people (see [Administration](amministrazione.md)).

## Other accounts: by invitation

There is no open registration. Everyone else joins with an invite created by an administrator:

1. The administrator opens Administration, presses "Invite", writes who it is for (this is only to recognise it in the list) and confirms with their own password or passkey.
2. Safe shows a link and its QR code. The link works **only once** and expires after **7 days**. Hand it over in person or send it in an encrypted message: whoever has the link can create the account.
3. The person who receives it opens the link, sees "You have been invited" and follows the same steps as the first account, without the setup code. Their sheet contains the secret key and backup codes; they can create the recovery kit later, from Settings.

The part of the link after `#` carries the fingerprint of the inviter's key and that of the recovery key. The browser does not send it to the server, and Safe removes it from the address bar straight away. If the server showed a different recovery key, registration stops with "The invite does not match this server".

Invited people have the user role. An administrator can make them administrators later.

## Backup codes

- There are 10, and each works only once.
- You can use them wherever the 6-digit code is needed: when signing in ("I don't have my phone"), with the recovery kit, in an assisted reset.
- In Settings, Access, you can see how many are left ("7 of 10 left"). "Create new ones" generates another 10 and cancels the old ones; it needs confirmation with your password or passkey.

## Changing 2FA app or phone

Settings, Access, "Change app": first enter the code from your current app, then scan the new QR code with the new app and enter its 6 digits. If you have already lost your phone, sign in with a backup code and do the same.

Each 6-digit code works only once: if you use it twice within the same 30-second window, the second attempt is refused. Safe accepts the code for the current window and for the ones just before and just after, to tolerate a clock that is slightly off.

## Recovery kit

The kit lets you back in by yourself if you forget your master password, without asking an administrator. You also need the 2FA code (or a backup code): the kit alone is not enough.

- The first administrator gets it when the account is created. Anyone can create one, or renew it, from Settings, Access, "Recovery kit" (confirmation needed). Creating a new one cancels the previous one.
- To use it: on the sign-in screen press "I have a recovery kit", enter your email, the kit code and the 6-digit code, then choose the new password.
- After you use it, Safe also creates a **new secret key** and shows it to you on a sheet to save. It removes your previous passkeys and backup codes, and closes all sessions: the other devices erase their local copy, including changes not yet sent, and you will need to sign in again. Create new backup codes straight away and, if you use them, new passkeys.

If you do not have the kit, an administrator can reset your password with you present: see [Administration](amministrazione.md).

## Passkeys

A passkey lets you sign in with Face ID, a fingerprint, the device PIN or a hardware key, without typing the password. It only works on the real Safe address: a fake site cannot use it.

1. Settings, Access, Passkey, "Add". If you have not confirmed your password in the last 5 minutes, Safe asks for it.
2. The device creates the passkey. Safe tells you what it can do:
   - **"Opens Safe by itself, even offline"**: the device supports the PRF extension, which derives a secret from the passkey. With that secret Safe opens your data without the password, even without a network.
   - **"Signs you in, then needs the password"**: the manager where you saved the passkey does not support PRF. The passkey signs you in to the server, but to decrypt you still need the password (and on a new device the secret key).

Do not save it inside Safe: Safe would have to be open already for you to use it. On a Mac or iPhone choose Apple Passwords. If you make a new one, remove the old one only after trying the new one.

Where you can use it:

- sign-in screen: "Sign in with passkey". With a passkey you do not need the 2FA code;
- unlock screen: "Open with passkey", only for passkeys that open Safe by themselves;
- confirming sensitive operations, instead of the password.

You can have up to 30 passkeys. You remove them from Settings, Access. Passkeys are tied to the name in `SAFE_URL`: if the address changes, they must be registered again.

## Adding a device

On a new device you need the master password, the secret key and the 2FA code (or a synced passkey that opens Safe by itself). The easiest way:

1. On a device already connected: Settings, Devices, "Add device", "Show QR" (confirmation needed).
2. Scan the QR code with the new phone's camera. Safe opens with the email and secret key already filled in ("Already read from the QR code").
3. Enter the master password and the 6-digit code.

The QR code contains your secret key: show it only to your own devices. Alternatively you can type the secret key by hand from the saved sheet. The first sign-in on a device needs the network.

## Installing the app (PWA)

Safe installs from the browser like an app, with its own icon and window. Once it has been opened online the first time, it also opens without a network.

**iPhone and iPad (Safari).** Open the Safe address, tap the Share button, then "Add to Home Screen". Open Safe from the icon: it runs full screen.

**Android (Chrome).** Open the address, tap the three-dot menu and choose "Install app" (or "Add to Home screen", depending on the version).

**Mac.** With Chrome or Edge: the install icon in the address bar, or the menu, "Install Safe". With Safari on recent macOS versions: File menu, "Add to Dock".

**Windows and Linux.** With Chrome or Edge: the install icon in the address bar. Firefox for desktop does not install web apps: you can use Safe in a normal tab.

The installed app and the browser tab share the same local data only if they use the same browser. To Safe, each browser is a different device.

## Importing passwords from other managers

Settings, Your data, "Import". Choose the file or drag it into the box. The file is read only on your device and never goes to the server in plain text: the items are encrypted like all the others before being sent.

Supported formats:

| From | What to export |
|---|---|
| 1Password | **.1pux** (brings everything: fields, tags, history, archived items) or CSV |
| Apple (Passwords app, iPhone, Safari) | **CSV** |
| Bitwarden, Vaultwarden | **Unencrypted JSON** (brings everything) or CSV |
| Chrome, Edge, Brave, Opera, Firefox | **CSV** |
| Dashlane | The **ZIP** or the single CSV files |
| Enpass | **JSON** (brings everything) or CSV |
| KeePass, KeePassXC | KeePass 2 **XML** (brings everything) or CSV. Not the `.kdbx` database |
| Keeper | **JSON** (brings everything) or CSV |
| LastPass | **CSV**, including cards, servers and other form notes |
| NordPass | **CSV** |
| Proton Pass | **ZIP** or **JSON** without PGP encryption (they bring everything), or CSV |
| RoboForm | **CSV** |
| Another manager | Any **CSV** (separated by comma, semicolon or tab) with a header row and a password column |
| Safe | The `.safe` file created by "Export": its password is needed |

The manager is recognised from the content of the file, not from its name. Logins, 2FA keys, cards, notes, identities, documents, bank accounts, servers, licences, Wi-Fi and SSH keys come in when the format tells them apart, with folders, favourites, tags, password history and trash. Data with no place in Safe becomes a field of the item, and hidden data stays secret.

**What does not come in**: passkeys (create them again on each site) and attachments, which Safe counts and points out; encrypted files, which Safe recognises, explaining how to export again.

Before importing, Safe tells you how many items it found and how many are already there (same type, name, username and password, and nothing new in the rest): those are skipped. Items in the trash do not count. It also skips logins you already have under another name, if site, username and password are the same and the file holds nothing more (notes, 2FA, fields). With **Where** you choose the vault and the folder to put them in, a new one too; the file's folders are created again inside it.

**After importing, delete the file exported from the other manager**: it contains your passwords in plain text.

### 2FA codes from Google Authenticator

Settings, Your data, 2FA codes, "Read QR codes". In Google Authenticator: menu, Transfer accounts, Export. Take a screenshot of each QR code and drag them into the box, or paste them. QR codes shown by websites work too.

The images are read on the device and are never sent. For each code found, Safe suggests the item to put it in (searching by service name, site and username among logins, accounts and servers that do not have a 2FA key yet) or a new item. You can untick the ones you do not want.

## Inviting and sharing

Once other people have an account, you can share a whole vault or a single item with them: see [Sharing](condivisione.md). If it is your first day with Safe, before sharing, compare the **safety number** out loud (in Shared, People): this is explained on the same page.

## Next steps

- [Everyday use](uso.md): items, folders, search, generator, offline.
- [Security](sicurezza.md): what Safe protects and what it does not.
- [Backup and restore](copie-e-ripristino.md): if you run the server, do this today.
