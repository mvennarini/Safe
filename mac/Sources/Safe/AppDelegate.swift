// L'app: prima volta la scelta della modalita', poi il server interno e la finestra con Safe.
import AppKit
import SwiftUI
import WebKit

final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate {
  var server: Server?
  var window: NSWindow?
  var web: WKWebView?
  let bridge = Bridge()
  static let background = NSColor(srgbRed: 0.055, green: 0.06, blue: 0.065, alpha: 1)

  func applicationDidFinishLaunching(_ n: Notification) {
    bridge.app = self
    NSApp.mainMenu = makeMenu()
    // nelle prove (SAFE_APP_DATA) i dati veri non si toccano
    if ProcessInfo.processInfo.environment["SAFE_APP_DATA"] == nil, !Trasloco.run(library: FileManager.default.urls(for: .libraryDirectory, in: .userDomainMask)[0]) {
      let al = NSAlert(); al.messageText = say("La versione precedente di Safe è aperta", "The previous version of Safe is open")
      al.informativeText = say("Chiudila e riapri questa: prenderà con sé i dati di questo Mac.", "Quit it and open this one again: it will take this Mac's data with it.")
      al.addButton(withTitle: say("Esci", "Quit")); al.runModal(); NSApp.terminate(nil); return
    }
    if let m = Settings.mode { launch(m) } else { showSetup() }
    // il Mac va in stop o lo schermo si blocca: Safe si chiude
    let lock: (Notification) -> Void = { [weak self] _ in self?.lockNow() }
    NSWorkspace.shared.notificationCenter.addObserver(forName: NSWorkspace.willSleepNotification, object: nil, queue: .main, using: lock)
    NSWorkspace.shared.notificationCenter.addObserver(forName: NSWorkspace.screensDidSleepNotification, object: nil, queue: .main, using: lock)
    NSWorkspace.shared.notificationCenter.addObserver(forName: NSWorkspace.sessionDidResignActiveNotification, object: nil, queue: .main, using: lock)
    DistributedNotificationCenter.default().addObserver(forName: NSNotification.Name("com.apple.screenIsLocked"), object: nil, queue: .main, using: lock)
  }
  func applicationShouldTerminateAfterLastWindowClosed(_ s: NSApplication) -> Bool { true }
  func applicationWillTerminate(_ n: Notification) { bridge.clearClip(); server?.stop() }

  // ---------- finestra ----------
  private func makeWindow() -> NSWindow {
    if let w = window { return w }
    let w = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1280, height: 820), styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
    w.title = "Safe"; w.titlebarAppearsTransparent = true; w.backgroundColor = Self.background; w.appearance = NSAppearance(named: .darkAqua)
    w.minSize = NSSize(width: 860, height: 580); w.isReleasedWhenClosed = false; w.delegate = self
    w.center(); w.setFrameAutosaveName("Safe")
    window = w; return w
  }

  func showSetup() {
    let w = makeWindow()
    web = nil
    let h = NSHostingView(rootView: SetupView { [weak self] mode, folder, url in
      Settings.mode = mode; Settings.folder = folder; if let url = url { Settings.server = url }
      self?.launch(mode)
    })
    h.sizingOptions = [] // la vista si adatta alla finestra, non il contrario
    w.contentView = h
    w.makeKeyAndOrderFront(nil); NSApp.activate(ignoringOtherApps: true)
  }

  private var falls: [Date] = []
  func launch(_ mode: Mode) {
    let w = makeWindow()
    if web == nil { let h = NSHostingView(rootView: StartingView()); h.sizingOptions = []; w.contentView = h }
    w.makeKeyAndOrderFront(nil); NSApp.activate(ignoringOtherApps: true)
    let s = Server(mode: mode); server = s
    s.onExit = { [weak self, weak s] why in
      // partito e poi caduto: si riavvia da solo (al massimo tre volte in dieci minuti), la pagina si ricarica e resta com'era
      guard let self = self else { return }
      let now = Date(); self.falls = self.falls.filter { now.timeIntervalSince($0) < 600 }
      if s?.readyAt != nil && self.falls.count < 3 { self.falls.append(now); self.restart() } else { self.failed(why) }
    }
    s.start { [weak self] r in
      guard let self = self, self.server === s else { return }
      switch r {
      case .success: self.openWeb(s)
      case .failure(let e): self.failed(e.localizedDescription)
      }
    }
  }

  private func openWeb(_ s: Server) {
    let cookie = HTTPCookie(properties: [.name: "safe-app", .value: s.token, .domain: "127.0.0.1", .path: "/", .discard: "TRUE"])!
    let store = WKWebsiteDataStore.default()
    store.httpCookieStore.setCookie(cookie) { [weak self] in
      guard let self = self else { return }
      if let v = self.web, self.window?.contentView === v { v.load(URLRequest(url: s.origin)); return }
      let v = self.makeWeb(s)
      self.window?.contentView = v
      v.load(URLRequest(url: s.origin))
    }
  }

  private func makeWeb(_ s: Server) -> WKWebView {
    let c = WKWebViewConfiguration()
    c.websiteDataStore = .default()
    let info: [String: Any] = ["mode": s.mode.rawValue, "touchId": TouchID.available, "autofill": Riempimento.ready, "version": Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "", "origin": s.mode == .server ? (Settings.server.map { "\($0.scheme!)://\($0.host!)\($0.port.map { ":\($0)" } ?? "")" } ?? NSNull()) : NSNull()]
    let json = String(data: try! JSONSerialization.data(withJSONObject: info), encoding: .utf8)!
    c.userContentController.addUserScript(WKUserScript(source: "Object.defineProperty(window, 'safeApp', { value: Object.freeze(\(json)), writable: false, configurable: false });", injectionTime: .atDocumentStart, forMainFrameOnly: true))
    c.userContentController.addScriptMessageHandler(bridge, contentWorld: .page, name: "safe")
    c.preferences.isElementFullscreenEnabled = false
    let v = WKWebView(frame: .zero, configuration: c)
    v.setValue(false, forKey: "drawsBackground")
    v.allowsMagnification = false; v.allowsBackForwardNavigationGestures = false
    v.navigationDelegate = self; v.uiDelegate = self
    web = v; return v
  }

  private func failed(_ why: String) {
    let a = NSAlert()
    a.messageText = say("Safe non riesce a partire", "Safe cannot start")
    a.informativeText = "\(why)\n\n" + say("I tuoi dati non sono toccati. Il registro è in ~/Library/Logs/Safe/server.log.", "Your data has not been touched. The log is in ~/Library/Logs/Safe/server.log.")
    a.addButton(withTitle: say("Riprova", "Try again")); a.addButton(withTitle: say("Esci", "Quit"))
    if let w = window { a.beginSheetModal(for: w) { [weak self] r in if r == .alertFirstButtonReturn, let m = Settings.mode { self?.launch(m) } else { NSApp.terminate(nil) } } }
    else if a.runModal() == .alertFirstButtonReturn, let m = Settings.mode { launch(m) } else { NSApp.terminate(nil) }
  }

  /** Riavvia il server con la configurazione nuova e ricarica la pagina: un ricaricamento vero, che resta aperto se lo era. */
  func restart() {
    guard let m = Settings.mode else { return }
    let old = server; server = nil; old?.onExit = nil; old?.stop()
    launch(m)
  }

  @objc func lockNow() { web?.evaluateJavaScript("dispatchEvent(new Event('safe-blocca'))") }
  @objc func reload() { if server?.alive == true { web?.reload() } }
  @objc func changeMode() {
    let a = NSAlert()
    a.messageText = say("Cambiare modalità?", "Change mode?")
    a.informativeText = say("Safe si chiude e torna alla scelta iniziale. I dati di ogni modalità restano su questo Mac: tornando indietro li ritrovi.", "Safe closes and goes back to the first choice. The data of each mode stays on this Mac: you will find it again when you come back.")
    a.addButton(withTitle: say("Cambia", "Change")); a.addButton(withTitle: say("Annulla", "Cancel"))
    guard a.runModal() == .alertFirstButtonReturn else { return }
    bridge.clearClip(); Riempimento.clear()
    let old = server; server = nil; old?.onExit = nil; old?.stop()
    Settings.mode = nil; showSetup()
  }

  // ---------- cartella sincronizzata ----------
  func chooseFolder(_ done: @escaping (Bool) -> Void) {
    guard let w = window else { return done(false) }
    let p = NSOpenPanel()
    p.canChooseDirectories = true; p.canChooseFiles = false; p.canCreateDirectories = true; p.allowsMultipleSelection = false
    p.prompt = say("Usa questa cartella", "Use this folder")
    p.message = say("Scegli dove tenere il caveau cifrato: una cartella di iCloud Drive, Google Drive, Dropbox o di un disco di rete. Sugli altri Mac sceglierai la stessa.", "Choose where to keep the encrypted vault: a folder in iCloud Drive, Google Drive, Dropbox or on a network drive. On your other Macs you will choose the same one.")
    let icloud = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Mobile Documents/com~apple~CloudDocs")
    if FileManager.default.fileExists(atPath: icloud.path) { p.directoryURL = icloud }
    p.beginSheetModal(for: w) { [weak self] r in
      guard r == .OK, let u = p.url else { return done(false) }
      done(true); self?.setFolder(u.path)
    }
  }
  func setFolder(_ path: String?) { Settings.folder = path; DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { self.restart() } }

  // ---------- menu ----------
  private func makeMenu() -> NSMenu {
    let main = NSMenu()
    func item(_ t: String, _ a: Selector?, _ k: String = "", _ m: NSEvent.ModifierFlags = .command, target: AnyObject? = nil) -> NSMenuItem { let i = NSMenuItem(title: t, action: a, keyEquivalent: k); i.keyEquivalentModifierMask = m; i.target = target; return i }
    let appMenu = NSMenu()
    appMenu.addItem(item(say("Informazioni su Safe", "About Safe"), #selector(NSApplication.orderFrontStandardAboutPanel(_:))))
    appMenu.addItem(.separator())
    appMenu.addItem(item(say("Blocca Safe", "Lock Safe"), #selector(lockNow), "l", target: self))
    appMenu.addItem(item(say("Cambia modalità…", "Change mode…"), #selector(changeMode), target: self))
    appMenu.addItem(.separator())
    appMenu.addItem(item(say("Nascondi Safe", "Hide Safe"), #selector(NSApplication.hide(_:)), "h"))
    appMenu.addItem(item(say("Nascondi altre", "Hide Others"), #selector(NSApplication.hideOtherApplications(_:)), "h", [.command, .option]))
    appMenu.addItem(.separator())
    appMenu.addItem(item(say("Esci da Safe", "Quit Safe"), #selector(NSApplication.terminate(_:)), "q"))
    let edit = NSMenu(title: say("Modifica", "Edit"))
    edit.addItem(item(say("Annulla", "Undo"), Selector(("undo:")), "z")); edit.addItem(item(say("Ripeti", "Redo"), Selector(("redo:")), "z", [.command, .shift])); edit.addItem(.separator())
    edit.addItem(item(say("Taglia", "Cut"), #selector(NSText.cut(_:)), "x")); edit.addItem(item(say("Copia", "Copy"), #selector(NSText.copy(_:)), "c")); edit.addItem(item(say("Incolla", "Paste"), #selector(NSText.paste(_:)), "v"))
    edit.addItem(item(say("Seleziona tutto", "Select All"), #selector(NSText.selectAll(_:)), "a"))
    let view = NSMenu(title: say("Vista", "View"))
    view.addItem(item(say("Ricarica", "Reload"), #selector(reload), "r", target: self))
    view.addItem(item(say("A tutto schermo", "Enter Full Screen"), #selector(NSWindow.toggleFullScreen(_:)), "f", [.command, .control]))
    let win = NSMenu(title: say("Finestra", "Window"))
    win.addItem(item(say("Riduci a icona", "Minimise"), #selector(NSWindow.performMiniaturize(_:)), "m")); win.addItem(item(say("Ingrandisci", "Zoom"), #selector(NSWindow.performZoom(_:))))
    win.addItem(item(say("Chiudi", "Close"), #selector(NSWindow.performClose(_:)), "w"))
    for (title, menu) in [("Safe", appMenu), (edit.title, edit), (view.title, view), (win.title, win)] { let i = NSMenuItem(title: title, action: nil, keyEquivalent: ""); i.submenu = menu; main.addItem(i) }
    NSApp.windowsMenu = win
    return main
  }
}

// ---------- la pagina: navigazione, file, finestre ----------
extension AppDelegate: WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
  private func ours(_ u: URL?) -> Bool { guard let u = u, let s = server else { return false }; return u.host == "127.0.0.1" && u.port == s.port }

  func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
    if a.shouldPerformDownload { return decisionHandler(.download) }
    guard let u = a.request.url else { return decisionHandler(.cancel) }
    if ours(u) { return decisionHandler(server?.alive == true && !u.path.hasPrefix("/api/") ? .allow : .cancel) } // /api/ sono dati, non pagine
    if u.scheme == "blob" || u.scheme == "about" { return decisionHandler(.allow) }
    // ogni altro indirizzo si apre nel browser, mai dentro Safe
    if ["http", "https", "mailto"].contains(u.scheme ?? "") { NSWorkspace.shared.open(u) }
    decisionHandler(.cancel)
  }
  func webView(_ w: WKWebView, decidePolicyFor r: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
    decisionHandler(r.canShowMIMEType && r.isForMainFrame ? .allow : r.canShowMIMEType ? .allow : .download)
  }
  func webView(_ w: WKWebView, navigationAction: WKNavigationAction, didBecome d: WKDownload) { d.delegate = self }
  func webView(_ w: WKWebView, navigationResponse: WKNavigationResponse, didBecome d: WKDownload) { d.delegate = self }
  func download(_ d: WKDownload, decideDestinationUsing r: URLResponse, suggestedFilename name: String, completionHandler: @escaping (URL?) -> Void) {
    let p = NSSavePanel(); p.nameFieldStringValue = name; p.canCreateDirectories = true
    p.directoryURL = FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask).first
    guard let win = window else { return completionHandler(nil) }
    p.beginSheetModal(for: win) { res in
      guard res == .OK, let u = p.url else { return completionHandler(nil) }
      try? FileManager.default.removeItem(at: u) // ha gia' confermato la sostituzione
      completionHandler(u)
    }
  }
  func webView(_ w: WKWebView, runOpenPanelWith p: WKOpenPanelParameters, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
    let o = NSOpenPanel(); o.allowsMultipleSelection = p.allowsMultipleSelection; o.canChooseDirectories = false; o.canChooseFiles = true
    guard let win = window else { return completionHandler(nil) }
    o.beginSheetModal(for: win) { r in completionHandler(r == .OK ? o.urls : nil) }
  }
  func webView(_ w: WKWebView, createWebViewWith c: WKWebViewConfiguration, for a: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
    if let u = a.request.url, ["http", "https", "mailto"].contains(u.scheme ?? ""), !ours(u) { NSWorkspace.shared.open(u) }
    return nil
  }
  func webView(_ w: WKWebView, runJavaScriptAlertPanelWithMessage m: String, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping () -> Void) {
    let a = NSAlert(); a.messageText = m; a.runModal(); completionHandler()
  }
  func webView(_ w: WKWebView, runJavaScriptConfirmPanelWithMessage m: String, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
    let a = NSAlert(); a.messageText = m; a.addButton(withTitle: "OK"); a.addButton(withTitle: say("Annulla", "Cancel")); completionHandler(a.runModal() == .alertFirstButtonReturn)
  }
  /** Solo se il server di Safe e' vivo: altrimenti a rispondere sulla porta potrebbe essere un altro programma. Se e' caduto, ricarica launch(). */
  func webViewWebContentProcessDidTerminate(_ w: WKWebView) { reload() }
}
