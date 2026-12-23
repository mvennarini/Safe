# Risoluzione dei problemi

*[Read in English](en/risoluzione-problemi.md)*

I problemi più comuni, con il messaggio che vedi e cosa fare. Per guardare cosa dice il server:

```bash
docker compose logs --tail 50 safe
# con il proxy:
docker compose -f docker-compose.proxy.yml logs --tail 50 safe
```

## Il server non parte

### "SAFE_URL=...: fuori da localhost serve https"

`SAFE_URL` è un indirizzo `http://` diverso da `localhost` o `127.0.0.1`. Safe si rifiuta di partire, perché fuori da HTTPS i browser bloccano la cifratura (WebCrypto), le passkey e l'uso offline: l'app non funzionerebbe comunque.

Soluzione: metti davanti a Safe un reverse proxy con un certificato valido e scrivi in `SAFE_URL` l'indirizzo `https://` con cui lo apri (vedi [Installazione](installazione.md)). Non esiste un modo per usare Safe in HTTP su un indirizzo di rete, e non va cercato.

### "scrivi SAFE_URL nel file .env"

Stai usando `docker-compose.proxy.yml` senza `SAFE_URL`. Crea il file `.env` accanto al compose:

```bash
SAFE_URL=https://safe.esempio.it
```

### "Manca data/server.key: ripristinala dal backup insieme a safe.db."

C'è un database ma non la chiave del server: probabilmente hai copiato solo `safe.db`. Rimetti la `server.key` originale accanto al database. Senza di lei quel database non si può usare: nessuno potrebbe più accedere. Vedi [Copie e ripristino](copie-e-ripristino.md).

### "data/server.key non e' valida."

Il file c'è ma non contiene 32 byte in base64: è stato modificato o troncato. Rimetti quello originale.

### "Il database e' di una versione piu' nuova di Safe."

Il codice è più vecchio del database: di solito dopo essere tornati indietro con il codice. Aggiorna il codice, oppure ripristina una copia fatta prima dell'aggiornamento (vedi [Aggiornare](aggiornare.md)).

### "SAFE_SETUP_CODE troppo corto"

Il codice di avvio scelto ha meno di 8 lettere o cifre. Allungalo, o togli la variabile e lascia che Safe ne crei uno.

### Errori di permessi sulla cartella dei dati

Con `docker-compose.proxy.yml` i dati stanno in `./data`, montata nel contenitore. Il processo gira come utente `node` (uid 1000): se la cartella appartiene a root, non può scriverci.

```bash
sudo chown -R 1000:1000 data
sudo chmod 700 data
```

Nel log può comparire anche "Permessi di ... non stretti": Safe non è riuscito a restringere i permessi di un file. Funziona lo stesso, ma correggi il proprietario come sopra.

### "Interfaccia non trovata: esegui npm run build."

Senza Docker, manca l'app compilata in `dist/`. Esegui `npm run build`. Con Docker non succede: la costruzione dell'immagine la compila.

### Il contenitore resta "unhealthy"

Il controllo di salute chiama `http://127.0.0.1:7233/api/salute` dentro il contenitore ogni 30 secondi. Guarda il log: di solito è uno degli errori sopra, o il disco pieno.

## Il primo account

### Non trovo il codice di avvio

È nel log, alla riga "Safe e' pronto per il primo account". Un codice nuovo a ogni riavvio, finché il primo account non esiste.

```bash
docker compose logs safe | grep -A1 "primo account"
```

Se hai messo `SAFE_SETUP_CODE` nel file `.env` ma il log mostra un codice diverso, il contenitore è stato creato prima di aggiungerla: ricrealo con `docker compose up -d --force-recreate`, oppure usa il codice del log. Se usi un tuo file Compose, controlla che passi la variabile (vedi [Installazione](installazione.md)).

### "Codice non corretto"

Scrivilo come appare, trattino compreso (`ABCD-EFGH`); maiuscole o minuscole non contano. Dopo 5 tentativi sbagliati Safe fa aspettare. Se nel frattempo il server si è riavviato, il codice è cambiato.

## Nel browser

### "L'indirizzo che stai usando non è quello configurato in SAFE_URL."

Il server accetta modifiche solo dall'indirizzo esatto scritto in `SAFE_URL` (schema, nome e porta). Succede se apri Safe da un altro nome (l'IP invece del nome, un alias, una porta diversa) o se il proxy riscrive l'intestazione `Origin`. Apri Safe dall'indirizzo di `SAFE_URL`, oppure correggi `SAFE_URL` e riavvia.

### "Il server non risponde. Controlla la rete o la VPN e riprova."

