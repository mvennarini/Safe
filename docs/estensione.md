# L'estensione per i browser

*[Read in English](en/estensione.md)*

L'estensione porta Safe dentro il browser: riempie i moduli di accesso dei siti, propone di salvare una password nuova dopo un accesso, genera password e copia i codici 2FA senza aprire l'app. Funziona con Chrome, Edge, Brave e gli altri browser Chromium (dalla versione 116), con Firefox (dalla 140) e con Safari sul Mac (macOS 13 o successivo, processore Apple).

Per l'estensione serve il tuo server Safe: si collega a quello, come un dispositivo in più del tuo account. Con le app per Mac, Windows, iPhone o Android usate senza server (solo sul dispositivo o con una cartella sincronizzata) l'estensione non ha niente a cui collegarsi.

## Installarla

L'estensione non è ancora sui negozi dei browser (Chrome Web Store, componenti aggiuntivi di Firefox, App Store). Fino ad allora si installa a mano, dai file della [pagina delle release](https://github.com/mvennarini/Safe/releases/latest) o costruendola dal codice con `node extension/build.mjs`, che prepara le tre versioni in `extension/dist/`.

### Chrome, Edge, Brave e gli altri Chromium

1. Scarica `Safe-chrome.zip` ed estrailo in una cartella che non cancellerai: il browser legge l'estensione da lì.
2. Apri `chrome://extensions` (in Edge `edge://extensions`) e accendi **Modalità sviluppatore**.
3. Premi **Carica estensione non pacchettizzata** e scegli la cartella estratta.
4. Fissa l'icona di Safe nella barra con la puntina nel menu delle estensioni.

Per aggiornarla sostituisci il contenuto della cartella con la versione nuova e premi il pulsante di ricarica sulla scheda dell'estensione.

### Firefox

Firefox installa per sempre solo le estensioni firmate da Mozilla, e quella di Safe non lo è ancora. Nel frattempo hai due strade:

- **Per provarla**: apri `about:debugging#/runtime/this-firefox`, premi **Carica componente aggiuntivo temporaneo** e scegli `Safe-firefox.xpi`. Resta finché non chiudi Firefox.
- **Per tenerla**: con Firefox Developer Edition o Nightly, metti `xpinstall.signatures.required` a `false` in `about:config`, poi apri `about:addons`, menu a ingranaggio, **Installa componente aggiuntivo da file** e scegli il file.

### Safari

Safari vuole le estensioni dentro un'app per Mac: `Safe-safari.zip` nella pagina delle release contiene `Safe for Safari.app`. Dal codice la costruisce lo script `./extension/safari.sh` (servono Xcode e Node), che la firma con lo stesso certificato dell'app per Mac e la mette in `extension/dist/`.

1. Sposta `Safe for Safari.app` in Applicazioni e aprila una volta: dice se l'estensione è accesa e porta alle impostazioni di Safari.
2. In Safari apri **Impostazioni**, **Estensioni**, e accendi **Safe**. Alla prima richiesta permetti l'accesso ai siti: senza permesso Safe non può riempire i moduli.

L'app della pagina delle release è firmata e notarizzata da Apple. Se la costruisci tu, al primo avvio può servire il clic destro e poi **Apri**. Se la costruisci senza un certificato Developer ID, Safari mostra l'estensione solo dopo **Impostazioni**, **Avanzate**, **Mostra le funzioni per sviluppatori web** e poi, nel menu **Sviluppo**, **Consenti estensioni non firmate** (da rifare a ogni riavvio di Safari).

## Collegarla e accedere

1. Clicca l'icona di Safe nella barra (oppure Cmd+Maiusc+L sul Mac, Ctrl+Maiusc+L altrove).
2. Scrivi l'indirizzo del tuo server, lo stesso che apri nel browser (per esempio `safe.example.com`), e premi **Collega**.
3. Accedi con email, password principale e chiave segreta, poi il codice dell'app 2FA. La chiave segreta è sul foglio di recupero; su un dispositivo già collegato la mostra anche **Impostazioni**, **Aggiungi dispositivo**.

