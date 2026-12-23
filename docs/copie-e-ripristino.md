# Copie e ripristino

*[Read in English](en/copie-e-ripristino.md)*

Tre cose diverse:

- le **copie del server** (database e `server.key`), che servono a chi gestisce l'installazione se la macchina si rompe;
- la **ricostruzione da un dispositivo**, per quando la copia del server non c'è;
- l'**esportazione** dall'app, che ogni persona può fare delle proprie voci.

## Cosa c'è nella cartella dei dati

Nel contenitore la cartella è `/data` (variabile `SAFE_DATA`). Con `docker-compose.yml` sta nel volume Docker `safe-data`; con `docker-compose.proxy.yml` è la cartella `data/` accanto al file compose; senza Docker è `data/` dentro il repository, salvo `SAFE_DATA` diversa.

| File | Cos'è | Serve per ripristinare |
|---|---|---|
| `safe.db` | Il database SQLite: persone, blocchi cifrati, allegati, registri, sessioni, registro delle attività | Sì |
| `safe.db-wal`, `safe.db-shm` | File di lavoro di SQLite mentre Safe gira | No, se copi da una copia coerente (vedi sotto) |
| `server.key` | 32 byte casuali creati al primo avvio, in base64 | **Sì, insieme a qualsiasi copia del database** |
| `backup/safe-AAAA-MM-GG.db` | Le copie automatiche giornaliere | Sono loro le copie |

Tutto è leggibile solo dall'utente che fa girare Safe: file `600`, cartelle `700`. Nel contenitore quell'utente è `node`, con uid 1000.

## La chiave del server

`server.key` cifra i segreti 2FA delle persone e firma le prove di accesso, i codici di riserva e i link. **Senza di lei un database non si usa**: nessuno potrebbe più accedere, perché il server non riconoscerebbe più le password. Safe si rifiuta di partire se trova `safe.db` senza `server.key` ("Manca data/server.key: ripristinala dal backup insieme a safe.db.") invece di crearne una nuova.

La chiave **non è dentro le copie automatiche**, di proposito. Salvala una volta, a parte:

- in un posto diverso da quello dove vanno le copie del database (per esempio in un gestore di password diverso, o stampata in una busta);
- non cambia mai: basta salvarla una volta.

Perché separata: chi ruba solo le copie del database non ottiene nemmeno i segreti 2FA. Chi ruba entrambe ottiene i segreti 2FA, ma i dati restano chiusi dietro password e chiave segreta di ogni persona. Vedi [Sicurezza](sicurezza.md).

Per leggerla, con `docker-compose.yml`:

```bash
docker compose exec safe cat /data/server.key
```

Con `docker-compose.proxy.yml` o senza Docker sta in `data/server.key`, leggibile da root o dall'utente con uid 1000.

## Copie automatiche

Safe fa da solo una copia coerente del database:

- all'avvio e poi controllando ogni ora, una volta al giorno (la data è quella UTC);
- con `VACUUM INTO`, che produce un database completo e compatto, senza bisogno di fermare Safe;
- nella cartella `backup/` dentro la cartella dei dati, con nome `safe-AAAA-MM-GG.db`;
- tenendo le ultime 7; le più vecchie si cancellano.

Se la copia non riesce (disco pieno, per esempio) il log dice "Backup non riuscito" e Safe continua a funzionare.

Le copie contengono gli stessi blocchi cifrati del database. Un'informazione cancellata (voce, allegato, link) resta nelle copie fino a 7 giorni.

**Le copie automatiche stanno sullo stesso disco del database.** Proteggono da un errore o da un database danneggiato, non da un disco rotto o da una macchina persa. Portale fuori.

## Portare le copie fuori dalla macchina

Basta copiare il file più recente di `backup/`: è un database completo e coerente. Non copiare `safe.db` mentre Safe gira: potresti prendere un file a metà scrittura.

Con `docker-compose.proxy.yml` (cartella `data/` accanto al compose), per esempio con rsync verso un'altra macchina, ogni notte:

```bash
# /etc/cron.d/safe-copie  (gira come root, che puo' leggere data/)
30 3 * * * root rsync -a --delete /opt/safe/data/backup/ copie@nas.esempio.it:/copie/safe/
```

Oppure con restic, che cifra e tiene una storia:

