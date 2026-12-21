# Installation

*[Leggi in italiano](../installazione.md)*

This page takes you from nothing to a working Safe with HTTPS. If you just want to try it on your own computer, the "Quick try on your computer" section below is enough.

## Requirements

- A computer that is always on: a home server, a NAS that runs Docker, a virtual machine. It needs few resources: the container is limited to 512 MB of memory and one CPU.
- Docker with Docker Compose v2 (the `docker compose` command, not the old `docker-compose`). Alternatively Node.js 22.18 or later, see the "Installing without Docker" section.
- Git, to download the code and update it.
- To use it from other devices: a **name** (for example `safe.example.com`) with a **valid HTTPS certificate** and a **reverse proxy**. Outside `localhost`, browsers block encryption, passkeys and offline use if the page is not on HTTPS: Safe itself refuses to start with an `http://` address other than `localhost` or `127.0.0.1`.
- Disk space: the database holds only encrypted data and grows slowly; attachments can take up to 1 GB per vault owner. The daily backups take up to 7 times the size of the database.
- Outbound Internet access from the server, optional: it is only needed to download site icons and to check for breached passwords. Without it, everything else works.

## Quick try on your computer

```sh
git clone https://github.com/mvennarini/Safe.git safe && cd safe
docker compose up -d --build
docker compose logs safe
```

In the logs you will find a line like this (Safe prints it in Italian: "Safe is ready for the first account. Open http://localhost:7233 and enter this code"):

```text
  Safe e' pronto per il primo account.
  Apri http://localhost:7233 e inserisci questo codice: ABCD-EFGH
```

Open `http://localhost:7233` on the same computer, enter the code and create the first account. With `localhost` you do not need HTTPS. It will not work from another device, though: for that, follow the rest of this page.

## Installing with Docker Compose, step by step

### 1. Download the code

```sh
git clone https://github.com/mvennarini/Safe.git safe
cd safe
```

The folder name matters: Docker Compose uses the folder name as the project name, and therefore as the name of the data volume (`safe_safe-data` if the folder is called `safe`).

### 2. Choose the Compose file

There are two in the repository.

| File | When to use it | Data | Port |
|---|---|---|---|
| `docker-compose.yml` | The reverse proxy runs on the same machine, outside Docker or with `host` networking (Caddy installed, system nginx) | Docker volume `safe-data` | `127.0.0.1:7233` (can be changed with `SAFE_BIND`) |
| `docker-compose.proxy.yml` | The reverse proxy is another container (Nginx Proxy Manager, Traefik, Caddy in Docker) | `./data` folder next to the file | No published port: the proxy reaches Safe on the `edge` Docker network |

In both, the container runs read-only (`read_only`), without system capabilities (`cap_drop: ALL`), with `no-new-privileges`, at most 512 MB of memory, 200 processes and one CPU. The user inside is `node` (uid 1000), not root.

### 3. Write the `.env` file

Create a `.env` file in the project folder. With `docker-compose.yml`:

```sh
SAFE_URL=https://safe.example.com
TRUST_PROXY=1
```

With `docker-compose.proxy.yml` only `SAFE_URL` is needed (there `TRUST_PROXY` is already fixed at 1, and without `SAFE_URL` the command stops with the error "scrivi SAFE_URL nel file .env", that is "write SAFE_URL in the .env file"):

```sh
SAFE_URL=https://safe.example.com
```

Rules for `SAFE_URL`:

