# Sicurezza e modello di minaccia

*[Read in English](en/sicurezza.md)*

Questa pagina dice da cosa ti protegge Safe, da cosa no, e cosa puoi fare tu. È coerente con il file `SECURITY.md` del repository e lo approfondisce. Per i dettagli della cifratura vedi [Crittografia](crittografia.md).

## In sintesi

- Le voci si cifrano sul tuo dispositivo prima di partire. Il server conserva solo blocchi cifrati e non ha le chiavi per aprirli.
- Per aprire i tuoi dati servono la password principale **e** la chiave segreta da 256 bit. Nasce sul dispositivo e non arriva mai in chiaro al server, che ne conserva solo una copia cifrata con la chiave account e non può aprirla (serve ai dispositivi nuovi aperti con una passkey o con il kit). Chi ruba il database non può nemmeno cominciare a indovinare la password.
- Le chiavi condivise usano un accoppiamento classico più post-quantistico (P-384 con ML-KEM-1024, ECDSA P-384 con ML-DSA-87): per romperle servono entrambe le rotture.
- Membri, ruoli e chiavi delle casseforti sono in un registro firmato dai proprietari: un server manomesso non può aggiungersi né aggiungere altri.
- **Il punto debole principale** è quello di ogni web app: il codice dell'app arriva dal server. Chi prende il controllo del server può servirti una versione modificata che ruba la password quando la scrivi. Per questo Safe va tenuto in rete di casa o dietro una VPN, non esposto su Internet senza necessità.
- Safe è alla versione 0.1 e **non ha ancora ricevuto una revisione di sicurezza professionale esterna**.

## Cosa protegge Safe

Sono cifrati sul dispositivo e illeggibili per il server: nome di ogni voce, nomi utente, password, siti, chiavi 2FA, note, campi aggiuntivi, dati di carte, documenti e identità, cronologia delle password, cartelle, etichette, icone scelte, preferiti, il contenuto e i nomi degli allegati, i nomi e i colori delle casseforti, il contenuto dei link, il tuo profilo (chiavi conosciute delle persone, registri approvati, preferenze).

## Cosa vede il server

Il server deve sapere alcune cose per funzionare. Chi controlla il server, o ne ruba il database, vede:

- email e nomi delle persone, ruolo (amministratore o utente), stato, data di creazione;
- chi condivide con chi, con quale ruolo, e chi ha accettato;
- quante voci ci sono in ogni cassaforte, quando cambiano, la loro dimensione arrotondata (i testi sono riempiti a multipli di 256 byte);
- gli indirizzi IP e il tipo di dispositivo delle sessioni ("iPhone, Safari"), l'ultima attività;
- quanti allegati ha ogni voce e quanto pesano (arrotondato a 256 byte), quando sono stati caricati;
- quanti link sono stati creati, quando scadono, quante volte e da quali indirizzi IP sono stati aperti, se hanno una password;
- i siti di cui si chiede l'icona;
- i primi 5 caratteri dello SHA-1 delle password controllate fra quelle violate;
- se la modalità viaggio è attiva e quali casseforti sono segnate da nascondere;
- quante passkey ha ogni persona, se ha un kit di recupero, quanti codici di riserva le restano;
- il registro delle attività, con indirizzi IP ed etichette degli inviti.

## Scenari

