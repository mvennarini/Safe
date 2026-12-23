# Everyday use

*[Leggi in italiano](../uso.md)*

This page describes everything you can do with Safe once you are signed in. To create your account and install the app see [Getting started](primi-passi.md); to work with other people see [Sharing](condivisione.md).

## How the app is laid out

The sections are on the left (at the bottom on a phone):

| Section | What it is for |
|---|---|
| **Home** | An overview: how many items you have, password health, what is expiring, what you share, the "vault" (each item is a dot coloured by its folder; hovering shows the name, and a click opens a preview with the username and password to copy), recently used items and favourites |
| **Password** | The list of items, with folders and filters, an item's detail view and the editor |
| **Shared** | Shared vaults, people and safety numbers, active links |
| **Generator** | Passwords, passphrases and PINs |
| **Encrypt** | Locks a file or a text with a key that stays in the vault, and opens it again. On a phone it sits next to the Generator |
| **Health** | What to fix: weak, reused, old and breached passwords, expiry dates, duplicates |
| **Settings** | Sign-in, devices, auto-lock, clipboard, language, travel mode, import and export, recent activity |
| **Administration** | Administrators only: people, invites, log |

In the bottom left corner you can see the sync status: "Up to date", "Syncing" or "Offline", with the number of "waiting" changes if there are any. Next to it, the padlock locks Safe.

## Item types

Press "New" and choose what to save. Each type has its own fields; all of them have a name, a location (vault and folder), notes, extra fields, tags and an icon.

| Type | Its own fields |
|---|---|
| **Login** | Username or email, password, one or more sites, 2FA key |
| **Card** | Number, holder, expiry date (MM/YY), CVV, PIN |
| **Note** | Text only (notes of this type have a larger field) |
| **Wi-Fi** | Network name, security (WPA, WEP or open), password. Safe shows a QR code: anyone who scans it joins the network without typing the password |
| **Identity** | First name, last name, date of birth, tax code, email, phone, address |
| **Document** | Type (ID card, passport, driving licence, health card, other), number, holder, issued by, issue date, expiry date |
| **Bank account** | Bank, holder, IBAN, BIC/SWIFT, PIN, plus the username, password, sites and 2FA key for online banking |
| **Server** | Host, port, username, password, 2FA key. Safe builds the `ssh` command, ready to copy |
| **Database** | Engine (PostgreSQL, MySQL, MariaDB, SQL Server, MongoDB, Redis, SQLite, Oracle, other), host, port, database name, username, password |
| **SSH key** | Server, username, public key, fingerprint, private key, passphrase. Safe generates an ed25519 key pair in OpenSSH format and computes the SHA256 fingerprint of a pasted public key, like `ssh-keygen -l` |
| **API credential** | Endpoint, key, secret, expiry date |
| **Licence** | Product, version, licence key, registered to, expiry date |

Common fields:

- **Extra fields**: "Add a field" creates a name and value pair, either visible or secret.
- **Remind me to change it**: for items with a password (except Wi-Fi): never, every month, every 3 months, every 6 months, every year. When a week is left, the item's detail view says so and the item appears under Due.
- **Tags**: separated by commas, up to 20 per item.
- **Icon**: when you enter the website, Safe gets its icon by itself; if you remove it, it does not come back, and **From the site** puts it back. You can also choose one of Safe's icons, the site's icon (downloaded by the server, see [Security](sicurezza.md)), an uploaded image or an image link. It is shrunk to under 12 KB and stored encrypted inside the item.

In the editor, password strength is shown as you type, "Generate" creates a password with the generator's settings, the button next to it opens the same options as the generator (presets, type, length, characters, symbols) and each change makes a new password, and for the 2FA key you can paste a screenshot of the QR code or pick it with the "QR" button. Attachments (up to 25 MB each) can be picked or dropped while you create the item: they are encrypted and uploaded when you save. Cmd+S or Ctrl+S saves, Esc closes (asking whether to discard your changes).

An encrypted item takes up at most about 220 KB: very long texts belong in attachments.

## An item's detail view

- Every field has its own copy button. Secret fields are revealed with the eye icon.
- The **2FA code** refreshes by itself, with a ring that shows how much time is left. Codes of 6 to 8 digits with SHA-1, SHA-256 or SHA-512 are supported.
- **Change password on the site**: if the item has a site, Safe opens the standard page for changing the password (`/.well-known/change-password`), which many sites support.
- **Previous passwords**: the history of the last 20 passwords, with dates. Every time you save a different password, the old one goes here.
- At the top: favourite, move, share, edit, move to trash. People who only have read permission see just the data.

