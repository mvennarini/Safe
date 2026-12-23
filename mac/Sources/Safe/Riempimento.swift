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
import os

struct Credenziale: Codable, Identifiable, Hashable {
  let id: String
  let title: String
  let username: String
  let password: String
  let sites: [String]
  /** I siti che valgono anche su una pagina http (gli elenchi scritti da versioni vecchie non ce l'hanno). */
  var http: [String]? = nil
  var passkeys: [Chiave]? = nil
  /** In una cassaforte di sola lettura: si riempie, ma non si aggiorna. */
  var ro: Bool? = nil
}

enum Riempimento {
  /** mail: la chiave pubblica per cui si chiudono gli arrivi (vedi Arrivi.swift); manca negli elenchi scritti da versioni vecchie. */
  /** own: il nome del server di Safe, la cui passkey non va messa dentro Safe. */
  private struct Stored: Codable { let chip: Data; let peer: Data; let box: Data; var mail: Data? = nil; var own: String? = nil }
  private static let aad = Data("safe/riempimento/v1".utf8)

  /** Il gruppo di app condiviso con l'estensione: lo scrive la build nell'Info.plist (SafeGruppo); senza, niente riempimento. */
  static var group: String? { (Bundle.main.object(forInfoDictionaryKey: "SafeGruppo") as? String).flatMap { $0.isEmpty ? nil : $0 } }
  private static var folder: URL? { group.flatMap { FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: $0) } }
  private static var file: URL? { folder?.appendingPathComponent("riempimento.json") }
  private static var mailbox: URL? { folder?.appendingPathComponent("arrivi", isDirectory: true) }
  /** Questa build ha l'estensione e il contenitore condiviso, e il dispositivo ha il Secure Enclave. */
  static var ready: Bool { file != nil && SecureEnclave.isAvailable }
  static var present: Bool { file.map { FileManager.default.fileExists(atPath: $0.path) } ?? false }

  /** Safe e' scelta come fornitore di password nelle impostazioni di sistema. */
  static func enabled(_ done: @escaping (Bool) -> Void) {
    #if targetEnvironment(simulator)
    done(true) // al simulatore manca il servizio che lo sa, e risponderebbe sempre di no
    #else
    ASCredentialIdentityStore.shared.getState { s in DispatchQueue.main.async { done(s.isEnabled) } }
    #endif
  }

  /** Nessun volto o impronta registrati (o niente codice): l'elenco non si aprirebbe piu'. Un blocco per troppi tentativi, o il
   *  Mac con lo schermo chiuso, invece passano da soli, e l'elenco resta. */
  static var lost: Bool {
    var e: NSError?
    if LAContext().canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: &e) { return false }
    return [LAError.biometryNotEnrolled, .passcodeNotSet].map(\.rawValue).contains(e?.code ?? 0)
  }

  // ---------- l'app: scrive e cancella ----------

  /** Non chiede l'impronta: si chiude con la parte pubblica di una chiave nuova del chip. */
  static func write(_ list: [Credenziale], seed: Data?, own: String?) throws {
    guard let file else { throw msg(say("Il riempimento automatico non è disponibile in questa versione.", "AutoFill is not available in this version.")) }
    var err: Unmanaged<CFError>?
    #if targetEnvironment(simulator)
    let flags: SecAccessControlCreateFlags = [.privateKeyUsage] // il simulatore non sa fare chiavi legate al volto: solo per le prove
    #else
    let flags: SecAccessControlCreateFlags = [.privateKeyUsage, .biometryCurrentSet]
    #endif
    guard let ac = SecAccessControlCreateWithFlags(nil, kSecAttrAccessibleWhenUnlockedThisDeviceOnly, flags, &err) else { throw err!.takeRetainedValue() as Error }
    try store(list, chip: SecureEnclave.P256.KeyAgreement.PrivateKey(accessControl: ac), mail: seed.map(Arrivi.pub), own: own, file: file)
    identities(list)
  }
  private static func store(_ list: [Credenziale], chip: SecureEnclave.P256.KeyAgreement.PrivateKey, mail: Data?, own: String?, file: URL) throws {
    let eph = P256.KeyAgreement.PrivateKey()
    let box = try AES.GCM.seal(try JSONEncoder().encode(list), using: key(try eph.sharedSecretFromKeyAgreement(with: chip.publicKey)), authenticating: aad).combined!
    let data = try JSONEncoder().encode(Stored(chip: chip.dataRepresentation, peer: eph.publicKey.rawRepresentation, box: box, mail: mail, own: own))
    #if os(iOS)
    try data.write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    #else
    try data.write(to: file, options: [.atomic])
    try FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: file.path)
    #endif
  }

  /** Toglie la scatola e i suggerimenti di sistema. */
  static func clear() {
    if let file { try? FileManager.default.removeItem(at: file) }
    ASCredentialIdentityStore.shared.removeAllCredentialIdentities(nil)
  }
  /** Come clear(), e via anche gli arrivi di questo caveau: si usa quando il caveau si elimina davvero. */
  static func erase() {
    if let m = stored?.mail, let mailbox { Arrivi.removeAll(to: m, dir: mailbox) }
    clear()
  }
  private static var stored: Stored? { file.flatMap { try? Data(contentsOf: $0) }.flatMap { try? JSONDecoder().decode(Stored.self, from: $0) } }

  /** La passkey che apre Safe, chiusa dentro Safe, non servirebbe: per usarla Safe dovrebbe essere gia' aperta. */
  static func isOwn(_ rp: String) -> Bool { stored?.own.map { $0.lowercased() == rp.lowercased() } ?? false }

  // ---------- gli arrivi: li scrive l'estensione, li prende la pagina a caveau aperto ----------
  static func arrivals(seed: Data) throws -> [Arrivo] { try mailbox.map { try Arrivi.list(seed: seed, dir: $0) } ?? [] }
  static func arrived(_ ids: [String]) { if let mailbox { Arrivi.remove(ids, dir: mailbox) } }
  static func deposit(_ a: Arrivo) throws {
    guard let mailbox, let to = stored?.mail else { throw msg(say("Apri Safe e sblocca il caveau una volta: poi potrai salvare anche da qui.", "Open Safe and unlock your vault once: then you can save from here too.")) }
    try Arrivi.put(a, to: to, dir: mailbox)
  }
  /** Dopo una passkey o una password nuova l'elenco si aggiorna subito, senza aspettare che si apra Safe: chiudere non chiede l'impronta. */
  static func update(_ list: [Credenziale], done: @escaping () -> Void) throws {
    guard let file, let s = stored else { return done() }
    try store(list, chip: SecureEnclave.P256.KeyAgreement.PrivateKey(dataRepresentation: s.chip), mail: s.mail, own: s.own, file: file)
    identities(list, done: done)
  }

  /** I suggerimenti sopra la tastiera (iPhone) e nei campi (Mac): sito e nome utente, mai la password. */
  private static let log = Logger(subsystem: "io.github.mvennarini.safe", category: "riempimento")
  /** `done` arriva quando il sistema ha risposto: l'estensione non si chiude prima, o la passkey appena nata non risulterebbe. */
  private static func identities(_ list: [Credenziale], done: @escaping () -> Void = {}) {
    let ids: [ASPasswordCredentialIdentity] = list.filter { !$0.password.isEmpty }.flatMap { c -> [ASPasswordCredentialIdentity] in
      // con lo schema: una password di un sito https non si suggerisce sulla copia http dello stesso indirizzo
      let https = Set(c.sites.compactMap(siteHost)).map { "https://" + $0 }, http = Set((c.http ?? []).compactMap(siteHost)).map { "http://" + $0 }
      return (https + http).map { ASPasswordCredentialIdentity(serviceIdentifier: ASCredentialServiceIdentifier(identifier: $0, type: .URL), user: c.username, recordIdentifier: c.id) }
    }
    ASCredentialIdentityStore.shared.getState { s in
      guard s.isEnabled else { return done() }
      if #available(iOS 17.0, macOS 14.0, *) {
        let keys = list.flatMap { c in
          (c.passkeys ?? []).compactMap { p -> ASPasskeyCredentialIdentity? in
            guard let id = Data(base64URL: p.id), let user = Data(base64URL: p.user) else { return nil }
            return ASPasskeyCredentialIdentity(relyingPartyIdentifier: p.rpId, userName: p.name.isEmpty ? c.title : p.name, credentialID: id, userHandle: user, recordIdentifier: c.id)
          }
        }
        Task {
          let store = ASCredentialIdentityStore.shared
          do { try await store.replaceCredentialIdentities(ids + keys as [any ASCredentialIdentity]) } catch {
            // il sistema rifiuta l'elenco intero per una voce sola: le passkey da sole, che senza elenco non si trovano
            log.error("suggerimenti rifiutati: \((error as NSError).domain, privacy: .public) \((error as NSError).code, privacy: .public), password \(ids.count, privacy: .public), passkey \(keys.count, privacy: .public)")
            do { try await store.replaceCredentialIdentities(keys as [any ASCredentialIdentity]) } catch { log.error("passkey rifiutate: \((error as NSError).code, privacy: .public)") }
          }
          done()
        }
      } else { ASCredentialIdentityStore.shared.replaceCredentialIdentities(with: ids) { _, _ in done() } }
    }
  }

  // ---------- l'estensione: apre ----------

  /** Il volto o l'impronta non sono andati, ma l'elenco c'e' ancora: si puo' riprovare subito. */
  struct Riprova: LocalizedError { let text: String; var errorDescription: String? { text } }

  /** Chiede il volto o l'impronta e restituisce le voci. Prima il riconoscimento, poi la chiave: se fallisce il primo l'elenco
   *  resta e si riprova; se dopo un riconoscimento riuscito la chiave non si apre, volti o impronte sono cambiati e si cancella. */
  static func open(reason: String, with ctx: LAContext = LAContext(), done: @escaping (Result<[Credenziale], Error>) -> Void) {
    DispatchQueue.global(qos: .userInitiated).async {
      let r: Result<[Credenziale], Error>
      do {
        guard let file, let d = try? Data(contentsOf: file) else { throw msg(say("Apri Safe e sblocca il caveau una volta: poi il riempimento è pronto.", "Open Safe and unlock your vault once: then AutoFill is ready.")) }
        let s = try JSONDecoder().decode(Stored.self, from: d)
        ctx.localizedReason = reason; ctx.localizedFallbackTitle = ""
        #if !targetEnvironment(simulator)
        try recognize(ctx, reason: reason)
        #endif
        do {
          let chip = try SecureEnclave.P256.KeyAgreement.PrivateKey(dataRepresentation: s.chip, authenticationContext: ctx)
          let shared = try chip.sharedSecretFromKeyAgreement(with: P256.KeyAgreement.PublicKey(rawRepresentation: s.peer))
          let plain = try AES.GCM.open(AES.GCM.SealedBox(combined: s.box), using: key(shared), authenticating: aad)
          r = .success(try JSONDecoder().decode([Credenziale].self, from: plain))
        } catch {
          if (error as NSError).domain == LAErrorDomain || cancelled(error) { throw outcome(error) }
          try? FileManager.default.removeItem(at: file)
          throw msg(say("Volti o impronte registrati sono cambiati. Apri Safe e sbloccala per riattivare il riempimento.", "The enrolled faces or fingerprints have changed. Open Safe and unlock it to turn AutoFill back on."))
        }
      } catch { r = .failure(error) }
      DispatchQueue.main.async { done(r) }
    }
  }

  /** Aspetta il riconoscimento; lo stesso contesto apre poi la chiave senza chiedere una seconda volta. */
  private static func recognize(_ ctx: LAContext, reason: String) throws {
    let wait = DispatchSemaphore(value: 0); var err: Error?
    ctx.evaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, localizedReason: reason) { ok, e in
      if !ok { err = e ?? LAError(.authenticationFailed) }
      wait.signal()
    }
    wait.wait()
    if let err { throw outcome(err) }
  }
  /** Annullato da chi usa il dispositivo: si chiude. Tutto il resto si puo' riprovare, e l'elenco non si tocca. */
  static func outcome(_ e: Error) -> Error {
    let ns = e as NSError, code = ns.domain == LAErrorDomain ? LAError.Code(rawValue: ns.code) : nil
    switch code {
    case .userCancel: return msg("SAFE_ANNULLATO")
    case .biometryLockout: return Riprova(text: say("Troppi tentativi non riusciti. Blocca lo schermo, sbloccalo con il codice o la password e riprova.", "Too many failed attempts. Lock the screen, unlock it with your passcode or password and try again."))
    case .biometryNotEnrolled, .passcodeNotSet: return msg(say("Su questo dispositivo non ci sono volti o impronte registrati.", "No faces or fingerprints are enrolled on this device."))
    case nil where cancelled(e): return msg("SAFE_ANNULLATO")
    default: return Riprova(text: say("Non ti ho riconosciuto. Riprova.", "You were not recognised. Try again."))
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
  static func host(_ s: ASCredentialServiceIdentifier) -> String? {
    // un'app senza sito associato: il suo identificativo non e' un dominio e non deve sembrarlo
    if #available(iOS 26.2, macOS 26.2, *), s.type == .app { return nil }
    return siteHost(s.identifier).map { s.type == .URL && s.identifier.lowercased().hasPrefix("http://") ? "http://" + $0 : $0 }
  }

  /** La Public Suffix List (nativa/suffissi.txt, la stessa di web ed estensione): dice dove finisce il dominio di un proprietario. */
  static var suffixes: Set<String> = {
    guard let u = Bundle.main.url(forResource: "suffissi", withExtension: "txt"), let s = try? String(contentsOf: u, encoding: .utf8) else { return [] }
    return Set(s.split(separator: "\n").map(String.init))
  }()
  /** Il dominio di un solo proprietario: "accedi.esempio.it" -> "esempio.it", "a.mio.duckdns.org" -> "mio.duckdns.org".
   *  Per tutto il resto (indirizzi IP, "nas", "duckdns.org" stesso, elenco mancante) il nome intero: vale solo se e' identico. */
  static func base(_ h: String) -> String {
    let p = h.split(separator: ".", omittingEmptySubsequences: false).map(String.init)
    guard p.count > 1, !suffixes.isEmpty, !h.contains(":"), p.last.map({ Int($0) == nil }) == true else { return h }
    // il suffisso piu' lungo: si parte dal nome intero e si toglie un pezzo alla volta
    for i in 0..<p.count {
      let s = p[i...].joined(separator: "."), up = p[(i + 1)...].joined(separator: ".")
      if suffixes.contains("!" + s) { return s }
      if suffixes.contains(s) || (!up.isEmpty && suffixes.contains("*." + up)) { return i == 0 ? h : p[(i - 1)...].joined(separator: ".") }
    }
    return h
  }
  /** `hosts`: i nomi chiesti; quelli che iniziano per "http://" sono pagine non cifrate, dove una voce https non si propone. */
  static func matches(_ c: Credenziale, hosts: [String]) -> Bool {
    hosts.contains { raw in
      let plain = raw.hasPrefix("http://"), want = base(siteHost(raw) ?? raw)
      return (plain ? c.http ?? [] : c.sites).compactMap(siteHost).contains { base($0) == want }
    }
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
