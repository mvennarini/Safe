# Come funziona la crittografia

Codice: `core/crypto.ts`. Un formato pubblicato non cambia significato: una modifica usa un nuovo numero di versione.

## Primitive

| Uso | Algoritmo |
|---|---|
| Dati | AES-256-GCM, chiave derivata per ogni messaggio |
| Derivazione | HKDF-SHA-512 |
| Password | Argon2id, 128 MiB, 4 passate, 1 corsia, sale da 32 byte |
| Scambio di chiavi | ML-KEM-1024 (FIPS 203) e ECDH P-384, insieme |
| Firme | ML-DSA-87 (FIPS 204) e ECDSA P-384, devono valere entrambe |

## Chiavi

```
password principale ─ Argon2id ─┐
chiave segreta (256 bit) ───────┴─ HKDF ─┬─ prova di accesso ──> server (ne tiene un HMAC)
                                         └─ chiude ─┐
passkey (PRF) ─ HKDF ─ chiude ──────────────────────┤
kit di recupero ─ HKDF ─ chiude ────────────────────┼──> CHIAVE ACCOUNT (256 bit, casuale)
chiave di recupero degli amministratori ─ chiude ───┘        │
                                                             ├─ identità privata (cifratura e firma)
                                                             ├─ profilo: impronte delle persone, preferenze
                                                             └─ modifiche offline in attesa
identità privata ──> apre la CHIAVE DI CASSAFORTE ──> voci e nome della cassaforte
```

## Messaggio cifrato

`versione(1) | sale(32) | impegno(32) | AES-GCM(testo riempito)`

Dal sale e dal contesto si derivano chiave AES, nonce e impegno. Così un nonce non si ripete mai con la stessa chiave, e un blocco si apre con una chiave sola. Il contesto (`voce|cassaforte|id`, `privato|utente`...) è anche autenticato: il server non può scambiare due blocchi. Il testo è riempito a multipli di 256 byte.

## Scatola per una persona

`versione(1) | P-384 effimera(97) | ML-KEM(1568) | messaggio cifrato`

La chiave è `HKDF(segreto ML-KEM, segreto ECDH; sale = SHA-512 di tutto lo scambio e delle chiavi del destinatario)`.

## Condividere

Ogni cassaforte ha un **registro dei membri** (`core/roster.ts`). Ogni pagina contiene: membri con impronta della chiave pubblica e ruolo, versione e impronta della chiave della cassaforte, impronta della pagina precedente, chi l'ha scritta. È firmata con la doppia firma.

I client seguono il registro pagina per pagina da quella già approvata, e accettano una pagina solo se:

- l'ha firmata chi era **proprietario nella pagina prima**;
- continua la catena, senza salti né ritorni;
- a parità di chiave, nessuno è stato tolto; con una chiave nuova, la versione cresce di uno.

La chiave della cassaforte arriva chiusa per ogni membro e vale solo se la sua impronta è quella del registro. Il server conserva le pagine, ma non può scriverne.

La cassaforte Personale ha sempre un solo membro e la prima pagina deve essere firmata dal suo proprietario. Una cassaforte di qualcun altro resta una **proposta** finché non la si accetta; solo allora il suo registro entra fra quelli approvati, conservati nel profilo cifrato.

Quando una persona esce, il client di un proprietario crea una chiave nuova e ricifra tutte le voci in un'unica operazione. La consegna solo a chi era già nel registro, con la chiave pubblica che il registro dice. Una cassaforte rimasta senza proprietari si può leggere e modificare, ma non condividere con altri.

Le chiavi delle persone si ricordano al primo incontro; quella di chi invita viaggia nel link d'invito, nella parte dopo `#` che il browser non manda al server. Se una cambia, Safe avvisa e blocca la condivisione.

## Allegati

Ogni file ha una chiave sua, `F` (256 bit casuali), e un id scelto dal dispositivo. Il blocco è un normale messaggio cifrato con contesto `allegato|<id>`: il server non può scambiare due file fra loro né spostarne uno sotto un altro nome. `F`, nome, tipo e dimensione stanno nella voce (`files`), quindi viaggiano cifrati con la chiave della cassaforte. Spostare una voce in un'altra cassaforte non ricifra i file: sul server passano alla voce nuova (con permesso di scrittura su entrambe), poi quella vecchia si elimina.

## Link per chi non ha Safe

```
K (256 bit casuali, solo nel link: /#s=<id>.<K>)
password ─ Argon2id(sale 32 byte, 128 MiB) ─ P        (solo se c'e' una password)
HKDF(K | P) ─┬─ cancello ──> server (ne tiene un HMAC)
             └─ contenuto ─> messaggio cifrato, contesto link|<id>
```

Le due derivazioni hanno informazioni diverse (`safe/v1/link|aperto` o `|password`, poi `cancello` e `contenuto`). Il cancello dipende anche da `K`: il server lo usa per rifiutare chi non ha la chiave (o sbaglia la password) senza consumare aperture, ma non può provare password per conto suo. Il titolo della voce, per l'elenco di chi l'ha creato, è cifrato con la chiave account (contesto `link-etichetta|<persona>|<id>`). Codice: `linkKeys` in `core/crypto.ts`.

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

Al primo avvio nasce una coppia di chiavi di recupero. La parte privata è chiusa per ogni amministratore, che ne controlla l'impronta con quella ricordata dal primo giorno. Ogni persona chiude la propria chiave account verso quella pubblica, la cui impronta è nell'invito. Per un reset il server chiede una conferma recente dell'amministratore e il codice 2FA della persona, poi consegna la scatola; il client dell'amministratore la apre, e la persona sceglie la password nuova. La chiave segreta viene sostituita e tutte le sessioni chiuse.

## Offline

IndexedDB contiene gli stessi blocchi cifrati del server, più la chiave segreta del dispositivo. Le modifiche in attesa sono cifrate con la chiave account. Se la stessa voce cambia in due posti, resta quella del server e l'altra diventa una copia.