```bash
export RESTIC_REPOSITORY=sftp:copie@nas.esempio.it:/copie/restic-safe
export RESTIC_PASSWORD_FILE=/root/.restic-safe   # la password di restic, non quella di Safe
restic backup /opt/safe/data/backup
restic forget --keep-daily 14 --keep-weekly 8 --keep-monthly 12 --prune
```

Con `docker-compose.yml` i dati stanno in un volume Docker. Il nome reale ha davanti il nome del progetto (di solito `safe_safe-data`, controlla con `docker volume ls`). Puoi copiarne fuori le copie con:

```bash
docker compose cp safe:/data/backup ./copie-safe
```

oppure leggere il volume direttamente da `/var/lib/docker/volumes/<nome>/_data/backup` come root.

`/opt/safe`, `nas.esempio.it` e gli altri percorsi sono esempi: usa i tuoi. Le copie sono cifrate, ma tienile comunque in un posto a cui accedi solo tu.

Provare un ripristino ogni tanto, su un'altra macchina o in una cartella di prova, è il solo modo di sapere che le copie funzionano.

## Ripristinare il server

Servono una copia del database (`safe-AAAA-MM-GG.db`) e **la stessa** `server.key`.

### Con docker-compose.proxy.yml (cartella data/)

```bash
cd /opt/safe
docker compose -f docker-compose.proxy.yml down

# tieni da parte lo stato attuale, non si sa mai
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

Non mettere accanto a `safe.db` i file `safe.db-wal` o `safe.db-shm` di un altro database: vanno solo con il loro.

### Con docker-compose.yml (volume Docker)

```bash
docker compose down
# un contenitore di passaggio monta il volume e ci copia i file
docker run --rm -v safe_safe-data:/data -v /percorso/della/copia:/copia:ro alpine sh -c '
  rm -f /data/safe.db /data/safe.db-wal /data/safe.db-shm &&
  cp /copia/safe-2026-12-20.db /data/safe.db &&
  cp /copia/server.key /data/server.key &&
  chown 1000:1000 /data/safe.db /data/server.key &&
  chmod 600 /data/safe.db /data/server.key'
