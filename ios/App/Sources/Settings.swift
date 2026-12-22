// Le scelte dell'app, nelle preferenze. Nessun segreto qui: modalita', cartella (come segnalibro) e indirizzo del server.
import Foundation

enum Mode: String { case locale, server }

enum Settings {
  private static let d = UserDefaults.standard
  static var mode: Mode? {
    get { d.string(forKey: "modo").flatMap(Mode.init(rawValue:)) }
    set { d.set(newValue?.rawValue, forKey: "modo") }
  }
  /** La cartella sincronizzata scelta in File (iCloud Drive, Google Drive, Dropbox...): un segnalibro, perche' su iPhone
   *  l'accesso a una cartella fuori dall'app vale solo per quella scelta. */
  static var folder: Data? {
    get { d.data(forKey: "cartella") }
    set { d.set(newValue, forKey: "cartella") }
  }
  static var server: URL? {
    get { d.string(forKey: "server").flatMap(URL.init(string:)) }
    set { d.set(newValue?.absoluteString, forKey: "server") }
  }
  /** Ogni modalita' ha la sua porta: la vista web tiene i dati del dispositivo per indirizzo, e non si mescolano. */
  static func port(_ m: Mode) -> UInt16 {
    #if DEBUG
    // nel simulatore la rete e' quella del Mac, dove l'app per Mac puo' gia' usare le stesse porte
    if let p = ProcessInfo.processInfo.environment["SAFE_PORTA"].flatMap(UInt16.init) { return m == .locale ? p : p + 1 }
    #endif
    return m == .locale ? 47233 : 47234
  }
  static func data(_ m: Mode) -> URL {
    let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("Safe", isDirectory: true)
    let dir = base.appendingPathComponent(m.rawValue, isDirectory: true)
    try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700, .protectionKey: FileProtectionType.completeUntilFirstUserAuthentication])
    // con un server di casa qui c'e' solo la sessione di questo iPhone: in una copia di sicurezza non serve a nessuno
    if m == .server { skipBackup(dir) }
    return dir
  }
  /** Nella copia di iCloud o del computer il caveau cifrato resta (puo' essere l'unica copia), ma non accanto alla chiave segreta, che
   *  sta nei dati della vista web: su un iPhone ripristinato si rientra con la password e la chiave segreta del kit. */
  static func protectBackup() {
    let web = FileManager.default.urls(for: .libraryDirectory, in: .userDomainMask)[0].appendingPathComponent("WebKit", isDirectory: true)
    try? FileManager.default.createDirectory(at: web, withIntermediateDirectories: true); skipBackup(web)
  }
  private static func skipBackup(_ u: URL) { var u = u, v = URLResourceValues(); v.isExcludedFromBackup = true; try? u.setResourceValues(v) }
}
