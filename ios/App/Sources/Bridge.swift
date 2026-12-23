// Quello che la pagina puo' chiedere all'app. Risponde solo alla pagina di Safe (127.0.0.1, la porta dell'app).
import AuthenticationServices
import UIKit
import UserNotifications
import UniformTypeIdentifiers
import WebKit

@MainActor
final class Bridge: NSObject, WKScriptMessageHandlerWithReply, WKDownloadDelegate, UIDocumentPickerDelegate {
  weak var host: Host?
  private var clipCount = -1
  private var clipUntil: Date?
  private var clipTimer: Timer?
  private var picked: ((Bool) -> Void)?
  private var downloads: [WKDownload: URL] = [:]

  func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage, replyHandler: @escaping @MainActor (Any?, String?) -> Void) {
    guard let host = host, m.frameInfo.isMainFrame, m.frameInfo.securityOrigin.host == "127.0.0.1", m.frameInfo.securityOrigin.port == Int(Settings.port(host.mode)),
          let body = m.body as? [String: Any], let op = body["op"] as? String else { return replyHandler(nil, say("Richiesta non valida.", "Invalid request.")) }
    let mode = host.mode, user = body["user"] as? String ?? ""
    switch op {
    case "touchid-stato":
      replyHandler(Biometria.available && Biometria.has(mode, user: user), nil)
    case "touchid-salva":
      guard Biometria.available, let k = body["key"] as? String, let account = Data(base64URL: k), account.count == 32 else { return replyHandler(nil, say("\(Biometria.name) non è disponibile su questo dispositivo.", "\(Biometria.name) is not available on this device.")) }
      do { try Biometria.save(mode, user: user, account: account); replyHandler(true, nil) } catch { replyHandler(nil, error.localizedDescription) }
    case "touchid-apri":
      Biometria.open(mode, user: user, reason: say("sbloccare il caveau", "unlock the vault")) { r in
        switch r { case .success(let d): replyHandler(d.base64URL, nil); case .failure(let e): replyHandler(nil, e.localizedDescription) }
      }
    case "touchid-togli":
      Biometria.forget(mode); replyHandler(true, nil)
    case "riempimento":
      // si tiene solo se Safe e' scelta come fornitore di password (e c'e' Face ID o Touch ID): altrimenti niente elenco
      if Riempimento.ready, !Riempimento.lost, !Biometria.available { return replyHandler(false, nil) } // bloccata per ora: l'elenco che c'e' resta
      guard Riempimento.ready, Biometria.available, let raw = body["list"], let d = try? JSONSerialization.data(withJSONObject: raw),
            let list = try? JSONDecoder().decode([Credenziale].self, from: d) else { Riempimento.clear(); return replyHandler(false, nil) }
      Riempimento.enabled { on in
        guard on else { Riempimento.clear(); return replyHandler(false, nil) }
        do { try Riempimento.write(list, seed: self.seed(body), own: Settings.mode == .server ? Settings.server?.host : nil); replyHandler(true, nil) } catch { replyHandler(nil, error.localizedDescription) }
      }
    case "riempimento-arrivi":
      // passkey e password nate nell'estensione: la pagina le salva nel caveau, poi dice quali togliere
      guard let k = self.seed(body) else { return replyHandler(nil, say("Richiesta non valida.", "Invalid request.")) }
      do { replyHandler(String(data: try JSONEncoder().encode(Riempimento.arrivals(seed: k)), encoding: .utf8), nil) } catch { replyHandler(nil, error.localizedDescription) }
    case "riempimento-arrivati":
      Riempimento.arrived(body["ids"] as? [String] ?? []); replyHandler(true, nil)
    case "riempimento-togli":
      Riempimento.clear(); replyHandler(true, nil)
    case "riempimento-stato":
      let ok = Riempimento.ready && Biometria.available
      Riempimento.enabled { on in
        replyHandler(["supported": ok, "enabled": ok && on, "present": Riempimento.present, "why": ok ? NSNull() : say("Per il riempimento con Safe serve \(Biometria.name).", "AutoFill with Safe needs \(Biometria.name).") as Any], nil)
      }
    case "riempimento-attiva":
      // iOS 18: il sistema chiede direttamente se usare Safe; iOS 17: apre le impostazioni giuste
      if #available(iOS 18.0, *) {
        Task { @MainActor in _ = try? await ASSettingsHelper.requestToTurnOnCredentialProviderExtension(); replyHandler(true, nil) }
      } else {
        ASSettingsHelper.openCredentialProviderAppSettings { _ in DispatchQueue.main.async { replyHandler(true, nil) } }
      }
    case "avviso":
      // un avviso sull'account: notifica di iOS (si vede se l'app e' in secondo piano); il permesso si chiede la prima volta
      let title = body["title"] as? String ?? "Safe", text = body["body"] as? String ?? ""
      let center = UNUserNotificationCenter.current()
      center.requestAuthorization(options: [.alert, .sound]) { ok, _ in
        guard ok else { return }
        let c = UNMutableNotificationContent(); c.title = title; c.body = text; c.sound = .default
        center.add(UNNotificationRequest(identifier: UUID().uuidString, content: c, trigger: nil))
      }
      replyHandler(true, nil)
    case "appunti":
      // solo su questo dispositivo (niente Appunti universali) e con scadenza: iOS lo toglie da solo anche se l'app e' chiusa
      let text = body["text"] as? String ?? "", secret = body["secret"] as? Bool ?? false, after = body["after"] as? Double ?? 0
      var o: [UIPasteboard.OptionsKey: Any] = [:]
      if secret { o[.localOnly] = true; if after > 0 { o[.expirationDate] = Date().addingTimeInterval(after) } }
      UIPasteboard.general.setItems([[UTType.utf8PlainText.identifier: text]], options: o)
      clipCount = secret ? UIPasteboard.general.changeCount : -1
      clipUntil = secret && after > 0 ? Date().addingTimeInterval(after) : nil
      clipTimer?.invalidate()
      if let u = clipUntil { clipTimer = Timer.scheduledTimer(withTimeInterval: u.timeIntervalSinceNow, repeats: false) { [weak self] _ in Task { @MainActor in self?.clearClip() } } }
      replyHandler(true, nil)
    case "appunti-svuota":
      clearClip(); replyHandler(true, nil)
    case "cartella-scegli":
      let p = UIDocumentPickerViewController(forOpeningContentTypes: [.folder])
      p.delegate = self; p.directoryURL = FileManager.default.url(forUbiquityContainerIdentifier: nil)
      picked = { ok in replyHandler(ok, nil) }
      host.present(p)
    case "cartella-togli":
      host.setFolder(nil); replyHandler(true, nil)
    case "caveau-elimina":
      guard mode == .locale else { return replyHandler(nil, say("Solo per il caveau su questo dispositivo.", "Only for the vault on this device.")) }
      replyHandler(true, nil); DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { host.eraseLocal() }
    case "modalita":
      replyHandler(true, nil); DispatchQueue.main.async { host.changeMode() }
    default:
      replyHandler(nil, say("Operazione sconosciuta.", "Unknown operation."))
    }
  }

  private func seed(_ body: [String: Any]) -> Data? { (body["seed"] as? String).flatMap { Data(base64URL: $0) }.flatMap { $0.count == 32 ? $0 : nil } }

  /** Svuota solo se negli appunti c'e' ancora il segreto copiato da Safe: quello che hai copiato dopo resta. */
  func clearClip() {
    clipTimer?.invalidate(); clipTimer = nil
    if clipCount >= 0 && UIPasteboard.general.changeCount == clipCount { UIPasteboard.general.items = [] }
    clipCount = -1; clipUntil = nil
  }
  /** Andando sullo sfondo il timer si ferma: se il tempo e' gia' passato si svuota ora (la scadenza di iOS fa il resto). */
  func clearIfDue() { if let u = clipUntil, u <= Date() { clearClip() } }

  // MARK: cartella
  func documentPicker(_ c: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
    let f = picked; picked = nil
    guard let u = urls.first else { f?(false); return }
    f?(true); host?.setFolder(u)
  }
  func documentPickerWasCancelled(_ c: UIDocumentPickerViewController) { picked?(false); picked = nil }

  // MARK: esportazioni e foglio di recupero: si salvano dove si vuole, con il foglio di condivisione
  /** Un file aperto passa di qui in chiaro finche' non hai scelto dove metterlo. Se l'app si chiude a meta' ci resterebbe: si svuota all'avvio. */
  private static let outbox = FileManager.default.temporaryDirectory.appendingPathComponent("uscita", isDirectory: true)
  static func sweep() {
    let fm = FileManager.default; try? fm.removeItem(at: outbox)
    // fino alla 0.1.11 ogni file aveva una cartella sua, con un nome a caso
    for n in (try? fm.contentsOfDirectory(atPath: fm.temporaryDirectory.path)) ?? [] where UUID(uuidString: n) != nil { try? fm.removeItem(at: fm.temporaryDirectory.appendingPathComponent(n)) }
  }
  func download(_ d: WKDownload, decideDestinationUsing r: URLResponse, suggestedFilename name: String, completionHandler: @escaping @MainActor (URL?) -> Void) {
    let dir = Bridge.outbox.appendingPathComponent(UUID().uuidString, isDirectory: true)
    try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true, attributes: [.protectionKey: FileProtectionType.complete])
    let u = dir.appendingPathComponent(name.isEmpty ? "safe" : name); downloads[d] = u; completionHandler(u)
  }
  func downloadDidFinish(_ d: WKDownload) {
    guard let u = downloads.removeValue(forKey: d) else { return }
    let vc = UIActivityViewController(activityItems: [u], applicationActivities: nil)
    vc.completionWithItemsHandler = { _, _, _, _ in try? FileManager.default.removeItem(at: u.deletingLastPathComponent()) }
    host?.present(vc)
  }
  func download(_ d: WKDownload, didFailWithError e: Error, resumeData: Data?) { if let u = downloads.removeValue(forKey: d) { try? FileManager.default.removeItem(at: u.deletingLastPathComponent()) } }
}
