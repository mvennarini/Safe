# L'app per Mac

*[Read in English](en/app-mac.md)*

Safe per Mac è un'app vera, in `/Applications`, che funziona anche **senza nessun server**. Dentro ha la stessa interfaccia e la stessa crittografia della web app. In più ha:

- il server di Safe, che gira sul Mac e risponde solo all'app;
- Touch ID;
- gli appunti di macOS;
- il blocco automatico quando il Mac va in stop.

Il pacchetto pronto (`Safe.dmg`, nella pagina delle release su GitHub) è per i Mac con processore Apple (M1 o successivo) e macOS 13 o successivo. Il codice dell'app sta nella cartella [`mac/`](../mac) del repository.

## Le tre modalità

Alla prima apertura l'app chiede dove vive il caveau. Si può cambiare in seguito dal menu **Safe > Cambia modalità…**. I dati di ogni modalità restano sul Mac e si ritrovano tornando indietro.

| Modalità | Per chi | Cosa serve |
|---|---|---|
| **Solo su questo Mac** | Una persona, un Mac | Niente: password principale e, se vuoi, Touch ID |
| **Su più Mac, con una cartella** | Una persona, più Mac | Una cartella sincronizzata: iCloud Drive, Google Drive, Dropbox, Syncthing, un disco di rete |
| **Con il tuo server Safe** | Famiglie e gruppi, telefoni | Un server Safe già installato ([Installazione](installazione.md)) |

### Solo su questo Mac

Il caveau è un database SQLite in `~/Library/Application Support/Safe/locale/`. Contiene solo blocchi cifrati, come su un server.

Le differenze dalla web app sono queste:

- **Primo avvio.** Niente codice di avvio, email o verifica in due passaggi: chiede solo come ti chiami e la password principale.
- **Il foglio da salvare.** Contiene la **chiave segreta** e il **kit di recupero**. Conservalo: senza password e senza kit nessuno può riaprire il caveau, nemmeno tu.
- **Funzioni che mancano.** Non ci sono condivisione con altre persone, link a tempo, passkey, dispositivi collegati e amministrazione. Servono più persone o un indirizzo pubblico, che qui non esistono.
- **Funzioni invariate.** Tutto il resto funziona come sul web: voci, cartelle, allegati, generatore, salute delle password, importazione ed esportazione. Restano anche le password violate e le icone dei siti, che il server interno chiede in rete per conto tuo.

### Su più Mac, con una cartella

È la modalità locale più una cartella sincronizzata. La attivi in due modi:

- alla prima apertura;
- dopo, in **Impostazioni > Sincronizzazione > Scegli la cartella**.

Funziona con qualsiasi servizio che sincronizzi una cartella del Mac.

**Il primo Mac** crea il caveau e lo copia nella cartella. **Sugli altri Mac:**

1. installi Safe e scegli **la stessa cartella**;
2. entri con la password principale e la chiave segreta.

Non serve nessun account presso Safe.

Come si sceglie la cartella:

- **cartella vuota**, o cartella che contiene già `safe.json`: Safe la usa così com'è;
- **cartella con altri file:** Safe crea una sottocartella `Safe`.

Cosa c'è nella cartella:

```
safe.json                  segnaposto: dice che la cartella è di Safe
persona/<id>.json          le tue scatole cifrate (come le tiene il server)
casseforti/<id>.json       una per cassaforte, con il registro firmato dei membri
voci/<id>.json             una per voce, cifrata
allegati/<id>.json         uno per allegato, cifrato
```

Nei file c'è solo ciò che vedrebbe un server ([Sicurezza](sicurezza.md#cosa-vede-il-server)):

- **blocchi cifrati sul Mac:** nomi delle voci, password, siti, note e allegati restano illeggibili;
- **pochi metadati in chiaro:** quante voci ci sono, quando cambiano, quanto pesano;
- **chiavi:** mai in chiaro. Per aprire il caveau servono sempre la password principale **e** la chiave segreta da 256 bit: nella cartella ce n'è solo una copia cifrata, che si apre solo dopo aver già aperto l'account.

Chi entra nel tuo iCloud o nel tuo Google Drive trova blocchi che non può aprire.

**Cosa fa Safe se spariscono dei file.** Una cartella può essere svuotata, spostata o non ancora scaricata, quindi un file che manca non basta a eliminare qualcosa dal dispositivo:

- se la cartella è vuota o sparita, Safe si ferma, lo dice nelle impostazioni e non cancella niente; **Riempila di nuovo** ci rimette quello che c'è qui;
- se scegli un'altra cartella, il caveau viene copiato lì e unito a quello che trova;
- se manca o è rovinato il file di una voce, Safe lo riscrive (una voce eliminata lascia un file che lo dice);
- una cassaforte eliminata su un altro dispositivo si toglie anche qui solo quando sono spariti tutti i suoi file, e prima Safe ne tiene una copia per 30 giorni in `backup/prima-di-eliminare.db`, nella cartella dei dati.

