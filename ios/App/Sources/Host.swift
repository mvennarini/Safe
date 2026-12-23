// Il cuore dell'app: avvia il nucleo (o il ponte), il server su 127.0.0.1 e la vista web, e li tiene vivi quando
// l'app va e torna dallo sfondo. Blocca il caveau se l'app resta in secondo piano piu' di un minuto.
import Combine
import UIKit
import WebKit

@MainActor
final class Host: NSObject, ObservableObject {
  enum Phase { case setup, starting, ready, failed(String) }
  @Published var phase: Phase = .starting
  @Published var covered = false
  private(set) var web: WKWebView?
  private(set) var mode: Mode = .locale
  private var engine: Engine?
  private var proxy: Proxy?
  private var listener: Listener?
  private var token = ""
  private var replies: [Int: Reply] = [:]
  private let lock = NSLock()
  private var folderURL: URL?
  private var away: Date?
  private var provaAvviata = false
  let bridge = Bridge()
  static let version = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "0"

  /** Le stesse intestazioni di server/http.ts headers(false): servono alle risposte del ponte. */
  nonisolated static let baseHeaders: [String: String] = [
    "Content-Security-Policy": ["default-src 'none'", "script-src 'self' 'wasm-unsafe-eval'", "style-src 'self'", "font-src 'self'", "img-src 'self' data: blob:", "connect-src 'self'", "worker-src 'self'", "manifest-src 'self'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'", "require-trusted-types-for 'script'", "trusted-types safe"].joined(separator: "; "),
    "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", "Referrer-Policy": "no-referrer", "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Resource-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "require-corp",
  ]

  override init() {
    super.init()
    bridge.host = self; Bridge.sweep()
    if let m = Settings.mode { launch(m) } else { phase = .setup }
  }

  func choose(_ m: Mode, folder: URL?, server: URL?) {
    Settings.mode = m
    if let s = server { Settings.server = s }
    if let f = folder { Settings.folder = try? f.bookmarkData() }
    launch(m)
  }
  func changeMode() { shutdown(); Riempimento.clear(); Settings.mode = nil; phase = .setup }

  func launch(_ m: Mode) {
    shutdown(); mode = m; phase = .starting
    var b = [UInt8](repeating: 0, count: 32); _ = SecRandomCopyBytes(kSecRandomDefault, 32, &b); token = Data(b).base64URL
    let port = Settings.port(m), data = Settings.data(m), base = "http://127.0.0.1:\(port)"
    let res = Bundle.main.resourceURL!
    do {
      let e = try Engine(script: res.appendingPathComponent("core.js"))
      e.log = { print("[nucleo]", $0) }
      e.respond = { [weak self] id, kind, d in self?.deliver(id, kind, d) }
      var cfg: [String: Any] = ["url": base, "token": token, "data": data.path, "dist": res.appendingPathComponent("dist").path, "version": Host.version]
      if m == .server, let s = Settings.server { cfg["remote"] = s.absoluteString; proxy = Proxy(remote: s, data: data) }
      if m == .locale, let bm = Settings.folder { folderURL = openFolder(bm); if let f = folderURL { cfg["folder"] = f.path } }
      if let err = e.start(cfg) { throw NSError(domain: "Safe", code: 4, userInfo: [NSLocalizedDescriptionKey: err]) }
      engine = e
      try startListener(port)
    } catch { phase = .failed(error.localizedDescription); return }
    makeWeb(base)
  }

  /** La cartella scelta in File resta accessibile finche' l'app la usa. Se il segnalibro e' vecchio lo si rinnova. */
  private func openFolder(_ bm: Data) -> URL? {
    var stale = false
    guard let u = try? URL(resolvingBookmarkData: bm, bookmarkDataIsStale: &stale), u.startAccessingSecurityScopedResource() else { return nil }
    if stale { Settings.folder = try? u.bookmarkData() }
    return u
  }
  func setFolder(_ u: URL?) {
    if let u = u { _ = u.startAccessingSecurityScopedResource(); Settings.folder = try? u.bookmarkData(); u.stopAccessingSecurityScopedResource() } else { Settings.folder = nil }
    launch(.locale)
  }

