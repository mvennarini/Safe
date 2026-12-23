// Cio' che nasce nell'estensione (una passkey o una password nuova) e aspetta di entrare nel caveau. L'estensione non ha le
// chiavi del caveau: chiude ogni arrivo per una chiave X25519 la cui parte privata si ricava solo a caveau aperto (il "seme"
// che la pagina passa all'app). La volta dopo che apri Safe la pagina li prende, li salva come voci e li toglie da qui.
// Per lo stesso motivo cancellare l'elenco del riempimento non tocca gli arrivi: una passkey persa chiuderebbe fuori dal sito.
import CryptoKit
import Foundation

struct Arrivo: Codable {
  /** Lo stesso id riscrive l'arrivo di prima: il sistema puo' mandare piu' volte la stessa password. */
  let id: String
  let at: Double
  /** La voce da aggiornare; senza, ne nasce una nuova. */
  var target: String? = nil
  let title: String
  let username: String
  var password: String? = nil
  let url: String
  var passkey: Chiave? = nil
}

enum Arrivi {
  private struct Busta: Codable { let to: Data; let peer: Data; let box: Data }
  private static let aad = Data("safe/arrivi/v1".utf8)
  private static func file(_ dir: URL, _ id: String) -> URL { dir.appendingPathComponent(Data(SHA256.hash(data: Data(id.utf8))).base64URL + ".json") }

  static func pub(seed: Data) throws -> Data { try Curve25519.KeyAgreement.PrivateKey(rawRepresentation: seed).publicKey.rawRepresentation }

  static func put(_ a: Arrivo, to: Data, dir: URL) throws {
    try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    let eph = Curve25519.KeyAgreement.PrivateKey()
    let shared = try eph.sharedSecretFromKeyAgreement(with: Curve25519.KeyAgreement.PublicKey(rawRepresentation: to)), peer = eph.publicKey.rawRepresentation
    let box = try AES.GCM.seal(try JSONEncoder().encode(a), using: key(shared, peer, to), authenticating: aad).combined!
    let d = try JSONEncoder().encode(Busta(to: to, peer: peer, box: box)), f = file(dir, a.id)
    #if os(iOS)
    try d.write(to: f, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    #else
    try d.write(to: f, options: [.atomic])
    try FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: f.path)
    #endif
  }
  /** Solo quelli per questo caveau: gli altri (un altro account su questo dispositivo) restano dove sono. */
  static func list(seed: Data, dir: URL) throws -> [Arrivo] {
    let mine = try Curve25519.KeyAgreement.PrivateKey(rawRepresentation: seed), to = mine.publicKey.rawRepresentation
    return files(dir).compactMap { f in
      guard let d = try? Data(contentsOf: f), let b = try? JSONDecoder().decode(Busta.self, from: d), b.to == to,
            let peer = try? Curve25519.KeyAgreement.PublicKey(rawRepresentation: b.peer), let shared = try? mine.sharedSecretFromKeyAgreement(with: peer),
            let plain = try? AES.GCM.open(AES.GCM.SealedBox(combined: b.box), using: key(shared, b.peer, to), authenticating: aad) else { return nil }
      return try? JSONDecoder().decode(Arrivo.self, from: plain)
    }.sorted { $0.at < $1.at }
  }
  static func remove(_ ids: [String], dir: URL) { for i in ids { try? FileManager.default.removeItem(at: file(dir, i)) } }
  /** Quando il caveau si elimina: gli arrivi chiusi per lui non li aprira' piu' nessuno. */
  static func removeAll(to: Data, dir: URL) {
    for f in files(dir) { if let d = try? Data(contentsOf: f), let b = try? JSONDecoder().decode(Busta.self, from: d), b.to == to { try? FileManager.default.removeItem(at: f) } }
  }
  private static func files(_ dir: URL) -> [URL] { ((try? FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil)) ?? []).filter { $0.pathExtension == "json" } }
  private static func key(_ s: SharedSecret, _ peer: Data, _ to: Data) -> SymmetricKey { s.hkdfDerivedSymmetricKey(using: SHA256.self, salt: aad, sharedInfo: peer + to, outputByteCount: 32) }
}
