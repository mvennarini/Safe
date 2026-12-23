# Troubleshooting

*[Leggi in italiano](../risoluzione-problemi.md)*

The most common problems, with the message you see and what to do. To see what the server says:

```bash
docker compose logs --tail 50 safe
# with the proxy:
docker compose -f docker-compose.proxy.yml logs --tail 50 safe
```

## The server does not start

### "SAFE_URL=...: fuori da localhost serve https" (outside localhost you need https)

`SAFE_URL` is an `http://` address other than `localhost` or `127.0.0.1`. Safe refuses to start, because outside HTTPS browsers block encryption (WebCrypto), passkeys and offline use: the app would not work anyway.

Solution: put a reverse proxy with a valid certificate in front of Safe and write in `SAFE_URL` the `https://` address you open it with (see [Installation](installazione.md)). There is no way to use Safe over HTTP on a network address, and you should not look for one.

### "scrivi SAFE_URL nel file .env" (write SAFE_URL in the .env file)

You are using `docker-compose.proxy.yml` without `SAFE_URL`. Create the `.env` file next to the compose file:

```bash
SAFE_URL=https://safe.example.com
```

### "Manca data/server.key: ripristinala dal backup insieme a safe.db." (data/server.key is missing: restore it from the backup together with safe.db)

There is a database but not the server key: you probably copied only `safe.db`. Put the original `server.key` back next to the database. Without it that database cannot be used: nobody would be able to sign in any more. See [Backup and restore](copie-e-ripristino.md).

### "data/server.key non e' valida." (data/server.key is not valid)

The file is there but does not contain 32 bytes in base64: it has been modified or truncated. Put the original back.

### "Il database e' di una versione piu' nuova di Safe." (the database is from a newer version of Safe)

The code is older than the database: usually after going back to an earlier version of the code. Update the code, or restore a backup made before the update (see [Updating](aggiornare.md)).

### "SAFE_SETUP_CODE troppo corto" (SAFE_SETUP_CODE too short)

The setup code you chose has fewer than 8 letters or digits. Make it longer, or remove the variable and let Safe create one.

### Permission errors on the data folder

With `docker-compose.proxy.yml` the data lives in `./data`, mounted into the container. The process runs as the `node` user (uid 1000): if the folder belongs to root, it cannot write to it.

```bash
sudo chown -R 1000:1000 data
sudo chmod 700 data
```

The log may also show "Permessi di ... non stretti" (permissions of ... not restricted): Safe could not restrict the permissions of a file. It works anyway, but fix the owner as above.

### "Interfaccia non trovata: esegui npm run build." (interface not found: run npm run build)

Without Docker, the built app in `dist/` is missing. Run `npm run build`. With Docker this does not happen: building the image also builds the app.

### The container stays "unhealthy"

The health check calls `http://127.0.0.1:7233/api/salute` inside the container every 30 seconds. Look at the log: it is usually one of the errors above, or a full disk.

## The first account

### I cannot find the setup code

It is in the log, on the line "Safe e' pronto per il primo account" (Safe is ready for the first account). There is a new code at every restart, until the first account exists.

```bash
docker compose logs safe | grep -A1 "primo account"
```

If you put `SAFE_SETUP_CODE` in the `.env` file but the log shows a different code, the container was created before you added it: recreate it with `docker compose up -d --force-recreate`, or use the code from the log. If you use your own Compose file, check that it passes the variable (see [Installation](installazione.md)).

### "Wrong or already used code." when creating the first account

Type it as it appears, including the hyphen (`ABCD-EFGH`); upper or lower case does not matter. After 5 wrong attempts Safe makes you wait. If the server has restarted in the meantime, the code has changed.

## In the browser

### "The address you are using is not the one set in SAFE_URL."

The server accepts changes only from the exact address written in `SAFE_URL` (scheme, name and port). This happens if you open Safe from another name (the IP instead of the name, an alias, a different port) or if the proxy rewrites the `Origin` header. Open Safe from the `SAFE_URL` address, or fix `SAFE_URL` and restart.

### "The server is not responding. Check your network or VPN and try again."

The device cannot reach the server. If Safe is only on your home network, outside the home you need the VPN. Meanwhile Safe works offline: you can read and edit, and the changes are sent later.

### The page is blank, or passkeys and encryption do not work

Check that the address is `https://` with a valid certificate (no browser warning). Safe uses WebCrypto and passkeys, which browsers enable only in a secure context. If you use a proxy, check that it does not remove or change the security headers (`Content-Security-Policy` in particular).

### Safe creates the passkey but the website does not show it

This happens on a Mac with Chrome, Dia, Edge and other Chromium-based browsers up to version 0.1.10: Safe asks for your fingerprint and saves the passkey, but the browser discards it before handing it to the website. Update Safe to 0.1.11 or later and create the passkey again from the website's security settings, choosing the same item: the one the website does not know is replaced.

