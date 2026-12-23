// Quello che la pagina puo' chiedere all'app. Risponde solo alla pagina di Safe (127.0.0.1, la porta del server dell'app).
import AppKit
import AuthenticationServices
import UserNotifications
import WebKit

final class Bridge: NSObject, WKScriptMessageHandlerWithReply {
  weak var app: AppDelegate?
  private var clipCount = -1
  private var clipTimer: Timer?

  func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void) {
    guard let app = app, let server = app.server, m.frameInfo.isMainFrame, m.frameInfo.securityOrigin.host == "127.0.0.1", m.frameInfo.securityOrigin.port == server.port,
          let body = m.body as? [String: Any], let op = body["op"] as? String else { return replyHandler(nil, say("Richiesta non valida.", "Invalid request.")) }
    let mode = server.mode, user = body["user"] as? String ?? ""
    switch op {
    case "touchid-stato":
      replyHandler(TouchID.available && TouchID.has(mode, user: user), nil)
    case "touchid-salva":
      guard TouchID.available, let k = body["key"] as? String, let account = Data(base64URL: k), account.count == 32 else { return replyHandler(nil, say("Touch ID non è disponibile su questo Mac.", "Touch ID is not available on this Mac.")) }
      do { try TouchID.save(mode, user: user, account: account); replyHandler(true, nil) } catch { replyHandler(nil, error.localizedDescription) }
    case "touchid-apri":
      TouchID.open(mode, user: user, reason: say("sbloccare il caveau", "unlock the vault")) { r in
        switch r { case .success(let d): replyHandler(d.base64URL, nil); case .failure(let e): replyHandler(nil, e.localizedDescription) }
      }
    case "touchid-togli":
      TouchID.forget(mode); replyHandler(true, nil)
    case "riempimento":
      // si tiene solo se Safe e' il fornitore di password scelto nelle impostazioni (e c'e' Touch ID): altrimenti niente elenco
      if Riempimento.ready, !Riempimento.lost, !TouchID.available { return replyHandler(false, nil) } // bloccata per ora: l'elenco che c'e' resta
      guard Riempimento.ready, TouchID.available, let raw = body["list"], let d = try? JSONSerialization.data(withJSONObject: raw),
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
      let ok = Riempimento.ready && TouchID.available
      Riempimento.enabled { on in
        replyHandler(["supported": ok, "enabled": ok && on, "present": Riempimento.present, "why": ok ? NSNull() : say("Per il riempimento con Safe serve Touch ID.", "AutoFill with Safe needs Touch ID.") as Any], nil)
      }
    case "riempimento-attiva":
      // macOS 15: il sistema chiede direttamente se usare Safe; macOS 14: apre le impostazioni giuste
      if #available(macOS 15.0, *) {
        Task { @MainActor in _ = try? await ASSettingsHelper.requestToTurnOnCredentialProviderExtension(); replyHandler(true, nil) }
      } else if #available(macOS 14.0, *) {
        ASSettingsHelper.openCredentialProviderAppSettings { _ in DispatchQueue.main.async { replyHandler(true, nil) } }
      } else {
        NSWorkspace.shared.open(URL(string: "x-apple.systempreferences:com.apple.Passwords-Settings.extension")!); replyHandler(true, nil)
      }
    case "avviso":
      // un avviso sull'account (nuovo accesso, tentativo fallito): notifica di macOS; il permesso si chiede la prima volta
      let title = body["title"] as? String ?? "Safe", text = body["body"] as? String ?? ""
      let center = UNUserNotificationCenter.current()
      center.requestAuthorization(options: [.alert, .sound]) { ok, _ in
        guard ok else { return }
        let c = UNMutableNotificationContent(); c.title = title; c.body = text; c.sound = .default
        center.add(UNNotificationRequest(identifier: UUID().uuidString, content: c, trigger: nil))
      }
      replyHandler(true, nil)
    case "appunti":
      // un segreto resta su questo Mac (niente appunti condivisi con iPhone e altri Mac) ed e' segnato come nascosto per i gestori degli appunti
      let text = body["text"] as? String ?? "", secret = body["secret"] as? Bool ?? false, after = body["after"] as? Double ?? 0
      let pb = NSPasteboard.general
      if secret { pb.prepareForNewContents(with: .currentHostOnly) } else { pb.clearContents() }
      pb.setString(text, forType: .string)
      if secret { pb.setString("", forType: NSPasteboard.PasteboardType("org.nspasteboard.ConcealedType")); pb.setString("", forType: NSPasteboard.PasteboardType("org.nspasteboard.TransientType")) }
      clipCount = secret ? pb.changeCount : -1
      clipTimer?.invalidate()
      if secret && after > 0 { clipTimer = Timer.scheduledTimer(withTimeInterval: after, repeats: false) { [weak self] _ in self?.clearClip() } }
      replyHandler(true, nil)
    case "appunti-svuota":
      clearClip(); replyHandler(true, nil)
    case "cartella-scegli":
      app.chooseFolder { ok in replyHandler(ok, nil) }
    case "cartella-togli":
      app.setFolder(nil); replyHandler(true, nil)
    default:
      replyHandler(nil, say("Operazione sconosciuta.", "Unknown operation."))
    }
  }

  private func seed(_ body: [String: Any]) -> Data? { (body["seed"] as? String).flatMap { Data(base64URL: $0) }.flatMap { $0.count == 32 ? $0 : nil } }

  /** Svuota solo se negli appunti c'e' ancora il segreto copiato da Safe: quello che hai copiato dopo resta. */
  func clearClip() {
    clipTimer?.invalidate(); clipTimer = nil
    let pb = NSPasteboard.general
    if clipCount >= 0 && pb.changeCount == clipCount { pb.clearContents() }
    clipCount = -1
  }
}
