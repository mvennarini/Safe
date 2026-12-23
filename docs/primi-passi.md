# Primi passi

*[Read in English](en/primi-passi.md)*

Questa pagina parte da un Safe appena installato (vedi [Installazione](installazione.md)) e arriva a un account pronto, con l'app sul telefono e le password importate.

## Le tre cose che ti servono per entrare

Safe usa tre elementi diversi. Conviene capirli prima di cominciare.

| Elemento | Cos'è | Dove sta | Se lo perdi |
|---|---|---|---|
| **Password principale** | La scegli tu. Almeno 12 caratteri e abbastanza difficile da indovinare (Safe la misura mentre scrivi) | Solo nella tua testa | Kit di recupero, oppure reset con un amministratore |
| **Chiave segreta** | 256 bit casuali creati dal tuo dispositivo, scritti come 56 caratteri in 8 gruppi da 7 (`XXXXXXX-XXXXXXX-...`) | Nel foglio che salvi alla creazione dell'account e su ogni dispositivo già collegato | La rileggi da un dispositivo già collegato (Impostazioni, Dispositivi) |
| **Verifica in due passaggi (2FA)** | Codice a 6 cifre di un'app di autenticazione | Nel telefono | Codici di riserva |

La password e la chiave segreta servono **insieme** per decifrare i tuoi dati. La chiave segreta non arriva mai in chiaro al server, che ne tiene solo una copia cifrata che non può aprire: per questo chi ruba il database non può provare a indovinare la tua password, perché gli mancano comunque 256 bit casuali. La 2FA invece è un controllo del server per farti entrare.

Su un dispositivo già collegato la chiave segreta è ricordata: per sbloccare Safe basta la password principale, oppure una passkey. La chiave segreta serve di nuovo solo su un dispositivo nuovo.

## Creare il primo account (amministratore)

1. Apri l'indirizzo di Safe. Compare "Crea il tuo caveau".
2. Scrivi il **codice di avvio** che trovi nei log del server (`docker compose logs safe`), nella forma `XXXX-XXXX`, trattino compreso.
3. Scrivi nome, email e due volte la password principale. Le password brevi o prevedibili vengono rifiutate con "Troppo facile da indovinare": quattro o cinque parole a caso vanno bene.
4. **Verifica in due passaggi.** Inquadra il QR con un'app di autenticazione (qualunque app che gestisca codici TOTP a 6 cifre e 30 secondi) oppure, se sei già sul telefono, copia la chiave mostrata sotto il QR. Scrivi le 6 cifre che l'app mostra.
5. **Salva questo foglio.** Safe ti mostra, tutti insieme e per l'unica volta:
   - la **chiave segreta**;
   - il **kit di recupero** (solo per il primo amministratore): un secondo codice dello stesso formato, che ti fa rientrare se dimentichi la password;
   - **10 codici di riserva** nella forma `XXXX-XXXX-XXXX`, da usare al posto delle 6 cifre se perdi il telefono.

   Puoi scaricare il foglio come `safe-kit.txt` o stamparlo. Tienilo fuori da questo computer: stampato in un cassetto, o in un posto sicuro diverso da Safe stesso, mai nella cartella sincronizzata dove sta il caveau. Spunta "L'ho salvato in un posto sicuro" e premi "Apri Safe".

La procedura di creazione vale 30 minuti: se passa troppo tempo fra il primo passo e il codice 2FA, Safe chiede di ricominciare.

Insieme all'account nascono la tua cassaforte **Personale** e la **chiave di recupero** degli amministratori, che permette il reset assistito delle password degli altri (vedi [Amministrazione](amministrazione.md)).

## Gli altri account: con un invito

Non esiste una registrazione aperta. Ogni altra persona entra con un invito creato da un amministratore:

1. L'amministratore apre Amministrazione, preme "Invita", scrive per chi è (serve solo a riconoscerlo nell'elenco) e conferma con la propria password o passkey.
2. Safe mostra un link e il suo QR. Il link vale **una volta sola** e scade dopo **7 giorni**. Mandalo di persona o con un messaggio cifrato: chi ha il link può creare l'account.
3. Chi lo riceve apre il link, vede "Sei stato invitato" e segue gli stessi passi del primo account, senza codice di avvio. Il suo foglio contiene chiave segreta e codici di riserva; il kit di recupero può crearlo dopo, dalle Impostazioni.

La parte del link dopo `#` porta l'impronta della chiave di chi invita e quella della chiave di recupero. Il browser non la manda al server, e Safe la toglie subito dalla barra degli indirizzi. Se il server mostrasse una chiave di recupero diversa, la registrazione si ferma con "L'invito non corrisponde a questo server".

Le persone invitate hanno il ruolo di utente. Un amministratore può renderle amministratori in seguito.