  private func startListener(_ port: UInt16) throws {
    let l = Listener(port: port) { [weak self] req, reply in self?.route(req, reply) }
    try l.start(); listener = l
  }
  nonisolated private func route(_ req: HTTPRequest, _ reply: Reply) {
    DispatchQueue.main.async { [self] in
      if let p = proxy, req.path.hasPrefix("/api/") {
        guard gate(req.headers["cookie"]) else { return reply.fail(403) }
        return p.handle(req, reply)
      }
      guard let e = engine else { return reply.fail(503) }
      lock.lock(); replies[req.id] = reply; lock.unlock()
      reply.onClose = { [weak e] in e?.closed(req.id) }
      e.request(req.id, method: req.method, path: req.path, headers: req.headers, body: req.body)
    }
  }
  /** Il gettone dell'app nel cookie, confrontato in tempo costante. */
  private func gate(_ cookie: String?) -> Bool {
    let c = Array(String((cookie ?? "").components(separatedBy: "; ").first { $0.hasPrefix("safe-app=") }?.dropFirst(9) ?? "").utf8), t = Array(token.utf8)
    guard c.count == t.count else { return false }
    var d: UInt8 = 0; for i in 0..<c.count { d |= c[i] ^ t[i] }; return d == 0
  }
  nonisolated private func deliver(_ id: Int, _ kind: String, _ d: String) {
    DispatchQueue.main.async { [self] in
      lock.lock(); let r = replies[id]; if kind == "end" { replies[id] = nil }; lock.unlock()
      guard let r = r else { return }
      switch kind {
      case "head":
        let o = (try? JSONSerialization.jsonObject(with: Data(d.utf8)) as? [String: Any]) ?? [:]
        r.head(o["status"] as? Int ?? 500, (o["headers"] as? [String: Any] ?? [:]).mapValues { "\($0)" })
      case "data": r.data(Data(base64Encoded: d) ?? Data())
      default: r.end(Data(base64Encoded: d) ?? Data())
      }
    }
  }

  private func makeWeb(_ base: String) {
    Settings.protectBackup()
    if let w = web, w.url?.absoluteString.hasPrefix(base) == true {
      phase = .ready; return
    }
    let cfg = WKWebViewConfiguration()
    let info: [String: Any] = ["mode": mode.rawValue, "touchId": Biometria.available, "autofill": Riempimento.ready, "bio": Biometria.name, "device": UIDevice.current.model, "version": Host.version, "platform": "ios"].merging(mode == .server ? ["origin": Settings.server!.absoluteString.trimmingCharacters(in: CharacterSet(charactersIn: "/"))] : [:]) { $1 }
    let json = String(data: try! JSONSerialization.data(withJSONObject: info), encoding: .utf8)!
    cfg.userContentController.addUserScript(WKUserScript(source: "Object.defineProperty(window, 'safeApp', { value: Object.freeze(\(json)), writable: false, configurable: false });", injectionTime: .atDocumentStart, forMainFrameOnly: true))
    cfg.userContentController.addScriptMessageHandler(bridge, contentWorld: .page, name: "safe")
    cfg.websiteDataStore = .default()
    cfg.allowsInlineMediaPlayback = true
    cfg.dataDetectorTypes = []
    let w = WKWebView(frame: .zero, configuration: cfg)
    w.isOpaque = false; w.backgroundColor = UIColor(red: 0.04, green: 0.04, blue: 0.04, alpha: 1); w.scrollView.backgroundColor = w.backgroundColor
    w.scrollView.contentInsetAdjustmentBehavior = .never
    w.allowsBackForwardNavigationGestures = false; w.allowsLinkPreview = false
    w.navigationDelegate = self; w.uiDelegate = self
    #if DEBUG
    if #available(iOS 16.4, *) { w.isInspectable = true }
    #endif
    web = w
    let cookie = HTTPCookie(properties: [.domain: "127.0.0.1", .path: "/", .name: "safe-app", .value: token, .sameSitePolicy: "Strict", .init("HttpOnly"): "TRUE"])!
    cfg.websiteDataStore.httpCookieStore.setCookie(cookie) { [weak self] in
      w.load(URLRequest(url: URL(string: base + "/")!))
      self?.phase = .ready
    }
  }

  func shutdown() {
    listener?.stop(); listener = nil
    engine?.stop(); engine = nil; proxy = nil
    folderURL?.stopAccessingSecurityScopedResource(); folderURL = nil
    lock.lock(); let rs = replies.values; replies.removeAll(); lock.unlock(); for r in rs { r.cancel() }
    web?.configuration.userContentController.removeScriptMessageHandler(forName: "safe", contentWorld: .page)
    web = nil
  }

