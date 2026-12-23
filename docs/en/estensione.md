# The browser extension

*[Leggi in italiano](../estensione.md)*

The extension brings Safe into the browser: it fills sign-in forms on websites, offers to save a new password after you sign in, generates passwords and copies 2FA codes without opening the app. It works with Chrome, Edge, Brave and the other Chromium browsers (version 116 and later), with Firefox (140 and later) and with Safari on the Mac (macOS 13 or later, Apple silicon).

The extension needs your Safe server: it connects to it as one more device on your account. With the Mac, Windows, iPhone or Android apps used without a server (on the device only, or with a synced folder) the extension has nothing to connect to.

## Installing it

The extension is not in the browser stores yet (Chrome Web Store, Firefox Add-ons, App Store). Until then you install it by hand, from the files on the [releases page](https://github.com/mvennarini/Safe/releases/latest), or build it from the source with `node extension/build.mjs`, which prepares the three versions in `extension/dist/`.

### Chrome, Edge, Brave and other Chromium browsers

1. Download `Safe-chrome.zip` and extract it into a folder you will keep: the browser loads the extension from there.
2. Open `chrome://extensions` (in Edge `edge://extensions`) and turn on **Developer mode**.
3. Click **Load unpacked** and pick the extracted folder.
4. Pin the Safe icon to the toolbar with the pin in the extensions menu.

To update it, replace the folder's contents with the new version and click the reload button on the extension's card.

### Firefox

Firefox only installs extensions signed by Mozilla for good, and Safe's is not signed yet. Until it is, you have two options:

- **To try it**: open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on** and pick `Safe-firefox.xpi`. It stays until you quit Firefox.
- **To keep it**: with Firefox Developer Edition or Nightly, set `xpinstall.signatures.required` to `false` in `about:config`, then open `about:addons`, the gear menu, **Install Add-on From File**, and pick the file.

### Safari

Safari wants extensions inside a Mac app: `Safe-safari.zip` on the releases page contains `Safe for Safari.app`. From the source, the script `./extension/safari.sh` builds it (it needs Xcode and Node), signs it with the same certificate as the Mac app and puts it in `extension/dist/`.

1. Move `Safe for Safari.app` to Applications and open it once: it tells you whether the extension is on and takes you to Safari's settings.
2. In Safari open **Settings**, **Extensions**, and turn on **Safe**. When asked, allow access to websites: without it Safe cannot fill forms.

The app on the releases page is signed and notarized by Apple. If you build it yourself, on first launch you may need a right-click and then **Open**. If you build it without a Developer ID certificate, Safari only shows the extension after **Settings**, **Advanced**, **Show features for web developers** and then, in the **Develop** menu, **Allow Unsigned Extensions** (to be redone every time Safari restarts).

## Connecting and signing in

1. Click the Safe icon in the toolbar (or Cmd+Shift+L on the Mac, Ctrl+Shift+L elsewhere).
2. Type your server's address, the same one you open in the browser (for example `safe.example.com`), and click **Connect**.
3. Sign in with email, master password and secret key, then the code from your 2FA app. The secret key is on your recovery sheet; on a device that is already signed in, **Settings**, **Add device** shows it too.

From then on the extension is a device on your account: you see it in **Settings**, **Devices** as "Mac, Chromium extension" (or Firefox, Safari) and can sign it out from there. Your other devices get the new sign-in notice.

It locks by itself after the same time you chose for your account's auto-lock, and when the browser quits. To open it again you only need the master password. **Lock** at the top of the window locks it at once; **Disconnect from this server** (on the sign-in screen) also removes the local copy.

## Opening it with your fingerprint

In Chromium browsers (Chrome, Edge, Brave, Dia) you can reopen the extension with Touch ID or Windows Hello instead of the password.

1. Open the extension with your password and press **Open with your fingerprint next time**, at the bottom of the window.
2. Type your master password and confirm with your fingerprint in the system window.
3. From then on, when Safe is locked, there is a **Use fingerprint** button. **Turn off fingerprint** turns it off.

The button appears only if the computer has a reader set up. If the chip cannot give apps a secret (the WebAuthn PRF extension), Safe says so and you stay on the password. Firefox and Safari have only the password for now.

## Away from home

If your server can only be reached from your home network, away from it the extension works with the encrypted copy it keeps on the computer: it opens, fills, searches, generates and saves. Changes are sent by themselves when the server can be reached again, at home or over the VPN. Without the server you cannot connect it the first time, sign in again after signing out, or receive what you changed on other devices.

## Filling a form

- **From the field**: the Safe keyhole appears in sign-in fields on websites. Click it and pick the item: Safe fills in the username and password.
- **If Safe is locked**: the same menu has **Unlock Safe**. A small window opens where you type your master password or use your fingerprint. If fingerprint is on, the menu has **Unlock with fingerprint**, which asks for your finger at once; if it is not, turn it on there with **Use my fingerprint next time**. If that site has a single item it is filled at once, otherwise the menu opens again. With **Lock it again as soon as I am done** Safe locks by itself after filling or saving, and after 3 minutes anyway. The choice is remembered. The menu also has **Lock Safe**.
- **From the extension window**: the items for that site are at the top. The arrow button fills the page; the others copy the username, password or 2FA code. Unlike the app, the extension does not clear the clipboard by itself: fill instead whenever you can.
- **Search**: in the window you can search all your items, for example when a site has changed its address.

In Chromium browsers some sites make the browser's own suggestions appear over Safe's menu, such as "Use a passkey from another device". To remove them, tick **Hide the browser's passkeys in fields** in the extension window and reload the page. Only the suggestion in the field goes away: the site's button to sign in with a passkey works as before.

Safe only offers an item to a site if the address saved in the item is the same site or one of its subdomains (an item for `google.com` also works on `accounts.google.com`). On a different site, even one with a similar name, the field's menu stays empty: that is the defence against pages imitating a real site. It never fills anything by itself, without a click from you.

## Saving and updating passwords

After you submit a sign-in form, **Save this password in Safe?** appears at the top right. **Save** creates a login item in your personal vault with the site, the username and the password; if the item already existed with another password, the button becomes **Update**. **Choose...** opens the full form. **Not now** closes the offer.

**The full form** is the same one as in the web app, already filled in with site, username and password: choose type, vault, folder (a new one too), icon, tags, notes, 2FA key and extra fields. Only attachments are added later, from the app. You can also open it from **Create an item...** in the field's menu and from the **+** button in the extension window.

**When you change a site's password**, **Use this new password** writes it in the new and confirmation fields, not in the old one. After you submit, Safe asks to update the item that had the old password; if it does not recognise it and there are several items, it lets you choose which one. It never updates by itself: press **Update** once the site has accepted the change. The previous password stays in the item's history.

**When you sign up**, the menu in the password field suggests a new one: **Use this new password** also writes it in the confirmation field, and after you submit, Safe asks to save it. If you submit a sign-up while Safe is locked, the button becomes **Unlock and save**.

## Generating a password

**Generate a password** in the extension window follows the same settings as the app's generator (length, symbols, memorable words). One click copies it.

## Notices

The extension gets the same account notices as your other devices (see [Account notices](uso.md#account-notices)) and shows them as system notifications, for example when someone gets your password wrong.

## Security

- **What it keeps**: the server address and the session in the extension's storage, and an encrypted copy of your items like the web app. The key that opens them lives only in the browser's memory and is gone when Safe locks.
- **The fingerprint**: it is a passkey of the extension, which no site and no other extension can use. After recognising you, the chip gives a secret from which comes the key that opens the encrypted copy of your account key. That copy stays only on this computer and disappears when you sign out, disconnect the device or change all the keys. The server knows nothing about it.
- **Unlocking from a page**: the master password is typed only in a window of the extension, never inside the page, which therefore cannot read it. A page can still draw a fake window: the real one is a separate browser window, which you can move outside the page, and its address starts with the extension's.
- **Waiting passwords**: the one you just submitted stays in memory for 3 minutes at most, waiting for your answer. While Safe is locked this happens only for a sign-up; for an ordinary sign-in nothing is kept.
- **Who it gives passwords to**: the extension window, and a website's page only for that site's items, after a click from you. The script the extension puts into pages only sees the title and username of that site's items, never other sites' items.
- **Lookalike sites**: an item is offered only on sites of the same owner (according to the Public Suffix List, the one browsers use) and, if saved with `https`, never on `http` pages. To use it elsewhere you pick it from the extension window, which shows both addresses and asks for confirmation. Frames from other sites inside a page receive nothing.
- **Pages that trick clicks**: Safe fills only after a real click on a menu that is really visible. If the page covers or hides it, Safe asks for confirmation in a browser window.
- **How it talks to the server**: the session travels in a header (`X-Safe-Sessione`), not in a cookie, and the server accepts it only from an extension or with no `Origin`. An ordinary page can neither add it to its requests nor read the answers.
- **Access to all websites**: it is needed to put the keyhole in the sign-in fields of any site. The extension sends nothing to anyone except your server.

An extension installed by hand does not update itself: when a new version of Safe comes out, update the extension too.
