# Updating

*[Leggi in italiano](../aggiornare.md)*

Safe is updated by rebuilding the image from the new code. The data lives outside the container (the `safe-data` volume or the `data/` folder) and is not touched; the database adapts to the new version on its own.

## Before updating

1. **Read what's new** in the repository (commits and release notes): an important change is announced there.
2. **Make a backup**: the latest automatic backup in `backup/` is fine if it is from today; otherwise copy the data folder separately while Safe is stopped. See [Backup and restore](copie-e-ripristino.md).
3. **Check that `server.key` is in a safe place.** It does not change with updates, but without it a backup is useless.

## Updating with Docker

In the folder where you cloned Safe:

```bash
git pull
docker compose up -d --build
```

With the proxy:

```bash
git pull
docker compose -f docker-compose.proxy.yml up -d --build
```

Docker rebuilds the image (it builds the web app and removes the development tools) and restarts the container. The service is down for a few seconds. To also pull the updated Node base image, add `--pull` to the build:

```bash
docker compose build --pull && docker compose up -d
```

Do this from time to time even when Safe has no new release: the `node:24-alpine` image receives security fixes.

Check that it is running again:

```bash
docker compose ps          # the status should become "healthy"
docker compose logs --tail 20 safe
curl -s https://safe.example.com/api/stato
```

The last line answers with the version, for example `{"setup":false,"version":"0.1.0"}`.

## Updating without Docker

```bash
git pull
npm ci
npm run build
sudo systemctl restart safe
```

You need Node 22.18 or later.

## What happens to the database

The database schema has a version number (`PRAGMA user_version`). At startup Safe applies the missing changes in order, each one in a transaction: you do not have to run anything by hand. A change is never left half done: it is applied in full or not at all.

If the database is from a **newer** version than the code (you went back to older code after an update that changed the schema), Safe refuses to start with "Il database e' di una versione piu' nuova di Safe." ("The database is from a newer version of Safe.") instead of risking damage to it.

## The app in browsers and on phones

The web app is stored on devices so that it also works offline. After a server update:

- devices check for a new version when they open Safe and then every hour;
- once they have downloaded it, **"New version: update"** appears at the bottom left. Pressing it switches the app to the new version and reloads the page. The reload does not lock Safe, as long as it happens within the auto-lock time;
- anyone who does not press the button moves to the new version the next time all Safe tabs and apps have been closed. From 0.1.5 this also happens when Safe opens locked, if it is the only window.

Passwords and the local copy are not touched: the app cache holds only the app's files, never data.

The encrypted data formats have a version number: a new version of Safe reads the old ones. An old version of the app, on the other hand, might not recognise an item written by a newer one: in that case it locks for safety ("Safe locked itself for safety") instead of showing wrong data. Just press **Reload**, which from 0.1.5 switches to the new version (see [Troubleshooting](risoluzione-problemi.md)).

## Updating the apps

The Mac, Windows and Android apps (from 0.1.4) tell you when a new version is out; those up to 0.1.3 do not. To update:

1. press **Download** in the notice, or open the [releases page](https://github.com/mvennarini/Safe/releases/latest);
2. download the same kind of file you had installed;
3. close Safe and install over it: your items stay where they are. With the portable Windows version, replace the program's folder.

It is a good idea to make an [export](uso.md#exporting) before updating. The notice is turned off in **Settings > Behaviour > Updates**; what is asked and of whom is in [Security](sicurezza.md#new-versions-of-the-apps). A browser extension installed by hand does not tell you: update it the way you installed it.

## Rolling back

If a new version causes problems:

1. Go back to the previous code: `git log --oneline` to find the commit, then `git checkout <commit>`.
2. Rebuild: `docker compose up -d --build`.
3. If Safe does not start and says "Il database e' di una versione piu' nuova di Safe.", the update had changed the schema: restore the backup made before updating, with the same `server.key` (see [Backup and restore](copie-e-ripristino.md)). Changes made in the meantime come back from people's devices, as after any restore.

Once the problem is solved, go back to the main branch with `git checkout main` and update again.

## Publishing from another computer

The repository contains `scripts/pubblica.sh`, for people who change Safe on their own computer and publish it to a server running `docker-compose.proxy.yml`:

```bash
scripts/pubblica.sh utente@server.esempio.it /opt/safe
```

The script runs the tests and the build locally, copies the code with rsync (without `data/`, `.env`, `node_modules`, `dist` and `.git`), then rebuilds and restarts the container on the server, waiting until it is healthy. As a safety measure, the destination folder must end in `/safe` and must already contain a Safe installation: rsync with `--delete` removes whatever is not present locally.

## Updating everything else

Safe is only as secure as the machine it runs on. Also keep these up to date:

- the server's operating system (preferably with automatic security updates);
- Docker;
- the reverse proxy (Caddy, Nginx, Traefik...) and its certificates;
- the browsers on the devices you use Safe from.
