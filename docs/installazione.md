# Installazione

*[Read in English](en/installazione.md)*

Questa pagina porta da zero a un Safe funzionante con HTTPS. Se vuoi solo provarlo sul tuo computer, basta la sezione "Prova veloce sul tuo computer" qui sotto.

## Requisiti

- Un computer sempre acceso: un server di casa, un NAS che esegue Docker, una macchina virtuale. Bastano poche risorse: il contenitore ha un limite di 512 MB di memoria e di una CPU.
- Docker con Docker Compose v2 (il comando `docker compose`, non il vecchio `docker-compose`). In alternativa Node.js 22.18 o successivo, vedi la sezione "Installazione senza Docker".
- Git, per scaricare il codice e aggiornarlo.
- Per usarlo da altri dispositivi: un **nome** (per esempio `safe.esempio.it`) con un **certificato HTTPS valido** e un **reverse proxy**. Fuori da `localhost` i browser bloccano cifratura, passkey e uso offline se la pagina non è in HTTPS: Safe stesso si rifiuta di partire con un indirizzo `http://` che non sia `localhost` o `127.0.0.1`.
- Spazio su disco: il database contiene solo dati cifrati e cresce poco; gli allegati possono arrivare fino a 1 GB per proprietario di casseforti. Le copie giornaliere occupano fino a 7 volte il database.
- Accesso a Internet in uscita dal server, facoltativo: serve solo per scaricare le icone dei siti e per il controllo delle password violate. Senza, il resto funziona.

## Prova veloce sul tuo computer

```sh
git clone https://github.com/mvennarini/Safe.git safe && cd safe
docker compose up -d --build
docker compose logs safe
```

Nei log trovi una riga come questa:

```text
  Safe e' pronto per il primo account.
  Apri http://localhost:7233 e inserisci questo codice: ABCD-EFGH
```

Apri `http://localhost:7233` sullo stesso computer, inserisci il codice e crea il primo account. Con `localhost` HTTPS non serve. Da un altro dispositivo invece non funzionerà: per quello segui il resto della pagina.

## Installazione con Docker Compose, passo passo

### 1. Scarica il codice

```sh
git clone https://github.com/mvennarini/Safe.git safe
cd safe
```

Il nome della cartella conta: Docker Compose usa il nome della cartella come nome del progetto, e quindi del volume dei dati (`safe_safe-data` se la cartella si chiama `safe`).

### 2. Scegli il file Compose

Nel repository ce ne sono due.

| File | Quando usarlo | Dati | Porta |
|---|---|---|---|
| `docker-compose.yml` | Il reverse proxy gira sulla stessa macchina, fuori da Docker o con rete `host` (Caddy installato, nginx di sistema) | Volume Docker `safe-data` | `127.0.0.1:7233` (cambiabile con `SAFE_BIND`) |
| `docker-compose.proxy.yml` | Il reverse proxy è un altro contenitore (Nginx Proxy Manager, Traefik, Caddy in Docker) | Cartella `./data` accanto al file | Nessuna porta pubblicata: il proxy raggiunge Safe nella rete Docker `edge` |

In entrambi il contenitore gira in sola lettura (`read_only`), senza capacità di sistema (`cap_drop: ALL`), con `no-new-privileges`, al massimo 512 MB di memoria, 200 processi e una CPU. L'utente interno è `node` (uid 1000), non root.

### 3. Scrivi il file `.env`

Nella cartella del progetto crea un file `.env`. Con il file `docker-compose.yml`:

```sh
SAFE_URL=https://safe.esempio.it
TRUST_PROXY=1
```

