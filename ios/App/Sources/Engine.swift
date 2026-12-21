// Il server di Safe dentro l'app: core.js (lo stesso codice di server/, impacchettato da ios/core) in JavaScriptCore.
// Qui le funzioni che in Node darebbero node:sqlite, node:crypto e node:fs. Tutto il JavaScript gira su una sola coda.
import CryptoKit
import Foundation
import JavaScriptCore
import Security
import SQLite3

final class Engine {
  let queue = DispatchQueue(label: "safe.nucleo")
  private var ctx: JSContext!
  private var timers: [Int: DispatchSourceTimer] = [:]
  private var dbs: [Int: OpaquePointer] = [:]
  private var stmts: [Int: [String: OpaquePointer]] = [:]
  private var nextDb = 1
  /** id della richiesta, tipo (head, data, end), contenuto */
  var respond: ((Int, String, String) -> Void)?
  var log: ((String) -> Void)?

  init(script: URL) throws {
    let src = try String(contentsOf: script, encoding: .utf8)
    var failure: String?
    queue.sync {
      ctx = JSContext()!
      ctx.exceptionHandler = { [weak self] _, e in
        let m = "\(e?.toString() ?? "?") \(e?.objectForKeyedSubscript("stack")?.toString() ?? "")"
        self?.log?("JS: " + m); failure = m
      }
      ctx.setObject(natives(), forKeyedSubscript: "N" as NSString)
      ctx.evaluateScript("globalThis.console = { log: (...a) => N.log(a.map(String).join(' ')), warn: (...a) => N.log('avviso: ' + a.map(String).join(' ')), error: (...a) => N.log('errore: ' + a.map((x) => x && x.stack ? x.stack : String(x)).join(' ')), info: (...a) => N.log(a.map(String).join(' ')) };")
      // l'ambiente del nucleo (process.env): la lingua dei messaggi del server, come per say()
      ctx.evaluateScript("globalThis.SAFE_ENV = { SAFE_LANG: \"\(langCode)\" };")
      ctx.evaluateScript(src, withSourceURL: script)
    }
    if let f = failure { throw NSError(domain: "Safe", code: 2, userInfo: [NSLocalizedDescriptionKey: say("Il nucleo non parte: ", "The core does not start: ") + f]) }
  }

  /** Avvia archivio e API. Torna un messaggio d'errore, o nil. */
  func start(_ cfg: [String: Any]) -> String? {
    let json = String(data: try! JSONSerialization.data(withJSONObject: cfg), encoding: .utf8)!
    var err: String?
    queue.sync {
      ctx.exceptionHandler = { _, e in err = e?.toString() }
      _ = ctx.objectForKeyedSubscript("safeStart").call(withArguments: [json])
      ctx.exceptionHandler = { [weak self] _, e in self?.log?("JS: \(e?.toString() ?? "?") \(e?.objectForKeyedSubscript("stack")?.toString() ?? "")") }
    }
    return err
  }
  func request(_ id: Int, method: String, path: String, headers: [String: String], body: Data) {
    let h = String(data: try! JSONSerialization.data(withJSONObject: headers), encoding: .utf8)!
    queue.async { _ = self.ctx.objectForKeyedSubscript("safeRequest").call(withArguments: [id, method, path, h, body.base64EncodedString()]) }
  }
  func closed(_ id: Int) { queue.async { _ = self.ctx.objectForKeyedSubscript("safeClosed").call(withArguments: [id]) } }
  func wake() { queue.async { _ = self.ctx.objectForKeyedSubscript("safeWake").call(withArguments: []) } }
  func stop() {
    queue.sync {
      _ = ctx.objectForKeyedSubscript("safeStop").call(withArguments: [])
      for t in timers.values { t.cancel() }; timers.removeAll()
      for (h, list) in stmts { for s in list.values { sqlite3_finalize(s) }; stmts[h] = nil }
      for d in dbs.values { sqlite3_close_v2(d) }; dbs.removeAll()
    }
  }

