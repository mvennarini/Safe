// L'app con un server Safe di casa. Le pagine arrivano dall'app, sempre le stesse: non dal server, che cosi' non puo'
// cambiare il codice che legge la password. Le chiamate /api passano da qui al server vero (come server/ponte.ts sul Mac).
// Il cookie della sessione resta in un file dell'app, mai nella vista web.
import Foundation

final class Proxy: NSObject, URLSessionDataDelegate {
  private let remote: URL, jarFile: URL, name: String
  private var jar: String
  private var session: URLSession!
  private var open: [Int: Reply] = [:]
  private let lock = NSLock()
  /** Dal server solo dati, mai pagine o programmi: avrebbero la stessa origine delle pagine di Safe (come onlyData in server/ponte.ts). */
  private static func onlyData(_ type: String?) -> [String: String] {
    let t = (type ?? "").split(separator: ";").first.map { $0.trimmingCharacters(in: .whitespaces).lowercased() } ?? ""
    if t == "application/json" || t == "text/event-stream" { return ["Content-Type": t + "; charset=utf-8"] }
    let image = ["image/png", "image/jpeg", "image/gif", "image/webp", "image/x-icon", "image/vnd.microsoft.icon"].contains(t)
    return ["Content-Type": image ? t : "application/octet-stream", "Content-Disposition": "attachment"]
  }

  init(remote: URL, data: URL) {
    self.remote = remote; jarFile = data.appendingPathComponent("sessione"); name = remote.scheme == "https" ? "__Host-safe" : "safe"
    jar = (try? String(contentsOf: jarFile, encoding: .utf8))?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    super.init()
    let c = URLSessionConfiguration.ephemeral
    c.httpCookieAcceptPolicy = .never; c.httpShouldSetCookies = false; c.timeoutIntervalForRequest = 300; c.waitsForConnectivity = false
    session = URLSession(configuration: c, delegate: self, delegateQueue: nil)
  }
  private func keep(_ v: String) { jar = v; try? Data(v.utf8).write(to: jarFile, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication]) }

  func handle(_ req: HTTPRequest, _ reply: Reply) {
    guard var c = URLComponents(url: remote, resolvingAgainstBaseURL: false) else { return reply.fail(502) }
    let parts = req.path.split(separator: "?", maxSplits: 1)
    c.percentEncodedPath = String(parts[0]); c.percentEncodedQuery = parts.count > 1 ? String(parts[1]) : nil
    guard let url = c.url else { return reply.fail(400) }
    var r = URLRequest(url: url); r.httpMethod = req.method
    r.setValue("Safe per iPhone", forHTTPHeaderField: "User-Agent")
    r.setValue(req.headers["accept"] ?? "*/*", forHTTPHeaderField: "Accept")
    if let t = req.headers["content-type"] { r.setValue(t, forHTTPHeaderField: "Content-Type") }
    if req.method != "GET" { r.setValue(remote.absoluteString.trimmingCharacters(in: CharacterSet(charactersIn: "/")), forHTTPHeaderField: "Origin") }
    lock.lock(); let j = jar; lock.unlock()
    if !j.isEmpty { r.setValue("\(name)=\(j)", forHTTPHeaderField: "Cookie") }
    if !req.body.isEmpty { r.httpBody = req.body }
    if req.path.hasPrefix("/api/live") { r.timeoutInterval = 24 * 3600 }
    let task = session.dataTask(with: r)
    lock.lock(); open[task.taskIdentifier] = reply; lock.unlock()
    reply.onClose = { [weak task] in task?.cancel() }
    task.resume()
  }

  func urlSession(_ s: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse, completionHandler: @escaping (URLSession.ResponseDisposition) -> Void) {
    guard let h = response as? HTTPURLResponse else { return completionHandler(.cancel) }
    for (k, v) in h.allHeaderFields where (k as? String)?.lowercased() == "set-cookie" {
      for c in "\(v)".components(separatedBy: ", ") where c.hasPrefix(name + "=") {
        let value = String(c.dropFirst(name.count + 1).prefix { $0 != ";" })
        lock.lock(); keep(c.lowercased().contains("max-age=0") || value.isEmpty ? "" : value); lock.unlock()
      }
    }
    var out = Host.baseHeaders
    out.merge(Proxy.onlyData(h.value(forHTTPHeaderField: "Content-Type"))) { $1 }
    if let c = h.value(forHTTPHeaderField: "Cache-Control") { out["Cache-Control"] = c }
    reply(dataTask)?.head(h.statusCode, out)
    completionHandler(.allow)
  }
  func urlSession(_ s: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) { reply(dataTask)?.data(data) }
  func urlSession(_ s: URLSession, task: URLSessionTask, didCompleteWithError e: Error?) {
    lock.lock(); let r = open.removeValue(forKey: task.taskIdentifier); lock.unlock()
    // per l'app e' come essere offline: legge la sua copia e riprova
    if e != nil, let r = r { r.fail(502); return }
    r?.end()
  }
  /** Niente redirect: il server di Safe non ne fa, e uno inatteso porterebbe il cookie altrove. */
  func urlSession(_ s: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) { completionHandler(nil) }
  private func reply(_ t: URLSessionTask) -> Reply? { lock.lock(); defer { lock.unlock() }; return open[t.taskIdentifier] }
}