docker compose up -d
```

Qui `/percorso/della/copia` deve contenere sia la copia del database sia `server.key`. Sostituisci `safe_safe-data` con il nome reale del volume.

### Senza Docker

Ferma il servizio, metti la copia in `data/safe.db` e la chiave in `data/server.key` (togliendo eventuali `-wal` e `-shm` vecchi), con proprietario l'utente che fa girare Safe e permessi `600`, poi riavvia.

### Cosa succede dopo un ripristino

Il database è tornato indietro di qualche ora o giorno, ma i dispositivi delle persone sono più avanti. Safe lo gestisce da solo:

- a ogni avvio il server apre un'**epoca** nuova. Un dispositivo che torna dice a che punto era arrivato; se quel punto non esiste più, capisce che c'è stato un ripristino;
- il dispositivo rilegge tutto e **rimanda le voci che il server non ha più**, comprese quelle create dopo la copia;
- una voce cambiata da entrambe le parti resta in due copie, una con "(copia in conflitto)" nel nome;
- per tre giorni l'app mostra un avviso ("Il server è tornato a una copia precedente..."). Se nessuno ha ripristinato niente, è un allarme: vedi [Sicurezza](sicurezza.md);
- se una cassaforte non esiste più sul server (creata dopo la copia), le sue voci vengono ricopiate nella Personale di chi ne era proprietario, che potrà ricrearla e condividerla di nuovo. In modalità viaggio questo non succede: una cassaforte che manca si considera nascosta;
- se dopo la copia erano cambiati i membri di una cassaforte condivisa, il registro firmato sul server e quello ricordato dai dispositivi non coincidono più: i dispositivi lo segnalano e tengono ferma la loro versione, leggibile. Crea una cassaforte nuova con le stesse persone e spostaci le voci.

Per questo conviene che i dispositivi delle persone si colleghino presto dopo un ripristino: sono loro a riportare indietro le modifiche recenti.

Non tornano invece: account, inviti, cambi di password, passkey, casseforti e condivisioni creati dopo la copia (le voci sì, come detto sopra), allegati caricati dopo la copia, link creati dopo la copia. Chi ha cambiato password dopo la copia entra con quella vecchia.

### Spostare Safe su un'altra macchina

È un ripristino: copia un database coerente (l'ultima copia in `backup/`, oppure ferma Safe e copia `safe.db`) e `server.key` sulla macchina nuova, con gli stessi permessi. Se l'indirizzo (`SAFE_URL`) resta lo stesso, per le persone non cambia niente. Se cambia, le passkey legate al vecchio indirizzo non funzionano più e l'app installata va reinstallata dal nuovo indirizzo: vedi [Risoluzione dei problemi](risoluzione-problemi.md).

## Ricostruire il server da un dispositivo

È la strada quando il server si è rotto e **non c'è una sua copia**, o manca `server.key`. Ogni dispositivo collegato tiene voci e allegati, cifrati: da uno di questi si ricarica tutto su un server vuoto.

1. Non uscire da Safe sul dispositivo e non cancellare i dati del sito o dell'app: quella copia è ciò che serve.
2. Avvia un Safe vuoto **allo stesso indirizzo**: il browser lega la copia all'indirizzo. Nelle app per telefono e computer l'indirizzo si può anche cambiare.
3. Apri Safe e sbloccala: l'app avvisa che il server è vuoto. Vai in Impostazioni, I tuoi dati, "Ricostruisci".
4. Scrivi il codice di avvio, che è nel registro del server nuovo (`docker compose logs safe`), e la tua password principale.
5. Inquadra il nuovo codice 2FA e salva il foglio nuovo. Poi Safe carica voci, cartelle, casseforti e allegati. Se la chiudi a metà riprende da dove era rimasta.

**Cosa cambia.** È un account nuovo con la stessa email e la stessa password: chiave segreta, codice 2FA, codici di riserva e kit di recupero sono altri, e il foglio vecchio non vale più. Le passkey per entrare in Safe si aggiungono di nuovo; quelle dei siti, salvate nelle voci, restano.

**Le altre persone.** Mandi loro un invito dal server nuovo. Non devono aprirlo come link: lo incollano in Impostazioni, I tuoi dati, "Ricostruisci" sul loro dispositivo, così anche le loro voci tornano. Le casseforti condivise le ricrea chi ne era proprietario, che poi invita di nuovo; chi ne era solo membro ne ricarica una sua, con "(copia)" nel nome.

**Gli altri tuoi dispositivi** hanno ancora l'account di prima: quando la ricostruzione è finita e hai controllato che ci sia tutto, esci e rientra con il foglio nuovo.

**Cosa non torna:** gli allegati che il dispositivo non aveva ancora scaricato (Safe li elenca prima di cominciare), i link a tempo, il registro delle attività, le casseforti nascoste dalla modalità viaggio.

Non sostituisce le copie del server. Le cancellazioni si sincronizzano: una voce eliminata per errore sparisce anche dai dispositivi, mentre una copia di ieri ce l'ha ancora.

## Esportare dall'app

Ogni persona può esportare le voci che vede: Impostazioni, I tuoi dati, "Esporta".

- Si sceglie una password solo per il file (stesse regole della password principale: almeno 12 caratteri e abbastanza difficile) e si conferma con la propria password.
- Safe scarica `safe-AAAA-MM-GG.safe`: un file JSON cifrato con AES-256-GCM, con chiave derivata da quella password con Argon2id (128 MiB, 4 passate). Formato in [Crittografia](crittografia.md).
- Contiene **tutte le voci di tutte le casseforti che vedi**, comprese quelle nel cestino, con il nome della cassaforte di provenienza, la cronologia delle password e le chiavi 2FA.
- **Non contiene il contenuto degli allegati.** Scaricali a parte se ti servono.
- Per aprirlo basta la password del file: niente chiave segreta. Sceglila forte e tieni il file in un posto sicuro.

Reimportare: Impostazioni, I tuoi dati, "Importa", scegli il file `.safe` e scrivi la sua password. Le voci finiscono tutte nella cassaforte scelta (fra quelle in cui puoi scrivere), senza la divisione per casseforti di origine; quelle già presenti (stesso tipo, nome, nome utente e password, e niente di nuovo nel resto) si saltano. Le voci nel cestino non contano.

L'esportazione non sostituisce le copie del server: serve a te, per avere le tue voci anche senza il server, o per portarle in un altro Safe. Non esiste un'esportazione in chiaro: se vuoi passare a un altro programma, oggi devi farlo voce per voce.