- It is the **exact** address that you and others will use to open Safe: scheme, name, and port if it is not the standard one. The trailing slash is not needed.
- It must be `https://`, unless the name is `localhost` or `127.0.0.1`.
- Every request that changes something is accepted only if it comes from this exact origin. Opening Safe from another address (the server's IP, a second name) makes operations fail with the error "The address you are using is not the one set in SAFE_URL."
- Passkeys are tied to the name. If you change the name one day, registered passkeys stop working and have to be registered again (password, secret key and 2FA keep working).

### 4. Prepare the network or the folder (only for `docker-compose.proxy.yml`)

The `edge` network must already exist, and the proxy container must be connected to it:

```sh
docker network create edge
```

Create the data folder owned by the container's user, otherwise Docker creates it as root and Safe cannot write to it:

```sh
mkdir -p data
sudo chown 1000:1000 data
sudo chmod 700 data
```

### 5. Build and start

```sh
docker compose up -d --build
# or
docker compose -f docker-compose.proxy.yml up -d --build
```

The first build downloads the dependencies and compiles the app: a few minutes. The final image contains only the server, the compiled app and the production dependencies; npm is removed.

### 6. Read the setup code

```sh
docker compose logs safe
```

As long as no account exists, every time it starts Safe writes an 8-character **setup code** to the logs, in the form `XXXX-XXXX`, made of letters and digits that cannot be confused with each other (no 0, 1, I, O). Whoever knows the code can create the first account, which will be the administrator: this is why the code can only be read by someone with access to the server.

- The code changes at every restart, until the first account exists.
- Type it as it appears, hyphen included; upper and lower case do not matter.
- After 5 wrong codes from the same IP address, Safe makes you wait (15 seconds, then double after each error, up to one hour).
- Once the first account is created, the code is no longer valid and is no longer printed.

You can set the code yourself by writing `SAFE_SETUP_CODE=...` in the `.env` file (at least 8 letters or digits, not counting hyphens and spaces; with fewer, Safe does not start). The Compose files in the repository pass it to the container; if you leave it empty or do not write it, Safe creates a random one.

In most cases you do not need this: the random code in the logs is fine.

### 7. Set up HTTPS and open Safe

Configure the reverse proxy (next section), open `https://safe.example.com`, enter the code and create the first account. The rest is in [Getting started](primi-passi.md).

## HTTPS with a reverse proxy

Safe does not handle certificates: it listens over HTTP on port 7233 and expects a reverse proxy with HTTPS in front of it. Any proxy will do, as long as it:

1. forwards everything (pages and `/api/...`) to Safe, without rewriting paths;
2. passes the `Host` header and the `Origin` header as they arrive from the browser (almost all proxies already do);
3. adds the `X-Forwarded-For` header with the visitor's address;
4. accepts large requests: attachments can be up to 25 MB, and renewing a vault's key up to 24 MB in a single request;
5. does not buffer the `/api/live` connection, which keeps an event stream (Server-Sent Events) open to tell the app that something new has arrived. Safe already sends `X-Accel-Buffering: no`, which nginx respects.

The certificate must be valid for browsers: Let's Encrypt is fine. If the server is not reachable from the Internet (recommended), you can still get a certificate with DNS validation (DNS-01) and a name that points to an address on your home network. A self-signed certificate only works if you install it as trusted on every device, and on phones that is awkward.

### Caddy

Caddy obtains and renews the certificate on its own. With Caddy on the same machine and `docker-compose.yml`:

```text
safe.example.com {
    reverse_proxy 127.0.0.1:7233
}
```

Caddy adds `X-Forwarded-For` and has no default limit on request size. If Caddy is in a container on the `edge` network with `docker-compose.proxy.yml`, use `reverse_proxy safe:7233`.

### Nginx Proxy Manager

1. Use `docker-compose.proxy.yml` and connect the Nginx Proxy Manager container to the `edge` network.
2. Add a Proxy Host: domain `safe.example.com`, scheme `http`, host `safe`, port `7233`.
3. In the SSL tab: request a certificate, turn on "Force SSL" and, if you like, "HSTS Enabled" (Safe sends the HSTS header anyway).
4. In the Advanced tab add:

```nginx
client_max_body_size 30m;
proxy_read_timeout 300s;
proxy_send_timeout 300s;
```

Without `client_max_body_size`, nginx rejects anything over 1 MB: attachments and key renewal for large vaults would fail.

### Traefik

With Traefik in a container on the `edge` network, add the labels to the service in `docker-compose.proxy.yml` (adjust the entrypoint and certresolver names to yours):

```yaml
services:
  safe:
    labels:
      - traefik.enable=true
      - traefik.docker.network=edge
      - traefik.http.routers.safe.rule=Host(`safe.example.com`)
      - traefik.http.routers.safe.entrypoints=websecure
      - traefik.http.routers.safe.tls.certresolver=letsencrypt
      - traefik.http.services.safe.loadbalancer.server.port=7233
```

Traefik adds `X-Forwarded-For` and by default does not limit request size.

### nginx

With nginx on the same machine and `docker-compose.yml`:

```nginx
server {
    listen 443 ssl;
    http2 on;
    server_name safe.example.com;

    ssl_certificate     /etc/letsencrypt/live/safe.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/safe.example.com/privkey.pem;

    client_max_body_size 30m;

    location / {
        proxy_pass http://127.0.0.1:7233;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 300s;
        proxy_send_timeout 300s;
    }
}

server {
    listen 80;
    server_name safe.example.com;
    return 301 https://$host$request_uri;
}
```

## TRUST_PROXY and the Docker network

Safe limits attempts (passwords, 2FA codes, setup code, links) per IP address. Behind a proxy, however, all connections come from the proxy's address. For this reason:

- With `TRUST_PROXY=1` Safe reads the visitor's address from the **last** value of `X-Forwarded-For`, which is the one added by your proxy.
- Even with `TRUST_PROXY=1`, the header is used **only** if the connection comes from a local address: `127.x`, `10.x`, `192.168.x`, `172.16.x`-`172.31.x`, `::1` or a local IPv6 address (`fc00::/7`). Docker networks use addresses in these ranges, so a proxy in a container is fine. If the proxy is on another machine with a public address, the header is ignored.
- With `TRUST_PROXY=0` (the default) the header is always ignored. If Safe still receives `X-Forwarded-For`, it writes once to the logs: "Le richieste arrivano da un proxy ma TRUST_PROXY non e' 1" ("Requests are coming from a proxy but TRUST_PROXY is not 1"). In that situation all visitors look like the same person: someone who gets the password wrong several times makes everyone else wait too.
- Set `TRUST_PROXY=1` only if there really is a proxy of yours in front. If Safe were directly reachable from other devices on the local network, they could write a fake `X-Forwarded-For` and get around the per-address limits.

With `docker-compose.yml` the port is published on `127.0.0.1`: only the machine itself can reach Safe. If the proxy runs on another machine on the network, set `SAFE_BIND` to the address of the right network interface (or `0.0.0.0`) and restrict access to port 7233 with the firewall.

## Environment variables

| Variable | Default | Where it is used | Meaning |
|---|---|---|---|
| `SAFE_URL` | `http://localhost:7233` (required with `docker-compose.proxy.yml`) | Server | Exact address used to open Safe. Outside `localhost` and `127.0.0.1` it must be `https://`, otherwise Safe does not start. It also decides the name passkeys are tied to and the cookie name (`__Host-safe` on HTTPS). |
| `TRUST_PROXY` | `0` (fixed at `1` with `docker-compose.proxy.yml`) | Server | `1` to read the visitor's address from `X-Forwarded-For`, only from proxies on local addresses. |
| `SAFE_BIND` | `127.0.0.1` | Only `docker-compose.yml` | Interface of the machine on which Docker publishes port 7233. |
| `SAFE_SETUP_CODE` | random | Server | Fixed setup code, at least 8 letters or digits. Empty or missing: random, printed in the logs. |
| `SAFE_DATA` | `/data` in the container, `./data` without Docker | Server | Folder with the database, the server key and the backups. |
| `PORT` | `7233` | Server | Port the server listens on. Do not change it in the container: Compose and the health check use 7233. |
| `HOST` | `0.0.0.0` in the container; without Docker `127.0.0.1` if `SAFE_URL` is local and `SAFE_DATA` is not set, otherwise `0.0.0.0` | Server | Address the server listens on. |

The server reads no other variables. No secrets go in the `.env` file: the server key is created on its own in the data folder.

## What happens on first start

1. Safe creates the data folder with permissions `700` and, if missing, the `server.key` file (32 random bytes, permissions `600`). If it finds a `safe.db` but no `server.key`, it stops with "Manca data/server.key: ripristinala dal backup insieme a safe.db." ("data/server.key is missing: restore it from the backup together with safe.db.") instead of creating a new one: without its key an existing database can no longer be used.
2. It creates or updates the database schema (see [Updating](aggiornare.md)).
3. It tightens the permissions of the database, key and backups (files `600`, folders `700`), including those created earlier.
4. It makes the day's backup in `backup/`, if missing.
5. If there is no account, it prints the setup code.
6. It writes `Safe 0.1.0 in ascolto sulla porta 7233 (https://safe.example.com)` ("listening on port 7233").

## Installing without Docker

You need Node.js 22.18 or later: the server uses the `node:sqlite` module and runs the TypeScript files directly.

```sh
git clone https://github.com/mvennarini/Safe.git /opt/safe
cd /opt/safe
npm ci
npm run build
```

`npm ci` also installs the development dependencies, which are needed to build the app. After the build you can remove them with `npm prune --omit=dev`: the server keeps only `@simplewebauthn/server`.

Starting it by hand:

```sh
SAFE_URL=https://safe.example.com TRUST_PROXY=1 SAFE_DATA=/var/lib/safe HOST=127.0.0.1 npm start
```

With systemd, create a dedicated user without a shell, and a service:

```ini
# /etc/systemd/system/safe.service
[Unit]
Description=Safe
After=network-online.target

[Service]
User=safe
Group=safe
WorkingDirectory=/opt/safe
Environment=SAFE_URL=https://safe.example.com
Environment=TRUST_PROXY=1
Environment=SAFE_DATA=/var/lib/safe
Environment=HOST=127.0.0.1
ExecStart=/usr/bin/node --disable-warning=ExperimentalWarning server/main.ts
Restart=on-failure
NoNewPrivileges=true
ProtectSystem=strict
ReadWritePaths=/var/lib/safe
PrivateTmp=true

[Install]
WantedBy=multi-user.target
```

```sh
sudo useradd --system --home /var/lib/safe --shell /usr/sbin/nologin safe
sudo mkdir -p /var/lib/safe && sudo chown safe:safe /var/lib/safe && sudo chmod 700 /var/lib/safe
sudo systemctl daemon-reload
sudo systemctl enable --now safe
sudo journalctl -u safe    # the setup code is here
```

The path to `node` may be different on your system (`which node`).

## Checking that it works

From the server machine:

```sh
curl -s http://127.0.0.1:7233/api/salute
# {"ok":true}
curl -s http://127.0.0.1:7233/api/stato
# {"setup":true,"version":"0.1.0"}   setup is true until the first account exists
docker compose ps
# the STATUS column must say "healthy": Docker queries /api/salute every 30 seconds
```

With `docker-compose.proxy.yml` the port is not published: use `docker compose -f docker-compose.proxy.yml exec safe wget -qO- http://127.0.0.1:7233/api/salute`.

Through the proxy, from another computer:

```sh
curl -sI https://safe.example.com | grep -i -E 'strict-transport|content-security'
```

`Strict-Transport-Security` and `Content-Security-Policy` must appear. Finally, open the address from your phone: if you see the "Create your vault" screen (before the first account) or "Sign in to Safe", the whole path works.

## Home network and VPN, or the Internet

The most important security choice is not in Safe's configuration but in **who can reach it**.

**Recommended: home network and VPN only.** The name points to an address on the local network; from outside you connect with a VPN (WireGuard, Tailscale, your router's VPN). This way the server is not exposed to everyone on the Internet, and the app on your phone keeps working offline when you are out without the VPN: you can see and edit your passwords, which sync when you are back.

**Exposed to the Internet: only if you really need it.** It works, but any flaw in the server or the system becomes reachable by anyone. It is the most delicate case because Safe is a web app: whoever takes control of the server can serve a modified version of the app that steals your password as you type it (explained in [Security](sicurezza.md)). If you expose it: keep the system, Docker, the proxy and Safe up to date; do not publish other ports; consider an address filter or an access check in front of the proxy (for example a client certificate or protected access in front of Safe).

In both cases Safe already has its own defences: growing waits after wrong attempts, mandatory 2FA, security headers (strict CSP with Trusted Types, HSTS, no framing of the page), pages kept out of search engines (`X-Robots-Tag: noindex, nofollow`).

## After installation

- Save a copy of `server.key` off the server right away: see [Backup and restore](copie-e-ripristino.md).
- Create the first account: [Getting started](primi-passi.md).
- If something goes wrong: [Troubleshooting](risoluzione-problemi.md).
