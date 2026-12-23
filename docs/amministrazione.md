# Amministrazione

*[Read in English](en/amministrazione.md)*

In Safe ci sono due figure diverse, che spesso coincidono ma non per forza:

- **Chi gestisce il server**: ha accesso alla macchina, al volume dei dati, ai log e al codice. Di questo parlano [Installazione](installazione.md), [Copie e ripristino](copie-e-ripristino.md) e [Aggiornare](aggiornare.md).
- **Gli amministratori di Safe**: account con il ruolo di amministratore dentro l'app. Di loro parla questa pagina.

## Il ruolo di amministratore

Il primo account creato con il codice di avvio è amministratore. Gli altri entrano come utenti e possono essere promossi.

Un amministratore vede la sezione **Amministrazione**, con:

- l'elenco delle persone: nome, email, ruolo, stato (attivo o sospeso), ultima volta visto;
- gli inviti in attesa, con la scadenza;
- il registro delle attività di tutto il server (ultimi 200 eventi);
- versione di Safe, numero di voci cifrate e dimensione del database.

Da lì può invitare persone, reimpostare password con la persona presente, promuovere o togliere il ruolo di amministratore, sospendere, riattivare ed eliminare account.

Le operazioni delicate chiedono una **conferma recente**: la password principale o una passkey negli ultimi 5 minuti. Vale per: creare inviti, cambiare ruolo, sospendere o riattivare, eliminare un account, iniziare un reset.

Safe impedisce di restare senza amministratori: non puoi togliere il ruolo, sospendere o eliminare l'ultimo amministratore attivo ("Serve almeno un altro amministratore attivo"), né sospendere o eliminare te stesso. Se c'è un solo amministratore, conviene promuoverne un secondo di fiducia o tenere a portata di mano il kit di recupero.

## Inviti

