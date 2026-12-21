// Quello che la pagina puo' chiedere all'app. Risponde solo alla pagina di Safe (127.0.0.1, la porta del server dell'app).
import AppKit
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
      // segnato come nascosto: i gestori degli appunti (e Handoff) non lo tengono
      let text = body["text"] as? String ?? "", secret = body["secret"] as? Bool ?? false, after = body["after"] as? Double ?? 0
      let pb = NSPasteboard.general
      pb.clearContents()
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

  /** Svuota solo se negli appunti c'e' ancora il segreto copiato da Safe: quello che hai copiato dopo resta. */
  func clearClip() {
    clipTimer?.invalidate(); clipTimer = nil
    let pb = NSPasteboard.general
    if clipCount >= 0 && pb.changeCount == clipCount { pb.clearContents() }
    clipCount = -1
  }
}

extension Data {
  init?(base64URL s: String) {
    var b = s.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
    while b.count % 4 != 0 { b += "=" }
    self.init(base64Encoded: b)
  }
  var base64URL: String { base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "") }
}