Il dispositivo non raggiunge il server. Se Safe è solo in rete di casa, fuori casa serve la VPN. Nel frattempo Safe funziona offline: puoi leggere e modificare, le modifiche partono dopo.

### La pagina è bianca, o le passkey e la cifratura non funzionano

Controlla che l'indirizzo sia `https://` con un certificato valido (nessun avviso del browser). Safe usa WebCrypto e le passkey, che i browser abilitano solo in un contesto sicuro. Se usi un proxy, verifica che non tolga o cambi le intestazioni di sicurezza (`Content-Security-Policy` in particolare).

### Safe crea la passkey ma il sito non la mostra

Succede su Mac con Chrome, Dia, Edge e gli altri browser basati su Chromium fino alla versione 0.1.10: Safe chiede l'impronta e salva la passkey, ma il browser la scarta prima di darla al sito. Aggiorna Safe alla 0.1.11 o più recente e crea di nuovo la passkey dalle impostazioni di sicurezza del sito, scegliendo la stessa voce: quella che il sito non conosce viene sostituita.

### "Safe ha una passkey per il sito, ma non è fra quelle chieste adesso"

La passkey c'è, ma il sito o il browser ne ha chieste altre. Apri Safe, sbloccala e riprova: così il sistema riceve l'elenco aggiornato delle passkey. Se non basta, può essere il sito che la fa aspettare: Google, per esempio, applica un ritardo di sicurezza alle passkey nuove (fino a 7 giorni) prima di usarle per confermare l'identità. Per saltarlo apri le passkey dell'account Google, premi **Approva** accanto a quella nuova e conferma con una passkey o un token di sicurezza che avevi già. Se invece l'hai tolta dal sito, creane una nuova. Finché non sei entrato almeno una volta con la passkey di Safe, non cancellare quelle vecchie.

### Il sito rifiuta la passkey, e in Safe ce ne sono due uguali

Creando una seconda passkey per lo stesso account in una voce diversa, la prima resta in Safe ma il sito può non riconoscerla più. In **Password** usa il filtro **Con passkey**, apri le voci di quel sito e guarda giorno e ora di creazione: sposta nel cestino la più vecchia, tieni Safe aperta qualche secondo e riprova. Se era quella buona la ripristini dal cestino. Dalla 0.1.11 Safe propone per prima la voce che ha già una passkey di quell'account, e lì la nuova sostituisce la vecchia.

### "Apri Safe e sblocca il caveau una volta" anche se è già sbloccato

L'elenco che serve al riempimento automatico non c'è ancora. Capita appena installata o aggiornata l'app, quando il sistema non ha ancora ripreso la sua estensione. Dalla 0.1.11 Safe riprova da sola per qualche minuto, finché resta aperta e sbloccata; per non aspettare, blocca e sblocca Safe. Se continua, controlla che Safe sia attiva in Riempimento automatico e password, nelle impostazioni del sistema.

### Dopo aver cambiato indirizzo le passkey non vanno più

Una passkey è legata al nome del sito con cui è stata creata: con un indirizzo diverso il browser non la propone, o Safe risponde "Passkey non riconosciuta da questo Safe". Entra con password, chiave segreta e codice 2FA, togli le vecchie passkey in Impostazioni e creane di nuove. Anche l'app installata va reinstallata dal nuovo indirizzo, e i dispositivi dovranno accedere di nuovo: la copia locale è legata al vecchio indirizzo.

### "Troppi tentativi. Riprova fra N secondi."

Troppi errori di password, codice o conferma. L'attesa raddoppia a ogni errore, fino a un'ora, e vale anche dopo un riavvio del server. Il conto riparte dopo un accesso riuscito o dopo 24 ore senza errori. Vedi [Sicurezza](sicurezza.md).

Se tutte le persone si bloccano a vicenda pur sbagliando poco, è probabile che dietro un proxy `TRUST_PROXY` non sia `1`: il server vede tutti con lo stesso indirizzo. Nel log compare "Le richieste arrivano da un proxy ma TRUST_PROXY non e' 1".

### "Password o chiave segreta non corretta."

Controlla la password principale (maiuscole, tastiera). Su un dispositivo nuovo controlla la chiave segreta: 56 caratteri, i trattini non contano, `O` vale `0` e `I` e `L` valgono `1`. Se la password è persa davvero: kit di recupero, oppure reset assistito da un amministratore (vedi [Amministrazione](amministrazione.md)).

### "Codice non corretto o già usato."

