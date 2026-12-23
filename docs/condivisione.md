# Condivisione

*[Read in English](en/condivisione.md)*

In Safe si condivide mettendo le voci in una **cassaforte condivisa**: un contenitore con la sua chiave, che apre solo chi ne fa parte. Per chi non ha Safe ci sono i link a tempo, descritti in [Uso quotidiano](uso.md).

## Persone

Tutte le persone con un account sullo stesso Safe si vedono fra loro: nome, email e chiave pubblica. L'elenco è in Condivisi, Persone. Le persone sospese non compaiono fra quelle con cui condividere.

Ogni persona ha una coppia di chiavi creata dal suo dispositivo alla registrazione: una parte pubblica, che il server distribuisce, e una privata, che resta cifrata con la chiave del suo account. Condividere con qualcuno vuol dire chiudere la chiave della cassaforte con la sua chiave pubblica.

## Il numero di sicurezza

Il server distribuisce le chiavi pubbliche, quindi un server manomesso potrebbe provare a dare una chiave sua al posto di quella di una persona. Per accorgersene:

- La prima volta che il tuo Safe vede la chiave di una persona, se la ricorda (nel tuo profilo cifrato).
- Se in seguito il server mostra una chiave diversa, Safe avvisa ("La chiave di Anna è cambiata"), segna la persona con "Chiave cambiata" e **blocca la condivisione** con lei finché non verifichi.
- Il **numero di sicurezza** è un'impronta della chiave pubblica: 30 cifre in 6 gruppi da 5. Lo trovi in Condivisi, Persone, "Numero di sicurezza". Chiedi all'altra persona di leggerti il suo, di persona o al telefono: se coincide con quello che vedi tu, la chiave è la sua. Solo allora usa "I numeri coincidono, accetta".

Fra chi invita e chi è invitato la chiave è già protetta: l'impronta di chi invita viaggia nel link d'invito. Fra due persone invitate, invece, la prima volta che si incontrano un server malevolo potrebbe scambiare le chiavi senza che nessuno se ne accorga. Per questo conviene confrontare i numeri di sicurezza almeno una volta con le persone con cui condividi qualcosa di importante.

## Creare una cassaforte condivisa

Condivisi, "Nuova cassaforte": nome, colore, persone e ruolo di ciascuna. Chi crea la cassaforte ne è proprietario. Le persone aggiunte la ricevono come proposta.

Puoi creare una cassaforte anche solo per te: serve, per esempio, per la modalità viaggio, perché la Personale non si può nascondere.

Limiti: al massimo 100 casseforti di cui sei proprietario, al massimo 200 persone per cassaforte, 20.000 voci e 16 MB di dati cifrati per cassaforte, 64 MB in totale per proprietario (gli allegati hanno uno spazio a parte, vedi [Uso quotidiano](uso.md)).

## Condividere una cartella

Nel menu della cartella (i tre puntini, o il tasto destro) c'è "Condividi": scegli con chi e con quale permesso. La cartella diventa una cassaforte condivisa con lo stesso nome, e le sue voci si spostano lì con le sottocartelle e gli allegati. Le voci della cartella che erano nel cestino restano tue. Se scegli una cassaforte che hai già, la cartella ci arriva dentro come cartella.

Chi inviti vede anche le voci che aggiungerai lì in futuro. Se lo spostamento si interrompe, per esempio perché manca la rete, premi "Riprendi" nella stessa finestra: continua da dove era arrivato. Se l'hai chiusa, le voci non ancora spostate sono nella cartella di partenza: condividila di nuovo scegliendo la cassaforte già creata.

## Ruoli e permessi

