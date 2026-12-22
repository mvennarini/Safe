# Sicurezza e limiti

*[Read in English](SECURITY.md)*

## Cosa protegge

| Chi attacca | Cosa ottiene |
|---|---|
| Ruba database o backup | Blocchi cifrati. Indovinare la password non basta: serve anche la chiave segreta da 256 bit, e nel database ce n'è solo una copia cifrata con la chiave account, che senza la chiave stessa non serve a nulla |
| Registra oggi il traffico per decifrarlo con un futuro computer quantistico | Le chiavi condivise usano ML-KEM-1024 insieme a P-384: vanno rotte entrambe |
| Controlla il server e risponde dati falsi (con l'app integra) | Non può aggiungersi a una cassaforte, sostituirne la chiave o riportare indietro una password: membri, ruoli e chiavi stanno in un registro firmato dai proprietari. Può negare il servizio, nascondere aggiornamenti o far sparire voci |
| Sito falso che imita Safe | Le passkey non funzionano su un altro indirizzo |
| Prova password a ripetizione | Attese crescenti, 2FA obbligatoria |
| Prende un dispositivo bloccato | Dati locali cifrati. Qui la chiave segreta è presente, quindi la difesa è la password principale con Argon2id a 128 MB |

## Cosa NON protegge

- **Un server compromesso che cambia l'app.** In ogni web app il codice arriva dal server: chi ne prende il controllo può servirti una versione che ruba la password quando la scrivi. Sul Mac lo toglie l'[app per Mac](docs/app-mac.md), che porta con sé il codice dell'interfaccia. Altrove: non esporre Safe su Internet, usa una VPN.
- **Un dispositivo infetto mentre Safe è aperto.** Chi legge la memoria o lo schermo vede ciò che vedi tu.
- **Codice estraneo dentro la pagina mentre Safe è aperto** (un'estensione con permesso sul sito, o un attacco che superasse CSP e Trusted Types). Vede ciò che vedi tu e, finché la scheda può riaprirsi dopo un ricaricamento, può prendersi la chiave dell'account custodita per la ripresa. Bloccare cancella subito quella copia. Dai a estensioni del browser il permesso su Safe solo se ti fidi.
- **Un amministratore disonesto.** Il reset assistito esiste perché gli amministratori custodiscono una chiave di recupero. Il codice 2FA della persona è richiesto dal server, non dalla matematica: un amministratore che controlla anche il server, con la propria password, può aggirarlo. Dai quel ruolo solo a chi ti fidi davvero.
- **Chi ha già visto una password condivisa.** Togliere una persona cambia la chiave, ma ciò che ha letto resta letto: cambia la password sul sito.
- **Un dispositivo scollegato che resta offline.** Non riceve l'ordine di cancellarsi. Resta protetto dalla password principale.
- **Il primo incontro.** La chiave di una persona si ricorda la prima volta che la si vede. Fra chi invita e chi è invitato la protegge il link d'invito; fra due invitati, un server malevolo potrebbe scambiarla proprio quella prima volta. Confrontate il numero di sicurezza in Condivisi.
- **Un dispositivo nuovo e un server che mente.** I dispositivi già in uso rifiutano dati più vecchi di quelli visti. Uno appena collegato non ha memoria: un server malevolo potrebbe mostrargli una situazione passata.
- **Un ripristino finto.** Un server malevolo può dichiarare di essere tornato a una copia precedente: i dispositivi accettano voci eliminate, ma lo mostrano per tre giorni. Se nessuno ha ripristinato niente, è un allarme.
- **Un ex amministratore.** Togliere il ruolo non cambia la chiave di recupero. Chi se l'è tenuta e ottiene anche una copia del database può aprire gli account.
- **Modifiche offline di un account reimpostato.** Il reset svuota i vecchi dispositivi, comprese le modifiche non ancora inviate.
- **Informazioni che il server vede**: email e nomi delle persone, chi condivide con chi, quante voci ci sono, quando cambiano, la dimensione arrotondata, gli indirizzi IP. Inoltre: quanti allegati ha ogni voce e quanto pesano (arrotondato a 256 byte), quanti link sono stati creati, quando scadono e quante volte e da quali indirizzi IP sono stati aperti, i siti di cui si chiede l'icona, i primi 5 caratteri dello SHA-1 delle password controllate, se la modalità viaggio è attiva e quali casseforti sono segnate da nascondere.
- **Le copie di sicurezza.** Un allegato, un link o una voce eliminati restano nelle copie giornaliere fino a 7 giorni. Sono cifrati come tutto il resto, ma ci sono.

## Allegati

Ogni file è cifrato nel browser con una chiave casuale da 256 bit, che sta solo dentro la voce (cifrata a sua volta). Il server tiene il blocco cifrato e sa a quale voce e cassaforte appartiene: lo consegna a chi ne è membro e ha accettato, lo lascia caricare o cancellare solo a proprietari ed editor. Un file si può caricare solo per una voce che è già sul server: così, quando la voce viene eliminata per sempre o la cassaforte cancellata, se ne va anche lui. Un file caricato e poi non messo nella voce (salvataggio annullato) resta legato alla voce finché lei esiste: occupa spazio, non è leggibile da nessuno. Limiti: 25 MB a file, 1 GB per proprietario.

## Link per chi non ha Safe

Il contenuto (una copia della voce, senza cronologia né allegati) è cifrato con una chiave che sta solo nel link, dopo il `#`: il browser non la manda al server. Chi crea il link sceglie scadenza (al massimo 30 giorni), aperture e, se vuole, una password. Il server consegna il contenuto solo a chi dimostra di avere la chiave del link (e la password): i tentativi sbagliati non consumano aperture, rallentano sempre di più e dopo 20 errori il contenuto si cancella. A scadenza o all'ultima apertura il server cancella il contenuto.

- **Chi ha il link lo apre.** Senza password, il link è la chiave: chi lo intercetta (chat, email, anteprime dei messaggi) lo apre come il destinatario. La password va mandata per un'altra strada.
- **Ciò che è stato letto resta letto.** Revocare o far scadere un link non toglie niente a chi l'ha già aperto: se serve, cambia la password sul sito.
- **La password del link è un ostacolo per chi ha il link, non per il server.** Il server non può provarla da solo, perché la prova dipende anche dalla chiave del link, che non ha. Ma un server che serve una pagina modificata può rubare chiave e password a chi apre, come per il resto dell'app.
- **Chi riceve non è identificato.** Chi l'ha mandato vede quante volte è stato aperto, non da chi.

## Password violate e icone

Sono le uniche richieste che il server fa verso Internet. Le app per Mac, Windows e Android chiedono anche a GitHub, una volta al giorno, il numero dell'ultima versione: niente di tuo, e [si può spegnere](docs/sicurezza.md#versioni-nuove-delle-app). Per sapere se una password è comparsa in una violazione, il dispositivo calcola lo SHA-1 e manda al proprio server solo i primi 5 caratteri; il server li gira a Have I Been Pwned con il riempimento attivo e il confronto avviene sul dispositivo. HIBP vede l'indirizzo del server, non il tuo, e un prefisso che corrisponde a centinaia di password.

Per le icone il server scarica l'immagine dal sito indicato: il sito vede l'indirizzo del server, e il server vede quale sito. Il server rifiuta indirizzi interni (rete di casa, loopback, link-local, CGNAT, IPv6 locali), controllandoli dopo aver risolto il nome e a ogni redirect, e si collega proprio all'indirizzo controllato. Accetta solo immagini a punti fino a 1 MB, riconosciute dai primi byte (mai SVG), e le restituisce come file da scaricare. L'icona scelta si salva cifrata dentro la voce.

## Modalità viaggio

Con la modalità viaggio attiva, le casseforti segnate spariscono dai tuoi dispositivi alla sincronizzazione successiva e il server si comporta come se non esistessero per te. Attivarla e disattivarla chiede la password o la passkey. Protegge da chi ti obbliga a sbloccare il telefono a un controllo; non dal server o da un amministratore.

- Spariscono dai dispositivi che si sincronizzano: uno spento o offline le tiene finché non torna in rete. Attivala prima di partire e controlla che ogni dispositivo si sia aggiornato.
- Restano nel profilo cifrato gli identificativi delle casseforti nascoste e i loro registri dei membri (non nomi né voci): servono a riprenderle senza doverle accettare di nuovo.
- Una modifica fatta offline su un altro dispositivo, in una cassaforte nascosta, resta nella sua coda (cifrata, non mostrata) e parte al ritorno.
- I link già creati restano elencati con il loro titolo: revoca prima di partire quelli che riguardano le casseforti nascoste.
- Mentre è attiva, se il server dichiara un ripristino da una copia, le casseforti che mancano non vengono ricopiate nella Personale: in viaggio una cassaforte che manca si considera nascosta.
- Attivazione e disattivazione non compaiono nel registro delle attività, che si legge dall'app.

## Maturità

Le primitive sono quelle di WebCrypto, `hash-wasm` (Argon2id) e `@noble/post-quantum`. Quest'ultima non ha ancora una revisione indipendente: per questo è sempre affiancata da P-384, così un suo difetto non basta ad aprire nulla. Le passkey usano le firme dei dispositivi di oggi, non ancora post-quantistiche: riguarda l'accesso, non la segretezza dei dati salvati.

Safe non è certificato da alcun ente. Gli algoritmi sono quelli della serie CNSA 2.0 (con in più l'accoppiamento classico e Argon2id), ma algoritmi giusti e prodotto certificato sono due cose diverse.

## Segnalare un problema

Non aprire una segnalazione pubblica: usa "Report a vulnerability" nella scheda Security del repository.
