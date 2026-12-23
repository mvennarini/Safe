// Le passkey di Safe su iPhone, iPad e Mac: nascono e firmano nell'estensione "Riempimento", dopo il volto o l'impronta.
// Chiave P-256 (ES256, l'algoritmo che ogni sito accetta), attestazione "none": il sito non sa quale gestore la tiene.
// La chiave privata vive nella voce, cifrata con il resto del caveau, quindi arriva sugli altri dispositivi. Formati: WebAuthn 2.
import CryptoKit
import Foundation

/** I campi come stanno nella voce (web/src/types.ts, Passkey): byte in base64url. */
struct Chiave: Codable, Hashable {
  let id: String
  let rpId: String
  let user: String
  let name: String
  let key: String
  let createdAt: Double
}

enum Passkey {
  static let algorithm = -7 // ES256
  // persona presente e verificata (volto o impronta), passkey che si sincronizza e che e' gia' salvata altrove
  private static let flags: UInt8 = 0x01 | 0x04 | 0x08 | 0x10
  private static let attested: UInt8 = 0x40

  static func create(rpId: String, user: Data, name: String) -> Chiave {
    var id = Data(count: 32); let ok = id.withUnsafeMutableBytes { SecRandomCopyBytes(kSecRandomDefault, 32, $0.baseAddress!) }
    precondition(ok == errSecSuccess)
    return Chiave(id: id.base64URL, rpId: rpId, user: user.base64URL, name: name, key: P256.Signing.PrivateKey().rawRepresentation.base64URL, createdAt: (Date().timeIntervalSince1970 * 1000).rounded())
  }

  /** L'oggetto di attestazione che il sito riceve alla registrazione. */
  static func attestation(_ c: Chiave) throws -> Data {
    guard let id = Data(base64URL: c.id), id.count < 256 else { throw bad() }
    let pub = try secret(c).publicKey.rawRepresentation // x (32) e y (32)
    var cose = Data([0xA5, 0x01, 0x02, 0x03, 0x26, 0x20, 0x01, 0x21, 0x58, 0x20]); cose += pub.prefix(32); cose += [0x22, 0x58, 0x20]; cose += pub.suffix(32)
    var auth = head(c.rpId, flags | attested)
    auth += Data(count: 16) // AAGUID a zero
    auth += [0x00, UInt8(id.count)]; auth += id; auth += cose
    var out = Data([0xA3, 0x63]); out += Data("fmt".utf8); out += [0x64]; out += Data("none".utf8)
    out += [0x67]; out += Data("attStmt".utf8); out += [0xA0]
    out += [0x68]; out += Data("authData".utf8); // la lunghezza nella forma piu' corta: Dia e Chrome rifiutano l'intera passkey se occupa un byte di troppo
    out += auth.count < 256 ? [0x58, UInt8(auth.count)] : [0x59, UInt8(auth.count >> 8), UInt8(auth.count & 0xFF)]; out += auth
    return out
  }

  static func sign(_ c: Chiave, clientDataHash: Data) throws -> (authenticatorData: Data, signature: Data) {
    let auth = head(c.rpId, flags)
    return (auth, try secret(c).signature(for: auth + clientDataHash).derRepresentation)
  }

  /** Il contatore resta a zero: una passkey che sta su piu' dispositivi non puo' tenerne uno solo. */
  private static func head(_ rpId: String, _ f: UInt8) -> Data { Data(SHA256.hash(data: Data(rpId.utf8))) + [f, 0, 0, 0, 0] }
  private static func secret(_ c: Chiave) throws -> P256.Signing.PrivateKey {
    guard let d = Data(base64URL: c.key) else { throw bad() }
    return try P256.Signing.PrivateKey(rawRepresentation: d)
  }
  private static func bad() -> Error { Riempimento.msg(say("Questa passkey è rovinata.", "This passkey is damaged.")) }
}

extension Data {
  init?(base64URL s: String) {
    var b = s.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
    while b.count % 4 != 0 { b += "=" }
    self.init(base64Encoded: b)
  }
  var base64URL: String { base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "") }
}
