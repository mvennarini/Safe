# Uso quotidiano

*[Read in English](en/uso.md)*

Questa pagina descrive tutto quello che puoi fare con Safe una volta entrato. Per creare l'account e installare l'app vedi [Primi passi](primi-passi.md); per lavorare con altre persone vedi [Condivisione](condivisione.md).

## Com'è fatta l'app

A sinistra (in basso sul telefono) ci sono le sezioni:

| Sezione | A cosa serve |
|---|---|
| **Home** | Colpo d'occhio: quante voci hai, la salute delle password, cosa scade, cosa condividi, il "caveau" (ogni voce è un puntino colorato secondo la sua cartella; passandoci sopra si legge il nome, con un clic si apre un'anteprima con utente e password da copiare), le voci usate di recente e le preferite |
| **Password** | L'elenco delle voci, con cartelle e filtri, la scheda di una voce e l'editor |
| **Condivisi** | Casseforti condivise, persone e numeri di sicurezza, link attivi |
| **Generatore** | Password, frasi di parole e PIN |
| **Cifra** | Chiude un file o un testo con una chiave che resta nel caveau, e lo riapre. Sul telefono sta accanto al Generatore |
| **Salute** | Cosa sistemare: password deboli, ripetute, vecchie, violate, scadenze, doppioni |
| **Impostazioni** | Accesso, dispositivi, blocco automatico, appunti, lingua, modalità viaggio, importa ed esporta, attività recente |
| **Amministrazione** | Solo per gli amministratori: persone, inviti, registro |

In basso a sinistra c'è lo stato della sincronizzazione: "Aggiornato", "Sincronizzo" oppure "Offline", con il numero di modifiche "in attesa" se ce ne sono. Accanto, il lucchetto blocca Safe.

## Tipi di voce

Premi "Nuova" e scegli cosa salvare. Ogni tipo ha i suoi campi; tutti hanno nome, posizione (cassaforte e cartella), note, campi aggiuntivi, etichette e icona.

