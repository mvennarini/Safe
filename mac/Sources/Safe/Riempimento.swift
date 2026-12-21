// Il riempimento automatico su Mac, iPhone e iPad (lo stesso file e' nell'app per Mac, nell'app per iPhone e nelle loro
// estensioni "Riempimento"). Mentre il caveau e' aperto, la pagina manda all'app le voci di accesso (nome, utente, password,
// siti); l'app le chiude come lo sblocco con l'impronta: con una chiave del Secure Enclave che si usa solo con il volto o
// l'impronta registrati oggi. La scatola sta nel contenitore condiviso con l'estensione, che la apre quando un sito o un'app
// chiede una password e tu scegli Safe. Nel registro di sistema dei suggerimenti (QuickType) vanno solo siti e nomi utente,
// mai le password. La scatola si tiene solo se Safe e' scelta nelle impostazioni come fornitore di password.
import AuthenticationServices
import CryptoKit
import Foundation
import LocalAuthentication

struct Credenziale: Codable, Identifiable, Hashable {
  let id: String
  let title: String
  let username: String
  let password: String
  let sites: [String]
}

enum Riempimento {
  private struct Stored: Codable { let chip: Data; let peer: Data; let box: Data }
  private static let aad = Data("safe/riempimento/v1".utf8)

  /** Il gruppo di app condiviso con l'estensione: lo scrive la build nell'Info.plist (SafeGruppo); senza, niente riempimento. */
  static var group: String? { (Bundle.main.object(forInfoDictionaryKey: "SafeGruppo") as? String).flatMap { $0.isEmpty ? nil : $0 } }
  private static var file: URL? {
    group.flatMap { FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: $0) }?.appendingPathComponent("riempimento.json")
  }
  /** Questa build ha l'estensione e il contenitore condiviso, e il dispositivo ha il Secure Enclave. */
  static var ready: Bool { file != nil && SecureEnclave.isAvailable }
  static var present: Bool { file.map { FileManager.default.fileExists(atPath: $0.path) } ?? false }

  /** Safe e' scelta come fornitore di password nelle impostazioni di sistema. */
  static func enabled(_ done: @escaping (Bool) -> Void) {
    ASCredentialIdentityStore.shared.getState { s in DispatchQueue.main.async { done(s.isEnabled) } }
  }

  // ---------- l'app: scrive e cancella ----------

  /** Non chiede l'impronta: si chiude con la parte pubblica di una chiave nuova del chip. */
  static func write(_ list: [Credenziale]) throws {
    guard let file else { throw msg(say("Il riempimento automatico non è disponibile in questa versione.", "AutoFill is not available in this version.")) }
    var err: Unmanaged<CFError>?
    guard let ac = SecAccessControlCreateWithFlags(nil, kSecAttrAccessibleWhenUnlockedThisDeviceOnly, [.privateKeyUsage, .biometryCurrentSet], &err) else { throw err!.takeRetainedValue() as Error }
    let chip = try SecureEnclave.P256.KeyAgreement.PrivateKey(accessControl: ac)
    let eph = P256.KeyAgreement.PrivateKey()
    let box = try AES.GCM.seal(try JSONEncoder().encode(list), using: key(try eph.sharedSecretFromKeyAgreement(with: chip.publicKey)), authenticating: aad).combined!
    let data = try JSONEncoder().encode(Stored(chip: chip.dataRepresentation, peer: eph.publicKey.rawRepresentation, box: box))
    #if os(iOS)
    try data.write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    #else
    try data.write(to: file, options: [.atomic])
    try FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: file.path)
    #endif
    identities(list)
  }

  /** Toglie la scatola e i suggerimenti di sistema. */
  static func clear() {
    if let file { try? FileManager.default.removeItem(at: file) }
    ASCredentialIdentityStore.shared.removeAllCredentialIdentities(nil)
  }

  /** I suggerimenti sopra la tastiera (iPhone) e nei campi (Mac): sito e nome utente, mai la password. */
  private static func identities(_ list: [Credenziale]) {
    let ids = list.flatMap { c in
      Set(c.sites.compactMap(siteHost)).map { h in
        ASPasswordCredentialIdentity(serviceIdentifier: ASCredentialServiceIdentifier(identifier: h, type: .domain), user: c.username, recordIdentifier: c.id)
      }
    }
    ASCredentialIdentityStore.shared.getState { s in
      guard s.isEnabled else { return }
      ASCredentialIdentityStore.shared.replaceCredentialIdentities(with: ids, completion: nil)
    }
  }

  // ---------- l'estensione: apre ----------

  /** Chiede il volto o l'impronta e restituisce le voci. Se sono cambiati, la scatola non si apre piu' e si cancella. */
  static func open(reason: String, done: @escaping (Result<[Credenziale], Error>) -> Void) {
    DispatchQueue.global(qos: .userInitiated).async {
      let r: Result<[Credenziale], Error>
      do {
        guard let file, let d = try? Data(contentsOf: file) else { throw msg(say("Apri Safe e sblocca il caveau una volta: poi il riempimento è pronto.", "Open Safe and unlock your vault once: then AutoFill is ready.")) }
        let s = try JSONDecoder().decode(Stored.self, from: d)
        let ctx = LAContext(); ctx.localizedReason = reason
        do {
          let chip = try SecureEnclave.P256.KeyAgreement.PrivateKey(dataRepresentation: s.chip, authenticationContext: ctx)
          let shared = try chip.sharedSecretFromKeyAgreement(with: P256.KeyAgreement.PublicKey(rawRepresentation: s.peer))
          let plain = try AES.GCM.open(AES.GCM.SealedBox(combined: s.box), using: key(shared), authenticating: aad)
          r = .success(try JSONDecoder().decode([Credenziale].self, from: plain))
        } catch {
          if cancelled(error) { throw msg("SAFE_ANNULLATO") }
          try? FileManager.default.removeItem(at: file)
          throw msg(say("Volti o impronte registrati sono cambiati. Apri Safe e sbloccala per riattivare il riempimento.", "The enrolled faces or fingerprints have changed. Open Safe and unlock it to turn AutoFill back on."))
        }
      } catch { r = .failure(error) }
      DispatchQueue.main.async { done(r) }
    }
  }

  // ---------- siti ----------

  /** "https://accedi.esempio.it/x" o "accedi.esempio.it" -> "accedi.esempio.it"; le app Android ("androidapp://") no. */
  static func siteHost(_ s: String) -> String? {
    let t = s.trimmingCharacters(in: .whitespaces).lowercased()
    if t.isEmpty || t.hasPrefix("androidapp://") { return nil }
    let h = (t.contains("://") ? URL(string: t)?.host : URL(string: "https://" + t)?.host) ?? t
    return h.hasPrefix("www.") ? String(h.dropFirst(4)) : h
  }
  static func host(_ s: ASCredentialServiceIdentifier) -> String? { siteHost(s.identifier) }

  /** Il dominio che conta: "accedi.esempio.it" -> "esempio.it", "posta.esempio.co.uk" -> "esempio.co.uk". */
  static func base(_ h: String) -> String {
    let p = h.split(separator: ".").map(String.init)
    guard p.count > 2 else { return h }
    let second = p[p.count - 2], tld = p[p.count - 1]
    let take = tld.count == 2 && ["co", "com", "org", "net", "gov", "ac", "edu", "ne", "or"].contains(second) ? 3 : 2
    return p.suffix(take).joined(separator: ".")
  }
  static func matches(_ c: Credenziale, hosts: [String]) -> Bool {
    let want = Set(hosts.map(base))
    return c.sites.compactMap(siteHost).contains { want.contains(base($0)) }
  }

  private static func key(_ s: SharedSecret) -> SymmetricKey {
    s.hkdfDerivedSymmetricKey(using: SHA256.self, salt: aad, sharedInfo: Data(), outputByteCount: 32)
  }
  private static func cancelled(_ e: Error) -> Bool {
    let ns = e as NSError
    if ns.domain == LAErrorDomain { return [LAError.userCancel, .userFallback, .systemCancel, .appCancel].map(\.rawValue).contains(ns.code) }
    return "\(e)".contains("-128") || "\(e)".lowercased().contains("cancel")
  }
  static func msg(_ s: String) -> NSError { NSError(domain: "Safe", code: 1, userInfo: [NSLocalizedDescriptionKey: s]) }
}
