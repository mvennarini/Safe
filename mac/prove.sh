#!/bin/bash
# Le prove della parte Swift che non hanno bisogno dell'app: di chi e' un dominio (test/siti-prove.json).
set -euo pipefail
cd "$(dirname "$0")/.."; T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
cat > "$T/main.swift" <<'SWIFT'
import Foundation
let suf = try! String(contentsOfFile: "nativa/suffissi.txt", encoding: .utf8)
Riempimento.suffixes = Set(suf.split(separator: "\n").map(String.init))
let p = try! JSONSerialization.jsonObject(with: Data(contentsOf: URL(fileURLWithPath: "test/siti-prove.json"))) as! [String: Any]
var bad = 0
func check(_ ok: Bool, _ what: String) { if !ok { bad += 1; print("NO", what) } }
func voce(_ s: String, http: [String] = []) -> Credenziale { Credenziale(id: "1", title: "", username: "", password: "", sites: [s], http: http) }
for r in p["proprietario"] as! [[Any]] { let h = r[0] as! String; check(Riempimento.base(h) == (r[1] as? String ?? h), "proprietario \(h): \(Riempimento.base(h))") }
for r in p["diversi"] as! [[String]] { check(!Riempimento.matches(voce(r[0]), hosts: [r[1]]) && !Riempimento.matches(voce(r[1]), hosts: [r[0]]), "diversi \(r)") }
for r in p["uguali"] as! [[String]] { check(Riempimento.matches(voce(r[0]), hosts: [r[1]]), "uguali \(r)") }
check(!Riempimento.matches(voce("esempio.it"), hosts: ["http://esempio.it"]), "https su http")
check(Riempimento.matches(voce("esempio.it", http: ["esempio.it"]), hosts: ["http://esempio.it"]), "http su http")
print(bad == 0 ? "Swift: siti a posto" : "Swift: \(bad) prove fallite"); exit(bad == 0 ? 0 : 1)
SWIFT
swiftc -o "$T/prove" "$T/main.swift" mac/Sources/Safe/Riempimento.swift mac/Sources/Safe/Lingua.swift && "$T/prove"