  // MARK: primo piano e sfondo
  func background() { away = Date(); covered = true; bridge.clearIfDue() }
  func inactive() { covered = true }
  func active() {
    covered = false
    guard case .ready = phase else { return }
    // iOS puo' aver chiuso la porta mentre l'app era ferma: si riapre sulla stessa, cosi' la pagina non cambia indirizzo
    // Se nel frattempo la porta l'ha presa un'altra app, la pagina parlerebbe con lei: ci si ferma, mai si continua.
    if listener?.running != true {
      listener?.stop(); listener = nil
      do { try startListener(Settings.port(mode)) } catch {
        shutdown(); phase = .failed(say("La porta di Safe su questo dispositivo è occupata da un'altra app. Chiudi Safe e riaprilo.", "Safe's port on this device is taken by another app. Close Safe and open it again.")); return
      }
    }
    engine?.wake()
    if let a = away, Date().timeIntervalSince(a) > 60 { lock(reason: "tempo") }
    away = nil
  }
  func lock(reason: String = "") { web?.evaluateJavaScript("dispatchEvent(new Event('safe-blocca'))") }

  /** Dalle impostazioni: cancella il caveau di questo iPhone e torna alla prima apertura. */
  func eraseLocal() {
    let m = mode; shutdown()
    try? FileManager.default.removeItem(at: Settings.data(m))
    WKWebsiteDataStore.default().removeData(ofTypes: WKWebsiteDataStore.allWebsiteDataTypes(), modifiedSince: .distantPast) {}
    Biometria.forget(m); Riempimento.erase()
    Settings.mode = nil; Settings.folder = nil; phase = .setup
  }
}

extension Host: WKNavigationDelegate, WKUIDelegate {
  private func local(_ u: URL?) -> Bool { u?.host == "127.0.0.1" && u?.port == Int(Settings.port(mode)) }
  func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationAction, decisionHandler: @escaping @MainActor (WKNavigationActionPolicy) -> Void) {
    if a.shouldPerformDownload { return decisionHandler(.download) }
    guard let u = a.request.url else { return decisionHandler(.cancel) }
    if local(u) && u.path.hasPrefix("/api/") { return decisionHandler(.cancel) } // i dati non sono pagine
    if local(u) || u.scheme == "blob" || u.scheme == "about" || u.scheme == "data" { return decisionHandler(.allow) }
    // i siti delle voci si aprono in Safari, mai dentro Safe
    if ["https", "http", "mailto", "tel"].contains(u.scheme ?? "") { UIApplication.shared.open(u) }
    decisionHandler(.cancel)
  }
  func webView(_ w: WKWebView, decidePolicyFor r: WKNavigationResponse, decisionHandler: @escaping @MainActor (WKNavigationResponsePolicy) -> Void) {
    decisionHandler(r.canShowMIMEType && !((r.response as? HTTPURLResponse)?.value(forHTTPHeaderField: "Content-Disposition")?.hasPrefix("attachment") ?? false) ? .allow : .download)
  }
  func webView(_ w: WKWebView, navigationAction: WKNavigationAction, didBecome d: WKDownload) { d.delegate = bridge }
  func webView(_ w: WKWebView, navigationResponse: WKNavigationResponse, didBecome d: WKDownload) { d.delegate = bridge }
  /** Si ricarica solo se a rispondere e' ancora Safe: con la porta chiusa potrebbe averla presa un'altra app. */
  func webViewWebContentProcessDidTerminate(_ w: WKWebView) {
    if listener?.running == true { w.reload() } else { active(); if listener?.running == true { w.reload() } }
  }
  func webView(_ w: WKWebView, didFinish n: WKNavigation!) {
    #if DEBUG
    if !provaAvviata { provaAvviata = true; Prova.run(w) }
    #endif
  }
  func webView(_ w: WKWebView, createWebViewWith c: WKWebViewConfiguration, for a: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
    if let u = a.request.url, !local(u) { UIApplication.shared.open(u) }
    return nil
  }
  func webView(_ w: WKWebView, runJavaScriptAlertPanelWithMessage m: String, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping @MainActor () -> Void) {
    present(UIAlertController(title: nil, message: m, preferredStyle: .alert).with("OK", .default) { completionHandler() })
  }
  func webView(_ w: WKWebView, runJavaScriptConfirmPanelWithMessage m: String, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping @MainActor (Bool) -> Void) {
    present(UIAlertController(title: nil, message: m, preferredStyle: .alert).with(say("Annulla", "Cancel"), .cancel) { completionHandler(false) }.with("OK", .default) { completionHandler(true) })
  }
  func present(_ vc: UIViewController) {
    var top = UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first?.rootViewController
    while let p = top?.presentedViewController { top = p }
    if let pop = vc.popoverPresentationController, let v = top?.view { pop.sourceView = v; pop.sourceRect = CGRect(x: v.bounds.midX, y: v.bounds.maxY - 80, width: 1, height: 1) }
    top?.present(vc, animated: true)
  }
}

extension UIAlertController {
  func with(_ t: String, _ s: UIAlertAction.Style, _ f: @escaping () -> Void) -> UIAlertController { addAction(UIAlertAction(title: t, style: s) { _ in f() }); return self }
}