## Codici di riserva

- Sono 10, ciascuno vale una volta sola.
- Si usano ovunque serva il codice a 6 cifre: all'accesso ("Non ho il telefono"), con il kit di recupero, nel reset assistito.
- In Impostazioni, Accesso, vedi quanti ne restano ("Ne restano 7 su 10"). "Creane di nuovi" ne genera altri 10 e annulla quelli vecchi; serve la conferma con password o passkey.

## Cambiare app 2FA o telefono

Impostazioni, Accesso, "Cambia app": scrivi prima il codice dell'app attuale, poi inquadra il nuovo QR con la nuova app e scrivi le sue 6 cifre. Se hai già perso il telefono, entra con un codice di riserva e fai la stessa cosa.

Ogni codice a 6 cifre vale una volta sola: se lo usi due volte nello stesso intervallo di 30 secondi, la seconda viene rifiutata. Safe accetta il codice dell'intervallo corrente e di quelli subito prima e subito dopo, per tollerare un orologio un po' fuori tempo.

## Kit di recupero

Il kit ti fa rientrare da solo se dimentichi la password principale, senza chiedere a un amministratore. Serve anche il codice 2FA (o un codice di riserva): il kit da solo non basta.

- Il primo amministratore lo riceve alla creazione dell'account. Chiunque può crearne uno, o rinnovarlo, da Impostazioni, Accesso, "Kit di recupero" (serve la conferma). Crearne uno nuovo annulla il precedente.
- Per usarlo: nella schermata di accesso premi "Ho un kit di recupero", scrivi email, codice del kit e codice a 6 cifre, poi scegli la password nuova.
- Dopo l'uso Safe crea anche una **chiave segreta nuova** e te la mostra in un foglio da salvare. Toglie le passkey e i codici di riserva di prima, e chiude tutte le sessioni: gli altri dispositivi cancellano la loro copia locale, comprese le modifiche non ancora inviate, e dovrai rientrare. Crea subito nuovi codici di riserva e, se le usi, nuove passkey.

Se non hai il kit, un amministratore può reimpostare la password con te presente: vedi [Amministrazione](amministrazione.md).

## Passkey

Una passkey ti fa entrare con Face ID, impronta, PIN del dispositivo o una chiave fisica, senza scrivere la password. Funziona solo sull'indirizzo vero di Safe: un sito falso non può usarla.

1. Impostazioni, Accesso, Passkey, "Aggiungi". Se non hai confermato la password negli ultimi 5 minuti, Safe te la chiede.
2. Il dispositivo crea la passkey. Safe ti dice cosa può fare:
   - **"Apre Safe da sola, anche offline"**: il dispositivo supporta l'estensione PRF, che ricava un segreto dalla passkey. Con quel segreto Safe apre i tuoi dati senza password, anche senza rete.
   - **"Fa accedere, ma poi serve la password"**: il gestore in cui hai salvato la passkey non supporta PRF. La passkey ti fa entrare nel server, poi per decifrare serve comunque la password (e su un dispositivo nuovo la chiave segreta).

Dove si usa:

- schermata di accesso: "Entra con la passkey". Con una passkey non serve il codice 2FA;
- schermata di sblocco: "Apri con la passkey", solo per le passkey che aprono Safe da sole;
- conferme delle operazioni delicate, al posto della password.

Non salvarla dentro Safe: per usarla Safe dovrebbe essere già aperta. Su Mac e iPhone scegli Password di Apple. Se ne rifai una, togli la vecchia solo dopo aver provato la nuova.

Puoi avere fino a 30 passkey. Le togli da Impostazioni, Accesso. Le passkey sono legate al nome in `SAFE_URL`: se l'indirizzo cambia, vanno registrate di nuovo.

## Aggiungere un dispositivo

Su un dispositivo nuovo servono password principale, chiave segreta e codice 2FA (oppure una passkey sincronizzata che apre Safe da sola). Il modo più comodo:

1. Su un dispositivo già collegato: Impostazioni, Dispositivi, "Aggiungi dispositivo", "Mostra il QR" (serve la conferma).
2. Inquadra il QR con la fotocamera del telefono nuovo. Si apre Safe con email e chiave segreta già scritte ("Già letta dal codice QR").
3. Scrivi password principale e codice a 6 cifre.

Il QR contiene la tua chiave segreta: mostralo solo ai tuoi dispositivi. In alternativa puoi scrivere la chiave segreta a mano dal foglio salvato. Il primo accesso su un dispositivo richiede la rete.

## Installare l'app (PWA)

Safe si installa dal browser come un'app, con la sua icona e la sua finestra. Una volta aperta online la prima volta, si apre anche senza rete.

