# Backup and restore

*[Leggi in italiano](../copie-e-ripristino.md)*

Three different things:

- **server backups** (the database and `server.key`), which the person running the installation needs if the machine breaks;
- **rebuilding from a device**, for when there is no server backup;
- **export** from the app, which each person can do for their own items.

## What is in the data folder

In the container the folder is `/data` (variable `SAFE_DATA`). With `docker-compose.yml` it lives in the Docker volume `safe-data`; with `docker-compose.proxy.yml` it is the `data/` folder next to the compose file; without Docker it is `data/` inside the repository, unless `SAFE_DATA` says otherwise.

| File | What it is | Needed to restore |
|---|---|---|
| `safe.db` | The SQLite database: people, encrypted blocks, attachments, logs, sessions, activity log | Yes |
| `safe.db-wal`, `safe.db-shm` | SQLite working files while Safe is running | No, if you copy from a consistent backup (see below) |
| `server.key` | 32 random bytes created at first startup, in base64 | **Yes, together with any copy of the database** |
| `backup/safe-AAAA-MM-GG.db` | The automatic daily backups | They are the backups |

Everything is readable only by the user running Safe: files `600`, folders `700`. In the container that user is `node`, with uid 1000.

## The server key

`server.key` encrypts people's 2FA secrets and signs sign-in proofs, backup codes and links. **Without it a database is useless**: nobody could sign in any more, because the server would no longer recognize the passwords. Safe refuses to start if it finds `safe.db` without `server.key` ("Manca data/server.key: ripristinala dal backup insieme a safe.db.") instead of creating a new one.

The key is **not included in the automatic backups**, on purpose. Save it once, separately:

- in a different place from where the database backups go (for example in a different password manager, or printed in an envelope);
- it never changes: saving it once is enough.

Why separately: someone who steals only the database backups does not even get the 2FA secrets. Someone who steals both gets the 2FA secrets, but the data stays locked behind each person's password and secret key. See [Security](sicurezza.md).

To read it, with `docker-compose.yml`:

```bash
docker compose exec safe cat /data/server.key
```

With `docker-compose.proxy.yml` or without Docker it is in `data/server.key`, readable by root or by the user with uid 1000.

## Automatic backups

Safe makes a consistent copy of the database on its own:

- at startup and then, checking every hour, once a day (the date is in UTC);
- with `VACUUM INTO`, which produces a complete, compact database without having to stop Safe;
- in the `backup/` folder inside the data folder, named `safe-AAAA-MM-GG.db`;
- keeping the last 7; older ones are deleted.

If the backup fails (a full disk, for example) the log says "Backup non riuscito" and Safe keeps working.

The backups contain the same encrypted blocks as the database. Deleted information (an item, an attachment, a link) stays in the backups for up to 7 days.

**The automatic backups are on the same disk as the database.** They protect against a mistake or a damaged database, not against a broken disk or a lost machine. Copy them elsewhere.

## Copying backups off the machine

Just copy the most recent file in `backup/`: it is a complete, consistent database. Do not copy `safe.db` while Safe is running: you might get a file in the middle of a write.

With `docker-compose.proxy.yml` (the `data/` folder next to the compose file), for example with rsync to another machine, every night:

```bash
# /etc/cron.d/safe-copie  (runs as root, which can read data/)
30 3 * * * root rsync -a --delete /opt/safe/data/backup/ copie@nas.example.com:/copie/safe/
```

Or with restic, which encrypts and keeps a history:

```bash
export RESTIC_REPOSITORY=sftp:copie@nas.example.com:/copie/restic-safe
export RESTIC_PASSWORD_FILE=/root/.restic-safe   # the restic password, not the Safe one
restic backup /opt/safe/data/backup
restic forget --keep-daily 14 --keep-weekly 8 --keep-monthly 12 --prune
```

With `docker-compose.yml` the data is in a Docker volume. The real name is prefixed with the project name (usually `safe_safe-data`, check with `docker volume ls`). You can copy the backups out with:

```bash
docker compose cp safe:/data/backup ./copie-safe
```

or read the volume directly from `/var/lib/docker/volumes/<nome>/_data/backup` as root.

`/opt/safe`, `nas.example.com` and the other paths are examples: use your own. The backups are encrypted, but keep them in a place only you can access anyway.

Trying a restore now and then, on another machine or in a test folder, is the only way to know that the backups work.

## Restoring the server

You need a copy of the database (`safe-AAAA-MM-GG.db`) and **the same** `server.key`.

### With docker-compose.proxy.yml (data/ folder)

```bash
cd /opt/safe
docker compose -f docker-compose.proxy.yml down

# keep the current state aside, just in case
sudo mv data data.prima-del-ripristino

sudo mkdir -p data/backup
sudo cp /percorso/della/copia/safe-2026-12-20.db data/safe.db
sudo cp /percorso/sicuro/server.key data/server.key
sudo chown -R 1000:1000 data
sudo chmod 700 data data/backup
sudo chmod 600 data/safe.db data/server.key

docker compose -f docker-compose.proxy.yml up -d
docker compose -f docker-compose.proxy.yml logs -f
```

Do not put another database's `safe.db-wal` or `safe.db-shm` files next to `safe.db`: they only belong with their own database.