Con il file `docker-compose.proxy.yml` serve solo `SAFE_URL` (lì `TRUST_PROXY` è già fisso a 1 e senza `SAFE_URL` il comando si ferma con l'errore "scrivi SAFE_URL nel file .env"):

```sh
SAFE_URL=https://safe.esempio.it
```

Regole per `SAFE_URL`:

- È l'indirizzo **esatto** con cui tu e gli altri aprirete Safe: schema, nome e porta se non è quella standard. La barra finale non serve.
- Deve essere `https://`, a meno che il nome sia `localhost` o `127.0.0.1`.
- Ogni richiesta che modifica qualcosa viene accettata solo se arriva da questa origine esatta. Aprire Safe da un altro indirizzo (l'IP del server, un secondo nome) fa fallire le operazioni con l'errore "L'indirizzo che stai usando non è quello configurato in SAFE_URL".
- Le passkey sono legate al nome. Se un giorno cambi nome, le passkey registrate smettono di funzionare e vanno registrate di nuovo (password, chiave segreta e 2FA invece continuano a valere).

### 4. Prepara la rete o la cartella (solo per `docker-compose.proxy.yml`)

La rete `edge` deve esistere già, e il contenitore del proxy deve esserci collegato:

```sh
docker network create edge
```

Crea la cartella dei dati di proprietà dell'utente del contenitore, altrimenti Docker la crea di root e Safe non può scriverci:

```sh
mkdir -p data
sudo chown 1000:1000 data
sudo chmod 700 data
```

### 5. Costruisci e avvia

```sh
docker compose up -d --build
# oppure
docker compose -f docker-compose.proxy.yml up -d --build
```

La prima costruzione scarica le dipendenze e compila l'app: qualche minuto. L'immagine finale contiene solo il server, l'app compilata e le dipendenze di produzione; npm viene tolto.

### 6. Leggi il codice di avvio

```sh
docker compose logs safe
```

Finché non esiste nessun account, a ogni avvio Safe scrive nei log un **codice di avvio** di 8 caratteri, nella forma `XXXX-XXXX`, fatto di lettere e cifre che non si confondono (niente 0, 1, I, O). Chi conosce il codice può creare il primo account, che sarà l'amministratore: per questo il codice si legge solo da chi ha accesso al server.

- Il codice cambia a ogni riavvio, finché il primo account non c'è.
- Scrivilo come appare, trattino compreso; maiuscole e minuscole sono indifferenti.
- Dopo 5 codici sbagliati dallo stesso indirizzo IP Safe fa aspettare (15 secondi, poi il doppio a ogni errore, fino a un'ora).
- Dopo la creazione del primo account il codice non vale più e non viene più stampato.

Puoi fissare tu il codice scrivendo `SAFE_SETUP_CODE=...` nel file `.env` (almeno 8 lettere o cifre, senza contare trattini e spazi; con meno Safe non parte). I file Compose del repository la passano al contenitore; se la lasci vuota o non la scrivi, Safe ne crea uno casuale.

Nella maggior parte dei casi non serve: il codice casuale nei log va benissimo.

### 7. Configura HTTPS e apri Safe

Configura il reverse proxy (sezione seguente), apri `https://safe.esempio.it`, inserisci il codice e crea il primo account. Il resto è in [Primi passi](primi-passi.md).

## HTTPS con un reverse proxy

Safe non gestisce certificati: ascolta in HTTP sulla porta 7233 e si aspetta che davanti ci sia un reverse proxy con HTTPS. Qualunque proxy va bene, purché:

1. inoltri tutto (pagine e `/api/...`) a Safe, senza riscrivere i percorsi;
2. passi l'intestazione `Host` e l'intestazione `Origin` così come arrivano dal browser (quasi tutti lo fanno già);
3. aggiunga l'intestazione `X-Forwarded-For` con l'indirizzo del visitatore;
4. accetti richieste grandi: gli allegati arrivano fino a 25 MB e il rinnovo della chiave di una cassaforte fino a 24 MB in una sola richiesta;
5. non bufferizzi la connessione `/api/live`, che tiene aperto un flusso di eventi (Server-Sent Events) per avvisare l'app che c'è qualcosa di nuovo. Safe manda già `X-Accel-Buffering: no`, che nginx rispetta.

Il certificato deve essere valido per i browser: Let's Encrypt va benissimo. Se il server non è raggiungibile da Internet (consigliato), puoi comunque ottenere un certificato con la verifica DNS (DNS-01) e un nome che punta a un indirizzo della rete di casa. Un certificato autofirmato funziona solo se lo installi come attendibile su ogni dispositivo, e sui telefoni è scomodo.

### Caddy

Caddy ottiene e rinnova il certificato da solo. Con Caddy sulla stessa macchina e `docker-compose.yml`:

```text
safe.esempio.it {
    reverse_proxy 127.0.0.1:7233
}
```

Caddy aggiunge `X-Forwarded-For` e non ha un limite predefinito sulla dimensione delle richieste. Se Caddy è in un contenitore nella rete `edge` con `docker-compose.proxy.yml`, usa `reverse_proxy safe:7233`.

### Nginx Proxy Manager

1. Usa `docker-compose.proxy.yml` e collega il contenitore di Nginx Proxy Manager alla rete `edge`.
2. Aggiungi un Proxy Host: dominio `safe.esempio.it`, schema `http`, host `safe`, porta `7233`.
3. Nella scheda SSL: richiedi un certificato, attiva "Force SSL" e, se vuoi, "HSTS Enabled" (Safe manda comunque l'intestazione HSTS).
4. Nella scheda Advanced aggiungi:

```nginx
client_max_body_size 30m;
proxy_read_timeout 300s;
proxy_send_timeout 300s;
```

Senza `client_max_body_size` nginx rifiuta oltre 1 MB: gli allegati e il rinnovo delle chiavi delle casseforti grandi fallirebbero.

### Traefik

Con Traefik in un contenitore nella rete `edge`, aggiungi le etichette al servizio di `docker-compose.proxy.yml` (adatta i nomi dell'entrypoint e del certresolver ai tuoi):

```yaml
services:
  safe:
    labels:
      - traefik.enable=true
      - traefik.docker.network=edge
      - traefik.http.routers.safe.rule=Host(`safe.esempio.it`)
      - traefik.http.routers.safe.entrypoints=websecure
      - traefik.http.routers.safe.tls.certresolver=letsencrypt
      - traefik.http.services.safe.loadbalancer.server.port=7233
```

Traefik aggiunge `X-Forwarded-For` e per impostazione predefinita non limita la dimensione delle richieste.

### nginx

Con nginx sulla stessa macchina e `docker-compose.yml`:

```nginx
server {
    listen 443 ssl;
    http2 on;
    server_name safe.esempio.it;

    ssl_certificate     /etc/letsencrypt/live/safe.esempio.it/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/safe.esempio.it/privkey.pem;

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
    server_name safe.esempio.it;
    return 301 https://$host$request_uri;
}
```

## TRUST_PROXY e la rete Docker

Safe limita i tentativi (password, codici 2FA, codice di avvio, link) per indirizzo IP. Dietro un proxy, però, tutte le connessioni arrivano dall'indirizzo del proxy. Per questo:

- Con `TRUST_PROXY=1` Safe legge l'indirizzo del visitatore dall'**ultimo** valore di `X-Forwarded-For`, cioè quello aggiunto dal tuo proxy.
- Anche con `TRUST_PROXY=1`, l'intestazione vale **solo** se la connessione arriva da un indirizzo locale: `127.x`, `10.x`, `192.168.x`, `172.16.x`-`172.31.x`, `::1` o un indirizzo IPv6 locale (`fc00::/7`). Le reti Docker usano indirizzi di questi intervalli, quindi un proxy in un contenitore va bene. Se il proxy è su un'altra macchina con un indirizzo pubblico, l'intestazione viene ignorata.
- Con `TRUST_PROXY=0` (predefinito) l'intestazione è ignorata sempre. Se Safe riceve comunque `X-Forwarded-For`, scrive una sola volta nei log: "Le richieste arrivano da un proxy ma TRUST_PROXY non e' 1". In quella situazione tutti i visitatori sembrano la stessa persona: chi sbaglia la password più volte fa aspettare anche gli altri.
- Metti `TRUST_PROXY=1` solo se davanti c'è davvero un proxy tuo. Se Safe fosse raggiungibile direttamente da altri dispositivi della rete locale, questi potrebbero scrivere un `X-Forwarded-For` falso e aggirare i limiti per indirizzo.

Con `docker-compose.yml` la porta è pubblicata su `127.0.0.1`: solo la macchina stessa raggiunge Safe. Se il proxy gira su un'altra macchina della rete, imposta `SAFE_BIND` all'indirizzo della scheda di rete giusta (o `0.0.0.0`) e limita l'accesso alla porta 7233 con il firewall.

## Variabili d'ambiente

| Variabile | Predefinito | Dove si usa | Significato |
|---|---|---|---|
| `SAFE_URL` | `http://localhost:7233` (con `docker-compose.proxy.yml` è obbligatoria) | Server | Indirizzo esatto con cui si apre Safe. Fuori da `localhost` e `127.0.0.1` deve essere `https://`, altrimenti Safe non parte. Decide anche il nome a cui sono legate le passkey e il nome del cookie (`__Host-safe` in HTTPS). |
| `TRUST_PROXY` | `0` (con `docker-compose.proxy.yml` è fisso a `1`) | Server | `1` per leggere l'indirizzo del visitatore da `X-Forwarded-For`, solo da proxy su indirizzi locali. |
| `SAFE_BIND` | `127.0.0.1` | Solo `docker-compose.yml` | Interfaccia della macchina su cui Docker pubblica la porta 7233. |
| `SAFE_SETUP_CODE` | casuale | Server | Codice di avvio fisso, almeno 8 lettere o cifre. Vuota o assente: casuale, stampato nei log. |
| `SAFE_DATA` | `/data` nel contenitore, `./data` senza Docker | Server | Cartella con database, chiave del server e copie. |
| `PORT` | `7233` | Server | Porta su cui ascolta il server. Nel contenitore non cambiarla: Compose e il controllo di salute usano 7233. |
| `HOST` | `0.0.0.0` nel contenitore; senza Docker `127.0.0.1` se `SAFE_URL` è locale e `SAFE_DATA` non è impostata, altrimenti `0.0.0.0` | Server | Indirizzo su cui ascolta il server. |

Il server non legge altre variabili. Nessun segreto va messo nel file `.env`: la chiave del server nasce da sola nella cartella dei dati.

## Cosa succede al primo avvio

1. Safe crea la cartella dei dati con permessi `700` e, se manca, il file `server.key` (32 byte casuali, permessi `600`). Se trova un `safe.db` ma non `server.key`, si ferma con "Manca data/server.key: ripristinala dal backup insieme a safe.db." invece di crearne una nuova: senza la sua chiave un database esistente non si può più usare.
2. Crea o aggiorna lo schema del database (vedi [Aggiornare](aggiornare.md)).
3. Stringe i permessi di database, chiave e copie (file `600`, cartelle `700`), anche di quelli creati prima.
4. Fa la copia del giorno in `backup/`, se manca.
5. Se non c'è nessun account, stampa il codice di avvio.
6. Scrive `Safe 0.1.0 in ascolto sulla porta 7233 (https://safe.esempio.it)`.

## Installazione senza Docker

Serve Node.js 22.18 o successivo: il server usa il modulo `node:sqlite` ed esegue direttamente i file TypeScript.

```sh
git clone https://github.com/mvennarini/Safe.git /opt/safe
cd /opt/safe
npm ci
npm run build
```

`npm ci` installa anche le dipendenze di sviluppo, che servono per compilare l'app. Dopo la compilazione puoi toglierle con `npm prune --omit=dev`: al server resta solo `@simplewebauthn/server`.

Avvio a mano:

```sh
SAFE_URL=https://safe.esempio.it TRUST_PROXY=1 SAFE_DATA=/var/lib/safe HOST=127.0.0.1 npm start
```

Con systemd, crea un utente dedicato senza shell e un servizio:

```ini
# /etc/systemd/system/safe.service
[Unit]
Description=Safe
After=network-online.target

[Service]
User=safe
Group=safe
WorkingDirectory=/opt/safe
Environment=SAFE_URL=https://safe.esempio.it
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
sudo journalctl -u safe    # qui trovi il codice di avvio
```

Il percorso di `node` può essere diverso sul tuo sistema (`which node`).

## Verifica che funzioni

Dalla macchina del server:

```sh
curl -s http://127.0.0.1:7233/api/salute
# {"ok":true}
curl -s http://127.0.0.1:7233/api/stato
# {"setup":true,"version":"0.1.0"}   setup e' true finche' non c'e' il primo account
docker compose ps
# la colonna STATUS deve dire "healthy": Docker interroga /api/salute ogni 30 secondi
```

Con `docker-compose.proxy.yml` la porta non è pubblicata: usa `docker compose -f docker-compose.proxy.yml exec safe wget -qO- http://127.0.0.1:7233/api/salute`.

Attraverso il proxy, da un altro computer:

```sh
curl -sI https://safe.esempio.it | grep -i -E 'strict-transport|content-security'
```

Devono comparire `Strict-Transport-Security` e `Content-Security-Policy`. Infine apri l'indirizzo dal telefono: se vedi la schermata "Crea il tuo caveau" (prima del primo account) o "Entra in Safe", il percorso è a posto.

## Rete di casa e VPN, oppure Internet

La scelta più importante per la sicurezza non è nella configurazione di Safe ma in **chi può raggiungerlo**.

**Consigliato: solo rete di casa e VPN.** Il nome punta a un indirizzo della rete locale; da fuori ci si collega con una VPN (WireGuard, Tailscale, la VPN del router). Così il server non è esposto a chiunque su Internet, e l'app sul telefono continua a funzionare offline quando sei fuori senza VPN: vedi e modifichi le password, che si sincronizzano al ritorno.

**Esposto su Internet: solo se serve davvero.** Funziona, ma qualsiasi difetto del server o del sistema diventa raggiungibile da chiunque. È il caso più delicato perché Safe è una web app: chi prende il controllo del server può servire una versione modificata dell'app che ruba la password quando la scrivi (spiegato in [Sicurezza](sicurezza.md)). Se lo esponi: tieni aggiornati sistema, Docker, proxy e Safe; non pubblicare altre porte; valuta un filtro sugli indirizzi o un accesso preventivo al proxy (per esempio un client certificate o un accesso protetto davanti a Safe).

In entrambi i casi Safe ha già le sue difese: attese crescenti dopo i tentativi sbagliati, 2FA obbligatoria, intestazioni di sicurezza (CSP stretta con Trusted Types, HSTS, divieto di incorniciare la pagina), pagine fuori dai motori di ricerca (`X-Robots-Tag: noindex, nofollow`).

## Dopo l'installazione

- Salva subito una copia di `server.key` fuori dal server: vedi [Copie e ripristino](copie-e-ripristino.md).
- Crea il primo account: [Primi passi](primi-passi.md).
- Se qualcosa non va: [Risoluzione dei problemi](risoluzione-problemi.md).
