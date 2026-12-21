// La lingua dei testi dell'app, scelta come nella parte web: italiano se la lingua preferita del sistema
// comincia con "it", altrimenti inglese. I due testi stanno uno accanto all'altro: say("italiano", "english").
import Foundation

let italian = Locale.preferredLanguages.first?.lowercased().hasPrefix("it") ?? false
/** "it" o "en": la stessa scelta, per il server (SAFE_LANG). */
let langCode = italian ? "it" : "en"
func say(_ it: String, _ en: String) -> String { italian ? it : en }
