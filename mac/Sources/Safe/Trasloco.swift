// L'app con il riempimento automatico ha un altro identificativo (.mac in fondo), e macOS tiene i dati della vista web sotto
// l'identificativo. Al primo avvio li prende con se': senza, il Mac risulterebbe un dispositivo nuovo e chiederebbe la chiave segreta.
import AppKit

enum Trasloco {
  static let before = "io.github.mvennarini.safe"

  /** Da chiamare prima di toccare la vista web. Falso se l'app di prima e' ancora aperta: i suoi dati sono in uso. */
  static func run(library: URL, from: String = before, to: String? = Bundle.main.bundleIdentifier) -> Bool {
    guard let to = to, to != from else { return true }
    let fm = FileManager.default, web = library.appendingPathComponent("WebKit"), old = web.appendingPathComponent("\(from)/WebsiteData"), new = web.appendingPathComponent("\(to)/WebsiteData")
    // l'app nuova ha gia' i suoi dati: quelli di prima non si toccano
    guard fm.fileExists(atPath: old.path), !fm.fileExists(atPath: new.appendingPathComponent("Default").path) else { return true }
    guard NSRunningApplication.runningApplications(withBundleIdentifier: from).isEmpty else { return false }
    do {
      try fm.createDirectory(at: new.deletingLastPathComponent(), withIntermediateDirectories: true)
      if fm.fileExists(atPath: new.path) { try fm.moveItem(at: new, to: new.appendingPathExtension("vuota-\(Int(Date().timeIntervalSince1970))")) }
      // spostare, non copiare: o tutto o niente, e non resta in giro una seconda copia del caveau
      try fm.moveItem(at: old, to: new)
    } catch { NSLog("Safe: dati della vista web non spostati: %@", error.localizedDescription) }
    let http = library.appendingPathComponent("HTTPStorages"), jar = http.appendingPathComponent("\(to).binarycookies")
    if !fm.fileExists(atPath: jar.path) { try? fm.moveItem(at: http.appendingPathComponent("\(from).binarycookies"), to: jar) }
    return true
  }
}