Da quel momento l'estensione è un dispositivo del tuo account: la vedi in **Impostazioni**, **Dispositivi** come "Mac, estensione Chromium" (o Firefox, Safari) e da lì puoi scollegarla. Gli altri dispositivi ricevono l'avviso del nuovo accesso.

Si blocca da sola dopo lo stesso tempo che hai scelto per il blocco automatico del tuo account, e alla chiusura del browser. Per riaprirla basta la password principale. **Blocca** in alto nella finestra la chiude subito; **Scollega da questo server** (nella schermata di accesso) toglie anche la copia locale.

## Aprirla con l'impronta

Nei browser Chromium (Chrome, Edge, Brave, Dia) l'estensione si può riaprire con Touch ID o Windows Hello invece della password.

1. Apri l'estensione con la password e premi **Apri con l'impronta la prossima volta**, in fondo alla finestra.
2. Scrivi la password principale e conferma con l'impronta nella finestra del sistema.
3. Da quel momento, quando Safe è bloccata, c'è il pulsante **Usa l'impronta**. **Togli l'impronta** la spegne.

Il pulsante compare solo se il computer ha un lettore configurato. Se il chip non sa dare un segreto alle app (l'estensione WebAuthn PRF), Safe lo dice e si resta sulla password. Su Firefox e Safari per ora c'è solo la password.

## Fuori casa

Se il tuo server si raggiunge solo dalla rete di casa, fuori l'estensione funziona con la copia cifrata che tiene sul computer: si apre, riempie, cerca, genera e salva. Le modifiche partono da sole quando il server torna raggiungibile, a casa o con la VPN. Senza il server non puoi collegarla la prima volta, accedere di nuovo dopo essere uscito, né ricevere quello che hai cambiato su altri dispositivi.

## Riempire un modulo

- **Dal campo**: nei campi di accesso dei siti compare la serratura di Safe. Cliccala e scegli la voce: Safe riempie nome utente e password.
- **Se Safe è bloccata**: lo stesso menu ha **Sblocca Safe**. Si apre una finestrella dove scrivi la password principale o usi l'impronta. Se l'impronta è attiva, il menu ha **Sblocca con l'impronta**, che chiede subito il dito; se non lo è, la attivi lì con **La prossima volta usa l'impronta**. Se per quel sito c'è una voce sola, la riempie subito, altrimenti riapre il menu. Con **Ribloccala appena ho finito** Safe si richiude da sola dopo aver riempito o salvato, e comunque dopo 3 minuti. La scelta si ricorda. Nel menu c'è anche **Blocca Safe**.
- **Dalla finestra dell'estensione**: in cima ci sono le voci di quel sito. Il pulsante con la freccia riempie la pagina; gli altri copiano nome utente, password o codice 2FA. A differenza dell'app, l'estensione non svuota gli appunti da sola: quando puoi, usa il riempimento.
- **Cercare**: nella finestra puoi cercare fra tutte le voci, per esempio quando un sito ha cambiato indirizzo.

Nei browser Chromium alcuni siti fanno comparire sopra il menu di Safe i suggerimenti del browser, per esempio "Usa una passkey da un altro dispositivo". Per toglierli, spunta **Nascondi le passkey del browser nei campi** nella finestra dell'estensione e ricarica la pagina. Sparisce solo il suggerimento nel campo: il pulsante del sito per accedere con una passkey funziona come prima.

Safe offre una voce a un sito solo se l'indirizzo salvato nella voce è lo stesso sito o un suo sottodominio (una voce per `google.com` vale anche su `accounts.google.com`). Su un sito diverso, anche se ha un nome simile, il menu del campo resta vuoto: è la difesa contro le pagine che imitano un sito vero. Non riempie mai niente da sola, senza un tuo clic.

## Salvare e aggiornare le password

Dopo che hai inviato un modulo di accesso, in alto a destra compare **Salvare questa password in Safe?**. **Salva** crea una voce di accesso nella cassaforte personale, con il sito, il nome utente e la password; se la voce c'era già con un'altra password, il pulsante diventa **Aggiorna**. **Scegli...** apre la scheda completa. **Non ora** chiude la proposta.

**La scheda completa** è la stessa della web app, già compilata con sito, nome utente e password: scegli tipo, cassaforte, cartella (anche nuova), icona, etichette, note, chiave 2FA e campi aggiuntivi. Solo gli allegati si aggiungono dopo, dall'app. La apri anche da **Crea una voce...** nel menu del campo e dal pulsante **+** nella finestra dell'estensione.

**Quando cambi la password di un sito**, **Usa questa password nuova** la scrive nei campi della nuova e della conferma, non in quello della vecchia. Dopo l'invio Safe chiede di aggiornare la voce che aveva la vecchia password; se non la riconosce e ci sono più voci, ti fa scegliere quale. Non aggiorna mai da sola: premi **Aggiorna** quando il sito ha accettato il cambio. La password di prima resta nella cronologia della voce.

**Quando ti registri**, il menu nel campo della password ne propone una nuova: **Usa questa password nuova** la scrive anche nel campo di conferma, e dopo l'invio Safe chiede di salvarla. Se invii una registrazione con Safe bloccata, il pulsante diventa **Sblocca e salva**.

## Generare una password

**Genera una password** nella finestra dell'estensione usa le stesse regole del generatore dell'app (lunghezza, simboli, parole da ricordare). La password generata si copia con un clic.

## Avvisi

L'estensione riceve gli stessi avvisi sull'account degli altri dispositivi (vedi [Avvisi sull'account](uso.md#avvisi-sullaccount)) e li mostra come notifica del sistema, per esempio quando qualcuno sbaglia la tua password.

## Sicurezza

- **Cosa tiene**: l'indirizzo del server e la sessione nella memoria dell'estensione, una copia cifrata delle voci come la web app. La chiave per aprirle sta solo nella memoria del browser e sparisce quando Safe si blocca.
- **L'impronta**: è una passkey dell'estensione, che nessun sito e nessun'altra estensione può usare. Il chip, dopo aver riconosciuto te, dà un segreto da cui nasce la chiave che apre la copia cifrata della chiave dell'account. Quella copia sta solo su questo computer e sparisce quando esci, quando scolleghi il dispositivo o cambi tutte le chiavi. Il server non ne sa niente.
- **Sbloccare da una pagina**: la password principale si scrive solo in una finestra dell'estensione, mai dentro la pagina, che quindi non può leggerla. Una pagina però può disegnare una finestra finta: quella vera è una finestra separata del browser, che puoi spostare fuori dalla pagina, e l'indirizzo comincia con quello dell'estensione.
- **Password in attesa**: quella appena inviata resta in memoria al massimo 3 minuti, in attesa della tua risposta. A Safe bloccata succede solo per una registrazione; per un accesso normale non si tiene niente.
- **A chi dà le password**: alla finestra dell'estensione, e alla pagina di un sito solo per le voci di quel sito, dopo un tuo clic. Lo script che l'estensione mette nelle pagine vede solo titolo e nome utente delle voci di quel sito, mai quelle degli altri.
- **Siti che somigliano**: la voce si offre solo sui siti dello stesso proprietario (secondo la Public Suffix List, la stessa dei browser) e, se è salvata con `https`, mai su pagine `http`. Per usarla altrove la scegli dalla finestra dell'estensione, che mostra i due indirizzi e chiede conferma. I riquadri di altri siti dentro una pagina non ricevono niente.
- **Pagine che ingannano i clic**: Safe riempie solo dopo un clic vero su un menu davvero visibile. Se la pagina lo copre o lo nasconde, chiede conferma in una finestra del browser.
- **Come parla con il server**: la sessione viaggia in un'intestazione (`X-Safe-Sessione`), non in un cookie, e il server la accetta solo da un'estensione o senza `Origin`. Una pagina qualunque non può aggiungerla alle sue richieste, né leggere le risposte.
- **Permesso su tutti i siti**: serve per mettere la serratura nei campi di accesso di qualunque sito. L'estensione non manda niente a nessuno se non al tuo server.

Un'estensione installata a mano non si aggiorna da sola: quando esce una versione nuova di Safe, aggiorna anche l'estensione.
