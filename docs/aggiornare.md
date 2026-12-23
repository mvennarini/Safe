# Aggiornare

*[Read in English](en/aggiornare.md)*

Safe si aggiorna ricostruendo l'immagine dal codice nuovo. I dati stanno fuori dal contenitore (volume `safe-data` o cartella `data/`) e non vengono toccati; il database si adatta da solo alla versione nuova.

## Prima di aggiornare

1. **Leggi le novità** del repository (commit e note di versione): un cambio importante lo dicono lì.
2. **Fai una copia**: l'ultima copia automatica in `backup/` va bene, se è di oggi; altrimenti copia a parte la cartella dei dati con Safe fermo. Vedi [Copie e ripristino](copie-e-ripristino.md).
3. **Controlla di avere `server.key` al sicuro.** Non cambia con gli aggiornamenti, ma senza di lei una copia non serve.

## Aggiornare con Docker

Nella cartella dove hai clonato Safe:

```bash
git pull
docker compose up -d --build
```

Con il proxy:

```bash
git pull
docker compose -f docker-compose.proxy.yml up -d --build
```

Docker ricostruisce l'immagine (compila l'app web, toglie gli strumenti di sviluppo) e riavvia il contenitore. Il servizio resta fermo per qualche secondo. Per scaricare anche l'immagine di base di Node aggiornata, aggiungi `--pull` alla costruzione:

```bash
docker compose build --pull && docker compose up -d
```

Fallo ogni tanto anche senza novità di Safe: l'immagine `node:24-alpine` riceve correzioni di sicurezza.

Controlla che sia ripartito:

```bash
docker compose ps          # lo stato deve diventare "healthy"
docker compose logs --tail 20 safe
curl -s https://safe.esempio.it/api/stato
```

L'ultima riga risponde con la versione, per esempio `{"setup":false,"version":"0.1.0"}`.

## Aggiornare senza Docker

```bash
git pull
npm ci
npm run build
sudo systemctl restart safe
```

Serve Node 22.18 o più recente.

## Cosa succede al database

Lo schema del database ha un numero di versione (`PRAGMA user_version`). All'avvio Safe applica, in ordine e ognuna in una transazione, le modifiche che mancano: non devi lanciare niente a mano. Una modifica a metà non resta: o si applica tutta o niente.

Se il database è di una versione **più nuova** del codice (hai tornato indietro il codice dopo un aggiornamento che ha cambiato lo schema), Safe si rifiuta di partire con "Il database e' di una versione piu' nuova di Safe." invece di rischiare di rovinarlo.

## L'app nei browser e sui telefoni

L'app web è salvata nei dispositivi per funzionare anche offline. Dopo un aggiornamento del server:

- i dispositivi controllano se c'è una versione nuova quando aprono Safe e poi ogni ora;
- quando l'hanno scaricata, in basso a sinistra compare **"Nuova versione: aggiorna"**. Premendolo, l'app passa alla versione nuova e la pagina si ricarica. Il ricaricamento non blocca Safe, entro il tempo del blocco automatico;
- chi non preme il pulsante passa alla versione nuova la prossima volta che tutte le schede e le app di Safe sono state chiuse. Dalla 0.1.5 ci passa anche aprendo Safe bloccata, se è l'unica finestra.

Le password e la copia locale non vengono toccate: la cache dell'app contiene solo i file dell'app, mai i dati.

I formati dei dati cifrati hanno un numero di versione: una versione nuova di Safe legge quelli vecchi. Una versione vecchia dell'app, invece, potrebbe non riconoscere una voce scritta da una più nuova: in quel caso si blocca per sicurezza ("Safe si è bloccata per sicurezza") invece di mostrare dati sbagliati. Basta premere **Ricarica**, che dalla 0.1.5 passa alla versione nuova (vedi [Risoluzione dei problemi](risoluzione-problemi.md)).

## Aggiornare le app

Le app per Mac, Windows e Android (dalla 0.1.4) avvisano quando esce una versione nuova; quelle fino alla 0.1.3 no. Per aggiornare:

1. premi **Scarica** nell'avviso, oppure apri la [pagina delle release](https://github.com/mvennarini/Safe/releases/latest);
2. scarica lo stesso tipo di file che avevi installato;
3. chiudi Safe e installa sopra: le voci restano dove sono. Con la versione portatile per Windows, sostituisci la cartella del programma.

Prima di un aggiornamento conviene fare un'[esportazione](uso.md#esportare). L'avviso si spegne in **Impostazioni > Comportamento > Aggiornamenti**; cosa viene chiesto e a chi è in [Sicurezza](sicurezza.md#versioni-nuove-delle-app). L'estensione del browser installata a mano non avvisa: si aggiorna come la si è installata.

## Tornare indietro

Se una versione nuova dà problemi:

1. Torna al codice precedente: `git log --oneline` per trovare il commit, poi `git checkout <commit>`.
2. Ricostruisci: `docker compose up -d --build`.
3. Se Safe non parte con "Il database e' di una versione piu' nuova di Safe.", l'aggiornamento aveva cambiato lo schema: ripristina la copia fatta prima di aggiornare, con la stessa `server.key` (vedi [Copie e ripristino](copie-e-ripristino.md)). Le modifiche fatte nel frattempo tornano dai dispositivi delle persone, come dopo ogni ripristino.

Quando il problema è risolto, torna sul ramo principale con `git checkout main` e aggiorna di nuovo.

## Pubblicare da un altro computer

Il repository contiene `scripts/pubblica.sh`, per chi modifica Safe sul proprio computer e lo pubblica su un server con `docker-compose.proxy.yml`:

```bash
scripts/pubblica.sh utente@server.esempio.it /opt/safe
```

Lo script esegue i test e la costruzione in locale, copia il codice con rsync (senza `data/`, `.env`, `node_modules`, `dist` e `.git`), poi ricostruisce e riavvia il contenitore sul server aspettando che sia sano. Per sicurezza, la cartella di destinazione deve finire in `/safe` e contenere già un'installazione di Safe: rsync con `--delete` cancella ciò che non c'è in locale.

## Aggiornare il resto

Safe è sicuro quanto la macchina su cui gira. Tieni aggiornati anche:

- il sistema operativo del server (meglio con aggiornamenti di sicurezza automatici);
- Docker;
- il reverse proxy (Caddy, Nginx, Traefik...) e i suoi certificati;
- i browser dei dispositivi da cui usi Safe.