**iPhone e iPad (Safari).** Apri l'indirizzo di Safe, tocca il pulsante Condividi, poi "Aggiungi alla schermata Home". Apri Safe dall'icona: gira a schermo intero.

**Android (Chrome).** Apri l'indirizzo, tocca il menu con i tre puntini e scegli "Installa app" (o "Aggiungi a schermata Home", a seconda della versione).

**Mac.** Con Chrome o Edge: l'icona di installazione nella barra degli indirizzi, oppure il menu, "Installa Safe". Con Safari su macOS recenti: menu File, "Aggiungi al Dock".

**Windows e Linux.** Con Chrome o Edge: l'icona di installazione nella barra degli indirizzi. Firefox per computer non installa le web app: puoi usare Safe in una normale scheda.

L'app installata e la scheda del browser condividono gli stessi dati locali solo se usano lo stesso browser. Ogni browser è, per Safe, un dispositivo diverso.

## Importare le password da altri gestori

Impostazioni, I tuoi dati, "Importa". Scegli il file o trascinalo nel riquadro. Il file viene letto solo sul tuo dispositivo, non parte verso il server in chiaro: le voci vengono cifrate come tutte le altre prima di essere inviate.

Formati riconosciuti:

| Da | Cosa esportare |
|---|---|
| 1Password | **.1pux** (porta tutto: campi, etichette, cronologia, archiviate) o CSV |
| Apple (app Password, iPhone, Safari) | **CSV** |
| Bitwarden, Vaultwarden | **JSON non cifrato** (porta tutto) o CSV |
| Chrome, Edge, Brave, Opera, Firefox | **CSV** |
| Dashlane | Lo **ZIP** o i singoli CSV |
| Enpass | **JSON** (porta tutto) o CSV |
| KeePass, KeePassXC | **XML** di KeePass 2 (porta tutto) o CSV. Il database `.kdbx` no |
| Keeper | **JSON** (porta tutto) o CSV |
| LastPass | **CSV**, con carte, server e altre note a moduli |
| NordPass | **CSV** |
| Proton Pass | **ZIP** o **JSON** senza cifratura PGP (portano tutto), o CSV |
| RoboForm | **CSV** |
| Un altro gestore | Qualsiasi **CSV** (separato da virgola, punto e virgola o tabulazione) con una riga di intestazione e una colonna per la password |
| Safe | Il file `.safe` creato da "Esporta": serve la sua password |

Il gestore si riconosce dal contenuto del file, non dal nome. Arrivano accessi, chiavi 2FA, carte, note, identità, documenti, conti, server, licenze, Wi-Fi e chiavi SSH quando il formato li distingue; cartelle, preferiti, etichette, cronologia delle password e cestino. I dati che non hanno un posto in Safe diventano campi della voce, quelli nascosti restano segreti.

**Cosa non arriva**: le passkey (si creano di nuovo su ogni sito) e gli allegati, che Safe conta e ti segnala; i file cifrati, che Safe riconosce spiegando come rifare l'esportazione.

Prima di importare Safe dice quante voci ha trovato e quante ci sono già (stesso tipo, nome, utente e password, e niente di nuovo nel resto): quelle si saltano. Le voci nel cestino non contano. Salta anche gli accessi che hai già con un altro nome, se sito, utente e password sono gli stessi e il file non contiene altro (note, 2FA, campi). Con **Dove** scegli la cassaforte e la cartella in cui metterle, anche nuova; le cartelle del file vengono ricreate lì dentro.

**Dopo l'importazione elimina il file esportato dall'altro gestore**: contiene le password in chiaro.

### Codici 2FA da Google Authenticator

Impostazioni, I tuoi dati, Codici 2FA, "Leggi i QR". In Google Authenticator: menu, Trasferisci account, Esporta. Fai una schermata di ogni QR e trascinale nel riquadro, oppure incollale. Vanno bene anche i QR mostrati dai siti.

Le immagini si leggono sul dispositivo e non partono. Safe propone, per ogni codice trovato, la voce in cui metterlo (cercando per nome del servizio, sito e nome utente fra gli accessi, i conti e i server che non hanno ancora una chiave 2FA) oppure una voce nuova. Puoi togliere la spunta a quelli che non vuoi.

## Invitare e condividere

Quando le altre persone hanno un account, puoi condividere con loro una cassaforte intera o una singola voce: vedi [Condivisione](condivisione.md). Se è il tuo primo giorno con Safe, prima di condividere confrontate a voce il **numero di sicurezza** (in Condivisi, Persone): spiegato nella stessa pagina.

## Prossimi passi

- [Uso quotidiano](uso.md): voci, cartelle, ricerca, generatore, offline.
- [Sicurezza](sicurezza.md): cosa protegge Safe e cosa no.
- [Copie e ripristino](copie-e-ripristino.md): se sei tu ad amministrare il server, fallo oggi.