## Folders, favourites, tags

- **Folders**: each vault has its own, nested as deep as you like ("Lavoro/Clienti"). You create them from the left panel or while moving an item, with a colour and an icon. The colour also shows on the folder's items and, for top-level folders, on the Home dots; a subfolder without a colour uses the one of the folder that holds it. You can drag items onto a folder. Deleting a folder does not delete its items: they move up to the parent folder, together with the subfolders.
- **Favourites**: the star in the detail view, or drag items onto "Favourites". They appear on Home and at the top of quick search.
- **Tags**: they apply across all vaults and appear in the left panel when there is at least one.

The left panel (on a phone it opens with the menu button) filters the list: all, favourites, recent, due, by category (item type), by vault and folder, by tag, trash.

The list can be sorted by name (with letters on the right to jump, like an address book), by recently edited or by recently created.

The funnel button next to the title filters the list: by item type, with a passkey, with a 2FA code, with attachments, with the key of an encrypted file, with notes inside, not in a folder. The menu only shows what exists in that place, with the number of items. Types add up (cards and bank accounts), the other conditions narrow down (with a passkey and with attachments), and everything works together with search. Active filters sit below the search field: click one to remove it, and changing folder clears them.

In an item's card every passkey shows the day and time it was created: this helps tell apart two made for the same website.

### The list grouped by folder

When you open a vault, or a folder that has subfolders, the list is split into sections: one per folder, with its icon, colour and number of items. Subfolders sit under their parent, with a smaller header.

- Folders start collapsed: clicking a header expands or collapses it, and Safe remembers it on that device. The arrow at the end opens only that folder.
- The icons on the right jump to a section. Dragging an item onto a header moves it to that folder.
- From the sort menu you can collapse or expand them all, and "Group by folder" switches back to a single A to Z list.

## Right-click

Right-clicking an item in the list opens its actions without opening the item: copy password, username and 2FA code, open the website, edit, add to favourites, move, share, move to trash. If you have selected several items, the actions apply to all of them.

### Icons and websites for many items

After an import, items only show their initial. Select the items and press "Icons and websites": Safe gets each website's icon and saves it encrypted in the items. Where it finds none you can name another website to take it from, an image link or one of Safe's own icons. Below are the items with no website, with a suggestion when the name is a well-known service: check them before saving, because Safe offers the password on that website and its subdomains.

## Selecting several items

Cmd or Ctrl and click adds an item to the selection, Shift and click selects a range; the sort menu also has "Select several". With the selected items you can: move them to a folder, add them to or remove them from favourites, add a tag, move them to the trash. In the trash: restore them or delete them forever. After favourites, tags, trash and restore, an option to undo appears for a few seconds.

## Search and keyboard shortcuts

Search looks at the name, username, sites, tags, folder, notes, Wi-Fi network name, card holder and the non-secret fields of the specific types. It ignores case and accents; with several words, all of them must match. Passwords and other secret fields are not searched.

**Quick search** (from any page): Cmd+K on Mac, Ctrl+K on Windows and Linux, or click the "Search Safe" field at the top. With an empty field it shows the items you used last. Each result has buttons to copy the username, password, 2FA code or main field without opening the item.

| Where | Keys | Action |
|---|---|---|
| Anywhere | Cmd+K / Ctrl+K | Opens and closes quick search |
| Quick search | Up and down arrows | Choose a result |
| Quick search | Enter | Opens the item |
| Quick search | Cmd+C / Ctrl+C | Copies the password of the chosen result |
| Quick search | Shift+Cmd+C / Shift+Ctrl+C | Copies the username |
| Quick search | Esc | Closes |
| Password list | `/` | Goes to the search field |
| Password list | Up and down arrows | Moves between items |
| Password list | Cmd+A / Ctrl+A | Selects all the items shown |
| Password list | Cmd+C / Ctrl+C | Copies the password of the open item (if you have not selected any text) |
| Password list | Shift+Cmd+C / Shift+Ctrl+C | Copies the username of the open item |
| Password list | Esc | Clears the multiple selection, closes the item or clears the search |
| Editor | Cmd+S / Ctrl+S | Saves |
| Editor | Esc | Closes, asking whether to discard your changes |

Recently opened items (up to 30) are remembered only on that device, as a list of random identifiers.

## Generator

Everything happens on the device, using a cryptographic random number generator and with no bias between characters (rejected values are drawn again).