| Tipo | Campi propri |
|---|---|
| **Accesso** | Nome utente o email, password, uno o più siti, chiave 2FA |
| **Carta** | Numero, titolare, scadenza (MM/AA), CVV, PIN |
| **Nota** | Solo testo (le note di questo tipo hanno un campo più grande) |
| **Wi-Fi** | Nome della rete, sicurezza (WPA, WEP o aperta), password. Safe mostra un QR: chi lo inquadra si collega senza scrivere la password |
| **Identità** | Nome, cognome, data di nascita, codice fiscale, email, telefono, indirizzo |
| **Documento** | Tipo (carta d'identità, passaporto, patente, tessera sanitaria, altro), numero, intestatario, rilasciato da, data di rilascio, scadenza |
| **Conto** | Banca, intestatario, IBAN, BIC/SWIFT, PIN, più utente, password, siti e chiave 2FA dell'home banking |
| **Server** | Indirizzo, porta, utente, password, chiave 2FA. Safe compone il comando `ssh` pronto da copiare |
| **Database** | Tipo (PostgreSQL, MySQL, MariaDB, SQL Server, MongoDB, Redis, SQLite, Oracle, altro), indirizzo, porta, nome del database, utente, password |
| **Chiave SSH** | Server, utente, chiave pubblica, impronta, chiave privata, passphrase. Safe genera una coppia ed25519 in formato OpenSSH e calcola l'impronta SHA256 di una chiave pubblica incollata, come `ssh-keygen -l` |
| **Credenziale API** | Indirizzo, chiave, segreto, scadenza |
| **Licenza** | Prodotto, versione, chiave di licenza, registrata a, scadenza |

Campi comuni:

- **Campi aggiuntivi**: "Aggiungi un campo" crea una coppia nome e valore, visibile o segreta.
- **Ricordami di cambiarla**: per le voci con password (Wi-Fi esclusa): mai, ogni mese, ogni 3 mesi, ogni 6 mesi, ogni anno. Quando manca una settimana la scheda lo segnala e la voce compare in Scadenze.
- **Etichette**: separate da virgole, al massimo 20 per voce.
- **Icona**: quando scrivi il sito Safe prende da sola la sua icona; se la togli non torna, e con **Dal sito** la rimetti. Puoi anche scegliere una delle icone di Safe, quella del sito (la scarica il server, vedi [Sicurezza](sicurezza.md)), un'immagine caricata o il link di un'immagine. Viene rimpicciolita a meno di 12 KB e salvata cifrata dentro la voce.

Nell'editor la forza della password si vede mentre scrivi, "Genera" ne crea una con le impostazioni del generatore, il pulsante accanto apre le stesse opzioni del generatore (modelli, tipo, lunghezza, caratteri, simboli) e ogni modifica rigenera la password, e nella chiave 2FA puoi incollare la schermata del QR o sceglierla con il pulsante "QR". Gli allegati (fino a 25 MB ciascuno) si scelgono o si trascinano già mentre crei la voce: si cifrano e si caricano quando salvi. Cmd+S o Ctrl+S salva, Esc chiude (chiedendo se scartare le modifiche).

Una voce cifrata occupa al massimo circa 220 KB: testi molto lunghi vanno negli allegati.

## La scheda di una voce

- Ogni dato ha il suo pulsante per copiare. I dati segreti si mostrano con l'occhio.
- Il **codice 2FA** si aggiorna da solo, con un anello che indica quanto resta. Sono supportati codici da 6 a 8 cifre con SHA-1, SHA-256 o SHA-512.
- **Cambia la password sul sito**: se la voce ha un sito, Safe apre la pagina standard per cambiare la password (`/.well-known/change-password`), che molti siti supportano.
- **Password precedenti**: la cronologia delle ultime 20 password, con la data. Ogni volta che salvi una password diversa, quella vecchia entra qui.
- In alto: preferita, sposta, condividi, modifica, sposta nel cestino. Chi ha solo il permesso di leggere vede solo i dati.

## Cartelle, preferiti, etichette

- **Cartelle**: ogni cassaforte ha le sue, annidate a piacere ("Lavoro/Clienti"). Si creano dal pannello a sinistra o mentre sposti una voce, con un colore e un'icona. Il colore si ritrova nelle voci della cartella e, per quelle di primo livello, nei puntini della Home; una sottocartella senza colore usa quello della cartella che la contiene. Puoi trascinare le voci su una cartella. Eliminando una cartella le voci non si cancellano: salgono nella cartella superiore, con le sottocartelle.
- **Preferite**: la stella nella scheda, o trascinando le voci su "Preferite". Compaiono in Home e in cima alla ricerca rapida.
- **Etichette**: valgono attraverso tutte le casseforti e compaiono nel pannello a sinistra quando ce n'è almeno una.

Il pannello a sinistra (sul telefono si apre con il pulsante del menu) filtra l'elenco: tutte, preferite, recenti, scadenze, per categoria (tipo di voce), per cassaforte e cartella, per etichetta, cestino.

L'elenco si ordina per nome (con le lettere a destra per saltare, come in una rubrica), per ultime modificate o per ultime create.

Con il pulsante a imbuto accanto al titolo l'elenco si filtra: per tipo di voce, con passkey, con codice 2FA, con allegati, con la chiave di un file cifrato, con annotazioni, senza cartella. Il menu mostra solo ciò che c'è in quel punto, con il numero di voci. I tipi si sommano (carte e conti), le altre condizioni si restringono (con passkey e con allegati), e tutto vale insieme alla ricerca. I filtri attivi stanno sotto la ricerca: un clic li toglie, e cambiando cartella si azzerano.

Nella scheda di una voce ogni passkey ha giorno e ora di creazione: serve a distinguerne due fatte per lo stesso sito.

### L'elenco diviso per cartelle

Aprendo una cassaforte, o una cartella che ha sottocartelle, l'elenco si divide in sezioni: una per cartella, con la sua icona, il colore e il numero di voci. Le sottocartelle stanno sotto la loro, con una testata più piccola.

- Le cartelle partono chiuse: un clic sulla testata le apre o le richiude, e Safe se lo ricorda su quel dispositivo. La freccia in fondo apre solo quella cartella.
- Le icone a destra portano alla sezione. Una voce trascinata su una testata cambia cartella.
- Dal menu di ordinamento si chiudono o si aprono tutte, e con "Dividi per cartella" si torna all'elenco unico dalla A alla Z.

## Il tasto destro

Il tasto destro su una voce dell'elenco apre le sue azioni senza aprire la scheda: copiare password, nome utente e codice 2FA, aprire il sito, modificare, mettere tra le preferite, spostare, condividere, spostare nel cestino. Se hai scelto più voci, le azioni valgono per tutte.

### Icone e siti di molte voci

Dopo un'importazione le voci hanno solo l'iniziale. Scegli le voci e premi "Icone e siti": Safe prende l'icona di ogni sito e la salva cifrata nelle voci. Dove non la trova puoi indicare un altro sito da cui prenderla, il link di un'immagine o una delle icone di Safe. Sotto ci sono le voci senza sito, con una proposta quando il nome è quello di un servizio noto: controllale prima di salvare, perché Safe propone la password su quel sito e sui suoi sottodomini.

## Selezionare più voci

Cmd o Ctrl e clic aggiunge una voce alla scelta, Maiusc e clic sceglie un intervallo; dal menu di ordinamento c'è anche "Seleziona più voci". Sulle voci scelte puoi: spostarle in una cartella, aggiungerle o toglierle dalle preferite, aggiungere un'etichetta, spostarle nel cestino. Nel cestino: ripristinarle o eliminarle per sempre. Dopo preferite, etichette, cestino e ripristino compare per qualche secondo la possibilità di annullare.

## Ricerca e scorciatoie da tastiera

La ricerca guarda nome, nome utente, siti, etichette, cartella, note, nome della rete Wi-Fi, titolare della carta e i campi non segreti dei tipi specifici. Ignora maiuscole e accenti; con più parole, devono esserci tutte. Le password e gli altri campi segreti non vengono cercati.

**Ricerca rapida** (da qualsiasi pagina): Cmd+K su Mac, Ctrl+K su Windows e Linux, oppure un clic sul campo "Cerca in Safe" in alto. A campo vuoto mostra le ultime voci usate. Su ogni risultato ci sono i pulsanti per copiare nome utente, password, codice 2FA o il dato principale senza aprire la voce.

| Dove | Tasti | Azione |
|---|---|---|
| Ovunque | Cmd+K / Ctrl+K | Apre e chiude la ricerca rapida |
| Ricerca rapida | Freccia su e giù | Sceglie il risultato |
| Ricerca rapida | Invio | Apre la voce |
| Ricerca rapida | Cmd+C / Ctrl+C | Copia la password del risultato scelto |
| Ricerca rapida | Maiusc+Cmd+C / Maiusc+Ctrl+C | Copia il nome utente |
| Ricerca rapida | Esc | Chiude |
| Elenco Password | `/` | Va al campo di ricerca |
| Elenco Password | Freccia su e giù | Si muove fra le voci |
| Elenco Password | Cmd+A / Ctrl+A | Sceglie tutte le voci mostrate |
| Elenco Password | Cmd+C / Ctrl+C | Copia la password della voce aperta (se non hai selezionato del testo) |
| Elenco Password | Maiusc+Cmd+C / Maiusc+Ctrl+C | Copia il nome utente della voce aperta |
| Elenco Password | Esc | Annulla la scelta multipla, chiude la voce o svuota la ricerca |
| Editor | Cmd+S / Ctrl+S | Salva |
| Editor | Esc | Chiude, chiedendo se scartare le modifiche |

Le voci aperte di recente (al massimo 30) sono ricordate solo su quel dispositivo, come elenco di identificativi casuali.

## Generatore

Tutto avviene sul dispositivo, con un generatore crittografico e senza preferenze fra i caratteri (gli scarti si rifanno).

| Modo | Lunghezza | Predefinito | Opzioni |
|---|---|---|---|
| **Caratteri** | da 8 a 64 | 24 | Minuscole, maiuscole, numeri, simboli; simboli ammessi (tutti o solo i più comuni); almeno quanti numeri e simboli; evita caratteri simili (`I l 1 O 0 o \|`); caratteri da non usare mai |
| **Parole** | da 3 a 12 parole | 6 | Nella lingua dell'app: in italiano parole comuni di 4-8 lettere prese da un elenco di alcune migliaia, in inglese le 7776 parole della EFF Large Wordlist; separatore; iniziale maiuscola; un numero aggiunto |
| **Cifre** (PIN) | da 4 a 12 | 6 | Solo cifre, per lucchetti, carte e telefoni |

Modelli pronti: **Massima** (32 caratteri, tutti i simboli, almeno 2 numeri e 2 simboli), **Compatibile** (20 caratteri, simboli comuni), **Senza simboli** (20 caratteri), **Da ricordare** (5 parole con trattino, iniziali maiuscole, un numero).

Sotto la password Safe stima quanto servirebbe in media a un attacco da cento miliardi di tentativi al secondo. "Salva in una voce" apre un accesso nuovo con quella password. Le password generate nella sessione restano in un elenco solo in memoria e spariscono quando blocchi Safe. Le opzioni del generatore si salvano nel browser: non sono segrete.

## Cifrare un file o un testo

Serve quando un documento deve stare fuori da Safe (una chiavetta, un disco, un cloud, una mail) senza che altri lo leggano. Nella pagina **Cifra**:

1. **Scegli o trascina un file**, oppure scrivi un testo. Safe inventa una chiave casuale: non c'è una password da pensare.
2. **Dai un nome alla voce** e scegli dove metterla. Safe salva prima la chiave nel caveau, poi ti dà il file cifrato. Un file diventa `safe-` seguito da lettere a caso e `.age`: il nome vero sta solo nella voce. Un testo diventa un blocco da copiare.
3. **Per riaprirlo** trascina il file (o incolla il blocco) nella stessa pagina: Safe riconosce da solo quale voce ha la chiave, anche se il file ha cambiato nome.

Da sapere:

- **La chiave sta solo in quella voce.** Se la elimini per sempre, il file non si apre più, nemmeno con Safe. Prima di eliminarla Safe lo ricorda.
- **L'originale resta dov'è, in chiaro.** Safe non lo tocca: se non ti serve più, eliminalo tu.
- Chi può vedere la voce può aprire il file: in una cassaforte condivisa è un modo per mandare un file a chi ne fa parte.
- Il file non passa dal server e non occupa spazio lì: ricordati di farne una copia.
- Prima di consegnarlo Safe riapre il file cifrato e lo confronta con l'originale. Un file rovinato, incompleto o modificato non si apre, nemmeno in parte.
- Un file pesa al massimo 1 GB nel browser, su Mac e su Windows, 300 MB su iPhone e iPad, 50 MB su Android; un testo 1 MB.
- **Si apre anche senza Safe.** Il formato è [age](https://age-encryption.org), aperto e pubblico: `age -d -o documento.pdf safe-xxxxxxxx.age` chiede la chiave, che si copia dalla voce.

## Salute

La pagina Salute guarda gli **accessi** con una password, escluso il cestino. Tutti i controlli avvengono sul dispositivo, tranne quello sulle password violate, che manda al server solo l'inizio di un'impronta.

- **Punteggio**: la percentuale di accessi con una password né debole né ripetuta.
- **Password violate**: con "Controlla adesso" Safe verifica se le password compaiono nei furti di dati noti (Have I Been Pwned). Dal dispositivo esce solo l'inizio (5 caratteri) dell'impronta SHA-1 di ogni password, e passa dal tuo server; il confronto avviene sul dispositivo. Spiegato in [Sicurezza](sicurezza.md).
- **Scadenze**: carte, documenti, credenziali API e licenze che scadono entro due mesi, password con un promemoria di cambio entro una settimana.
- **Ripetute**: raggruppate per password uguale, con l'elenco dei siti che la usano.
- **Deboli**: password che un computer normale indovina in fretta (misurate con zxcvbn, dizionari italiano e inglese).
- **Ferme da più di due anni**: se sono forti e uniche non c'è fretta.
- **Doppioni**: voci identiche in tutto (stessa cassaforte, tipo, nome, utente, password, siti, note, codice 2FA e campi), di solito arrivate da importazioni ripetute. "Tieni la più recente, il resto nel cestino".

Ogni riga si sistema sul posto: "Cambia" genera una password nuova, la copi, apri la pagina del sito per cambiarla, poi "Salva". La vecchia resta nella cronologia della voce.

## Cestino

"Sposta nel cestino" non cancella: la voce resta, nascosta, per tutte le persone della cassaforte, finché qualcuno la ripristina o la elimina per sempre.

Il cestino **si svuota da solo**: ogni voce si elimina per sempre 30 giorni dopo esserci finita. In Impostazioni, Comportamento si può scegliere 7, 30 o 90 giorni, oppure "Mai"; quando si cambia, i giorni ripartono da quel momento. Le voci sono raggruppate per scadenza ("Vengono eliminate domani", "tra 12 giorni"), prima quelle che vanno via per prime.

- **Solo tue** e **Condivise** stanno in due parti separate, ognuna con il suo pulsante "Svuota". Nelle casseforti condivise il termine è sempre di 30 giorni: la scelta di una persona non accorcia il tempo delle altre. Chi ha solo il permesso di leggere non elimina niente.
- Il server non può leggere che cosa c'è nel cestino, quindi a eliminare è l'app: succede la prima volta che Safe è aperta, sbloccata e collegata dopo la scadenza. Serve che siano d'accordo l'orologio del dispositivo e quello del server.
- Passando da una versione precedente alla 0.1.6, e importando voci che erano già nel cestino, i giorni partono da quel momento.

"Elimina per sempre" toglie la voce da tutti i dispositivi e dal server, insieme ai suoi allegati. Non si può annullare dall'app; resta solo nelle copie giornaliere del server (cifrata) per al massimo 7 giorni.

## Allegati

Nella scheda di una voce: "Allega un file, o trascinalo qui".

- Ogni file viene cifrato sul dispositivo con una chiave sua, prima di partire. La chiave sta dentro la voce, cifrata con lei.
- Al massimo 25 MB a file, 100 file per voce, 1 GB in totale per proprietario (conta lo spazio di tutte le casseforti di cui sei proprietario).
- Servono la rete e il permesso di scrivere nella cassaforte. Una voce appena creata deve prima arrivare al server: se sei offline Safe lo dice.
- Scaricando, il file si decifra sul dispositivo. Immagini, PDF, testo, audio e video tornano con il loro tipo; tutto il resto (HTML, SVG, script) torna come file generico da scaricare, così il browser non lo esegue.
- Chi può solo leggere scarica ma non carica né toglie.
- Togliere un allegato lo cancella dal server.

## Link condivisi a tempo

Per mandare una voce a chi non ha Safe. Nella scheda: Condividi, "Con un link".

- **Scadenza**: 1 ora, 1 giorno (predefinito), 7 giorni o 30 giorni.
- **Aperture**: una sola (predefinito), 5, senza limite.
- **Password del link**, facoltativa: chi apre dovrà scriverla. Mandala per un'altra strada, non nello stesso messaggio.

Il link contiene la chiave dopo il `#`, che il browser non manda al server. Chi lo apre vede una pagina di sola lettura con una **copia** della voce com'era in quel momento: nome, utente, password, siti, chiave 2FA (con il codice che si aggiorna), dati della carta, note e campi aggiuntivi. Non vede cronologia, allegati, cartella, etichette, preferite né le altre tue voci.

- Ogni apertura riuscita conta. All'ultima, il server cancella il contenuto e la pagina avvisa di copiarlo subito.
- Con la password, i tentativi sbagliati non consumano aperture, fanno aspettare sempre di più e dopo 20 errori il contenuto si cancella.
- Alla scadenza il server cancella il contenuto entro un minuto; la riga del link sparisce del tutto 7 giorni dopo.
- In Condivisi, "Link condivisi", vedi i tuoi link attivi con creazione, scadenza e aperture, e puoi chiuderli prima ("Chiudi").
- Al massimo 200 link per persona e 60 nuovi all'ora.

Cosa protegge e cosa no: vedi [Sicurezza](sicurezza.md).

## Modalità viaggio

Prima di un controllo alla frontiera, o in qualsiasi situazione in cui qualcuno potrebbe obbligarti a sbloccare il telefono: le casseforti che segni spariscono da tutti i tuoi dispositivi, anche dalla copia offline, finché non spegni la modalità. Chi guarda vede solo il resto, senza segni che manchi qualcosa.

1. Metti ciò che vuoi nascondere in una cassaforte diversa dalla Personale (da Condivisi puoi crearne una anche solo per te). La Personale non si può nascondere.
2. Impostazioni, I tuoi dati, Modalità viaggio: segna le casseforti da nascondere ("Sparisce in viaggio").
3. "Attiva la modalità viaggio", con conferma di password o passkey. Se ci sono modifiche non ancora sincronizzate in quelle casseforti, Safe chiede di aspettare che partano.
4. Controlla che ogni dispositivo si sia sincronizzato: uno spento o offline tiene le casseforti finché non torna in rete.
5. Al ritorno: "Spegni la modalità viaggio", di nuovo con password o passkey. Le casseforti tornano intere.

Mentre è attiva non puoi cambiare quali casseforti nascondere. I limiti (cosa sa il server, link già creati) sono in [Sicurezza](sicurezza.md).

## Blocco automatico e ricarica della pagina

- **Blocco automatico** (Impostazioni, Comportamento): dopo 1, 5 (predefinito), 15 minuti o 1 ora senza usare Safe. Conta come uso qualsiasi tocco, clic, tasto o rotella. Il controllo vale per tutte le schede aperte insieme: bloccare in una blocca tutte.
- **Bloccare** toglie dalla memoria le chiavi, chiude le finestre aperte, svuota gli appunti se c'è un segreto copiato e annulla la conferma recente sul server (le operazioni delicate chiederanno di nuovo la password). Per riaprire bastano la password principale o una passkey che apre Safe; non serve la rete.
- **Ricaricare la pagina** (F5, Cmd+R, il gesto di ricarica sul telefono) non blocca Safe, finché non è passato il tempo del blocco automatico. Chiudere la scheda e riaprirla, o riaprire il browser, chiede invece di nuovo la password. Il meccanismo è descritto in [Crittografia](crittografia.md).

## Appunti

Quando copi un dato segreto (password, codice 2FA, numero e CVV della carta, campi segreti, chiave di un link), Safe svuota gli appunti dopo 15, 30 (predefinito) o 60 secondi, oppure mai (Impostazioni, Comportamento). Nome utente e dati non segreti restano negli appunti.

- Il browser permette di svuotare gli appunti solo quando la pagina è in primo piano: se in quel momento sei in un'altra app, Safe lo fa appena torni.
- Bloccando o chiudendo la pagina Safe prova a svuotarli subito.
- Safe non può cancellare le copie fatte da altri programmi: cronologia degli appunti di Windows, gestori di appunti, appunti condivisi fra dispositivi. Se li usi, tienilo presente.

## Riempimento automatico nelle app

Nelle app per Android, iPhone, iPad e Mac, Safe può riempire le password nelle altre app e nei siti al posto del gestore del sistema: l'app lo propone dopo l'accesso, insieme allo sblocco con il volto o l'impronta, e lo trovi in **Impostazioni > Comportamento > Riempimento automatico > Attiva**. Tocchi il campo di accesso, scegli Safe, dai l'impronta o il volto e scegli la voce, senza aprire l'app. Su iPhone, iPad e Mac crea e usa anche le passkey dei siti. Su Android e su iOS 26.2 o successivo, dopo un accesso nuovo, Safe propone anche di salvare la password. Dettagli nelle guide delle app: [Android](app-android.md#il-riempimento-automatico), [iPhone e iPad](app-iphone.md#il-riempimento-automatico), [Mac](app-mac.md#il-riempimento-automatico). Nel browser c'è [l'estensione](estensione.md).

## Uso offline e sincronizzazione

Safe tiene su ogni dispositivo una copia degli stessi blocchi cifrati che ha il server. Senza rete puoi:

- aprire l'app (dopo averla aperta almeno una volta online) e sbloccarla con la password o con una passkey che apre Safe;
- leggere, cercare, copiare, vedere i codici 2FA;
- aprire gli allegati che il dispositivo ha già scaricato;
- creare, modificare, spostare nel cestino ed eliminare voci, spostarle fra cartelle e fra casseforti (se non hanno allegati);
- usare il generatore e i controlli locali della pagina Salute.

Senza rete **non** puoi: caricare allegati o aprire quelli non ancora scaricati, creare o chiudere link, scaricare icone, controllare le password violate, cambiare la modalità viaggio, gestire casseforti e persone, vedere i dispositivi, amministrare. Il primo accesso su un dispositivo nuovo richiede la rete.

**Gli allegati.** Dopo ogni sincronizzazione Safe scarica da sola gli allegati che mancano, cifrati come stanno sul server, fino a 1 GB per dispositivo. Impostazioni, I tuoi dati, "Copia su questo dispositivo" dice quante voci e quanti allegati ci sono. Quelli che nessuna voce usa più vengono tolti. L'estensione per i browser tiene solo le voci.

**Se il server si rompe** e non hai una sua copia, da qualsiasi dispositivo con tutto dentro lo puoi ricostruire: vedi [Copie e ripristino](copie-e-ripristino.md#ricostruire-il-server-da-un-dispositivo).

Le modifiche fatte offline restano in una coda sul dispositivo, cifrate con la chiave del tuo account, e partono da sole: quando torna la rete, quando riapri l'app, quando il server avvisa che c'è qualcosa di nuovo. Lo stato in basso a sinistra mostra quante sono "in attesa".

**Conflitti.** Se la stessa voce è cambiata in due posti, resta quella che è arrivata prima al server e l'altra diventa una voce nuova con "(copia in conflitto)" nel nome, nella stessa cassaforte: non si perde niente, scegli tu quale tenere. Se le due modifiche sono identiche, la copia non si crea.

**Casi particolari.**

- Se mentre eri offline hai perso l'accesso a una cassaforte (o il permesso di modificarla), le tue modifiche finiscono nella Personale con "(recuperata)" nel nome.
- Se qualcuno è uscito da una cassaforte, le modifiche aspettano che un proprietario rinnovi la chiave (lo fa la sua app da sola) e Safe lo dice.
- Se la sessione è scaduta (30 giorni in cui quel dispositivo non si è collegato al server, oppure 90 giorni dall'accesso) o la password è stata cambiata da un altro dispositivo, Safe mostra "La sessione è finita: puoi leggere e modificare, ma per sincronizzare devi accedere di nuovo". Le modifiche restano in coda finché non rientri.
- Se un dispositivo viene scollegato da Impostazioni, Dispositivi, o l'account viene sospeso, alla prima connessione cancella la sua copia locale.

Il funzionamento interno è in [Architettura](architettura.md).

## Avvisi sull'account

Safe ti avvisa di quello che succede al tuo account, su tutti i dispositivi collegati: un nuovo accesso (con il dispositivo e l'indirizzo IP), un tentativo con la password sbagliata, la password giusta con il codice 2FA sbagliato, un accesso con il kit di recupero, il cambio della password principale o dell'app 2FA, codici di riserva o kit nuovi, passkey aggiunte o tolte, un dispositivo scollegato, e quello che fa un amministratore sul tuo account (reset della password, sospensione, cambio di ruolo).

- **In cima all'app**: un riquadro "Novità sul tuo account" con gli avvisi non letti. **Ero io, ok** li segna come letti su tutti i dispositivi; **Controlla i dispositivi** porta alle impostazioni, dove puoi scollegare quello che non riconosci. I tentativi falliti e gli accessi insoliti sono in rosso.
- **Come notifica del sistema**: nelle app per Mac, Windows, iPhone e Android, e nell'estensione per i browser. Nel browser serve il permesso: Impostazioni, Dispositivi, Attività dell'account, Notifiche del sistema, **Attiva**.
- **In Impostazioni, Dispositivi, Attività dell'account**: le ultime righe, e con **Vedi tutto** tutte quelle conservate, divise per giorno. Righe uguali una dopo l'altra diventano una sola con il conto.

Quello che fai da un dispositivo non viene segnalato a quel dispositivo, solo agli altri. Su un dispositivo appena collegato gli avvisi vecchi compaiono nell'elenco ma non suonano come notifiche.

Se un avviso non ti torna (un accesso che non hai fatto, tentativi falliti ripetuti): cambia la password principale, scollega i dispositivi che non riconosci e, se il codice 2FA era giusto, rinnova anche la verifica in due passaggi.

## Uscire da un dispositivo

Impostazioni, I tuoi dati, "Esci da questo dispositivo" cancella la copia locale: i dati restano sul server. Se ci sono modifiche non ancora sincronizzate, Safe avvisa che andranno perse. Per rientrare serviranno password, chiave segreta e 2FA, oppure una passkey.

## Lingua

Impostazioni, Comportamento, Lingua: italiano o inglese. Senza una scelta Safe usa la lingua del sistema: italiano per chi lo usa, inglese per tutti gli altri. La scelta vale per quel browser e ricarica la pagina.

## Esportare

Impostazioni, I tuoi dati, "Esporta": scegli una password solo per quel file (con le stesse regole della password principale) e conferma con la tua. Safe scarica `safe-AAAA-MM-GG.safe`, cifrato con quella password. Dettagli in [Copie e ripristino](copie-e-ripristino.md).