### "Safe has a passkey for the site, but it is not among the ones requested now"

The passkey is there, but the website or the browser asked for other ones. Open Safe, unlock it and try again: this gives the system the updated list of passkeys. If that is not enough, the website may be making it wait: Google, for example, applies a security delay to new passkeys (up to 7 days) before using them to confirm your identity. To skip it, open the passkeys of your Google account, press **Approve** next to the new one and confirm with a passkey or security key you already had. If you removed it from the website, create a new one. Do not delete your old passkeys until you have signed in at least once with the one in Safe.

### The website rejects the passkey, and Safe has two identical ones

If you create a second passkey for the same account in a different item, the first one stays in Safe but the website may no longer recognise it. In **Passwords** use the **With a passkey** filter, open that website's items and check the day and time they were created: move the older one to the trash, keep Safe open for a few seconds and try again. If it was the good one, restore it from the trash. From 0.1.11 Safe suggests first the item that already has a passkey for that account, and there the new one replaces the old one.

### "Open Safe and unlock your vault once" even though it is already unlocked

The list AutoFill needs is not there yet. This happens right after installing or updating the app, when the system has not picked up its extension again. From 0.1.11 Safe tries again on its own for a few minutes, as long as it stays open and unlocked; if you do not want to wait, lock and unlock Safe. If it keeps happening, check that Safe is turned on under AutoFill & Passwords in the system settings.

### Passkeys stop working after changing the address

A passkey is tied to the name of the site it was created on: with a different address the browser does not offer it, or Safe answers "This Safe does not recognise the passkey." Sign in with password, secret key and 2FA code, remove the old passkeys in Settings and create new ones. The installed app also has to be reinstalled from the new address, and devices will have to sign in again: the local copy is tied to the old address.

### "Too many attempts. Try again in N seconds."

Too many wrong passwords, codes or confirmations. The wait doubles with each error, up to one hour, and it still applies after a server restart. The count resets after a successful sign-in or after 24 hours without errors. See [Security](sicurezza.md).

If everyone keeps locking each other out even with few mistakes, `TRUST_PROXY` is probably not `1` behind a proxy: the server sees everyone with the same address. The log shows "Le richieste arrivano da un proxy ma TRUST_PROXY non e' 1" (requests come from a proxy but TRUST_PROXY is not 1).

### "Wrong password or secret key."

Check the master password (upper case, keyboard layout). On a new device check the secret key: 56 characters, hyphens do not matter, `O` counts as `0`, and `I` and `L` count as `1`. If the password is really lost: recovery kit, or an assisted reset by an administrator (see [Administration](amministrazione.md)).

### "Wrong or already used code."

Each 2FA code works once: wait for the next one. If it happens every time, the phone's clock is wrong (set it to automatic) or the server's clock is (check clock synchronisation, for example with `timedatectl`). Safe accepts the current code, the previous one and the next one.

### I lost the phone with the 2FA app

Sign in with a backup code instead of the 6-digit code, then go to Settings, "Change app". On a device that is already connected you do not even need it: unlocking only asks for the password. A passkey that opens Safe by itself also lets you in.

### "You need to sign in again." / "Your session has ended"

The session has expired (30 days without connecting, or 90 days since sign-in) or the password was changed from another device. You can keep working offline; to sync, sign in again with password and 2FA code (or a passkey). Queued changes are not lost.

### The device erased everything and asks me to sign in from scratch

It was disconnected from Settings, Devices, or the account was suspended, reset by an administrator or recovered with the kit. This is the intended behaviour. Changes from that device that had not been sent yet are lost.

### "The vault is updating. Try again shortly." / changes are not sent

Someone left the vault and its key has not been renewed yet. A vault owner's app does this by itself on the first sync: an owner just needs to open Safe online. Changes stay in the queue and are sent afterwards. See [Sharing](condivisione.md).

### Items with "(conflicting copy)" in their name appear

The same item was changed in two places before they synced. Compare the two, keep the right one, move the other to the trash.

### Items with "(recovered)" in their name appear

You had pending changes for a vault you can no longer write to (you were removed, you were moved to "Read only", the vault was deleted), or for an item that has meanwhile disappeared from the server. Safe saved them as a new item instead of losing them: in Personal if the vault is no longer yours, otherwise in the same vault.

### "The server went back to an earlier copy"

The server was restored from a backup. If the administrator did it, this is normal: devices send back the missing items. If nobody restored anything, report it: a server that claims a fake restore can make deleted items reappear.

### "...'s key has changed"

A person's public key is no longer the one your Safe remembered. This can be legitimate (account reset and recreated) or a tampered server. Compare the safety number with the person, over the phone or in person, before accepting. See [Sharing](condivisione.md).

### "The server's recovery key has changed. Tell the administrator."

The server shows a recovery key different from the one seen on the first day. This does not happen in normal use: tell whoever runs the server.

