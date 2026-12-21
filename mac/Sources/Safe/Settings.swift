// Le scelte dell'app, nelle preferenze del Mac. Nessun segreto qui: solo modalita', cartella e indirizzo del server.
import Foundation

enum Mode: String { case locale, server }

enum Settings {
  private static let d: UserDefaults = {
    // la build con il riempimento automatico ha un altro identificativo (io.github.mvennarini.safe.mac): riprende le scelte di prima
    let s = UserDefaults.standard, old = "io.github.mvennarini.safe"
    if Bundle.main.bundleIdentifier != old, s.string(forKey: "modo") == nil, let o = UserDefaults(suiteName: old) {
      for k in ["modo", "cartella", "server"] { if let v = o.string(forKey: k) { s.set(v, forKey: k) } }
    }
    return s
  }()
  static var mode: Mode? {
    get { d.string(forKey: "modo").flatMap(Mode.init(rawValue:)) }
    set { d.set(newValue?.rawValue, forKey: "modo") }
  }
  /** La cartella sincronizzata (iCloud Drive, Google Drive, Dropbox...): solo nella modalita' locale. */
  static var folder: String? {
    get { d.string(forKey: "cartella") }
    set { d.set(newValue, forKey: "cartella") }
  }
  static var server: URL? {
    get { d.string(forKey: "server").flatMap(URL.init(string:)) }
    set { d.set(newValue?.absoluteString, forKey: "server") }
  }

  /** Ogni modalita' ha i suoi dati e la sua porta: la vista web tiene i dati del dispositivo per indirizzo, e non si mescolano. */
  static func port(_ m: Mode) -> Int { m == .locale ? 47233 : 47234 }
  static func data(_ m: Mode) -> URL {
    // SAFE_APP_DATA solo per le prove: i dati veri stanno sempre in Application Support
    let base = ProcessInfo.processInfo.environment["SAFE_APP_DATA"].map { URL(fileURLWithPath: $0, isDirectory: true) } ?? FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("Safe", isDirectory: true)
    let dir = base.appendingPathComponent(m.rawValue, isDirectory: true)
    try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
    return dir
  }
  static var logs: URL {
    let dir = FileManager.default.urls(for: .libraryDirectory, in: .userDomainMask)[0].appendingPathComponent("Logs/Safe", isDirectory: true)
    try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    return dir
  }
}