### With docker-compose.yml (Docker volume)

```bash
docker compose down
# a temporary container mounts the volume and copies the files into it
docker run --rm -v safe_safe-data:/data -v /percorso/della/copia:/copia:ro alpine sh -c '
  rm -f /data/safe.db /data/safe.db-wal /data/safe.db-shm &&
  cp /copia/safe-2026-12-20.db /data/safe.db &&
  cp /copia/server.key /data/server.key &&
  chown 1000:1000 /data/safe.db /data/server.key &&
  chmod 600 /data/safe.db /data/server.key'
docker compose up -d
```

Here `/percorso/della/copia` must contain both the database backup and `server.key`. Replace `safe_safe-data` with the real name of the volume.

### Without Docker

Stop the service, put the backup in `data/safe.db` and the key in `data/server.key` (removing any old `-wal` and `-shm` files), owned by the user running Safe with permissions `600`, then restart.

### What happens after a restore

The database has gone back a few hours or days, but people's devices are further ahead. Safe handles this on its own:

- at every startup the server opens a new **epoch**. A device that comes back says how far it had got; if that point no longer exists, it understands that there has been a restore;
- the device reloads everything and **sends back the items the server no longer has**, including those created after the backup;
- an item changed on both sides is kept in two copies, one with "(conflicting copy)" in its name;
- for three days the app shows a warning ("the server went back to an earlier copy..."). If nobody restored anything, this is an alarm: see [Security](sicurezza.md);
- if a vault no longer exists on the server (created after the backup), its items are copied back into the Personal vault of whoever owned it, who can recreate it and share it again. In travel mode this does not happen: a missing vault is treated as hidden;
- if the members of a shared vault had changed after the backup, the signed log on the server and the one remembered by the devices no longer match: the devices report it and keep their own version, readable. Create a new vault with the same people and move the items into it.

This is why it is best for people's devices to connect soon after a restore: they are the ones that bring back recent changes.

What does not come back: accounts, invites, password changes, passkeys, vaults and shares created after the backup (items do, as described above), attachments uploaded after the backup, links created after the backup. Anyone who changed their password after the backup signs in with the old one.

### Moving Safe to another machine

It is a restore: copy a consistent database (the latest backup in `backup/`, or stop Safe and copy `safe.db`) and `server.key` to the new machine, with the same permissions. If the address (`SAFE_URL`) stays the same, nothing changes for the people. If it changes, passkeys tied to the old address stop working and the installed app has to be reinstalled from the new address: see [Troubleshooting](risoluzione-problemi.md).

## Rebuilding the server from a device

This is the way when the server broke and **there is no backup of it**, or `server.key` is missing. Every connected device keeps items and attachments, encrypted: from one of them everything can be loaded onto an empty server.

1. Do not sign out of Safe on the device and do not clear the site's or the app's data: that copy is what you need.
2. Start an empty Safe **at the same address**: the browser ties the copy to the address. In the phone and computer apps the address can also be changed.
3. Open Safe and unlock it: the app tells you that the server is empty. Go to Settings, Your data, "Rebuild".
4. Enter the setup code, which is in the new server's log (`docker compose logs safe`), and your master password.
5. Scan the new 2FA code and save the new sheet. Safe then uploads items, folders, vaults and attachments. If you close it halfway, it resumes where it stopped.

**What changes.** It is a new account with the same email and password: the secret key, 2FA code, backup codes and recovery kit are different, and the old sheet is no longer valid. Passkeys for signing in to Safe have to be added again; those for websites, stored in items, are kept.

**Other people.** You send them an invite from the new server. They should not open it as a link: they paste it in Settings, Your data, "Rebuild" on their own device, so their items come back too. Shared vaults are recreated by whoever owned them, who then invites people again; someone who was only a member uploads their own, with "(copy)" in the name.

**Your other devices** still have the old account: once the rebuild is finished and you have checked that everything is there, sign out and back in with the new sheet.

**What does not come back:** attachments the device had not downloaded yet (Safe lists them before starting), time-limited links, the activity log, vaults hidden by travel mode.

It does not replace server backups. Deletions sync: an item deleted by mistake disappears from the devices too, while yesterday's backup still has it.

## Exporting from the app

Each person can export the items they can see: Settings, Your data, "Export".

- You choose a password just for the file (same rules as the master password: at least 12 characters and hard enough to guess) and confirm with your own password.
- Safe downloads `safe-AAAA-MM-GG.safe`: a JSON file encrypted with AES-256-GCM, with a key derived from that password with Argon2id (128 MiB, 4 passes). The format is in [Encryption](crittografia.md).
- It contains **all items of all the vaults you can see**, including those in the trash, with the name of the vault they came from, the password history and the 2FA keys.
- **It does not contain the content of attachments.** Download them separately if you need them.
- To open it you only need the file's password: no secret key. Choose a strong one and keep the file in a safe place.

Importing again: Settings, Your data, "Import", choose the `.safe` file and type its password. All the items go into the vault you choose (among those you can write to), without the split by original vault; items already present (same type, name, username and password, and nothing new in the rest) are skipped. Items in the trash do not count.

Export does not replace server backups: it is for you, to have your items even without the server, or to move them to another Safe. There is no plain-text export: if you want to switch to another program, today you have to do it item by item.
