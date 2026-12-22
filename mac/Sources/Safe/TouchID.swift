// Touch ID: la chiave dell'account di Safe si chiude con una chiave che vive nel Secure Enclave del Mac e si usa solo con
// l'impronta (e solo con le impronte di oggi: se ne aggiungi una, la chiave non vale piu' e si torna alla password).
// Sul disco restano la chiave del chip in forma cifrata (la puo' usare solo questo chip), una chiave pubblica effimera e la
// scatola AES-GCM con la chiave dell'account. Il chip pero' non distingue i programmi: un altro programma dello stesso utente
// potrebbe chiedere lui l'impronta. Per questo nella scatola entra anche un segreto nel portachiavi, che macOS consegna solo
// a Safe (riconosciuta dalla firma): a chiunque altro chiede prima la password del Mac.
import CryptoKit
import Foundation
import LocalAuthentication

enum TouchID {
  struct Stored: Codable { let chip: Data; let peer: Data; let box: Data; /** 2: serve anche il segreto del portachiavi */ var v: Int? = nil }

  static var available: Bool {
    var e: NSError?
    return SecureEnclave.isAvailable && LAContext().canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: &e)
  }
  private static func file(_ mode: Mode) -> URL { Settings.data(mode).appendingPathComponent("touchid.json") }
  private static func item(_ mode: Mode) -> [CFString: Any] { [kSecClass: kSecClassGenericPassword, kSecAttrService: "Safe Touch ID", kSecAttrAccount: mode.rawValue] }
  private static func newMark(_ mode: Mode) throws -> Data {
    var b = [UInt8](repeating: 0, count: 32); guard SecRandomCopyBytes(kSecRandomDefault, b.count, &b) == errSecSuccess else { throw msg("SecRandom") }
    SecItemDelete(item(mode) as CFDictionary)
    let r = SecItemAdd(item(mode).merging([kSecValueData: Data(b), kSecAttrLabel: "Safe Touch ID"]) { $1 } as CFDictionary, nil)
    guard r == errSecSuccess else { throw msg(say("Il portachiavi del Mac non risponde", "The Mac keychain is not responding") + " (\(r)).") }
    return Data(b)
  }
  private static func mark(_ mode: Mode) throws -> Data {
    var out: CFTypeRef?; let r = SecItemCopyMatching(item(mode).merging([kSecReturnData: true]) { $1 } as CFDictionary, &out)
    if r == errSecUserCanceled || r == errSecInteractionNotAllowed { throw msg("SAFE_ANNULLATO") }
    guard r == errSecSuccess, let d = out as? Data, d.count == 32 else { throw msg("portachiavi \(r)") }
    return d
  }
  private static func key(_ secret: SharedSecret, user: String, mark: Data?) -> SymmetricKey {
    secret.hkdfDerivedSymmetricKey(using: SHA256.self, salt: mark.map { Data("safe/touchid/v2".utf8) + $0 } ?? Data("safe/touchid/v1".utf8), sharedInfo: Data(user.utf8), outputByteCount: 32)
  }

  static func has(_ mode: Mode, user: String) -> Bool {
    guard let d = try? Data(contentsOf: file(mode)), let s = try? JSONDecoder().decode([String: Stored].self, from: d) else { return false }
    return s[user] != nil
  }

  /** Non chiede l'impronta: si chiude con la parte pubblica della chiave del chip. */
  static func save(_ mode: Mode, user: String, account: Data) throws {
    var err: Unmanaged<CFError>?
    guard let ac = SecAccessControlCreateWithFlags(nil, kSecAttrAccessibleWhenUnlockedThisDeviceOnly, [.privateKeyUsage, .biometryCurrentSet], &err) else { throw err!.takeRetainedValue() as Error }
    let chip = try SecureEnclave.P256.KeyAgreement.PrivateKey(accessControl: ac)
    let eph = P256.KeyAgreement.PrivateKey()
    let shared = try eph.sharedSecretFromKeyAgreement(with: chip.publicKey)
    let box = try AES.GCM.seal(account, using: key(shared, user: user, mark: try newMark(mode)), authenticating: Data("safe/touchid/\(user)".utf8)).combined!
    let s = [user: Stored(chip: chip.dataRepresentation, peer: eph.publicKey.rawRepresentation, box: box, v: 2)]
    try JSONEncoder().encode(s).write(to: file(mode), options: [.atomic])
    try FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: file(mode).path)
  }

  /** Chiede l'impronta. Se le impronte sono cambiate, la chiave del chip non si apre piu': si cancella tutto e si usa la password. */
  static func open(_ mode: Mode, user: String, reason: String, done: @escaping (Result<Data, Error>) -> Void) {
    DispatchQueue.global(qos: .userInitiated).async {
      do {
        guard let d = try? Data(contentsOf: file(mode)), let s = try JSONDecoder().decode([String: Stored].self, from: d)[user] else { throw msg(say("Touch ID non è attivo per questo caveau.", "Touch ID is not turned on for this vault.")) }
        let ctx = LAContext(); ctx.localizedReason = reason; ctx.localizedCancelTitle = say("Usa la password", "Use password")
        let account: Data
        do {
          let chip = try SecureEnclave.P256.KeyAgreement.PrivateKey(dataRepresentation: s.chip, authenticationContext: ctx)
          let shared = try chip.sharedSecretFromKeyAgreement(with: P256.KeyAgreement.PublicKey(rawRepresentation: s.peer))
          account = try AES.GCM.open(AES.GCM.SealedBox(combined: s.box), using: key(shared, user: user, mark: s.v == 2 ? try mark(mode) : nil), authenticating: Data("safe/touchid/\(user)".utf8))
          if s.v != 2 { try? save(mode, user: user, account: account) } // attivato prima del segreto nel portachiavi: si rifa' adesso
        } catch {
          // un codice, non un testo: la pagina lo riconosce e non mostra niente
          if cancelled(error) { throw msg("SAFE_ANNULLATO") }
          // la chiave del chip non si apre piu' (impronte cambiate) o la scatola e' rovinata: si torna alla password
          forget(mode); throw msg(say("Touch ID non apre più questo caveau, di solito perché le impronte sono cambiate. Entra con la password e riattivalo nelle impostazioni.", "Touch ID no longer opens this vault, usually because the fingerprints have changed. Sign in with your password and turn it on again in the settings."))
        }
        DispatchQueue.main.async { done(.success(account)) }
      } catch {
        DispatchQueue.main.async { done(.failure(error)) }
      }
    }
  }

  /** Annullato dall'utente, dal sistema o con "Usa la password": non e' un errore. */
  private static func cancelled(_ e: Error) -> Bool {
    let ns = e as NSError
    if ns.localizedDescription == "SAFE_ANNULLATO" { return true }
    if ns.domain == LAErrorDomain { return [LAError.userCancel, .userFallback, .systemCancel, .appCancel].map(\.rawValue).contains(ns.code) }
    return "\(e)".contains("-128") || "\(e)".lowercased().contains("cancel")
  }
  static func forget(_ mode: Mode) { try? FileManager.default.removeItem(at: file(mode)); SecItemDelete(item(mode) as CFDictionary) }
  static func msg(_ s: String) -> NSError { NSError(domain: "Safe", code: 1, userInfo: [NSLocalizedDescriptionKey: s]) }
}
