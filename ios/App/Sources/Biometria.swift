// Face ID e Touch ID: la chiave dell'account di Safe si chiude con una chiave che vive nel Secure Enclave dell'iPhone e si usa solo
// con il volto o l'impronta registrati oggi: se ne aggiungi uno, la chiave non vale piu' e si torna alla password.
// Sul disco restano tre cose, nessuna utile da sola: la chiave del chip in forma cifrata (la puo' usare solo questo chip),
// una chiave pubblica effimera e la scatola AES-GCM con la chiave dell'account.
import CryptoKit
import Foundation
import LocalAuthentication

enum Biometria {
  struct Stored: Codable { let chip: Data; let peer: Data; let box: Data }

  /** "Face ID" o "Touch ID", come lo chiama il dispositivo. */
  static var name: String { let c = LAContext(); var e: NSError?; _ = c.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: &e); return c.biometryType == .touchID ? "Touch ID" : "Face ID" }
  static var available: Bool {
    var e: NSError?
    return SecureEnclave.isAvailable && LAContext().canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: &e)
  }
  private static func file(_ mode: Mode) -> URL { Settings.data(mode).appendingPathComponent("biometria.json") }
  private static func key(_ secret: SharedSecret, user: String) -> SymmetricKey {
    secret.hkdfDerivedSymmetricKey(using: SHA256.self, salt: Data("safe/touchid/v1".utf8), sharedInfo: Data(user.utf8), outputByteCount: 32)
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
    let box = try AES.GCM.seal(account, using: key(shared, user: user), authenticating: Data("safe/touchid/\(user)".utf8)).combined!
    let s = [user: Stored(chip: chip.dataRepresentation, peer: eph.publicKey.rawRepresentation, box: box)]
    try JSONEncoder().encode(s).write(to: file(mode), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
  }

  /** Chiede l'impronta. Se le impronte sono cambiate, la chiave del chip non si apre piu': si cancella tutto e si usa la password. */
  static func open(_ mode: Mode, user: String, reason: String, done: @escaping (Result<Data, Error>) -> Void) {
    DispatchQueue.global(qos: .userInitiated).async {
      do {
        guard let d = try? Data(contentsOf: file(mode)), let s = try JSONDecoder().decode([String: Stored].self, from: d)[user] else { throw msg(say("Lo sblocco con il volto o l'impronta non è attivo per questo caveau.", "Unlocking with face or fingerprint is not turned on for this vault.")) }
        let ctx = LAContext(); ctx.localizedReason = reason; ctx.localizedCancelTitle = say("Usa la password", "Use password")
        let account: Data
        do {
          let chip = try SecureEnclave.P256.KeyAgreement.PrivateKey(dataRepresentation: s.chip, authenticationContext: ctx)
          let shared = try chip.sharedSecretFromKeyAgreement(with: P256.KeyAgreement.PublicKey(rawRepresentation: s.peer))
          account = try AES.GCM.open(AES.GCM.SealedBox(combined: s.box), using: key(shared, user: user), authenticating: Data("safe/touchid/\(user)".utf8))
        } catch {
          // un codice, non un testo: la pagina lo riconosce e non mostra niente
          if cancelled(error) { throw msg("SAFE_ANNULLATO") }
          // la chiave del chip non si apre piu' (impronte cambiate) o la scatola e' rovinata: si torna alla password
          forget(mode); throw msg(say("\(name) non apre più questo caveau, di solito perché volti o impronte registrati sono cambiati. Entra con la password e riattivalo nelle impostazioni.", "\(name) no longer opens this vault, usually because the enrolled faces or fingerprints have changed. Sign in with your password and turn it on again in the settings."))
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
    if ns.domain == LAErrorDomain { return [LAError.userCancel, .userFallback, .systemCancel, .appCancel].map(\.rawValue).contains(ns.code) }
    return "\(e)".contains("-128") || "\(e)".lowercased().contains("cancel")
  }
  static func forget(_ mode: Mode) { try? FileManager.default.removeItem(at: file(mode)) }
  static func msg(_ s: String) -> NSError { NSError(domain: "Safe", code: 1, userInfo: [NSLocalizedDescriptionKey: s]) }
}
