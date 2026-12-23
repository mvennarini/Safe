// Il server di Safe dentro l'app: Node con i file del server, solo su 127.0.0.1. Il gettone che apre la porta passa sullo
// standard input (non nell'ambiente, visibile ad altri processi); quando l'app si chiude lo standard input finisce e il server esce.
import Foundation

final class Server {
  let mode: Mode
  let token: String
  private var proc: Process?
  private var stdin: Pipe?
  var onExit: ((String) -> Void)?
  /** Quando ha detto di essere pronto: un'uscita dopo l'avvio si ripara riavviando, una all'avvio no. */
  private(set) var readyAt: Date?
  /** Pronto e ancora in piedi: solo allora chi risponde sulla porta e' lui. */
  var alive: Bool { readyAt != nil && proc?.isRunning == true }

  init(mode: Mode) {
    self.mode = mode
    var b = [UInt8](repeating: 0, count: 32)
    _ = SecRandomCopyBytes(kSecRandomDefault, b.count, &b)
    token = Data(b).base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
  }
  var port: Int { Settings.port(mode) }
  var origin: URL { URL(string: "http://127.0.0.1:\(port)")! }

  func start(ready: @escaping (Result<Void, Error>) -> Void) {
    let res = Bundle.main.resourceURL!.appendingPathComponent("server", isDirectory: true)
    let p = Process()
    p.executableURL = res.appendingPathComponent("node")
    // senza --disable-sigusr1 un altro programma dello stesso utente accenderebbe il debugger di Node con un segnale, e cambierebbe la pagina
    p.arguments = ["--disable-sigusr1", "--disable-warning=ExperimentalWarning", res.appendingPathComponent("server/main.ts").path]
    var env: [String: String] = ["SAFE_APP": "1", "PORT": "\(port)", "SAFE_URL": origin.absoluteString, "SAFE_DATA": Settings.data(mode).path, "NODE_ENV": "production", "SAFE_LANG": langCode, "HOME": NSHomeDirectory(), "PATH": "/usr/bin:/bin"]
    if mode == .locale, let f = Settings.folder { env["SAFE_FOLDER"] = f }
    if mode == .server, let s = Settings.server { env["SAFE_REMOTE"] = s.absoluteString }
    p.environment = env
    let input = Pipe(), output = Pipe()
    p.standardInput = input; p.standardOutput = output
    let log = Settings.logs.appendingPathComponent("server.log")
    if !FileManager.default.fileExists(atPath: log.path) { FileManager.default.createFile(atPath: log.path, contents: nil, attributes: [.posixPermissions: 0o600]) }
    let err = try? FileHandle(forWritingTo: log); err?.seekToEndOfFile(); p.standardError = err ?? FileHandle.nullDevice

    var done = false, lastLine = ""
    let finish: (Result<Void, Error>) -> Void = { r in DispatchQueue.main.async { if !done { done = true; ready(r) } } }
    output.fileHandleForReading.readabilityHandler = { h in
      let d = h.availableData
      guard !d.isEmpty, let s = String(data: d, encoding: .utf8) else { return }
      err?.write(d)
      for line in s.split(separator: "\n") { lastLine = String(line); if line.contains("SAFE_PRONTO") { DispatchQueue.main.async { self.readyAt = Date() }; finish(.success(())) } }
    }
    p.terminationHandler = { [weak self] t in
      output.fileHandleForReading.readabilityHandler = nil
      // il motivo vero nel registro; all'utente l'ultima riga solo se e' un messaggio d'errore del server
      let how = t.terminationReason == .uncaughtSignal ? say("segnale", "signal") + " \(t.terminationStatus)" : say("codice", "code") + " \(t.terminationStatus)"
      err?.write(Data("\(Date()) server uscito: \(how)\n".utf8))
      let why = lastLine.isEmpty || lastLine.contains("SAFE_PRONTO") ? say("Il server di Safe si è fermato (\(how)).", "The Safe server stopped (\(how)).") : lastLine
      finish(.failure(NSError(domain: "Safe", code: Int(t.terminationStatus), userInfo: [NSLocalizedDescriptionKey: why])))
      DispatchQueue.main.async { if self?.proc === t { self?.proc = nil; self?.onExit?(why) } }
    }
    do {
      try p.run()
      input.fileHandleForWriting.write((token + "\n").data(using: .utf8)!)
      proc = p; stdin = input
      DispatchQueue.main.asyncAfter(deadline: .now() + 20) { finish(.failure(NSError(domain: "Safe", code: 1, userInfo: [NSLocalizedDescriptionKey: say("Il server di Safe non è partito in tempo.", "The Safe server did not start in time.")]))) }
    } catch { finish(.failure(error)) }
  }

  func stop() {
    guard let p = proc else { return }
    proc = nil
    try? stdin?.fileHandleForWriting.close() // il server se ne accorge ed esce
    p.terminate()
    p.waitUntilExit()
  }
}
