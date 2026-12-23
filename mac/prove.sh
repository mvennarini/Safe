#!/bin/bash
# Le prove della parte Swift che non hanno bisogno dell'app: di chi e' un dominio (test/siti-prove.json), gli arrivi
# dell'estensione, e le passkey, verificate con la stessa libreria che usa un sito vero (test/passkey-verifica.mjs).
set -euo pipefail
cd "$(dirname "$0")/.."; T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
cat > "$T/main.swift" <<'SWIFT'
import CryptoKit
import Foundation
import LocalAuthentication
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

// arrivi: si aprono solo con il seme giusto, lo stesso id riscrive, si tolgono uno per uno
let dir = URL(fileURLWithPath: CommandLine.arguments[1]).appendingPathComponent("arrivi"), seme = Data((0..<32).map { UInt8($0) }), altro = Data(repeating: 7, count: 32)
let qui = try! Arrivi.pub(seed: seme)
func arrivo(_ id: String, _ at: Double, _ pw: String) -> Arrivo { Arrivo(id: id, at: at, title: "Prova", username: "anna", password: pw, url: "https://esempio.it") }
try! Arrivi.put(arrivo("b", 2, "due"), to: qui, dir: dir); try! Arrivi.put(arrivo("a/../x", 1, "uno"), to: qui, dir: dir); try! Arrivi.put(arrivo("b", 3, "tre"), to: qui, dir: dir)
try! Arrivi.put(arrivo("c", 1, "altrui"), to: try! Arrivi.pub(seed: altro), dir: dir)
check(try! Arrivi.list(seed: seme, dir: dir).map(\.password) == ["uno", "tre"], "arrivi: ordine e riscrittura")
check(try! Arrivi.list(seed: altro, dir: dir).map(\.id) == ["c"], "arrivi: ognuno i suoi")
let files = try! FileManager.default.contentsOfDirectory(atPath: dir.path)
check(files.count == 3 && files.allSatisfy { !(try! String(contentsOf: dir.appendingPathComponent($0), encoding: .utf8)).contains("anna") }, "arrivi: niente in chiaro")
Arrivi.remove(["a/../x"], dir: dir); check(try! Arrivi.list(seed: seme, dir: dir).map(\.id) == ["b"], "arrivi: tolto uno")
Arrivi.removeAll(to: qui, dir: dir); check(try! Arrivi.list(seed: seme, dir: dir).isEmpty && Arrivi.list(seed: altro, dir: dir).count == 1, "arrivi: eliminato il caveau")

// un riconoscimento non riuscito si riprova; solo "Annulla" chiude senza messaggi
for c in [LAError.authenticationFailed, .systemCancel, .appCancel, .notInteractive, .biometryLockout, .biometryNotAvailable] { check(Riempimento.outcome(LAError(c)) is Riempimento.Riprova, "da riprovare: \(c.rawValue)") }
check(Riempimento.outcome(LAError(.userCancel)).localizedDescription == "SAFE_ANNULLATO", "annullato")

// passkey: qui nasce e firma, la verifica la fa Node
let rp = "esempio.it", k = Passkey.create(rpId: rp, user: Data("anna-1".utf8), name: "anna@esempio.it")
func client(_ type: String, _ challenge: String) -> Data { Data("{\"type\":\"\(type)\",\"challenge\":\"\(challenge)\",\"origin\":\"https://esempio.it\",\"crossOrigin\":false}".utf8) }
let c1 = client("webauthn.create", "cHJvdmEtdW5v"), c2 = client("webauthn.get", "cHJvdmEtZHVl"), f = try! Passkey.sign(k, clientDataHash: Data(SHA256.hash(data: c2)))
let out: [String: String] = ["id": k.id, "user": k.user, "attestation": try! Passkey.attestation(k).base64URL, "client1": c1.base64URL, "client2": c2.base64URL, "auth": f.authenticatorData.base64URL, "signature": f.signature.base64URL]
try! JSONEncoder().encode(out).write(to: URL(fileURLWithPath: CommandLine.arguments[1]).appendingPathComponent("passkey.json"))

print(bad == 0 ? "Swift: siti e arrivi a posto" : "Swift: \(bad) prove fallite"); exit(bad == 0 ? 0 : 1)
SWIFT
swiftc -o "$T/prove" "$T/main.swift" mac/Sources/Safe/{Riempimento,Arrivi,Passkey,Lingua}.swift && "$T/prove" "$T" && node test/passkey-verifica.mjs "$T/passkey.json"
