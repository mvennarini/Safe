// Solo nelle build di sviluppo: esegue nella pagina i passi di SAFE_PROVA (un file JSON [{ "nome", "codice" }]) e salva una
// foto della vista web dopo ciascuno in SAFE_FOTO. Serve a provare l'app nel simulatore senza toccare lo schermo.
#if DEBUG
import UIKit
import WebKit

@MainActor
enum Prova {
  static func run(_ w: WKWebView) {
    let env = ProcessInfo.processInfo.environment
    guard let file = env["SAFE_PROVA"], let d = try? Data(contentsOf: URL(fileURLWithPath: file)),
          var steps = try? JSONSerialization.jsonObject(with: d) as? [[String: String]] else { return }
    let out = URL(fileURLWithPath: env["SAFE_FOTO"] ?? NSTemporaryDirectory())
    let helpers = (try? String(contentsOfFile: file.replacingOccurrences(of: ".json", with: ".js"), encoding: .utf8)) ?? ""
    func next() {
      guard !steps.isEmpty else { print("PROVA FINITA"); return }
      let s = steps.removeFirst(), name = s["nome"] ?? "passo"
      w.callAsyncJavaScript(helpers + "\n" + (s["codice"] ?? ""), arguments: [:], in: nil, in: .page) { r in
        switch r { case .success(let v): print("PROVA \(name) -> \(v ?? "nil")"); case .failure(let e): print("PROVA \(name) ERRORE \(e)") }
        w.takeSnapshot(with: nil) { img, _ in
          if let p = img?.pngData() { try? p.write(to: out.appendingPathComponent("\(name).png")) }
          next()
        }
      }
    }
    DispatchQueue.main.asyncAfter(deadline: .now() + 3) { next() }
  }
}
#endif