Chi può scrivere nella cartella può comunque togliere un allegato, o una cassaforte intera se ne cancella ogni file. Può anche rimettere il file di una password principale precedente, o rovinarlo, e lasciarti chiuso fuori su quel dispositivo; le voci restano cifrate e l'app ne tiene una copia al giorno, per 7 giorni, nella cartella dei dati. Per questo dai l'accesso solo ai tuoi dispositivi.

**Come si sincronizza.** Ogni Mac tiene il suo database e lo confronta con la cartella:

- subito dopo ogni modifica;
- quando un file della cartella cambia;
- comunque ogni 30 secondi.

Per ogni file si ricorda l'ultima versione messa d'accordo fra il Mac e la cartella. Da lì:

- **cambiato solo sul Mac:** si scrive nella cartella;
- **cambiato solo nella cartella:** si legge sul Mac, e l'app aperta si aggiorna da sola;
- **cambiato su due Mac prima che si sincronizzassero:** la versione più recente prende il posto della voce. L'altra **non si perde**: compare accanto come "*nome* (copia in conflitto)", su tutti i Mac. Controlla la copia e cancella quella che non ti serve;
- **sparito dalla cartella:** vale come eliminazione solo se sul Mac nel frattempo non è cambiato niente. Altrimenti vince la modifica e il file torna.

**Le copie create dai servizi.** Se due Mac scrivono lo stesso file insieme, iCloud e Google Drive creano copie come `abc 2.json`. Safe le riconosce dall'id scritto dentro, le riunisce e le toglie.

**File non ancora scaricati.** Con "Ottimizza spazio del Mac", iCloud può lasciare nella cartella solo un segnaposto. Safe chiede a macOS di scaricare il file e lo legge al giro successivo.

**Se la cartella è arrivata a metà.** I servizi portano spesso prima le cartelle e poi i file. Se la cartella scelta ha già quelle di un caveau ma manca `safe.json`, Safe non ne crea un altro: dice **Il tuo caveau sta arrivando**, e quando i file ci sono passa da solo all'accesso. Se la cartella è vuota lo scrive sopra **Crea il tuo caveau**: se ne hai già uno su un altro dispositivo, aspetta o premi **Cambia cartella**.

**Il foglio di recupero non va nella cartella.** Se `safe-kit.txt` finisce lì, chi entra nel tuo spazio cloud trova insieme il caveau e le chiavi per aprirlo. Safe lo segnala in **Impostazioni > Sincronizzazione**, ma non tocca il file: spostalo su carta o su una chiavetta, poi svuota il cestino del servizio.

**"Cartella aggiornata"** vuol dire che Safe ha scritto e letto la cartella. Portarla agli altri dispositivi tocca al servizio che la sincronizza, e Safe non può sapere a che punto è.

**Una cartella di un altro caveau** non si mescola mai con il tuo. Se scegli una cartella che contiene il caveau di un'altra persona, Safe non legge e non scrive niente, e nelle impostazioni lo dice.

**Password cambiata o kit usato su un Mac.** Gli altri Mac lo ricevono: la password vecchia non li apre più. Dopo il kit di recupero cambia anche la chiave segreta. Sugli altri Mac si rientra da **Non riesci a entrare?** con la password nuova e la chiave segreta nuova.

### Con il tuo server Safe

L'app si collega a un server Safe già installato. Scrivi il suo indirizzo `https`, e prima di salvarlo l'app controlla che risponda come un Safe.

Funziona come la web app, con tre differenze:

- **Il codice dell'interfaccia arriva dall'app, non dal server.** È firmato e uguale a ogni avvio. Un server compromesso **non può cambiare il codice che legge la tua password**, che nella web app è il punto debole principale ([Sicurezza](sicurezza.md#cosa-non-protegge)).
- **Il cookie della sessione resta nell'app.** Sta in un file leggibile solo dal tuo utente, non nella vista web.
- **Le passkey del sito qui non funzionano**, perché macOS le concede solo alle app legate al dominio. Per aprire Safe sul Mac c'è Touch ID; le passkey restano utilizzabili dal browser e dal telefono.

L'app e il server devono essere della stessa versione di Safe, o vicine. Aggiorna l'app quando aggiorni il server.

## Touch ID

Safe lo propone dopo il primo accesso con la password; si attiva anche in **Impostazioni > Accesso > Touch ID**. Se rispondi **Non ora** non lo chiede più su questo Mac. All'apertura l'app chiede subito l'impronta. **Usa la password** resta sempre possibile.

**Come funziona.** La chiave dell'account (256 bit) viene chiusa con AES-256-GCM. La chiave di chiusura nasce da uno scambio ECDH P-256 con una chiave del **Secure Enclave** del Mac. Quella chiave ha tre proprietà:

- non esce mai dal chip;
- si usa solo dopo l'impronta;
- vale solo con le impronte registrate **oggi**.

Il file `touchid.json` nella cartella dei dati contiene tre cose:

- la chiave del chip in forma cifrata, che solo quel chip sa usare;
- una chiave pubblica effimera;
- la scatola cifrata.

Copiare il file su un altro Mac non serve a niente. E non basta nemmeno a un altro programma di questo Mac: per aprire la scatola serve anche un segreto nel Portachiavi (voce "Safe Touch ID"), che macOS consegna solo a Safe; a chiunque altro chiede prima la password del Mac.

**Quando Touch ID si spegne.** Se aggiungi o togli un'impronta, la chiave del chip non vale più. L'app lo dice e torni alla password; poi lo riattivi. Cambiare la password principale non spegne Touch ID, perché la chiave dell'account resta la stessa.

**Uscire dal caveau** dalle impostazioni cancella anche Touch ID.

## Il riempimento automatico

Safe può essere il fornitore di password del sistema, come Password di Apple:

- **Attivarlo.** Safe lo propone dopo l'accesso, insieme a Touch ID. Oppure, in Safe, **Impostazioni > Comportamento > Riempimento automatico > Attiva**: da macOS 15 il sistema chiede subito se usare Safe; prima apre **Impostazioni di Sistema > Generali > Riempimento automatico e password**, dove accendi Safe.
- **Riempire.** In un campo di accesso, nel browser o in un'app, scegli Safe dal menu che compare sotto il campo. Dopo Touch ID vedi le voci suggerite per quel sito e puoi cercare fra tutte; tocchi la voce e nome utente e password si riempiono. Niente si riempie da solo, nemmeno toccando un suggerimento: la password esce solo dopo Touch ID. Se l'impronta non viene riconosciuta riprovi nella stessa finestra.
- **Passkey.** Quando un sito propone di creare una passkey scegli Safe: finisce nella voce di quel sito, o in una nuova, e vale da subito per accedere. La chiave privata sta dentro la voce, cifrata, e arriva sugli altri tuoi dispositivi. Nella scheda della voce la vedi e la puoi togliere. La finestra di Safe mostra il sito e l'account: basta l'impronta. Se per quel sito hai una sola passkey e nessuna password, entri senza altri passaggi. Fino alla 0.1.10 i browser basati su Chromium (Chrome, Dia, Edge) scartavano la passkey appena creata: serve la 0.1.11 o più recente. Fa eccezione la passkey del tuo server Safe: quella va in Password di Apple, perché chiusa dentro Safe non potrebbe aprirla.
- **Salvare.** macOS non offre ai gestori di altri la proposta di salvataggio: una password nuova la salvi in Safe, dove c'è anche il generatore.

**Come funziona.** Mentre il caveau è aperto, l'app tiene un elenco delle voci di accesso (nome, utente, password, siti, passkey) chiuso come lo sblocco biometrico: AES-256-GCM con una chiave nata da uno scambio ECDH con una chiave del Secure Enclave che si usa solo con le impronte registrate oggi. L'elenco sta nel contenitore condiviso fra l'app e la sua estensione "Riempimento", si aggiorna a ogni modifica e si tiene solo se Safe è il fornitore scelto. Nel registro dei suggerimenti del sistema vanno solo siti e nomi utente, mai le password né le chiavi delle passkey. Uscire dal caveau o cambiare modalità cancella tutto.

**Cosa nasce fuori dall'app.** L'estensione non ha le chiavi del caveau. Una passkey o una password nuova la chiude per una chiave che si riapre solo a caveau sbloccato, e la lascia in attesa: entra fra le tue voci la prossima volta che apri Safe. Fino a quel momento c'è solo su questo dispositivo, quindi dopo aver creato una passkey apri Safe appena puoi. Dettagli in [Crittografia](crittografia.md).

**Le build con il riempimento.** L'estensione ha bisogno di una capacità che Apple concede solo con un profilo dell'account sviluppatore (App Group e "AutoFill Credential Provider"). Nelle build senza, la riga non compare nelle impostazioni e il resto dell'app è uguale. Vedi più sotto come si costruisce.

## Gli altri accorgimenti dell'app

- **Il server interno risponde solo all'app.** Ascolta solo su `127.0.0.1`. Ogni richiesta, pagine comprese, deve portare un gettone casuale da 256 bit che l'app genera a ogni avvio e mette nel suo cookie. Il gettone passa al server sullo standard input, non nell'ambiente, che altri processi possono leggere. Senza gettone il server risponde `403` e basta. Il debugger di Node è spento anche per gli altri programmi del Mac.
- **Il server si chiude con l'app.** Se l'app si chiude o va in crash, il server se ne accorge e si chiude anche lui.
- **Blocco automatico** quando il Mac va in stop, lo schermo si spegne o si blocca, o passi a un altro utente. Si blocca anche con **Cmd+L**.
- **Appunti.** Una password copiata viene segnata come *nascosta*: i gestori degli appunti e Handoff non la conservano. Si svuota dopo il tempo scelto nelle impostazioni, anche se l'app è in secondo piano. Si svuota solo se negli appunti c'è ancora quella password: ciò che hai copiato dopo resta.
- **Link esterni** (i siti delle voci) si aprono nel browser, mai dentro Safe.
- **Esportazioni e foglio di recupero** si salvano con la finestra di salvataggio di macOS.
- **Cmd+R ricarica** senza chiudere il caveau, come nella web app.

## File e cartelle

| Dove | Cosa |
|---|---|
| `/Applications/Safe.app` | L'app. Contiene anche Node.js, per far girare il server |
| `~/Library/Application Support/Safe/locale/` | Caveau della modalità locale: `safe.db`, `server.key`, copie giornaliere in `backup/` (le ultime 7), `touchid.json` |
| `~/Library/Application Support/Safe/server/` | Modalità server: solo il file della sessione e `touchid.json` |
| `~/Library/WebKit/io.github.mvennarini.safe.mac/` (senza `.mac` fino alla 0.1.7: al primo avvio passa qui da sola) | Dati della vista web: la copia del dispositivo (come nel browser) |
| `~/Library/Logs/Safe/server.log` | Registro del server interno (niente segreti) |
| Preferenze `io.github.mvennarini.safe` | Modalità, cartella, indirizzo del server |

Tutte le cartelle dei dati sono leggibili solo dal tuo utente (permessi 700 e 600).

**Copie di sicurezza della modalità locale.** Il server interno fa una copia del database ogni giorno in `backup/`. Basta Time Machine per avere anche le copie fuori dal Mac. Con la cartella sincronizzata, ogni Mac ha comunque tutto il caveau.

## Costruire l'app dal codice

Servono macOS 13 o successivo, gli strumenti di Xcode (`xcode-select --install`) e Node.js 22.18 o successivo.

```bash
git clone https://github.com/mvennarini/Safe.git && cd Safe
npm ci
./mac/build.sh             # crea mac/build/Safe.app
./mac/build.sh --installa  # e la copia in /Applications
./mac/build.sh --dmg       # crea anche mac/build/Safe.dmg
```

Cosa fa lo script, in ordine:

1. compila l'interfaccia (`npm run build`) e l'app Swift;
2. mette nell'app il Node.js del tuo sistema, i file del server e solo le dipendenze di produzione;
3. disegna l'icona;
4. firma l'app con il tuo certificato "Apple Development", se c'è, altrimenti con una firma locale.

L'app pesa circa 120 MB, quasi tutti di Node.js.

**Distribuirla ad altri.** L'app della pagina delle release è firmata e notarizzata. Quella costruita così non è notarizzata da Apple. Sugli altri Mac, al primo avvio, va aperta con clic destro e poi **Apri**. Per distribuirla a tutti servono un certificato "Developer ID" e la notarizzazione.

**Il riempimento automatico.** L'estensione `Riempimento.appex` entra nell'app solo con due profili Developer ID (dell'app `io.github.mvennarini.safe.mac` e dell'estensione `io.github.mvennarini.safe.mac.autofill`), che abbiano l'App Group `<team>.io.github.mvennarini.safe` e la capacità "AutoFill Credential Provider". Si mettono in `mac/profili/Safe.provisionprofile` e `mac/profili/Riempimento.provisionprofile` (fuori dal repository), o si indicano con `SAFE_PROFILO_APP` e `SAFE_PROFILO_RIEMPIMENTO`. Con i profili l'app prende l'identificativo `io.github.mvennarini.safe.mac` e riprende da sola le scelte della versione senza (modalità, cartella, server); il caveau sta comunque in Application Support. Senza, `build.sh` costruisce l'app senza riempimento.

## Limiti di oggi

- **Una persona sola nelle modalità locale e cartella.** Per condividere casseforti con altre persone serve un server Safe.
- **Niente telefono senza server.** La cartella sincronizzata vale per i Mac: l'app web sul telefono non legge iCloud Drive o Google Drive.
- **Il riempimento automatico solo nelle build con i profili** (vedi sopra); nelle altre si copia e incolla, o si usa l'estensione per i browser con un server.
- **Nessuna revisione esterna.** Come il resto di Safe, l'app non ha ancora ricevuto una revisione di sicurezza professionale esterna.