| Può... | Proprietario | Può modificare | Solo leggere |
|---|---|---|---|
| Vedere e copiare le voci, vedere i codici 2FA | Sì | Sì | Sì |
| Scaricare gli allegati | Sì | Sì | Sì |
| Creare, modificare, spostare nel cestino, eliminare voci | Sì | Sì | No |
| Caricare e togliere allegati | Sì | Sì | No |
| Spostare voci dentro e fuori dalla cassaforte | Sì | Sì | No |
| Creare link per chi non ha Safe (dall'app) | Sì | Sì | No |
| Rinominare la cassaforte e cambiarne il colore | Sì | No | No |
| Aggiungere persone, cambiare ruoli, togliere persone | Sì | No | No |
| Eliminare la cassaforte | Sì (con conferma della password) | No | No |
| Rinnovare la chiave dopo l'uscita di qualcuno | Sì, in automatico | No | No |
| Uscire dalla cassaforte | Sì, se resta un altro proprietario | Sì | Sì |

Altre regole:

- Un proprietario non può cambiare il proprio ruolo. Per lasciare il posto: nomina un altro proprietario, poi esci.
- L'ultimo proprietario non può uscire finché ci sono altre persone ("Prima nomina un altro proprietario").
- La cassaforte **Personale** ha sempre un solo membro: non si condivide, non si elimina, non si nasconde in viaggio.
- Una cassaforte rimasta senza proprietari (per esempio perché l'account del proprietario è stato eliminato) resta leggibile e modificabile da chi c'è, ma non si può più condividere: Safe lo segnala e suggerisce di spostare le voci in un'altra cassaforte.

Ruoli e chiavi non sono solo una regola del server: sono scritti nel registro firmato (sotto).

## Proposte da accettare

Quando qualcuno ti aggiunge a una cassaforte, in cima all'app compare "Anna vuole condividere con te «Casa»", con "Accetta" e "Rifiuta".

- Finché non accetti, il server non ti manda le voci e tu non ti fidi ancora di quella cassaforte.
- Accettando, Safe verifica tutta la catena del registro firmato e se la ricorda: da lì in poi accetta solo pagine che la continuano.
- Se le firme o la chiave di chi la manda non tornano, la proposta compare come non accettabile: puoi solo rifiutarla.
- Se c'è un'altra persona con lo stesso nome di chi propone, Safe avvisa di controllare l'email.
- Al massimo 50 proposte in attesa per persona: oltre, chi prova ad aggiungerti riceve "Questa persona ha troppe condivisioni in attesa".

## Il registro firmato

Ogni cassaforte ha un **registro dei membri**: una catena di pagine, ognuna con l'elenco delle persone (con l'impronta della loro chiave pubblica e il ruolo), la versione e l'impronta della chiave della cassaforte, e l'impronta della pagina precedente. Ogni pagina è firmata due volte (ECDSA P-384 e ML-DSA-87) da chi era **proprietario nella pagina precedente**.

Il server conserva il registro ma non può scriverci. I dispositivi lo seguono pagina per pagina e rifiutano:

- pagine firmate da chi non era proprietario;
- salti, ritorni indietro o storie alternative della catena;
- persone tolte senza una chiave nuova;
- una chiave della cassaforte diversa da quella scritta nel registro.

Così un server manomesso non può aggiungere una persona, promuoverla, sostituire la chiave o rimettere in circolo una versione vecchia. Può solo negare il servizio o nascondere aggiornamenti. Se manda dati che non tornano, la cassaforte non si apre o resta ferma alla copia buona del dispositivo, con un avviso. I dettagli tecnici sono in [Crittografia](crittografia.md).

## Togliere una persona e rinnovo della chiave

Da Condivisi, aprendo la cassaforte, un proprietario toglie una persona con la X accanto al nome. Lo stesso accade quando una persona esce da sola o quando un amministratore elimina il suo account.

Cosa succede:

1. **Subito**: il server non le manda più niente di quella cassaforte (voci, allegati, avvisi) e segna la cassaforte come "da rinnovare".
2. **Appena possibile**: l'app di un proprietario, alla sincronizzazione successiva, crea una chiave nuova, ricifra tutte le voci in un'unica operazione e consegna la chiave nuova solo alle persone rimaste, con le chiavi pubbliche scritte nel registro firmato. Non serve fare niente: succede da sola quando un proprietario apre Safe online.
3. **Nel frattempo**: tutti continuano a leggere. Il server però rifiuta nuove scritture con la chiave vecchia, perché anche chi è uscito la conosce. Le modifiche di chi può modificare restano in coda sui dispositivi, con l'avviso "Le modifiche a «Casa» partiranno quando un proprietario avrà rinnovato la chiave", e partono da sole dopo il rinnovo. Eliminare voci resta possibile.
4. **Se il rinnovo non riesce**, i proprietari vedono "La chiave di «Casa» non si è potuta rinnovare: chi ne è uscito potrebbe ancora leggerla".

Cosa resta vero anche dopo:

- **Ciò che la persona ha già visto resta visto.** Se ha letto una password, può essersela copiata: cambiala sul sito. Safe lo ricorda quando togli qualcuno.
- Gli **allegati** non si ricifrano: ognuno ha una chiave sua, scritta nella voce. Il server non li consegna più alla persona uscita, ma se lei si era salvata le chiavi e un giorno ottenesse una copia del database, potrebbe aprirli.

## Eliminare o lasciare una cassaforte

Aprendo una cassaforte da Condivisi:

- il proprietario vede "Elimina": tutte le voci spariscono per tutti, allegati compresi, e non si può annullare. Serve la conferma della password;
- gli altri vedono "Esci": non vedranno più le voci di quella cassaforte.

## Condividere una singola voce

Nella scheda di una voce, Condividi, "Con chi usa Safe":

1. Scegli le persone e il permesso ("Può modificare" o "Solo leggere"), oppure una cassaforte condivisa che hai già.
2. Safe **sposta** la voce in una cassaforte condivisa solo con quelle persone: se ne hai già una di cui sei proprietario con esattamente quelle persone e quel permesso, usa quella, altrimenti ne crea una nuova con i nomi delle persone.

Attenzione: è uno spostamento, non una copia. La voce lascia la posizione di prima; gli allegati la seguono. Per smettere di condividerla, spostala di nuovo nella Personale (Sposta, oppure modificandone la posizione): chi l'ha vista l'ha comunque vista.

Per mandare una voce a chi non ha Safe usa "Con un link": vedi [Uso quotidiano](uso.md).

## Spostare voci fra casseforti

Spostare una voce in un'altra cassaforte crea una voce nuova cifrata con la chiave di destinazione ed elimina quella di partenza. Servono i permessi di scrittura su entrambe. Gli allegati non si ricifrano: sul server passano alla voce nuova. Senza allegati lo spostamento funziona anche offline.