Amministrazione, "Invita": scrivi per chi è (solo un'etichetta per riconoscerlo, fino a 80 caratteri), conferma, e Safe mostra il link con il suo QR.

- Il link vale **una volta sola** e **scade dopo 7 giorni**.
- Le persone invitate entrano con il ruolo di utente.
- L'invito smette di valere anche se chi l'ha creato non è più amministratore o viene sospeso.
- Gli inviti in attesa si vedono nell'elenco e si annullano con "Annulla l'invito".
- Il link contiene, dopo il `#`, l'impronta della tua chiave e della chiave di recupero: il server non la vede, e l'app della persona invitata la usa per controllare che il server non abbia sostituito nessuna delle due.

Mandalo di persona o con un messaggio cifrato: chi ha il link crea l'account.

## Reset assistito della password

Se una persona dimentica la password principale e non ha un kit di recupero, un amministratore può reimpostarla. La persona deve essere **presente** (accanto a te o in videochiamata) con il telefono dell'app 2FA.

1. Amministrazione, la persona, "Gestisci", "Reimposta". Conferma con la tua password o passkey.
2. La persona scrive il codice a 6 cifre che vede nella sua app. Se ha perso il telefono, apri "Ha perso il telefono" e scrivete un suo codice di riserva.
3. Il server controlla il codice e consegna alla tua app una scatola cifrata che contiene la chiave dell'account della persona. La tua app la apre con la **chiave di recupero** e controlla che corrisponda davvero a quella persona.
4. La persona sceglie e scrive la password nuova sul tuo dispositivo.
5. Safe crea anche una **chiave segreta nuova** e la mostra con un QR: inquadralo con il telefono della persona per farla entrare. Il foglio con la chiave si può scaricare o stampare.

Cosa cambia per la persona:

- le sue passkey e i suoi codici di riserva vengono tolti: dovrà crearne di nuovi;
- tutte le sue sessioni vengono chiuse e i suoi dispositivi cancellano la copia locale alla prossima connessione, **comprese le modifiche non ancora inviate**;
- l'app 2FA resta la stessa;
- al primo accesso vede "La tua password è stata reimpostata da (nome). Se non eri presente, cambiala subito", con "Ero presente".

Dall'app il reset si può fare solo su un account attivo, e mai sul proprio ("Per la tua password usa le Impostazioni"). Dopo 5 codici 2FA sbagliati per quella persona Safe fa aspettare, con attese che raddoppiano fino a un'ora. Fra il codice e la password nuova ci sono al massimo 10 minuti, e il passaggio vale solo nella sessione dell'amministratore che l'ha iniziato.

## La chiave di recupero

Il reset funziona perché esiste una coppia di chiavi di recupero, creata al primo avvio:

- la parte pubblica è nota a tutti i dispositivi, e la sua impronta viaggia negli inviti;
- ogni persona, alla registrazione, chiude la chiave del proprio account anche verso la chiave di recupero;
- la parte privata è chiusa separatamente per ogni amministratore, con la sua chiave pubblica. Quando promuovi qualcuno, la tua app la chiude anche per lui;
- ogni amministratore controlla l'impronta della chiave di recupero con quella ricordata dal primo giorno: se il server ne mostrasse un'altra, compare "La chiave di recupero del server è cambiata. Avvisa l'amministratore."

Conseguenze da conoscere:

- **Togliere il ruolo di amministratore non cambia la chiave di recupero.** Il server cancella la copia di quella persona, ma se se l'era tenuta e un giorno ottiene anche una copia del database, può aprire gli account. Oggi l'app non ha un modo per sostituire la chiave di recupero.
- Dai il ruolo di amministratore solo a persone di cui ti fidi davvero: vedi la sezione seguente.

## Cosa può e non può fare un amministratore

**Può:**

- vedere nomi, email, ruoli, stato e ultimo accesso delle persone;
- vedere il registro delle attività di tutti, con gli indirizzi IP;
- invitare, sospendere, riattivare, eliminare account, cambiare ruoli;
- reimpostare la password di una persona, con il suo codice 2FA.

**Non può, dall'app:**

- leggere le password, i nomi delle voci o le note degli altri: non ha le chiavi delle loro casseforti;
- entrare in una cassaforte condivisa di cui non fa parte, aggiungersi o aggiungere altri: il registro firmato lo impedisce;
- vedere quali casseforti sono nascoste in modalità viaggio, né se qualcuno l'ha attivata (non compare nel registro);
- reimpostare una password senza il codice 2FA (o un codice di riserva) della persona: il server lo chiede.

**Il limite onesto.** Il codice 2FA è richiesto dal **server**, non dalla matematica. Un amministratore che controlla anche il server ha la chiave di recupero (aprendola con la propria password) e il database: può aprire la chiave dell'account di chiunque senza passare dal controllo del codice. Anche durante un reset normale, per qualche istante, l'app dell'amministratore tiene in memoria la chiave dell'account della persona. Per questo il ruolo va dato solo a chi ti fidi davvero. Vedi [Sicurezza](sicurezza.md).

## Sospendere un account

"Sospendi" chiude subito tutte le sessioni della persona. I suoi dispositivi cancellano la copia locale alla prossima connessione, e i nuovi accessi vengono rifiutati con "Questo account è sospeso". L'account resta, con le sue casseforti e le sue appartenenze: "Riattiva" lo rimette in funzione, e la persona rientra con password, chiave segreta e 2FA.

Un dispositivo che resta offline non riceve l'ordine di cancellarsi: resta protetto dalla password principale.

## Eliminare un account

"Elimina l'account" chiude le sessioni, cancella la cassaforte Personale della persona e la toglie dalle casseforti condivise. Le casseforti condivise restano alle altre persone; i proprietari rimasti rinnovano la chiave in automatico (vedi [Condivisione](condivisione.md)). Se la persona era l'unica proprietaria di una cassaforte condivisa con altri, la cassaforte resta leggibile e modificabile ma non più condivisibile. Non si può annullare.

## Dispositivi

Ogni persona gestisce i propri dispositivi da Impostazioni, Dispositivi: per ognuno vede il tipo ("iPhone, Safari", "Mac, Chromium"), l'ultimo indirizzo IP e l'ultima attività. "Scollega" chiude quella sessione e fa cancellare la copia locale a quel dispositivo appena torna in rete. I dispositivi che hanno solo bisogno di rientrare (dopo un cambio di password) sono segnati con "deve accedere di nuovo".

Un amministratore non vede i dispositivi delle altre persone uno per uno. Per tagliare fuori tutti i dispositivi di qualcuno (telefono rubato e persona irraggiungibile, per esempio) usa la sospensione.

Le sessioni scadono dopo 30 giorni senza collegarsi al server e in ogni caso dopo 90 giorni dall'accesso. Il server ricorda per due anni le sessioni chiuse, così un dispositivo scollegato che torna in rete dopo mesi sa ancora di doversi cancellare.

## Registro delle attività

Il registro annota cosa succede, con data, chi, a chi, indirizzo IP ed eventuale dettaglio. Gli eventi sono:

| Evento | Quando |
|---|---|
| Primo avvio, Account creato | Creazione del primo account e degli account invitati |
| Accesso (password o passkey), Accesso respinto, Codice 2FA sbagliato | Accessi e tentativi falliti |
| Passkey aggiunta, Passkey tolta | Gestione delle passkey |
| Password cambiata, Password reimpostata da un amministratore, Reset negato | Password |
| Nuovo kit di recupero, Kit di recupero usato, Nuovi codici di riserva, App 2FA cambiata | Fattori di recupero |
| Dispositivo scollegato | Revoca di una sessione |
| Cassaforte creata, Cassaforte eliminata, Accesso a una cassaforte, Accesso tolto, Chiave di cassaforte rinnovata | Condivisione |
| `link_creato` | Creazione di un link per chi non ha Safe |
| Invito creato, Ruolo cambiato, Account sospeso, Account riattivato, Account eliminato | Amministrazione |

- Gli amministratori vedono gli ultimi 200 eventi di tutto il server, in Amministrazione.
- Ogni persona vede gli ultimi 100 eventi che la riguardano, in Impostazioni, Dispositivi, Attività dell'account: utile per accorgersi di accessi che non riconosce.
- La modalità viaggio non viene mai annotata, di proposito: chi guarda il telefono a un controllo la leggerebbe lì.
- Il registro non contiene password né contenuti delle voci. Contiene nomi, indirizzi IP e, per gli inviti, l'etichetta scritta da chi invita.
- Safe non cancella da solo gli eventi vecchi: il registro cresce con il database.

## Quando qualcosa va storto

| Situazione | Cosa fare |
|---|---|
| Una persona ha dimenticato la password | Kit di recupero, se ce l'ha. Altrimenti reset assistito con il suo codice 2FA |
| L'unico amministratore ha dimenticato la password | Il kit di recupero stampato al primo avvio, più il codice 2FA |
| Telefono con l'app 2FA perso | Accesso con un codice di riserva, poi Impostazioni, "Cambia app" |
| Dispositivo rubato | Impostazioni, Dispositivi, "Scollega": cancella i dati appena torna in rete. Se la persona non può farlo, un amministratore sospende l'account |
| Password dimenticata e nessun codice 2FA né codice di riserva | Una passkey che apre Safe da sola fa ancora entrare: poi si crea un nuovo set di codici di riserva e si cambia la password |
| Password dimenticata, e nessun kit, nessuna passkey che apre Safe, nessun codice 2FA o di riserva | I dati di quella persona non si recuperano. Nessuno può farlo |