### "Safe locked itself for safety"

The app found data it does not recognise. Usually the browser still holds an old copy of Safe, and the data was written by a newer version. Your items are where you left them.

Press **Reload**: from 0.1.5 the button looks for the new version and switches to it. Up to 0.1.4 it reopened the old copy, and the error came back at every unlock. In that case reload the page bypassing the copy: Cmd+Shift+R on a Mac, Ctrl+Shift+R on Windows and Linux. Then close all Safe tabs and open it again, so that it moves to the new version.

### I do not see the "New version: update" button after an update

The check happens when the app opens and then every hour. Reload the page, or close all Safe tabs and apps and open them again.

### The breached password check says the service is not responding

The server cannot reach Have I Been Pwned: check that the server can reach the Internet over HTTPS. Site icons depend on the same thing. The rest of Safe works without it.

## Behind the proxy

### Large attachments do not upload ("Content too large." or a 413 error from the proxy)

The proxy has a lower request body limit than Safe's (25 MB per file, 24 MB for renewing a key). In Nginx: `client_max_body_size 30m;`. In Nginx Proxy Manager: the same line in the host's advanced configuration.

### Other people's changes only arrive after a reload

The notification stream (`/api/live`, Server-Sent Events) is being held back by the proxy. Safe already asks Nginx not to buffer it; with other proxies, turn off buffering for that path and raise the read timeouts above 25 seconds. It works anyway: sync also happens when the app opens and on every change.

### The IP addresses in the activity log are all the same

`TRUST_PROXY` is not `1`, or the proxy does not send `X-Forwarded-For`. Safe reads that header only if the request comes from a private address (internal network, loopback). See [Installation](installazione.md).

## Frequently asked questions

**Can I recover my data if I have lost both the master password and the kit?**
Only with an assisted reset by an administrator, using your 2FA code or a backup code. If you do not have that either, no: nobody can, not even whoever runs the server.

**Can the administrator read my passwords?**
Not from the app. However, someone who controls both the server and an administrator account has the tools to open an account's key. See [Security](sicurezza.md).

**Can I use Safe without HTTPS at home?**
Only on `localhost`, to try it out. On a network you need HTTPS with a certificate your devices recognise.

**Does Safe fill in website forms by itself?**
With the browser extension yes, after you click the keyhole in the field or in the extension window: see [The browser extension](estensione.md). Without the extension you copy and paste, helped by quick search (Cmd+K or Ctrl+K) and automatic clipboard clearing.

**The extension does not offer the item on a site.**
Safe only offers it if the address saved in the item belongs to the same owner as the site: `login.example.com` works for `example.com`, but `anna.github.io` does not work for `luke.github.io`, which belongs to someone else. An item saved with `https` is not offered on an `http` page: if the site really is `http` only (a device at home), write the address with `http://` in the item. Open the item and add the address where you sign in; meanwhile you can search for it in the extension window, which asks for confirmation before filling it on another site.

**Is there an app for iPhone or Android?**
Yes, and for Mac and Windows too: see [The iPhone and iPad app](app-iphone.md), [The Android app](app-android.md), [The Mac app](app-mac.md) and [The Windows app](app-windows.md). Otherwise Safe installs as a web app from the browser (see [Getting started](primi-passi.md)) and also works offline.

**The Mac app does not open.**
If macOS says the developer cannot be verified, open it with a right-click and then **Open**: builds made from the source code are not notarized. If it opens but says the internal server does not start, the reason is written in `~/Library/Logs/Safe/server.log`.

**On the other Mac I do not see the items from the folder.**
Check in **Settings > Sync** that both Macs use the same folder and that the service (iCloud, Google Drive) has finished downloading it. Safe checks the folder every 30 seconds and on every change.

**On my second device Safe asks me to create the vault, but I already have one.**
Do not create another: either the folder is not the right one, or it has not fully arrived. The folder you choose must hold `safe.json`, a file inside `persona` and one inside `casseforti`.

- If the folders are there but empty, the files are stuck on the other device. On a phone, open the service's app (Google Drive, Dropbox...) and check that it does not upload over Wi-Fi only and that there is space left.
- If all the files are there, you chose another folder: press **Change folder**.

Meanwhile do not uninstall Safe from the device where the vault opens: until the files have arrived, the only copy is there.

**Safe is slow on my phone.**
Since 0.1.13 the backgrounds on phones are still and have no blur, and on Android the synced folder is read without stopping the app. If it is still slow, update **Android System WebView** and Chrome from the Play Store.

**Can I use the API from a script?**
It is not supported: the API serves the app and may change. See [Architecture](architettura.md).

## Reporting a problem

An ordinary bug: an issue on the GitHub repository, with the version, browser, what you did and what happened (without personal data or passwords). A security vulnerability: never in public, see [Security](sicurezza.md).