| Chi attacca | Cosa ottiene |
|---|---|
| Ruba il database o una copia | Blocchi cifrati. Indovinare la password non basta: serve anche la chiave segreta da 256 bit. Nel database ce n'è solo una copia cifrata con la chiave account, che si apre solo dopo aver già aperto l'account |
| Ruba database **e** `server.key` | In più: i segreti 2FA delle persone e la possibilità di verificare le prove di accesso. I dati restano chiusi dietro password e chiave segreta |
| Registra oggi il traffico per decifrarlo con un futuro computer quantistico | Le chiavi condivise usano ML-KEM-1024 insieme a P-384: vanno rotte entrambe. Il traffico è inoltre in HTTPS e i contenuti sono già cifrati con AES-256 |
| Controlla il server e risponde dati falsi (con l'app integra) | Non può aggiungersi a una cassaforte, sostituirne la chiave o riportare indietro una password. Può negare il servizio, nascondere aggiornamenti o far sparire voci |
| Controlla il server e **cambia l'app** | Tutto. Vedi "Cosa NON protegge" |
| Sito falso che imita Safe | Le passkey non funzionano su un altro indirizzo. La password scritta in un sito falso, invece, il sito falso la vede: insieme a chiave segreta e codice 2FA rubati gli basterebbe |
| Prova password a ripetizione sul server | Attese crescenti e 2FA obbligatoria. E comunque gli manca la chiave segreta |
| Prende un dispositivo bloccato | Dati locali cifrati. Qui la chiave segreta è presente, quindi la difesa è la password principale, protetta da Argon2id con 128 MiB e 4 passate |
| Prende un dispositivo sbloccato, o lo controlla con un programma malevolo | Ciò che vedi tu |
| Ti obbliga a sbloccare il telefono a un controllo | Con la modalità viaggio attiva, solo le casseforti non nascoste |

### Furto del database o delle copie

Nel database ci sono, per ogni voce, un blocco cifrato con AES-256-GCM e la chiave della sua cassaforte. Le chiavi delle casseforti sono chiuse con le chiavi pubbliche delle persone; le chiavi private sono chiuse con la chiave dell'account; la chiave dell'account è chiusa con una chiave derivata da password principale **più** chiave segreta.

La prova di accesso salvata sul server è un HMAC con `server.key` di un valore che dipende da password e chiave segreta. Chi ha il database non ha un "hash della password" da attaccare: senza la chiave segreta (256 bit casuali) ogni tentativo è inutile, qualunque sia la password.

Con anche `server.key` l'attaccante legge i segreti 2FA (cifrati con quella chiave) e può verificare le prove di accesso, ma per queste serve ancora la chiave segreta. Per questo `server.key` va conservata **separata** dal database: il danno resta comunque limitato alla 2FA.

### Il server mente

Un server manomesso, ma con l'app integra sul tuo dispositivo, può provare a:

- **aggiungere sé stesso o altri a una cassaforte, cambiare ruoli, sostituire la chiave**: i dispositivi accettano una pagina del registro solo se firmata da chi era proprietario nella pagina prima, e la chiave della cassaforte vale solo se ha l'impronta scritta nel registro. Rifiutato;
- **rimandare una versione vecchia di una voce**: ogni voce contiene un contatore cifrato; una versione più vecchia di quella vista viene rifiutata e la tua viene rimandata;
- **far ricomparire una voce eliminata**: il dispositivo ricorda il contatore delle voci eliminate e rifiuta le versioni vecchie, con un avviso;
- **riportare indietro il profilo** (chiavi conosciute, registri approvati): il dispositivo ne tiene una copia e accetta dal server solo aggiunte;
- **sostituire la chiave pubblica di una persona**: se la conoscevi già, Safe avvisa e blocca la condivisione;
- **sostituire la chiave di recupero**: Safe avvisa ("La chiave di recupero del server è cambiata");
- **mandare la cronologia di una cassaforte biforcata**: la cassaforte resta ferma alla copia buona del dispositivo, leggibile, con un avviso.

Cosa può comunque fare: non rispondere, nascondere aggiornamenti, far sparire voci o casseforti, mostrare dati vecchi a un dispositivo nuovo (vedi sotto).

Due limiti da conoscere. Il **nome** e l'email di una persona non sono firmati: un server ostile può scriverli sbagliati, e per questo il numero di sicurezza si confronta a voce. Le **voci** di una cassaforte condivisa non dicono chi le ha scritte: chi è in sola lettura ne ha la chiave, e se controlla anche il server può far arrivare agli altri una voce sua. Da solo non può: un server onesto rifiuta le sue scritture.

### Sessione rubata

Chi copia la sessione di un dispositivo (non le chiavi) non legge niente: le voci restano cifrate. Non può nemmeno cambiare password e 2FA o eliminare casseforti: chiedono la conferma recente. Può però fare danni: segnare come eliminate le tue voci sul server, vedere i nomi e le email delle persone che lo usano. Le voci perse si recuperano dalle copie giornaliere; la sessione si chiude da **Impostazioni > Dispositivi**.

## Cosa NON protegge

- **Un server compromesso che cambia l'app.** In ogni web app il codice arriva dal server: chi ne prende il controllo può servirti una versione che ruba la password quando la scrivi. L'[app per Mac](app-mac.md) toglie questo rischio sul Mac, perché il codice dell'interfaccia è dentro l'app firmata; sugli altri dispositivi resta. Nel frattempo: non esporre Safe su Internet, usa una VPN, tieni il server aggiornato.
- **Un dispositivo infetto mentre Safe è aperto.** Chi legge la memoria o lo schermo vede ciò che vedi tu.
- **Codice estraneo dentro la pagina mentre Safe è aperto**: un'estensione del browser con permesso sul sito, o un attacco che superasse CSP e Trusted Types. Vede ciò che vedi tu e, finché la scheda può riaprirsi dopo un ricaricamento, può prendersi la chiave dell'account custodita per la ripresa. Bloccare cancella subito quella copia. Dai alle estensioni il permesso su Safe solo se ti fidi.
- **Un amministratore disonesto.** Il reset assistito esiste perché gli amministratori custodiscono una chiave di recupero. Il codice 2FA della persona è richiesto dal server, non dalla matematica: un amministratore che controlla anche il server, con la propria password, può aggirarlo. Dai quel ruolo solo a chi ti fidi davvero.
- **Un ex amministratore.** Togliere il ruolo non cambia la chiave di recupero. Chi se l'è tenuta e ottiene anche una copia del database può aprire gli account.
- **Chi ha già visto una password condivisa.** Togliere una persona cambia la chiave, ma ciò che ha letto resta letto: cambia la password sul sito. Gli allegati non vengono ricifrati.
- **Quello che un dispositivo compromesso ha già letto.** Se pensi che qualcuno abbia usato un tuo dispositivo con Safe aperta, cambiare la password non basta: usa **Impostazioni > Accesso > Chiavi dell'account > Cambia tutte** ([come funziona](#cambiare-tutte-le-chiavi)). Le password già viste restano viste: cambiale sui siti, a partire dalle più importanti.
- **Un dispositivo scollegato che resta offline.** Non riceve l'ordine di cancellarsi. Resta protetto dalla password principale.
- **Il primo incontro.** La chiave di una persona si ricorda la prima volta che la si vede. Fra chi invita e chi è invitato la protegge il link d'invito; fra due invitati, un server malevolo potrebbe scambiarla proprio quella prima volta. Confrontate il numero di sicurezza in Condivisi.
- **Un dispositivo nuovo e un server che mente.** I dispositivi già in uso rifiutano dati più vecchi di quelli visti. Uno appena collegato non ha memoria: un server malevolo potrebbe mostrargli una situazione passata.
- **Un ripristino finto.** Un server malevolo può dichiarare di essere tornato a una copia precedente: i dispositivi accettano voci eliminate, ma lo mostrano per tre giorni. Se nessuno ha ripristinato niente, è un allarme.
- **Modifiche offline di un account reimpostato.** Il reset (e l'uso del kit di recupero) svuota i vecchi dispositivi, comprese le modifiche non ancora inviate.
- **Le copie di sicurezza.** Un allegato, un link o una voce eliminati restano nelle copie giornaliere fino a 7 giorni. Sono cifrati come tutto il resto, ma ci sono.
- **Il browser chiuso di colpo con Safe aperta.** La chiave per la ripresa dopo un ricaricamento sta nel `sessionStorage` della scheda, cifrata con una chiave del browser tenuta in IndexedDB. Alcuni browser salvano su disco anche il `sessionStorage` per ripristinare le schede: se il browser si chiude senza che Safe sia stata bloccata, quei dati possono restare nei file del browser finché non riapri Safe, che li cancella. Chi ha accesso ai file del tuo profilo del browser ha già molto potere; bloccare prima di chiudere toglie anche questo.
- **Un file cifrato senza la sua voce.** La chiave di un file della pagina Cifra sta solo nella voce: eliminata quella per sempre, il contenuto è perso. E l'originale resta in chiaro dov'era finché non lo elimini tu.
- **Le tracce di un file grande aperto.** Mentre apri un file molto grande il browser può appoggiarne una parte su disco, nella sua area privata, finché non chiudi la pagina. Se ti serve evitarlo, usa un disco cifrato (FileVault, BitLocker).
- **Le informazioni che il server vede**, elencate sopra.

## Cambiare tutte le chiavi

**Impostazioni > Accesso > Chiavi dell'account > Cambia tutte** serve quando qualcuno può aver preso le chiavi da un dispositivo sbloccato. In un colpo solo cambiano la password principale, la chiave segreta, la chiave dell'account, l'identità (cifratura e firma), il kit, i codici di riserva e la chiave di ogni cassaforte di cui sei proprietario, con le voci cifrate di nuovo.

- **Il foglio viene prima.** Safe mostra la chiave segreta e il kit nuovi e cambia le chiavi solo dopo che li hai salvati. Il server applica tutto o niente.
- **Il passaggio è firmato.** L'identità vecchia firma l'ultima pagina del registro di ogni cassaforte, che la sostituisce con la nuova. Da lì in poi la vecchia non può più firmare niente.
- **Gli altri dispositivi si svuotano** e le passkey si tolgono. Le modifiche fatte offline e mai sincronizzate su quei dispositivi si perdono.
- **Dalle casseforti di altri si esce**, perché solo un proprietario può firmare la tua chiave nuova. La loro chiave si rinnova da sola, perché chi ha rubato la tua la conosceva; poi un proprietario ti invita di nuovo.
- **Le altre persone vedono un avviso** e confrontano con te il numero di sicurezza prima di condividere ancora.

Cosa resta fuori:

- le copie del server fatte prima, che le chiavi vecchie aprono ancora (quelle giornaliere durano 7 giorni);
- gli allegati, che non si cifrano di nuovo: la loro chiave è dentro la voce, e chi l'aveva può usarla solo se ottiene anche il file dal server;
- la chiave di recupero degli amministratori, se sul server ci sono altre persone. Se sei solo, cambia anche quella. Altrimenti chi ha rubato le chiavi di un amministratore e ottiene anche il database può aprire gli account: in quel caso conviene un server nuovo.

Con una cartella sincronizzata il cambio non parte, perché un dispositivo rimasto indietro rimetterebbe le chiavi vecchie: smetti di usare la cartella su tutti, cambia le chiavi, poi scegli una cartella nuova.

## Dati sul dispositivo

| Dove | Cosa | Protezione |
|---|---|---|
| IndexedDB (`safe`) | Gli stessi blocchi cifrati del server, allegati compresi, il profilo cifrato, le modifiche in attesa (cifrate con la chiave dell'account), l'elenco delle persone (nomi, email, chiavi pubbliche), i dati del tuo account come li manda il server | Cifrati, tranne l'elenco delle persone e i metadati |
| IndexedDB (`safe`) | **La chiave segreta**, con email e nome, per non chiederla a ogni sblocco | In chiaro. Da sola non apre niente: serve la password |
| IndexedDB (`safe`) | Una chiave AES del browser non esportabile, solo mentre Safe è aperta, per la ripresa dopo un ricaricamento | Cancellata al blocco, all'uscita e alla scadenza |
| sessionStorage | La chiave dell'account cifrata con quella chiave, solo nella scheda aperta | Vale solo per un ricaricamento vero, entro il tempo del blocco automatico |
| localStorage | Lingua, opzioni del generatore, ordinamento, identificativi delle voci recenti | Non segreti. Gli identificativi sono casuali; i recenti si cancellano uscendo dal dispositivo |
| IndexedDB (`safe`) | Quali cartelle e sezioni hai lasciato aperte | Cifrate con la chiave dell'account: i nomi delle cartelle non si leggono con Safe bloccata |
| Cache del service worker | Solo i file dell'app, mai le risposte dell'API | Pubblici |

Le chiavi in chiaro (account, casseforti, identità) stanno solo in memoria, solo mentre Safe è aperta e sbloccata.

**L'estensione per i browser** tiene le stesse cose nella memoria propria dell'estensione, che le pagine dei siti non possono leggere, più l'indirizzo del server e il gettone di sessione (in chiaro: chi lo prende può sincronizzare i blocchi cifrati, non aprirli). Le password escono dal motore dell'estensione solo verso la sua finestra, o verso la pagina di un sito per le voci di quel sito e dopo un clic. Il server accetta il gettone nell'intestazione `X-Safe-Sessione` solo dalle origini delle estensioni: una pagina qualunque non può usarlo. Dettagli in [L'estensione per i browser](estensione.md#sicurezza).

**Il riempimento automatico nelle app** (Android, iPhone, iPad, Mac) tiene sul dispositivo un elenco delle voci di accesso, password comprese, chiuso con una chiave del chip sicuro (Keystore o Secure Enclave) che si usa solo dopo l'impronta o il volto registrati oggi: è la stessa protezione dello sblocco biometrico, che apre già tutto il caveau. Si tiene solo se Safe è il servizio di riempimento scelto, e si cancella uscendo dal caveau o cambiando modalità. Un riconoscimento non riuscito non apre e non cancella niente: si riprova; se i volti o le impronte registrati cambiano, l'elenco non si apre più e Safe lo rifà al prossimo sblocco. Le app che chiedono la compilazione non ricevono niente finché tu non scegli una voce. Su iPhone, iPad e Mac nel registro dei suggerimenti del sistema vanno siti e nomi utente, mai le password.

## Difese del server

**Accesso e sessioni**

- Cookie di sessione `__Host-safe` (in HTTPS): `HttpOnly`, `Secure`, `SameSite=Strict`, valore casuale da 256 bit salvato sul server solo come impronta SHA-512.
- Sessioni: scadono dopo 30 giorni senza contatti e comunque dopo 90 giorni dall'accesso.
- Operazioni delicate: richiedono password o passkey negli ultimi 5 minuti. Bloccare Safe annulla subito questa conferma anche sul server.
- Per un'email sconosciuta il server risponde con un sale finto ma sempre uguale, e con lo stesso errore: non si scopre chi ha un account.
- I codici TOTP valgono una volta sola; i codici di riserva sono salvati come HMAC.

**Contro le richieste da altri siti**

- Ogni richiesta che modifica qualcosa deve avere l'intestazione `Origin` uguale a `SAFE_URL` e corpo JSON (o byte, per gli allegati).
- Richieste con `Sec-Fetch-Site` diverso da `same-origin` o `none` sono respinte.

**Intestazioni**

- `Content-Security-Policy`: `default-src 'none'`, script e stili solo dal sito stesso (più WebAssembly per Argon2id), nessun form verso altri siti, nessun incorniciamento, **Trusted Types obbligatori**.
- `Strict-Transport-Security` per due anni (in HTTPS), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`.
- `Cross-Origin-Opener-Policy`, `Cross-Origin-Resource-Policy` e `Cross-Origin-Embedder-Policy` isolano la pagina.
- `Permissions-Policy` spegne fotocamera, microfono, posizione, pagamenti e USB; permette passkey e scrittura negli appunti solo al sito stesso.
- `X-Robots-Tag: noindex, nofollow`.

**Contenuti**

- I file dell'app si leggono tutti all'avvio: un percorso richiesto è solo una chiave in una tabella, mai un file sul disco.
- Allegati e icone tornano sempre come file da scaricare (`Content-Disposition: attachment`, `nosniff`). L'app mostra solo tipi innocui (immagini a punti, PDF, testo, audio, video); il resto si scarica come file generico.
- Gli indirizzi dei siti diventano collegamenti solo se sono `http` o `https`: un `javascript:` importato da un file non diventa mai un collegamento.
- Ogni dato in ingresso è controllato per forma e dimensione; i corpi troppo grandi sono rifiutati prima di leggerli.

**Archivio e contenitore**

- Database, copie e chiave del server sono leggibili solo dal processo di Safe (file `600`, cartelle `700`, `umask 077`).
- SQLite con `secure_delete`: il contenuto cancellato viene sovrascritto nel file.
- Contenitore in sola lettura, senza capacità, `no-new-privileges`, utente non root, limiti di memoria (512 MB), processi (200) e CPU (1).

## Limiti ai tentativi

Gli errori si contano nel database, quindi valgono anche dopo un riavvio. Dopo gli errori "liberi" si aspetta 15 secondi, poi il doppio a ogni errore, fino a un'ora. Il conto riparte dopo 24 ore senza errori, o subito dopo un tentativo riuscito.

| Cosa | Contato per | Errori liberi |
|---|---|---|
| Password principale (e kit di recupero) | Email e indirizzo IP | 5 |
| Password principale, kit e passkey | Indirizzo IP | 20 |
| Codice 2FA o di riserva (accesso, kit, reset, cambio app) | Persona | 5 |
| Codice di avvio e inviti | Indirizzo IP | 5 |
| Conferma della password | Persona | 5 |
| Prova di un link | Link | 5 |
| Prova di un link | Indirizzo IP | 20 |

Altri limiti, tenuti in memoria: 20 errori su uno stesso link cancellano il contenuto; 30 aperture di link e 60 richieste di informazioni su un link al minuto per indirizzo IP; 60 link nuovi all'ora, 200 allegati caricati e 600 scaricati all'ora per persona; 900 icone e 3000 controlli di password violate all'ora per persona; 300 pagine di riletture complete del caveau al minuto per persona.

Con IPv6 si conta la rete `/64`, non il singolo indirizzo: una casa ne ha miliardi. I tentativi falliti in massa su un account si scrivono nel registro al massimo 10 volte l'ora, e negli avvisi hanno pochi posti riservati: non possono riempire il registro né nascondere un accesso riuscito. `test/resistenza.mjs` misura quanto regge il server sotto carico.

Perché i limiti per indirizzo funzionino dietro un proxy, `TRUST_PROXY` deve essere impostato bene: vedi [Installazione](installazione.md).

## Password violate e icone

Sono le uniche richieste che il server fa verso Internet. Le app ne fanno una in più: [le versioni nuove](#versioni-nuove-delle-app).

**Password violate.** Il dispositivo calcola lo SHA-1 della password e manda al tuo server solo i primi 5 caratteri esadecimali. Il server li gira a Have I Been Pwned con il riempimento attivo (`Add-Padding`), così anche la lunghezza della risposta non dice niente, e la rimanda al dispositivo, dove avviene il confronto. Have I Been Pwned vede l'indirizzo del server, non il tuo, e un prefisso che corrisponde a centinaia di password. Il server tiene in memoria le risposte per 6 ore.

**Icone.** Quando scrivi un sito nuovo in una voce senza icona, o premi **Dal sito**, il server scarica l'immagine dal sito indicato: il sito vede l'indirizzo del server, e il server vede quale sito. Per non diventare una porta verso la rete interna, il server:

- rifiuta indirizzi interni (rete di casa, loopback, link-local, CGNAT, multicast, indirizzi di documentazione, IPv6 locali, 6to4 e Teredo), controllandoli dopo aver risolto il nome e a ogni redirect (al massimo 3), e si collega proprio all'indirizzo controllato;
- accetta solo `http` e `https` sulle porte 80 e 443, senza credenziali nell'indirizzo, entro 8 secondi;
- accetta solo immagini a punti fino a 1 MB, riconosciute dai primi byte (PNG, JPEG, GIF, WebP, ICO, AVIF, BMP; mai SVG) e le restituisce come file da scaricare.

L'icona scelta si salva cifrata dentro la voce.

## Versioni nuove delle app

Un'app installata a mano non si aggiorna da sola, e chi non lo sa resta con una versione vecchia. Per questo le app per Mac, Windows e Android (non l'iPhone) controllano una volta al giorno se ne è uscita una nuova.

- **Cosa parte.** Una richiesta a `api.github.com` per l'elenco pubblico delle release. Non contiene niente di tuo, nemmeno la versione che hai. GitHub vede l'indirizzo IP da cui arriva, come per qualsiasi visita.
- **Cosa resta.** Solo i numeri di versione e se una release corregge problemi di sicurezza. Titoli, testi e indirizzi della risposta non entrano nell'app.
- **Cosa succede.** Compare un avviso con il pulsante **Scarica**, che apre nel browser la pagina delle release. Safe non scarica e non installa niente da sola.
- **Come si spegne.** Impostazioni > Comportamento > Aggiornamenti > Avvisami delle versioni nuove. Spento, la richiesta parte solo se premi **Controlla adesso**.

Il controllo parte dall'app anche quando usa un server Safe. Il server non lo fa.

## Allegati

Ogni file è cifrato nel browser con una chiave casuale da 256 bit, che sta solo dentro la voce (cifrata a sua volta). Il server tiene il blocco cifrato e sa a quale voce e cassaforte appartiene: lo consegna a chi ne è membro e ha accettato, lo lascia caricare o cancellare solo a proprietari ed editor. Un file si può caricare solo per una voce che è già sul server: così, quando la voce viene eliminata per sempre o la cassaforte cancellata, se ne va anche lui. Un file caricato e poi non messo nella voce (salvataggio annullato) resta legato alla voce finché lei esiste: occupa spazio, non è leggibile da nessuno. Limiti: 25 MB a file, 100 per voce, 1 GB per proprietario. Le app e il browser tengono una copia degli allegati sul dispositivo, nella stessa forma cifrata del server: la chiave resta solo dentro la voce.

## File cifrati

La pagina Cifra lavora tutta sul dispositivo: al server non arrivano né il file, né la versione cifrata, né la chiave o il nome; vede solo una voce in più. Il formato è age, con una chiave casuale da 160 bit. Dettagli in [Come funziona la crittografia](crittografia.md#file-cifrati-pagina-cifra).

## Link per chi non ha Safe

Il contenuto (una copia della voce, senza cronologia né allegati) è cifrato con una chiave che sta solo nel link, dopo il `#`: il browser non la manda al server. Chi crea il link sceglie scadenza (al massimo 30 giorni), aperture e, se vuole, una password. Il server consegna il contenuto solo a chi dimostra di avere la chiave del link (e la password): i tentativi sbagliati non consumano aperture, rallentano sempre di più e dopo 20 errori il contenuto si cancella. A scadenza o all'ultima apertura il server cancella il contenuto.

- **Chi ha il link lo apre.** Senza password, il link è la chiave: chi lo intercetta (chat, email, anteprime dei messaggi) lo apre come il destinatario. La password va mandata per un'altra strada.
- **Ciò che è stato letto resta letto.** Revocare o far scadere un link non toglie niente a chi l'ha già aperto: se serve, cambia la password sul sito.
- **La chiave 2FA viaggia con la voce.** Se la voce ha una chiave 2FA, chi apre il link può generare i codici finché la chiave non viene cambiata sul sito.
- **La password del link è un ostacolo per chi ha il link, non per il server.** Il server non può provarla da solo, perché la prova dipende anche dalla chiave del link, che non ha. Ma un server che serve una pagina modificata può rubare chiave e password a chi apre, come per il resto dell'app.
- **Chi riceve non è identificato.** Chi l'ha mandato vede quante volte è stato aperto, non da chi.

## Modalità viaggio

Con la modalità viaggio attiva, le casseforti segnate spariscono dai tuoi dispositivi alla sincronizzazione successiva e il server si comporta come se non esistessero per te. Attivarla e disattivarla chiede la password o la passkey. Protegge da chi ti obbliga a sbloccare il telefono a un controllo; non dal server o da un amministratore.

- Spariscono dai dispositivi che si sincronizzano: uno spento o offline le tiene finché non torna in rete. Attivala prima di partire e controlla che ogni dispositivo si sia aggiornato.
- Restano nel profilo cifrato gli identificativi delle casseforti nascoste e i loro registri dei membri (non nomi né voci): servono a riprenderle senza doverle accettare di nuovo.
- Una modifica fatta offline su un altro dispositivo, in una cassaforte nascosta, resta nella sua coda (cifrata, non mostrata) e parte al ritorno.
- I link già creati restano elencati con il loro titolo: revoca prima di partire quelli che riguardano le casseforti nascoste.
- Mentre è attiva, se il server dichiara un ripristino da una copia, le casseforti che mancano non vengono ricopiate nella Personale: in viaggio una cassaforte che manca si considera nascosta.
- Attivazione e disattivazione non compaiono nel registro delle attività, che si legge dall'app.

## Consigli per chi installa

1. **Non esporre Safe su Internet se non serve.** Rete di casa più VPN è la configurazione consigliata: riduce di molto la possibilità che qualcuno prenda il server e cambi l'app.
2. **HTTPS con un certificato valido, sempre.** Non cercare modi per farlo andare in HTTP: Safe si rifiuta di partire, e i browser bloccherebbero comunque cifratura, passkey e uso offline.
3. **Proteggi la macchina.** Chi è root sul server può cambiare l'app servita. Aggiornamenti automatici di sicurezza, accesso SSH solo con chiave, pochi servizi, firewall, disco cifrato se la macchina può essere rubata.
4. **Aggiorna Safe, Docker e il proxy.** Vedi [Aggiornare](aggiornare.md).
5. **Copie fuori dalla macchina**, e `server.key` in un posto diverso dal database. Vedi [Copie e ripristino](copie-e-ripristino.md).
6. **Crea subito il primo account** dopo l'installazione: finché non esiste, chi legge i log e raggiunge il server può crearlo.
7. **`TRUST_PROXY=1` solo dietro un proxy tuo**, e porta 7233 non raggiungibile da altri.
8. **Almeno due amministratori fidati**, o un kit di recupero stampato. Pochi amministratori: il ruolo dà potere vero.
9. **Guarda il registro delle attività** ogni tanto: accessi respinti ripetuti, accessi da indirizzi che non conosci, ruoli cambiati.
10. **Finché Safe è alla versione 0.1**, tieni una copia delle password davvero importanti anche altrove.

## Consigli per chi usa

1. **Password principale lunga e unica**: quattro o cinque parole a caso. Non usarla altrove.
2. **Il foglio con chiave segreta, kit e codici di riserva fuori dal computer**, per esempio stampato.
3. **Estensioni del browser**: limita il loro accesso al sito di Safe, o usa un profilo del browser dedicato senza estensioni. Un'estensione con permesso sulla pagina vede ciò che vedi tu.
4. **Blocca Safe** quando lasci il dispositivo e scegli un blocco automatico breve. Blocca prima di chiudere il browser.
5. **Confronta il numero di sicurezza** con le persone con cui condividi qualcosa di importante.
6. **Mai scrivere la password principale altrove che in Safe**, e controlla l'indirizzo prima di scriverla. Le passkey ti proteggono dai siti falsi.
7. **Dispositivi**: sistema aggiornato, blocco schermo, cifratura del disco. Scollega subito un dispositivo perso.
8. **Dopo aver tolto qualcuno da una cassaforte**, cambia sui siti le password che ha visto.
9. **Link**: la password del link per un'altra strada, scadenza breve, una sola apertura quando basta.

## Maturità e revisioni

Le primitive sono quelle di WebCrypto, `hash-wasm` (Argon2id) e `@noble/post-quantum`. Quest'ultima non ha ancora una revisione indipendente: per questo è sempre affiancata da P-384, così un suo difetto non basta ad aprire nulla. Le passkey usano le firme dei dispositivi di oggi, non ancora post-quantistiche: riguarda l'accesso, non la segretezza dei dati salvati.

Safe non è certificato da alcun ente. Gli algoritmi sono quelli della serie CNSA 2.0 (con in più l'accoppiamento classico e Argon2id), ma algoritmi giusti e prodotto certificato sono due cose diverse.

**Stato delle revisioni:** nessuna revisione di sicurezza professionale esterna, ad oggi. Le versioni 0.1.3 e 0.1.4 vengono da due revisioni interne, fatte con strumenti di IA, di server, app, estensione, resistenza al carico e crittografia. Il repository ha test automatici della crittografia e dell'API (`npm test`), che rifanno i conti con un'altra implementazione (OpenSSL: `test/matematica.test.ts`), gli attacchi già corretti (`test/e2e-attacchi.mjs`) e una prova completa in un browser vero, anche contro un server che mente (`test/e2e.mjs`); vedi [Architettura](architettura.md).

## Segnalare una vulnerabilità

Non aprire una segnalazione pubblica. Usa le Security Advisories private di GitHub:

https://github.com/mvennarini/Safe/security/advisories/new

(oppure "Report a vulnerability" nella scheda Security del repository). Scrivi la versione, cosa hai fatto, cosa succede e perché è un problema. Non provare l'attacco su installazioni di altre persone.
