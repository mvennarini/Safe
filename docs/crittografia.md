# Come funziona la crittografia

*[Read in English](en/crittografia.md)*

Codice: `core/crypto.ts` (primitive e formati), `core/roster.ts` (registro dei membri), `web/src/engine.ts` (uso delle chiavi nell'app), `server/secure.ts` (segreti lato server). Un formato pubblicato non cambia significato: una modifica usa un nuovo numero di versione. Oggi tutti i formati sono alla versione 1.

Tutta la cifratura delle voci avviene nel browser. Il server non usa mai `core/crypto.ts` per decifrare: custodisce blocchi e controlla i permessi. Cosa vede il server è elencato in [Sicurezza](sicurezza.md).

## Primitive

| Uso | Algoritmo |
|---|---|
| Dati | AES-256-GCM, chiave derivata per ogni messaggio |
| Derivazione | HKDF-SHA-512 |
| Password | Argon2id, 128 MiB, 4 passate, 1 corsia, sale da 32 byte |
| Scambio di chiavi | ML-KEM-1024 (FIPS 203) e ECDH P-384, insieme |
| Firme | ML-DSA-87 (FIPS 204) e ECDSA P-384, devono valere entrambe |
| Impronte | SHA-512 |
| Casualità | `crypto.getRandomValues` del browser |
| Lato server | HMAC-SHA-512 e AES-256-GCM con la chiave `server.key`; SHA-512 per gettoni di sessione e inviti |

Implementazioni: WebCrypto del browser (AES-GCM, HKDF, SHA, ECDH ed ECDSA P-384), `hash-wasm` per Argon2id (in un Web Worker, così la pagina resta fluida mentre il calcolo occupa 128 MiB), `@noble/post-quantum` per ML-KEM-1024 e ML-DSA-87, `age-encryption` per i file della pagina Cifra.

Il livello scelto è quello della serie CNSA 2.0 (AES-256, SHA-512, ML-KEM-1024, ML-DSA-87), sempre in coppia con P-384: chi attacca deve rompere sia la matematica classica sia quella post-quantistica.

Convenzioni: i byte viaggiano in base64url senza riempimento. `frame(a, b, ...)` concatena i pezzi mettendo davanti a ciascuno la sua lunghezza su 4 byte, così due elenchi diversi non danno mai gli stessi byte.

## Chiavi

```text
password principale ─ Argon2id ─┐
chiave segreta (256 bit) ───────┴─ HKDF ─┬─ prova di accesso ──> server (ne tiene un HMAC)
                                         └─ chiude ─┐
passkey (PRF) ─ HKDF ─ chiude ──────────────────────┤
kit di recupero ─ HKDF ─ chiude ────────────────────┼──> CHIAVE ACCOUNT (256 bit, casuale)
chiave di recupero degli amministratori ─ chiude ───┘        │
                                                             ├─ identità privata (cifratura e firma)
                                                             ├─ chiave segreta (copia, per i dispositivi nuovi aperti con passkey o kit)
                                                             ├─ profilo: impronte delle persone, preferenze
                                                             └─ modifiche offline in attesa
identità privata ──> apre la CHIAVE DI CASSAFORTE ──> voci e nome della cassaforte
voce ──> CHIAVE DI OGNI ALLEGATO ──> contenuto del file
```

### Elenco completo

| Chiave | Come nasce | Dove sta | Cosa apre |
|---|---|---|---|
| Chiave segreta | 32 byte casuali, sul dispositivo, alla registrazione | Sul foglio salvato, in chiaro in IndexedDB su ogni dispositivo collegato, cifrata con la chiave account sul server | Insieme alla password, la chiave account |
| Chiave di chiusura (`wrap`) e prova di accesso (`auth`) | Da password e chiave segreta, vedi sotto | Mai salvate: si ricalcolano | `wrap` apre la chiave account; `auth` si manda al server |
| Chiave account | 32 byte casuali, alla registrazione. Non cambia mai, nemmeno con un reset | Solo in memoria mentre Safe è aperta; sul server e sul dispositivo solo chiusa | Identità privata, profilo, chiave segreta, coda offline |
| Identità | Due coppie per la cifratura (ECDH P-384, ML-KEM-1024) e due per la firma (ECDSA P-384, ML-DSA-87) | Pubblica sul server; privata chiusa con la chiave account | Le chiavi delle casseforti; firma il registro |
| Chiave di cassaforte | 32 byte casuali, alla creazione e a ogni rinnovo | Chiusa per ogni membro con la sua identità | Voci e nome della cassaforte |
| Chiave di un allegato | 32 byte casuali per file | Dentro la voce | Il file |
| Chiave di un file cifrato (pagina Cifra) | 160 bit casuali, scritti come 8 gruppi di 4 caratteri | Dentro la voce | Un file o un testo fuori da Safe, nel formato age |
| Chiave di un link | 32 byte casuali per link | Solo nel link, dopo `#` | Il contenuto del link |
| Chiave di recupero | Un'identità creata al primo avvio | Pubblica sul server; privata chiusa per ogni amministratore | Le chiavi account di tutti, per il reset assistito |
| `server.key` | 32 byte casuali, al primo avvio del server | Nella cartella dei dati del server | Segreti 2FA; impronte di prove di accesso, codici di riserva, gettoni e cancelli dei link |

### Dalla password alle chiavi

```text
stretched = Argon2id(NFKC(password), sale 32 byte, m = 131072 KiB, t = 4, p = 1, 64 byte)
root      = HKDF-SHA-512(stretched || chiave segreta, sale, "safe/v1/root", 64 byte)
auth      = HKDF-SHA-512(root, sale, "safe/v1/auth", 32 byte)   -> prova di accesso, al server
wrap      = HKDF-SHA-512(root, sale, "safe/v1/wrap", 32 byte)   -> chiude la chiave account
```

Il sale e i parametri di Argon2id li conserva il server e li manda al dispositivo prima dell'accesso. Il dispositivo rifiuta parametri sotto 64 MiB, 3 passate e 1 corsia o sopra 1 GiB e 20 passate, e sali diversi da 32 byte: un server manomesso non può chiedere parametri deboli. Per un'email sconosciuta il server risponde con un sale finto, sempre uguale per quell'email, e i parametri normali.

Il server riceve solo `auth` e ne salva `HMAC-SHA-512(server.key, "auth|<id persona>|" + auth)`. Poiché `auth` dipende dalla chiave segreta, chi ha il database non può provare password.

### Passkey e kit

Il kit di recupero e il segreto PRF di una passkey sono già casuali: niente Argon2id.

```text
auth = HKDF-SHA-512(segreto, "safe/v1/kit" oppure "safe/v1/passkey", "auth", 32 byte)
wrap = HKDF-SHA-512(segreto, "safe/v1/kit" oppure "safe/v1/passkey", "wrap", 32 byte)
```

Il segreto PRF nasce nel dispositivo dalla passkey con l'ingresso fisso `safe/v1/passkey-prf`, non passa mai dal server e funziona anche offline. Per una passkey il server conserva solo la scatola con la chiave account (se il dispositivo supporta PRF); l'accesso con passkey lo verifica `@simplewebauthn/server`, con verifica dell'utente obbligatoria. Per il kit il server conserva l'HMAC di `auth` (come per la password) e la scatola.

### Codici leggibili

Chiave segreta e kit si scrivono con l'alfabeto di Crockford (`0123456789ABCDEFGHJKMNPQRSTVWXYZ`): 32 byte più i primi 3 byte del loro SHA-512 come controllo, 56 caratteri in gruppi da 7. Leggendoli, `O` vale `0` e `I` e `L` valgono `1`; un errore di battitura viene riconosciuto dal controllo.

## Messaggio cifrato

`versione(1) | sale(32) | impegno(32) | AES-GCM(testo riempito)`

Dal sale e dal contesto si derivano chiave AES, nonce e impegno:

```text
HKDF-SHA-512(chiave, sale, "safe/v1/aead|" + contesto, 76 byte) = chiave AES (32) | nonce (12) | impegno (32)
```

Così un nonce non si ripete mai con la stessa chiave, e un blocco si apre con una chiave sola (l'impegno lo controlla prima di decifrare: AES-GCM da solo non lo garantisce). Il contesto è anche autenticato come dato aggiuntivo di AES-GCM: il server non può scambiare due blocchi. Il testo è riempito a multipli di 256 byte (4 byte di lunghezza, poi il testo, poi zeri): dalla dimensione non si capisce quanto è lunga una password.

### Contesti

Ogni blocco vale in un posto solo:

| Contesto | Chiave | Contenuto |
|---|---|---|
| `conto|<persona>|password` | `wrap` della password | Chiave account |
| `conto|<persona>|passkey` | `wrap` della passkey | Chiave account |
| `conto|<persona>|kit` | `wrap` del kit | Chiave account |
| `segreta|<persona>` | Chiave account | Chiave segreta |
| `privato|<persona>` | Chiave account | Identità privata |
| `profilo|<persona>` | Chiave account | Profilo |
| `uscita|<voce>` | Chiave account | Voce in attesa di partire (coda offline) |
| `link-etichetta|<persona>|<link>` | Chiave account | Titolo della voce di un link, per l'elenco di chi l'ha creato |
| `voce|<cassaforte>|<voce>` | Chiave di cassaforte | Voce |
| `cassaforte-meta|<cassaforte>` | Chiave di cassaforte | Nome e colore |
| `allegato|<file>` | Chiave dell'allegato | File |
| `link|<link>` | Chiave del contenuto del link | Copia della voce |
| `esportazione` | Chiave del file esportato | Tutte le voci |
| `cassaforte|<cassaforte>|<versione>|<persona>` | Scatola per una persona | Chiave di cassaforte |
| `recupero|<persona>` | Scatola per la chiave di recupero | Chiave account |
| `quota|<amministratore>` | Scatola per un amministratore | Chiave di recupero privata |
| `registro|<cassaforte>` | Firma | Pagina del registro dei membri |

## Scatola per una persona

`versione(1) | P-384 effimera(97) | ML-KEM(1568) | messaggio cifrato`

La chiave è `HKDF(segreto ML-KEM, segreto ECDH; sale = SHA-512 di tutto lo scambio e delle chiavi del destinatario)`. Per esteso:

```text
segreto ECDH   = ECDH(chiave effimera P-384, chiave ECDH del destinatario), 384 bit
segreto ML-KEM = ML-KEM-1024.encapsulate(chiave ML-KEM del destinatario)
sale           = SHA-512(frame(testo cifrato ML-KEM, punto effimero, ML-KEM del destinatario, ECDH del destinatario))
chiave         = HKDF-SHA-512(frame(segreto ML-KEM, segreto ECDH), sale, "safe/v1/ibrido", 32 byte)
```

Poi la chiave cifra un normale messaggio, con il suo contesto. Per leggerlo bisogna rompere sia ML-KEM-1024 sia ECDH P-384, e cambiare un qualsiasi pezzo dello scambio cambia la chiave.

## Identità, firme e impronte

- **Parte pubblica**: chiave ECDH P-384 (97 byte), ML-KEM-1024 (1568 byte), ECDSA P-384 (97 byte), ML-DSA-87 (2592 byte).
- **Parte privata**: le chiavi P-384 in PKCS#8 e i semi di ML-KEM (64 byte) e ML-DSA (32 byte), più la parte pubblica. Caricandola, il dispositivo ricalcola le chiavi pubbliche dai semi e controlla che coincidano; all'apertura controlla anche che l'impronta coincida con quella che il server mostra.
- **Firma doppia**: si firma `frame("safe/v1/firma|" + contesto, messaggio)` con ECDSA P-384 su SHA-384 (96 byte) e con ML-DSA-87, e si concatenano. Valgono solo se valgono entrambe.
- **Impronta intera** (per i controlli automatici): `SHA-512("safe/v1/id" || frame(chiavi pubbliche))`.
- **Numero di sicurezza** (per le persone): `SHA-512("safe/v1/impronta" || frame(chiavi pubbliche))`, letto come sei numeri da 64 bit, ognuno modulo 100.000: 30 cifre in 6 gruppi da 5.

## Condividere

Ogni cassaforte ha un **registro dei membri** (`core/roster.ts`). Ogni pagina contiene: membri con impronta della chiave pubblica e ruolo, versione e impronta della chiave della cassaforte, impronta della pagina precedente, chi l'ha scritta. È firmata con la doppia firma.

Una pagina è un JSON:

```json
{ "v": 1, "vault": "<id>", "seq": 3, "prev": "<impronta della pagina 2>", "version": 2,
  "key": "<impronta della chiave di cassaforte>", "by": "<chi firma>",
  "members": [ { "id": "<persona>", "hash": "<impronta intera della sua identità>", "role": "owner" } ] }
```

L'impronta di una pagina è `SHA-512("safe/v1/registro" || testo della pagina)`; quella della chiave di cassaforte è `SHA-512(frame("safe/v1/chiave", id cassaforte, chiave))`. Ogni pagina deve avere almeno un proprietario e nessuna persona ripetuta.

I client seguono il registro pagina per pagina da quella già approvata, e accettano una pagina solo se:

- l'ha firmata chi era **proprietario nella pagina prima**;
- continua la catena, senza salti né ritorni;
- a parità di chiave, nessuno è stato tolto; con una chiave nuova, la versione cresce di uno.

La chiave della cassaforte arriva chiusa per ogni membro e vale solo se la sua impronta è quella del registro. Il server conserva le pagine, ma non può scriverne. Controlla però che ciò che una pagina dice corrisponda a ciò che sta per salvare (numero di pagina, versione della chiave, membri e ruoli), così un client difettoso non lascia il registro incoerente. Il registro di una cassaforte non può superare 16 MB.

La cassaforte Personale ha sempre un solo membro e la prima pagina deve essere firmata dal suo proprietario. Una cassaforte di qualcun altro resta una **proposta** finché non la si accetta; solo allora il suo registro entra fra quelli approvati, conservati nel profilo cifrato.

Quando una persona esce, il client di un proprietario crea una chiave nuova e ricifra tutte le voci in un'unica operazione. La consegna solo a chi era già nel registro, con la chiave pubblica che il registro dice. Una cassaforte rimasta senza proprietari si può leggere e modificare, ma non condividere con altri. Finché la chiave non è rinnovata, il server rifiuta le scritture con la chiave vecchia, che conosce anche chi è uscito.

Le chiavi delle persone si ricordano al primo incontro; quella di chi invita viaggia nel link d'invito, nella parte dopo `#` che il browser non manda al server. Se una cambia, Safe avvisa e blocca la condivisione.

## Allegati

Ogni file ha una chiave sua, `F` (256 bit casuali), e un id scelto dal dispositivo. Il blocco è un normale messaggio cifrato con contesto `allegato|<id>`: il server non può scambiare due file fra loro né spostarne uno sotto un altro nome. `F`, nome, tipo e dimensione stanno nella voce (`files`), quindi viaggiano cifrati con la chiave della cassaforte. Spostare una voce in un'altra cassaforte non ricifra i file: sul server passano alla voce nuova (con permesso di scrittura su entrambe), poi quella vecchia si elimina. Nemmeno il rinnovo della chiave di una cassaforte ricifra i file.

## File cifrati (pagina Cifra)

Qui il formato non è quello di Safe ma [age v1](https://age-encryption.org/v1), pubblico e con più programmi che lo leggono: un file deve restare apribile anche fra anni e senza Safe. Safe usa `age-encryption`, la libreria dell'autore del formato, in un Web Worker.

- **Chiave**: 160 bit dal generatore crittografico del browser, scritti con 32 simboli senza lettere ambigue. age la riceve come passphrase: scrypt (fattore 16, 64 MB), poi HKDF-SHA-256 e ChaCha20-Poly1305 a blocchi da 64 KB, ognuno autenticato e con il proprio posto. Togliere, spostare, tagliare o cambiare un blocco si nota.
- **Quanto è forte**: age usa dentro il file una chiave casuale da 128 bit, ed è quello il limite. Non c'è crittografia a chiave pubblica, quindi non c'è niente che un computer quantistico possa scomporre: resterebbe la ricerca a tentativi, fuori portata. La chiave non viene da una password: provare parole non serve.
- **Riconoscere il file**: la voce tiene l'impronta SHA-256 della testata age, che contiene un sale casuale e quindi è diversa per ogni file. Non dice niente del contenuto.
- **Ordine**: si cifra, si riapre e si confronta con l'originale, si salva la voce, poi si consegna il file. Così non esiste un file consegnato senza la sua chiave.
- **File di altri**: un file age con uno scrypt più pesante di 18 viene rifiutato prima di provarci, e quelli per chiavi pubbliche vengono riconosciuti e rifiutati.
- Chi trova il file vede che è un file age e circa quanto pesa; non il nome, il tipo o la voce.

## Link per chi non ha Safe

```text
K (256 bit casuali, solo nel link: /#s=<id>.<K>)
password ─ Argon2id(sale 32 byte, 128 MiB) ─ P        (solo se c'e' una password)
HKDF(K | P) ─┬─ cancello ──> server (ne tiene un HMAC)
             └─ contenuto ─> messaggio cifrato, contesto link|<id>
```

Le due derivazioni hanno informazioni diverse (`safe/v1/link|aperto` o `|password`, poi `cancello` e `contenuto`). Il cancello dipende anche da `K`: il server lo usa per rifiutare chi non ha la chiave (o sbaglia la password) senza consumare aperture, ma non può provare password per conto suo. Il titolo della voce, per l'elenco di chi l'ha creato, è cifrato con la chiave account (contesto `link-etichetta|<persona>|<id>`). Codice: `linkKeys` in `core/crypto.ts`.

L'id del link è di 16 byte casuali. Il contenuto è una copia della voce senza cronologia, allegati, cartella, preferita, etichette e promemoria.

## Password violate

Il dispositivo calcola SHA-1 della password e manda solo i primi 5 caratteri esadecimali; la risposta (riempita, `Add-Padding`) contiene i suffissi con il numero di comparse, e il confronto si fa sul dispositivo.

## Modalità viaggio

Non cambia la cifratura: il server smette di mandare le casseforti segnate e il dispositivo cancella dalla copia locale voci e cassaforte. Il registro approvato resta nel profilo cifrato, così al ritorno la cassaforte si riprende dalla stessa catena di firme, senza fidarsi del server più di prima.

## Contro i ritorni indietro

- Ogni voce contiene un contatore cifrato. Se il server ne manda una con un contatore più basso, il dispositivo tiene la sua e la rimanda.
- Il profilo (chiavi conosciute, registri approvati) ha un contatore e una copia locale: quello del server può solo aggiungere.
- Di una voce eliminata il dispositivo ricorda il contatore: una versione vecchia che ricompare viene rifiutata, con un avviso.
- A ogni avvio il server apre un'epoca nuova. Il dispositivo dice a che punto era arrivato e in quale epoca; se quel punto non esiste, il database è stato ripristinato. Allora si rilegge tutto, le voci mancanti tornano dai dispositivi e una voce cambiata da entrambe le parti resta in due copie.
- Il server manda l'impronta dell'ultima pagina di ogni registro. Se due storie diverse hanno la stessa lunghezza, la cassaforte resta ferma alla copia buona del dispositivo, leggibile, finché non si spostano le voci in una nuova.

## Reset assistito

Al primo avvio nasce una coppia di chiavi di recupero. La parte privata è chiusa per ogni amministratore, che ne controlla l'impronta con quella ricordata dal primo giorno. Ogni persona chiude la propria chiave account verso quella pubblica, la cui impronta è nell'invito. Per un reset il server chiede una conferma recente dell'amministratore e il codice 2FA della persona, poi consegna la scatola; il client dell'amministratore la apre, controlla che l'identità contenuta sia proprio quella della persona, e la persona sceglie la password nuova. La chiave segreta viene sostituita e tutte le sessioni chiuse; la chiave account resta la stessa, quindi casseforti e voci non vanno ricifrate. Il kit di recupero segue lo stesso percorso, con il kit al posto della chiave di recupero.

## Ripresa dopo un ricaricamento

Per non chiedere la password a ogni ricaricamento della pagina:

1. All'apertura il dispositivo crea (o riusa) una chiave AES-GCM a 256 bit **non esportabile**, tenuta in IndexedDB.
2. Cifra con lei la chiave account (nonce di 12 byte) e mette il risultato nel `sessionStorage` della scheda, con una scadenza pari al tempo del blocco automatico, rinnovata a ogni uso.
3. Al caricamento successivo la ripresa vale solo se il browser dice che è un **ricaricamento** vero (non una scheda chiusa e riaperta o ripristinata) e se la scadenza non è passata. Altrimenti si cancella tutto e si chiede la password.

Nessuno dei due pezzi da solo basta. Bloccare, uscire o lasciar scadere il tempo cancella entrambi.

## Esportazione

Il file `.safe` è un JSON `{ "app": "Safe", "v": 1, "salt": ..., "kdf": ..., "box": ... }`. La chiave si ricava dalla password del file con la stessa derivazione della password principale (Argon2id 128 MiB, poi HKDF), ma con 32 byte a zero al posto della chiave segreta: basta la password del file, che quindi va scelta forte. Il blocco ha contesto `esportazione` e contiene tutte le voci, con il nome della cassaforte di provenienza.

## Lato server

Il server ha la sua chiave, `server.key` (32 byte casuali). La usa per:

- cifrare i segreti 2FA con AES-256-GCM (nonce di 12 byte, contesto `totp|<persona>`);
- salvare come HMAC-SHA-512 le prove di accesso (password e kit), i codici di riserva, il cancello dei link e i gettoni delle sfide delle passkey;
- ricavare i sali finti per le email sconosciute.

I gettoni di sessione (256 bit casuali) e quelli degli inviti si salvano come SHA-512. Il 2FA è TOTP secondo RFC 6238: SHA-1, 6 cifre, 30 secondi, segreto da 160 bit; si accetta l'intervallo corrente e quelli adiacenti, e ogni codice vale una volta.

## Offline

IndexedDB contiene gli stessi blocchi cifrati del server, allegati compresi, più la chiave segreta del dispositivo. Le modifiche in attesa sono cifrate con la chiave account. Se la stessa voce cambia in due posti, resta quella del server e l'altra diventa una copia.

Durante la ricostruzione di un server il dispositivo tiene l'elenco di ciò che resta da caricare in un blocco cifrato con la chiave account nuova (contesto `ricostruzione|<persona>`). Ogni allegato si ricifra con una chiave e un id nuovi.

## Passkey dei siti e arrivi

Una passkey dei siti è una coppia ECDSA P-256 (ES256) creata sul dispositivo. La chiave privata sta nella voce (`passkeys`) e si cifra con lei; non entra mai nei link. L'attestazione è `none` e il contatore resta a zero, perché la stessa passkey vale su più dispositivi.

L'estensione di sistema di iPhone e Mac non ha le chiavi del caveau. Quello che crea lo chiude per una chiave X25519 il cui segreto è `HKDF-SHA-512(chiave account, "safe/v1/arrivi", "seme", 32 byte)`: scambio con una chiave usa e getta, HKDF-SHA-256, AES-256-GCM. Il segreto arriva all'app solo a caveau aperto, che salva gli arrivi come voci e poi li cancella. Se la chiave dell'account cambia, il segreto di prima resta nel profilo cifrato, così gli arrivi in attesa si aprono ancora. Questo passaggio resta sul dispositivo ed è solo classico: non ha la parte post-quantistica usata per le condivisioni. Codice: `mac/Sources/Safe/Arrivi.swift`.

## Cosa vede il server

In breve: chi sono le persone, chi condivide con chi, quante voci e quanto grandi (arrotondato), quando cambiano, gli indirizzi IP. Mai password, nomi delle voci, siti, note o file in chiaro. L'elenco completo è in [Sicurezza](sicurezza.md).
