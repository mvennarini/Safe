// Un server HTTP minimo su 127.0.0.1 per la vista web dell'app: un indirizzo http://127.0.0.1 e' un'origine sicura per
// WebKit, e la pagina ha cosi' crittografia, IndexedDB e lavoratori come nel browser. Una richiesta per connessione.
// Ogni richiesta deve portare il gettone dell'app nel cookie: lo controlla serve() nel nucleo, o qui per il ponte.
import Foundation
import Network

struct HTTPRequest { let id: Int; let method: String; let path: String; let headers: [String: String]; let body: Data }

final class Reply {
  private let conn: NWConnection
  private var headSent = false, done = false
  var onClose: (() -> Void)?
  init(_ c: NWConnection) { conn = c }
  private func write(_ d: Data, last: Bool = false) {
    conn.send(content: d, completion: .contentProcessed { [weak self] _ in if last { self?.conn.cancel() } })
  }
  private func headBytes(_ status: Int, _ h: [String: String], length: Int?) -> Data {
    var s = "HTTP/1.1 \(status) \(HTTPURLResponse.localizedString(forStatusCode: status).capitalized)\r\n"
    for (k, v) in h where !["content-length", "connection", "transfer-encoding"].contains(k.lowercased()) { s += "\(k): \(v.replacingOccurrences(of: "\r", with: "").replacingOccurrences(of: "\n", with: ""))\r\n" }
    if let n = length { s += "Content-Length: \(n)\r\n" }
    s += "Connection: close\r\n\r\n"
    return Data(s.utf8)
  }
  private var pending: (Int, [String: String])?
  func head(_ status: Int, _ h: [String: String]) { guard !headSent, !done else { return }; pending = (status, h) }
  func data(_ d: Data) {
    guard !done else { return }
    if let p = pending { write(headBytes(p.0, p.1, length: nil)); pending = nil; headSent = true }
    if !d.isEmpty { write(d) }
  }
  func end(_ d: Data = Data(), head: Bool = true) {
    guard !done else { return }; done = true
    if let p = pending { write(headBytes(p.0, p.1, length: d.count) + d, last: true); pending = nil; headSent = true; return }
    if !headSent { write(headBytes(200, [:], length: d.count) + d, last: true); headSent = true; return }
    write(d, last: true)
  }
  func fail(_ status: Int) { head(status, ["Content-Type": "text/plain"]); end() }
  func cancel() { done = true; conn.cancel() }
}

final class Listener {
  let port: UInt16
  private var listener: NWListener?
  private var next = 1
  private let queue = DispatchQueue(label: "safe.rete")
  private let handle: (HTTPRequest, Reply) -> Void
  private static let MAX = 40 * 1024 * 1024
  init(port: UInt16, handle: @escaping (HTTPRequest, Reply) -> Void) { self.port = port; self.handle = handle }

  /** Torna quando ascolta, o con l'errore. */
  func start() throws {
    let p = NWParameters.tcp
    p.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: NWEndpoint.Port(rawValue: port)!)
    p.allowLocalEndpointReuse = true
    let l = try NWListener(using: p)
    let ready = DispatchSemaphore(value: 0); var failure: Error?
    l.stateUpdateHandler = { s in switch s { case .ready: ready.signal(); case .failed(let e): failure = e; ready.signal(); default: break } }
    l.newConnectionHandler = { [weak self] c in self?.accept(c) }
    l.start(queue: queue)
    if ready.wait(timeout: .now() + 5) == .timedOut { l.cancel(); throw NSError(domain: "Safe", code: 3, userInfo: [NSLocalizedDescriptionKey: say("La porta \(port) non risponde.", "Port \(port) is not responding.")]) }
    if let e = failure { l.cancel(); throw e }
    listener = l
  }
  func stop() { listener?.cancel(); listener = nil }
  var running: Bool { listener?.state == .ready }

  private func accept(_ c: NWConnection) {
    // solo dal dispositivo stesso
    if case .hostPort(let h, _) = c.endpoint, "\(h)" != "127.0.0.1" && "\(h)" != "::1" { c.cancel(); return }
    c.start(queue: queue)
    read(c, Data())
  }
  private func read(_ c: NWConnection, _ buf: Data) {
    c.receive(minimumIncompleteLength: 1, maximumLength: 1 << 20) { [weak self] d, _, complete, e in
      guard let self = self else { return }
      var b = buf; if let d = d { b.append(d) }
      if e != nil || (complete && b.isEmpty) { c.cancel(); return }
      guard let end = b.range(of: Data("\r\n\r\n".utf8)) else {
        if b.count > 32 * 1024 || complete { c.cancel() } else { self.read(c, b) }
        return
      }
      let head = String(decoding: b[..<end.lowerBound], as: UTF8.self).components(separatedBy: "\r\n")
      let first = head[0].split(separator: " ")
      guard first.count >= 2 else { c.cancel(); return }
      var h: [String: String] = [:]
      for line in head.dropFirst() { if let i = line.firstIndex(of: ":") { let k = line[..<i].lowercased(), v = line[line.index(after: i)...].trimmingCharacters(in: .whitespaces); h[k] = h[k].map { $0 + (k == "cookie" ? "; " : ", ") + v } ?? v } }
      let need = Int(h["content-length"] ?? "0") ?? 0
      if need < 0 || need > Listener.MAX { let r = Reply(c); r.fail(413); return }
      self.body(c, Data(b[end.upperBound...]), need) { body in
        let id = self.next; self.next += 1
        let r = Reply(c)
        c.stateUpdateHandler = { s in if case .cancelled = s { r.onClose?() }; if case .failed = s { r.onClose?() } }
        self.handle(HTTPRequest(id: id, method: String(first[0]), path: String(first[1]), headers: h, body: body), r)
      }
    }
  }
  private func body(_ c: NWConnection, _ have: Data, _ need: Int, _ done: @escaping (Data) -> Void) {
    if have.count >= need { return done(have.prefix(need)) }
    c.receive(minimumIncompleteLength: 1, maximumLength: need - have.count) { [weak self] d, _, complete, e in
      var b = have; if let d = d { b.append(d) }
      if e != nil || (complete && b.count < need) { c.cancel(); return }
      self?.body(c, b, need, done)
    }
  }
}