| Mode | Length | Default | Options |
|---|---|---|---|
| **Characters** | 8 to 64 | 24 | Lowercase, uppercase, numbers, symbols; allowed symbols (all or only the most common); minimum number of digits and symbols; avoid look-alike characters (`I l 1 O 0 o \|`); characters never to use |
| **Words** | 3 to 12 words | 6 | In the app's language: in English the 7,776 words of the EFF Large Wordlist, in Italian common words of 4-8 letters from a list of a few thousand; separator; capitalised first letter; an added number |
| **Digits** (PIN) | 4 to 12 | 6 | Digits only, for locks, cards and phones |

Presets: **Strongest** (32 characters, all symbols, at least 2 numbers and 2 symbols), **Compatible** (20 characters, common symbols), **No symbols** (20 characters), **Memorable** (5 words with hyphens, capitalised, one number).

Below the password, Safe estimates how long an attack making one hundred billion guesses per second would need on average. "Save as item" opens a new login with that password. Passwords generated during the session stay in a list kept only in memory and disappear when you lock Safe. The generator's options are saved in the browser: they are not secret.

## Encrypting a file or a text

Useful when a document has to live outside Safe (a USB stick, a disk, a cloud, an email) without others reading it. On the **Encrypt** page:

1. **Choose or drop a file**, or write a text. Safe makes up a random key: there is no password to think of.
2. **Name the item** and choose where to put it. Safe saves the key in the vault first, then gives you the encrypted file. A file becomes `safe-` followed by random letters and `.age`: the real name is only in the item. A text becomes a block to copy.
3. **To open it again** drop the file (or paste the block) on the same page: Safe works out which item has the key, even if the file has been renamed.

Good to know:

- **The key is only in that item.** If you delete it for good, the file can no longer be opened, not even with Safe. Safe reminds you before deleting it.
- **The original stays where it is, unencrypted.** Safe does not touch it: if you no longer need it, delete it yourself.
- Anyone who can see the item can open the file: in a shared vault, this is a way to send a file to its members.
- The file never goes through the server and takes no space there: remember to keep a backup of it.
- Before handing it over, Safe opens the encrypted file again and compares it with the original. A damaged, incomplete or modified file does not open, not even in part.
- A file can be up to 1 GB in the browser, on Mac and on Windows, 300 MB on iPhone and iPad, 50 MB on Android; a text 1 MB.
- **It opens without Safe too.** The format is [age](https://age-encryption.org), open and public: `age -d -o document.pdf safe-xxxxxxxx.age` asks for the key, which you copy from the item.

## Health

The Health page looks at **logins** that have a password, excluding the trash. All checks run on the device, except the breached password check, which sends the server only the start of a hash.

- **Score**: the percentage of logins whose password is neither weak nor reused.
- **Breached passwords**: with "Check now", Safe checks whether your passwords appear in known data breaches (Have I Been Pwned). Only the start (5 characters) of each password's SHA-1 hash leaves the device, and it goes through your server; the comparison happens on the device. Explained in [Security](sicurezza.md).
- **Due**: cards, documents, API credentials and licences that expire within two months, and passwords with a change reminder due within a week.
- **Reused**: grouped by identical password, with the list of sites that use it.
- **Weak**: passwords an ordinary computer guesses quickly (measured with zxcvbn, Italian and English dictionaries).
- **Unchanged for over two years**: if they are strong and unique there is no rush.
- **Duplicates**: items identical in everything (same vault, type, name, username, password, sites, notes, 2FA code and fields), usually the result of repeated imports. "Keep the newest, trash the rest".

Each row can be fixed in place: "Change" generates a new password, you copy it, open the site's page to change it, then "Save". The old one stays in the item's history.

## Trash

"Move to trash" does not delete anything: the item stays, hidden, for everyone in the vault, until someone restores it or deletes it forever.

The trash **empties itself**: each item is deleted forever 30 days after it was moved there. In Settings, Behaviour you can choose 7, 30 or 90 days, or "Never"; when you change it, the days start again from that moment. Items are grouped by when they go ("Deleted tomorrow", "in 12 days"), the soonest first.

- **Only yours** and **Shared** are two separate parts, each with its own "Empty" button. In shared vaults it is always 30 days: one person's choice does not shorten the time for the others. People who only have read permission delete nothing.
- The server cannot read what is in the trash, so the app does the deleting: it happens the first time Safe is open, unlocked and connected after the time is up. The clocks of the device and of the server must agree.
- When coming from a version before 0.1.6, and when importing items that were already in the trash, the days start from that moment.

"Delete forever" removes the item from all devices and from the server, together with its attachments. It cannot be undone from the app; it remains only in the server's daily backups (encrypted) for at most 7 days.

## Attachments

In an item's detail view: "Attach a file, or drop it here".

- Each file is encrypted on the device with its own key before it is sent. The key is stored inside the item, encrypted along with it.
- At most 25 MB per file, 100 files per item, 1 GB in total per owner (this counts the space of all the vaults you own).
- You need a network connection and write permission on the vault. A newly created item must reach the server first: if you are offline, Safe says so.
- When you download a file, it is decrypted on the device. Images, PDFs, text, audio and video come back with their own type; everything else (HTML, SVG, scripts) comes back as a generic file to download, so the browser does not run it.
- People who can only read can download but cannot upload or remove.
- Removing an attachment deletes it from the server.

## Time-limited shared links

For sending an item to someone who does not use Safe. In the detail view: Share, "With a link".

- **Expiry**: 1 hour, 1 day (default), 7 days or 30 days.
- **Views**: just one (default), 5, no limit.
- **Link password**, optional: whoever opens the link will have to type it. Send it another way, not in the same message.

The link carries the key after the `#`, which the browser does not send to the server. Whoever opens it sees a read-only page with a **copy** of the item as it was at that moment: name, username, password, sites, 2FA key (with the code refreshing), card details, notes and extra fields. They do not see the history, attachments, folder, tags, favourites or any of your other items.

- Every successful opening counts. On the last one, the server deletes the content and the page warns to copy it right away.
- With a password, wrong attempts do not use up views, make you wait longer each time, and after 20 failures the content is deleted.
- When the link expires, the server deletes the content within a minute; the link's row disappears entirely 7 days later.
- In Shared, "Shared links", you see your active links with creation date, expiry and views, and you can close them early ("Close").
- At most 200 links per person and 60 new ones per hour.

What this protects and what it does not: see [Security](sicurezza.md).

## Travel mode

Before a border check, or in any situation where someone might force you to unlock your phone: the vaults you mark disappear from all your devices, including the offline copy, until you turn the mode off. Whoever looks sees only the rest, with no sign that anything is missing.

1. Put what you want to hide in a vault other than Personal (from Shared you can create one just for yourself). The Personal vault cannot be hidden.
2. Settings, Your data, Travel mode: mark the vaults to hide ("Hidden while travelling").
3. "Turn on travel mode", confirming with your password or a passkey. If those vaults contain changes that have not synced yet, Safe asks you to wait until they are sent.
4. Check that every device has synced: a device that is off or offline keeps the vaults until it comes back online.
5. When you are back: "Turn off travel mode", again with your password or a passkey. The vaults come back in full.

While it is on, you cannot change which vaults are hidden. The limits (what the server knows, links already created) are in [Security](sicurezza.md).

## Auto-lock and page reload

- **Auto-lock** (Settings, Behaviour): after 1, 5 (default), 15 minutes or 1 hour without using Safe. Any tap, click, key press or scroll wheel movement counts as use. The timer covers all open tabs together: locking in one locks them all.
- **Locking** removes the keys from memory, closes open windows, clears the clipboard if a secret was copied, and cancels the recent confirmation on the server (sensitive operations will ask for your password again). To reopen it you only need your master password or a passkey that opens Safe; no network is needed.
- **Reloading the page** (F5, Cmd+R, the pull-to-refresh gesture on a phone) does not lock Safe, as long as the auto-lock time has not passed. Closing the tab and opening it again, or reopening the browser, asks for your password again. The mechanism is described in [Cryptography](crittografia.md).

## Clipboard

When you copy a secret (password, 2FA code, card number and CVV, secret fields, the key of a link), Safe clears the clipboard after 15, 30 (default) or 60 seconds, or never (Settings, Behaviour). Usernames and non-secret data stay in the clipboard.

- The browser lets a page clear the clipboard only while it is in the foreground: if you are in another app at that moment, Safe does it as soon as you come back.
- When you lock or close the page, Safe tries to clear it right away.
- Safe cannot delete copies made by other programs: Windows clipboard history, clipboard managers, clipboards shared between devices. Keep this in mind if you use them.

## AutoFill in the apps

In the Android, iPhone, iPad and Mac apps, Safe can fill passwords in other apps and websites instead of the system's password manager: the app offers it after you sign in, together with face or fingerprint unlock, and you find it in **Settings > Behaviour > AutoFill > Turn on**. Tap the sign-in field, choose Safe, give your fingerprint or face and pick the item, without opening the app. On iPhone, iPad and Mac it also creates and uses passkeys for websites. On Android and on iOS 26.2 or later, after a new sign-in, Safe also offers to save the password. Details in the app guides: [Android](app-android.md#autofill), [iPhone and iPad](app-iphone.md#autofill), [Mac](app-mac.md#autofill). In the browser there is [the extension](estensione.md).

## Offline use and sync

On every device Safe keeps a copy of the same encrypted blocks that the server holds. Without a network you can:

- open the app (after opening it online at least once) and unlock it with your password or with a passkey that opens Safe;
- read, search, copy, see 2FA codes;
- open the attachments the device has already downloaded;
- create, edit, move to trash and delete items, and move them between folders and between vaults (if they have no attachments);
- use the generator and the local checks on the Health page.

Without a network you **cannot**: upload attachments or open those not downloaded yet, create or close links, download icons, check for breached passwords, change travel mode, manage vaults and people, see devices, or administer. The first sign-in on a new device requires a network connection.

**Attachments.** After every sync Safe downloads the missing attachments by itself, encrypted as they are on the server, up to 1 GB per device. Settings, Your data, "Copy on this device" shows how many items and attachments are there. Those no item uses any more are removed. The browser extension only keeps items.

**If the server breaks** and you have no backup of it, you can rebuild it from any device that has everything: see [Backup and restore](copie-e-ripristino.md#rebuilding-the-server-from-a-device).

Changes made offline wait in a queue on the device, encrypted with your account key, and are sent automatically: when the network comes back, when you reopen the app, when the server reports something new. The status in the bottom left corner shows how many are "waiting".

**Conflicts.** If the same item was changed in two places, the one that reached the server first is kept and the other becomes a new item with "(conflicting copy)" in its name, in the same vault: nothing is lost, and you choose which one to keep. If the two changes are identical, no copy is created.

**Special cases.**

- If you lost access to a vault (or permission to edit it) while you were offline, your changes end up in the Personal vault with "(recovered)" in the name.
- If someone has left a vault, changes wait until an owner renews the key (their app does it automatically), and Safe tells you so.
- If the session has expired (30 days in which that device has not connected to the server, or 90 days since sign-in) or the password was changed from another device, Safe shows "Your session has ended: you can read and edit, but you need to sign in again to sync". Changes stay queued until you sign in again.
- If a device is disconnected from Settings, Devices, or the account is suspended, it deletes its local copy the next time it connects.

The internals are described in [Architecture](architettura.md).

## Account notices

Safe tells you what happens to your account, on all your signed-in devices: a new sign-in (with the device and IP address), an attempt with the wrong password, the right password with the wrong 2FA code, a sign-in with the recovery kit, a change of master password or 2FA app, new backup codes or kit, passkeys added or removed, a device signed out, and what an administrator does to your account (password reset, suspension, role change).

- **At the top of the app**: an "Account activity" box with the unread notices. **It was me** marks them as read on all devices; **Check devices** takes you to the settings, where you can sign out anything you do not recognise. Failed attempts and unusual sign-ins are in red.
- **As system notifications**: in the Mac, Windows, iPhone and Android apps, and in the browser extension. In the browser it needs permission: Settings, Devices, Account activity, System notifications, **Turn on**.
- **In Settings, Devices, Account activity**: the latest lines, and with **See all** everything that is kept, divided by day. Identical lines in a row become one, with the count.

What you do from a device is not reported to that device, only to the others. On a newly signed-in device old notices appear in the list but do not ring as notifications.

If a notice does not add up (a sign-in you did not make, repeated failed attempts): change your master password, sign out the devices you do not recognise and, if the 2FA code was right, renew two-step verification too.

## Signing out of a device

Settings, Your data, "Sign out of this device" deletes the local copy: the data stays on the server. If there are changes that have not synced yet, Safe warns that they will be lost. To get back in you will need your password, secret key and 2FA, or a passkey.

## Language

Settings, Behaviour, Language: Italian or English. Without a choice Safe follows the system language: Italian for those who use it, English for everyone else. The choice applies to that browser and reloads the page.

## Exporting

Settings, Your data, "Export": choose a password just for that file (with the same rules as the master password) and confirm with yours. Safe downloads `safe-AAAA-MM-GG.safe`, encrypted with that password. Details in [Backup and restore](copie-e-ripristino.md).