Ogni codice 2FA vale una volta: aspetta il successivo. Se succede sempre, l'ora del telefono è sbagliata (impostala automatica) o l'ora del server lo è (controlla la sincronizzazione dell'orologio, per esempio `timedatectl`). Safe accetta il codice corrente, il precedente e il successivo.

### Ho perso il telefono con l'app 2FA

Accedi con un codice di riserva al posto del codice a 6 cifre, poi Impostazioni, "Cambia app". Su un dispositivo già collegato non serve nemmeno: lo sblocco chiede solo la password. Anche una passkey che apre Safe da sola fa entrare.

### "Devi accedere di nuovo." / "La sessione è finita"

La sessione è scaduta (30 giorni senza collegarsi, o 90 dall'accesso) o la password è stata cambiata da un altro dispositivo. Puoi continuare a lavorare offline; per sincronizzare accedi di nuovo con password e codice 2FA (o passkey). Le modifiche in coda non si perdono.

### Il dispositivo ha cancellato tutto e chiede di accedere da capo

È stato scollegato da Impostazioni, Dispositivi, oppure l'account è stato sospeso, reimpostato da un amministratore o recuperato con il kit. È il comportamento previsto. Le modifiche non ancora inviate da quel dispositivo sono perse.

### "La cassaforte si sta aggiornando. Riprova fra poco." / le modifiche non partono

Qualcuno è uscito dalla cassaforte e la chiave non è ancora stata rinnovata. Lo fa da sola l'app di un proprietario, alla prima sincronizzazione: basta che un proprietario apra Safe online. Le modifiche restano in coda e partono dopo. Vedi [Condivisione](condivisione.md).

### Compaiono voci con "(copia in conflitto)" nel nome

La stessa voce è stata cambiata in due posti prima che si sincronizzassero. Confronta le due, tieni quella giusta, sposta l'altra nel cestino.

### Compaiono voci con "(recuperata)" nel nome

Avevi modifiche in attesa per una cassaforte in cui non puoi più scrivere (sei stato tolto, sei passato a "Solo leggere", la cassaforte è stata eliminata), oppure per una voce che nel frattempo è sparita dal server. Safe le ha salvate come voce nuova invece di perderle: nella Personale se la cassaforte non è più tua, altrimenti nella stessa cassaforte.

### "Il server è tornato a una copia precedente"

Il server è stato ripristinato da una copia. Se è stato l'amministratore, è normale: i dispositivi rimandano le voci mancanti. Se nessuno ha ripristinato niente, segnalalo: un server che dichiara un ripristino falso può far ricomparire voci eliminate.

### "La chiave di ... è cambiata"

La chiave pubblica di una persona non è più quella che il tuo Safe ricordava. Può essere legittimo (account reimpostato e ricreato) o un server manomesso. Confronta il numero di sicurezza con la persona, a voce o di persona, prima di accettare. Vedi [Condivisione](condivisione.md).

### "La chiave di recupero del server è cambiata. Avvisa l'amministratore."

Il server mostra una chiave di recupero diversa da quella vista il primo giorno. Non è una cosa che succede in un uso normale: avvisa chi gestisce il server.

### "Safe si è bloccata per sicurezza"

L'app ha trovato dati che non riconosce. Di solito nel browser è rimasta una copia vecchia di Safe, e i dati li ha scritti una versione più nuova. Le voci sono al loro posto.

Premi **Ricarica**: dalla 0.1.5 il pulsante cerca la versione nuova e passa a quella. Fino alla 0.1.4 riapriva la copia vecchia, e l'errore tornava a ogni sblocco. In quel caso ricarica la pagina saltando la copia: Cmd+Shift+R sul Mac, Ctrl+Shift+R su Windows e Linux. Poi chiudi tutte le schede di Safe e riaprila, così passa alla versione nuova.

### Non vedo il pulsante "Nuova versione: aggiorna" dopo un aggiornamento

Il controllo avviene all'apertura e poi ogni ora. Ricarica la pagina, oppure chiudi tutte le schede e le app di Safe e riaprile.

### Il controllo delle password violate dice che il servizio non risponde

Il server non raggiunge Have I Been Pwned: controlla che il server possa uscire su Internet in HTTPS. Le icone dei siti dipendono dalla stessa cosa. Il resto di Safe funziona senza.

## Dietro il proxy

### Gli allegati grandi non si caricano ("Contenuto troppo grande" o errore 413 del proxy)

Il proxy ha un limite al corpo delle richieste più basso di quello di Safe (25 MB per file, 24 MB per il rinnovo di una chiave). In Nginx: `client_max_body_size 30m;`. Nginx Proxy Manager: la stessa riga nella configurazione avanzata dell'host.

### Le modifiche degli altri arrivano solo ricaricando

Il flusso degli avvisi (`/api/live`, Server-Sent Events) viene trattenuto dal proxy. Safe chiede già a Nginx di non bufferizzarlo; con altri proxy spegni il buffering per quel percorso e alza i timeout di lettura oltre i 25 secondi. Funziona comunque: la sincronizzazione avviene anche all'apertura e a ogni modifica.

### Gli indirizzi IP nel registro delle attività sono tutti uguali

`TRUST_PROXY` non è `1`, oppure il proxy non manda `X-Forwarded-For`. Safe legge quell'intestazione solo se la richiesta arriva da un indirizzo privato (rete interna, loopback). Vedi [Installazione](installazione.md).

## Domande frequenti

**Posso recuperare i dati se ho perso password principale e kit?**
Solo con il reset assistito di un amministratore, con il tuo codice 2FA o un codice di riserva. Se non c'è nemmeno quello, no: nessuno può, nemmeno chi gestisce il server.

**L'amministratore può leggere le mie password?**
Dall'app no. Chi controlla sia il server sia un account amministratore, però, ha gli strumenti per aprire la chiave di un account. Vedi [Sicurezza](sicurezza.md).

**Posso usare Safe senza HTTPS in casa?**
Solo su `localhost`, per provarlo. In rete serve HTTPS con un certificato che i dispositivi riconoscono.

**Safe riempie da solo i moduli dei siti?**
Con l'estensione per i browser sì, dopo un tuo clic sulla serratura nel campo o nella finestra dell'estensione: vedi [L'estensione per i browser](estensione.md). Senza estensione si copia e incolla, aiutati dalla ricerca rapida (Cmd+K o Ctrl+K) e dallo svuotamento automatico degli appunti.

**L'estensione non mi propone la voce su un sito.**
Safe la offre solo se l'indirizzo salvato nella voce appartiene allo stesso proprietario del sito: `accedi.esempio.it` vale per `esempio.it`, ma `anna.github.io` non vale per `luca.github.io`, che è di un'altra persona. Una voce salvata con `https` non si offre su una pagina `http`: se il sito è davvero solo `http` (un apparecchio di casa), scrivi nella voce l'indirizzo con `http://`. Apri la voce e aggiungi l'indirizzo dove accedi; intanto puoi cercarla nella finestra dell'estensione, che prima di riempirla su un altro sito ti chiede conferma.

**C'è un'app per iPhone o Android?**
Sì, e anche per Mac e Windows: vedi [L'app per iPhone e iPad](app-iphone.md), [L'app per Android](app-android.md), [L'app per Mac](app-mac.md) e [L'app per Windows](app-windows.md). Altrimenti Safe si installa come app web dal browser (vedi [Primi passi](primi-passi.md)) e funziona anche offline.

**L'app per Mac non si apre.**
Se macOS dice che lo sviluppatore non è verificato, aprila con clic destro e poi **Apri**: le build costruite dal codice non sono notarizzate. Se si apre ma dice che il server interno non parte, il motivo è scritto in `~/Library/Logs/Safe/server.log`.

**Sull'altro Mac non vedo le voci della cartella.**
Controlla in **Impostazioni > Sincronizzazione** che i due Mac usino la stessa cartella e che il servizio (iCloud, Google Drive) l'abbia finita di scaricare. Safe confronta la cartella ogni 30 secondi e a ogni modifica.

**Sul secondo dispositivo Safe mi chiede di creare il caveau, ma ce l'ho già.**
Non crearne un altro: la cartella non è quella giusta, o non è ancora arrivata tutta. Nella cartella scelta devono esserci `safe.json`, un file dentro `persona` e uno dentro `casseforti`.

- Se le cartelle ci sono ma sono vuote, i file sono fermi sull'altro dispositivo. Su un telefono apri l'app del servizio (Google Drive, Dropbox...) e controlla che non carichi solo con il Wi-Fi e che ci sia spazio.
- Se i file ci sono tutti, hai scelto un'altra cartella: premi **Cambia cartella**.

Intanto non disinstallare Safe dal dispositivo dove il caveau si apre: finché i file non sono arrivati, l'unica copia è lì.

**Safe è lento sul mio telefono.**
Dalla 0.1.13 sui telefoni gli sfondi sono fermi e senza sfocature, e su Android la cartella sincronizzata si legge senza fermare l'app. Se è ancora lento, aggiorna **Android System WebView** e Chrome dal Play Store.

**Posso usare l'API da uno script?**
Non è prevista: l'API serve l'app e può cambiare. Vedi [Architettura](architettura.md).

## Segnalare un problema

Un difetto normale: una issue sul repository GitHub, con versione, browser, cosa hai fatto e cosa è successo (senza dati personali né password). Una vulnerabilità di sicurezza: mai in pubblico, vedi [Sicurezza](sicurezza.md).