  // MARK: le funzioni native, tutte chiamate sulla coda del nucleo
  private func natives() -> JSValue {
    let n = JSValue(newObjectIn: ctx)!
    func add(_ name: String, _ f: Any) { n.setObject(f, forKeyedSubscript: name as NSString) }
    add("log", { [weak self] (s: String) in self?.log?(s) } as @convention(block) (String) -> Void)
    // crittografia
    add("random", { (k: Int) -> String in var b = [UInt8](repeating: 0, count: max(0, k)); _ = SecRandomCopyBytes(kSecRandomDefault, b.count, &b); return Data(b).base64EncodedString() } as @convention(block) (Int) -> String)
    add("uuid", { UUID().uuidString.lowercased() } as @convention(block) () -> String)
    add("digest", { (alg: String, d: String) -> String in
      let data = Data(base64Encoded: d) ?? Data()
      switch alg { case "sha1": return Data(Insecure.SHA1.hash(data: data)).base64EncodedString(); case "sha256": return Data(SHA256.hash(data: data)).base64EncodedString(); default: return Data(SHA512.hash(data: data)).base64EncodedString() }
    } as @convention(block) (String, String) -> String)
    add("hmac", { (alg: String, k: String, d: String) -> String in
      let key = SymmetricKey(data: Data(base64Encoded: k) ?? Data()), data = Data(base64Encoded: d) ?? Data()
      switch alg { case "sha1": return Data(HMAC<Insecure.SHA1>.authenticationCode(for: data, using: key)).base64EncodedString(); case "sha256": return Data(HMAC<SHA256>.authenticationCode(for: data, using: key)).base64EncodedString(); default: return Data(HMAC<SHA512>.authenticationCode(for: data, using: key)).base64EncodedString() }
    } as @convention(block) (String, String, String) -> String)
    add("gcmSeal", { (k: String, iv: String, aad: String, pt: String) -> String in
      guard let key = Data(base64Encoded: k), let n = try? AES.GCM.Nonce(data: Data(base64Encoded: iv) ?? Data()),
            let box = try? AES.GCM.seal(Data(base64Encoded: pt) ?? Data(), using: SymmetricKey(data: key), nonce: n, authenticating: Data(base64Encoded: aad) ?? Data()) else { return "" }
      return (box.ciphertext + box.tag).base64EncodedString()
    } as @convention(block) (String, String, String, String) -> String)
    add("gcmOpen", { [unowned self] (k: String, iv: String, aad: String, ct: String) -> JSValue in
      guard let key = Data(base64Encoded: k), let n = try? AES.GCM.Nonce(data: Data(base64Encoded: iv) ?? Data()), let c = Data(base64Encoded: ct), c.count >= 16,
            let box = try? AES.GCM.SealedBox(nonce: n, ciphertext: c.prefix(c.count - 16), tag: c.suffix(16)),
            let pt = try? AES.GCM.open(box, using: SymmetricKey(data: key), authenticating: Data(base64Encoded: aad) ?? Data()) else { return JSValue(nullIn: self.ctx) }
      return JSValue(object: pt.base64EncodedString(), in: self.ctx)
    } as @convention(block) (String, String, String, String) -> JSValue)
    // SQLite
    add("sqlOpen", { [unowned self] (path: String) -> JSValue in
      var db: OpaquePointer?
      if sqlite3_open_v2(path, &db, SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE | SQLITE_OPEN_FULLMUTEX, nil) != SQLITE_OK { let m = String(cString: sqlite3_errmsg(db)); sqlite3_close_v2(db); return JSValue(object: m, in: self.ctx) }
      let h = self.nextDb; self.nextDb += 1; self.dbs[h] = db; self.stmts[h] = [:]
      return JSValue(int32: Int32(h), in: self.ctx)
    } as @convention(block) (String) -> JSValue)
    add("sqlExec", { [unowned self] (h: Int, sql: String) -> String in
      guard let db = self.dbs[h] else { return "database chiuso" }
      var e: UnsafeMutablePointer<CChar>?
      if sqlite3_exec(db, sql, nil, nil, &e) != SQLITE_OK { let m = e.map { String(cString: $0) } ?? "errore"; sqlite3_free(e); return m }
      return ""
    } as @convention(block) (Int, String) -> String)
    add("sql", { [unowned self] (h: Int, sql: String, params: String, mode: String) -> String in self.query(h, sql, params, mode) } as @convention(block) (Int, String, String, String) -> String)
    add("sqlClose", { [unowned self] (h: Int) in
      for s in self.stmts[h]?.values ?? [:].values { sqlite3_finalize(s) }; self.stmts[h] = nil
      if let d = self.dbs.removeValue(forKey: h) { sqlite3_close_v2(d) }
    } as @convention(block) (Int) -> Void)
    // file
    let fm = FileManager.default
    func err(_ e: Error) -> String { let ns = e as NSError; return "!" + ((ns.domain == NSCocoaErrorDomain && [NSFileReadNoSuchFileError, NSFileNoSuchFileError].contains(ns.code)) ? "ENOENT: " : ns.code == NSFileWriteFileExistsError ? "EEXIST: " : "EIO: ") + ns.localizedDescription }
    add("fsExists", { (p: String) in fm.fileExists(atPath: p) } as @convention(block) (String) -> Bool)
    add("fsRead", { (p: String) -> String in do { return try Data(contentsOf: URL(fileURLWithPath: p)).base64EncodedString() } catch { return err(error) } } as @convention(block) (String) -> String)
    add("fsWrite", { (p: String, b: String, exclusive: Bool) -> String in
      if exclusive && fm.fileExists(atPath: p) { return "!EEXIST: il file c'è già" }
      do { try (Data(base64Encoded: b) ?? Data()).write(to: URL(fileURLWithPath: p), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication]); return "" } catch { return err(error) }
    } as @convention(block) (String, String, Bool) -> String)
    add("fsMkdir", { (p: String) -> String in do { try fm.createDirectory(atPath: p, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700]); return "" } catch { return err(error) } } as @convention(block) (String) -> String)
    add("fsList", { (p: String) -> String in
      do {
        var out: [[String: Any]] = []
        for name in try fm.contentsOfDirectory(atPath: p) {
          // iCloud su iPhone lascia ".nome.icloud" al posto dei file non ancora scaricati: si chiede di scaricarli e si rileggono al giro dopo
          if name.hasPrefix("."), name.hasSuffix(".icloud") { try? fm.startDownloadingUbiquitousItem(at: URL(fileURLWithPath: p).appendingPathComponent(String(name.dropFirst().dropLast(7)))); continue }
          var dir: ObjCBool = false; fm.fileExists(atPath: (p as NSString).appendingPathComponent(name), isDirectory: &dir)
          out.append(["name": name, "dir": dir.boolValue])
        }
        return String(data: try JSONSerialization.data(withJSONObject: out), encoding: .utf8)!
      } catch { return err(error) }
    } as @convention(block) (String) -> String)
    add("fsRemove", { (p: String) -> String in do { try fm.removeItem(atPath: p); return "" } catch { return err(error) } } as @convention(block) (String) -> String)
    add("fsRename", { (a: String, b: String) -> String in
      do { if fm.fileExists(atPath: b) { _ = try fm.replaceItemAt(URL(fileURLWithPath: b), withItemAt: URL(fileURLWithPath: a)) } else { try fm.moveItem(atPath: a, toPath: b) }; return "" } catch { return err(error) }
    } as @convention(block) (String, String) -> String)
    add("fsStat", { (p: String) -> String in
      do {
        let a = try fm.attributesOfItem(atPath: p)
        let o: [String: Any] = ["dir": (a[.type] as? FileAttributeType) == .typeDirectory, "size": (a[.size] as? NSNumber)?.intValue ?? 0, "mtime": ((a[.modificationDate] as? Date) ?? Date()).timeIntervalSince1970 * 1000]
        return String(data: try JSONSerialization.data(withJSONObject: o), encoding: .utf8)!
      } catch { return err(error) }
    } as @convention(block) (String) -> String)
    add("fsChmod", { (p: String, m: Int) in try? fm.setAttributes([.posixPermissions: m], ofItemAtPath: p) } as @convention(block) (String, Int) -> Void)
    add("download", { (p: String) in try? fm.startDownloadingUbiquitousItem(at: URL(fileURLWithPath: p)) } as @convention(block) (String) -> Void)
    // timer
    add("timer", { [unowned self] (id: Int, ms: Double, repeating: Bool) in
      let t = DispatchSource.makeTimerSource(queue: self.queue)
      t.schedule(deadline: .now() + .milliseconds(Int(ms)), repeating: repeating ? .milliseconds(max(1, Int(ms))) : .never)
      t.setEventHandler { [weak self] in
        guard let self = self else { return }
        if !repeating { self.timers[id]?.cancel(); self.timers[id] = nil }
        _ = self.ctx.objectForKeyedSubscript("__fire").call(withArguments: [id])
      }
      self.timers[id] = t; t.resume()
    } as @convention(block) (Int, Double, Bool) -> Void)
    add("timerStop", { [unowned self] (id: Int) in self.timers[id]?.cancel(); self.timers[id] = nil } as @convention(block) (Int) -> Void)
    // risposte e rete
    add("respond", { [unowned self] (id: Int, kind: String, data: String) in self.respond?(id, kind, data) } as @convention(block) (Int, String, String) -> Void)
    add("fetch", { [unowned self] (url: String, headers: String, max: Int, done: JSValue) in self.fetch(url, headers, max, done) } as @convention(block) (String, String, Int, JSValue) -> Void)
    return n
  }

  private func reply(_ done: JSValue, _ o: [String: Any]) {
    let s = String(data: try! JSONSerialization.data(withJSONObject: o), encoding: .utf8)!
    queue.async { _ = done.call(withArguments: [s]) }
  }
  /** Solo https, niente redirect verso altri schemi, risposta non oltre max byte. */
  private func fetch(_ s: String, _ headers: String, _ max: Int, _ done: JSValue) {
    guard let u = URL(string: s), u.scheme == "https" else { return reply(done, ["error": "indirizzo"]) }
    var r = URLRequest(url: u, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 8)
    r.setValue("Safe", forHTTPHeaderField: "User-Agent")
    for (k, v) in (try? JSONSerialization.jsonObject(with: Data(headers.utf8)) as? [String: String]) ?? [:] { r.setValue(v, forHTTPHeaderField: k) }
    URLSession(configuration: .ephemeral).dataTask(with: r) { [weak self] d, resp, e in
      guard let self = self else { return }
      guard e == nil, let h = resp as? HTTPURLResponse, let d = d else { return self.reply(done, ["error": "servizio_esterno"]) }
      if d.count > max { return self.reply(done, ["error": "servizio_esterno"]) }
      self.reply(done, ["url": h.url?.absoluteString ?? s, "status": h.statusCode, "type": h.value(forHTTPHeaderField: "Content-Type") ?? "", "body": d.base64EncodedString()])
    }.resume()
  }

  private static let TRANSIENT = unsafeBitCast(-1, to: sqlite3_destructor_type.self)
  private func query(_ h: Int, _ sql: String, _ params: String, _ mode: String) -> String {
    guard let db = dbs[h] else { return "!database chiuso" }
    var st = stmts[h]?[sql]
    if st == nil {
      var p: OpaquePointer?
      if sqlite3_prepare_v2(db, sql, -1, &p, nil) != SQLITE_OK { return "!" + String(cString: sqlite3_errmsg(db)) }
      st = p; stmts[h]?[sql] = p
    }
    let s = st!
    defer { sqlite3_reset(s); sqlite3_clear_bindings(s) }
    let args = (try? JSONSerialization.jsonObject(with: Data(params.utf8))) as? [Any] ?? []
    for (i, a) in args.enumerated() {
      let k = Int32(i + 1)
      switch a {
      case is NSNull: sqlite3_bind_null(s, k)
      case let n as NSNumber:
        if CFNumberIsFloatType(n) && n.doubleValue != n.doubleValue.rounded() { sqlite3_bind_double(s, k, n.doubleValue) } else { sqlite3_bind_int64(s, k, n.int64Value) }
      case let t as String: sqlite3_bind_text(s, k, t, -1, Engine.TRANSIENT)
      case let o as [String: Any]:
        let d = Data(base64Encoded: o["$b"] as? String ?? "") ?? Data()
        _ = d.withUnsafeBytes { sqlite3_bind_blob(s, k, $0.baseAddress, Int32(d.count), Engine.TRANSIENT) }
        if d.isEmpty { sqlite3_bind_zeroblob(s, k, 0) }
      default: sqlite3_bind_null(s, k)
      }
    }
    var rows: [[String: Any]] = []
    while true {
      let rc = sqlite3_step(s)
      if rc == SQLITE_DONE { break }
      if rc != SQLITE_ROW { return "!" + String(cString: sqlite3_errmsg(db)) }
      if mode == "run" { continue }
      var row: [String: Any] = [:]
      for c in 0..<sqlite3_column_count(s) {
        let name = String(cString: sqlite3_column_name(s, c))
        switch sqlite3_column_type(s, c) {
        case SQLITE_INTEGER: row[name] = sqlite3_column_int64(s, c)
        case SQLITE_FLOAT: row[name] = sqlite3_column_double(s, c)
        case SQLITE_TEXT: row[name] = String(cString: sqlite3_column_text(s, c))
        case SQLITE_BLOB:
          let n = Int(sqlite3_column_bytes(s, c)); let p = sqlite3_column_blob(s, c)
          row[name] = ["$b": (p.map { Data(bytes: $0, count: n) } ?? Data()).base64EncodedString()]
        default: row[name] = NSNull()
        }
      }
      rows.append(row)
      if mode == "get" { break }
    }
    let out: Any = mode == "run" ? ["changes": Int(sqlite3_changes(db)), "lastInsertRowid": sqlite3_last_insert_rowid(db)] : mode == "get" ? (rows.first.map { $0 as Any } ?? NSNull()) : rows
    return String(data: try! JSONSerialization.data(withJSONObject: out, options: [.fragmentsAllowed]), encoding: .utf8)!
  }
}
