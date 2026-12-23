// L'estensione "Riempimento" di Safe: il sistema la chiama quando un sito o un'app chiede una password e tu scegli Safe
// (sopra la tastiera su iPhone e iPad, nel campo su Mac), o quando c'e' una passkey o una password nuova da tenere.
// Non fa mai da sola: prima il volto o l'impronta, poi la voce che scegli tu. Cio' che nasce qui arriva nel caveau con Arrivi. Lo stesso file per Mac e per iPhone.
import AuthenticationServices
import LocalAuthentication
import SwiftUI
import os
#if os(iOS)
import UIKit
#else
import AppKit
#endif

final class Fornitore: ASCredentialProviderViewController {
  #if os(macOS)
  override func loadView() { view = NSView(frame: NSRect(x: 0, y: 0, width: 400, height: 330)); preferredContentSize = view.frame.size }
  #endif

  private static let log = Logger(subsystem: "io.github.mvennarini.safe", category: "riempimento")

  /** Le voci per i siti chiesti (o per l'app, che iOS descrive con il suo sito associato). */
  override func prepareCredentialList(for serviceIdentifiers: [ASCredentialServiceIdentifier]) {
    let hosts = serviceIdentifiers.compactMap(Riempimento.host)
    unlock(site: hosts.first) { [weak self] list in self?.choose(list, hosts: hosts) }
  }
  /** Il sito accetta anche una passkey: prima quelle, poi le password. */
  @available(iOS 17.0, macOS 14.0, *)
  override func prepareCredentialList(for serviceIdentifiers: [ASCredentialServiceIdentifier], requestParameters p: ASPasskeyCredentialRequestParameters) {
    let hosts = serviceIdentifiers.compactMap(Riempimento.host), allowed = Set(p.allowedCredentials.filter { !$0.isEmpty }.map(\.base64URL))
    unlock(site: p.relyingPartyIdentifier) { [weak self] list in
      let mine = list.flatMap { c in (c.passkeys ?? []).filter { $0.rpId == p.relyingPartyIdentifier }.map { Trovata(title: c.title, passkey: $0) } }
      let keys = mine.filter { allowed.isEmpty || allowed.contains($0.id) }
      // gli identificativi delle passkey non sono segreti (li vede ogni sito): qui bastano i primi caratteri
      if keys.isEmpty { Self.log.notice("nessuna passkey adatta: chieste \(allowed.map { "\($0.prefix(6))/\($0.count)" }.joined(separator: " "), privacy: .public), in Safe \(mine.map { "\($0.id.prefix(6))/\($0.id.count)" }.joined(separator: " "), privacy: .public)") }
      // una sola passkey e nessuna password da scegliere: dopo l'impronta non c'e' altro da chiedere
      if keys.count == 1, !list.contains(where: { !$0.password.isEmpty && Riempimento.matches($0, hosts: hosts) }) { self?.assert(keys[0].passkey, clientDataHash: p.clientDataHash); return }
      self?.choose(list, hosts: hosts, rp: p.relyingPartyIdentifier, refused: keys.isEmpty && !mine.isEmpty, keys: keys) { self?.assert($0, clientDataHash: p.clientDataHash) }
    }
  }

  /** Un suggerimento toccato sopra la tastiera: senza volto o impronta non esce niente, quindi serve la finestra. */
  override func provideCredentialWithoutUserInteraction(for credentialIdentity: ASPasswordCredentialIdentity) { fail(.userInteractionRequired) }
  @available(iOS 17.0, macOS 14.0, *)
  override func provideCredentialWithoutUserInteraction(for credentialRequest: any ASCredentialRequest) { fail(.userInteractionRequired) }

  override func prepareInterfaceToProvideCredential(for credentialIdentity: ASPasswordCredentialIdentity) {
    let hosts = [Riempimento.host(credentialIdentity.serviceIdentifier)].compactMap { $0 }
    unlock(site: hosts.first, user: credentialIdentity.user) { [weak self] list in
      if let c = list.first(where: { $0.id == credentialIdentity.recordIdentifier }) { self?.fill(c) } else { self?.choose(list, hosts: hosts) }
    }
  }
  @available(iOS 17.0, macOS 14.0, *)
  override func prepareInterfaceToProvideCredential(for credentialRequest: any ASCredentialRequest) {
    if let r = credentialRequest as? ASPasskeyCredentialRequest, let who = r.credentialIdentity as? ASPasskeyCredentialIdentity {
      let id = who.credentialID.base64URL
      unlock(site: who.relyingPartyIdentifier, user: who.userName) { [weak self] list in
        guard let k = list.lazy.flatMap({ $0.passkeys ?? [] }).first(where: { $0.id == id && $0.rpId == who.relyingPartyIdentifier }) else { self?.fail(.credentialIdentityNotFound); return }
        self?.assert(k, clientDataHash: r.clientDataHash)
      }
    } else if let who = credentialRequest.credentialIdentity as? ASPasswordCredentialIdentity { prepareInterfaceToProvideCredential(for: who) } else { fail(.failed) }
  }

  // ---------- passkey nuova ----------

  @available(iOS 17.0, macOS 14.0, *)
  override func prepareInterface(forPasskeyRegistration registrationRequest: any ASCredentialRequest) {
    guard let r = registrationRequest as? ASPasskeyCredentialRequest, let who = r.credentialIdentity as? ASPasskeyCredentialIdentity,
          r.supportedAlgorithms.contains(where: { $0.rawValue == Passkey.algorithm }) else { fail(.failed); return }
    let rp = who.relyingPartyIdentifier
    if Riempimento.isOwn(rp) {
      show(Avviso(text: say("Questa passkey apre Safe: chiusa dentro Safe non potresti usarla. Annulla e scegli Password di Apple.", "This passkey opens Safe: kept inside Safe you could not use it. Cancel and choose Apple Passwords."), button: say("Chiudi", "Close")) { [weak self] in self?.cancel() }, height: 300)
      return
    }
    var excluded = Set<String>()
    if #available(iOS 18.0, macOS 15.0, *) { excluded = Set((r.excludedCredentials ?? []).map(\.credentialID.base64URL)) }
    unlock(say("creare una passkey per \(rp)", "create a passkey for \(rp)"), title: say("Crea una passkey", "Create a passkey"), site: rp, user: who.userName) { [weak self] list in
      // il sito dice quali passkey ha gia' per questo account: se una e' qui, non se ne fa una seconda
      if list.contains(where: { ($0.passkeys ?? []).contains { excluded.contains($0.id) } }) {
        if #available(iOS 18.0, macOS 15.0, *) { self?.fail(.matchedExcludedCredential) } else { self?.fail(.failed) }
        return
      }
      let user = who.userHandle.base64URL, holds = { (c: Credenziale) in (c.passkeys ?? []).contains { $0.rpId == rp && $0.user == user } }
      let all = list.filter { $0.ro != true && Riempimento.matches($0, hosts: [rp]) }
      // per prima la voce che ha gia' una passkey di questo account: li' la nuova sostituisce la vecchia. In una voce a parte ne
      // resterebbero due uguali, e il sito ne riconosce una sola (23/12/2026, con Google)
      let own = all.filter(holds) + all.filter { !holds($0) }
      self?.show(Salva(title: say("Salvare la passkey?", "Save the passkey?"), site: rp, username: who.userName, options: own,
                       selected: (own.first(where: holds) ?? own.first { !who.userName.isEmpty && $0.username.lowercased() == who.userName.lowercased() })?.id, cancel: { self?.cancel() }) { target in
        self?.register(rp: rp, who: who, clientDataHash: r.clientDataHash, target: target, list: list)
      })
    }
  }

  /** Prima la passkey si mette al sicuro, poi si da' al sito: al contrario un errore ti lascerebbe con una chiave che non hai. */
  @available(iOS 17.0, macOS 14.0, *)
  private func register(rp: String, who: ASPasskeyCredentialIdentity, clientDataHash: Data, target: Credenziale?, list: [Credenziale]) {
    do {
      let k = Passkey.create(rpId: rp, user: who.userHandle, name: who.userName), object = try Passkey.attestation(k), title = target?.title ?? rp
      try Riempimento.deposit(Arrivo(id: k.id, at: k.createdAt, target: target?.id, title: title, username: target?.username ?? who.userName, url: "https://" + rp, passkey: k))
      // il sito sostituisce la passkey che aveva per lo stesso account: qui si fa lo stesso
      let old = (target?.passkeys ?? []).filter { !($0.rpId == k.rpId && $0.user == k.user) }
      remember(list, Credenziale(id: target?.id ?? k.id, title: title, username: target?.username ?? who.userName, password: target?.password ?? "", sites: target?.sites ?? [rp], http: target?.http, passkeys: old + [k])) { [weak self] in
        self?.extensionContext.completeRegistrationRequest(using: ASPasskeyRegistrationCredential(relyingParty: rp, clientDataHash: clientDataHash, credentialID: Data(base64URL: k.id)!, attestationObject: object), completionHandler: nil)
      }
    } catch { trouble(error) }
  }

  @available(iOS 17.0, macOS 14.0, *)
  private func assert(_ k: Chiave, clientDataHash: Data) {
    do {
      guard let id = Data(base64URL: k.id), let user = Data(base64URL: k.user) else { fail(.failed); return }
      let s = try Passkey.sign(k, clientDataHash: clientDataHash)
      extensionContext.completeAssertionRequest(using: ASPasskeyAssertionCredential(userHandle: user, relyingParty: k.rpId, signature: s.signature, clientDataHash: clientDataHash, authenticatorData: s.authenticatorData, credentialID: id), completionHandler: nil)
    } catch { trouble(error) }
  }

  // ---------- password nuova (da iOS 26.2; macOS non lo offre) ----------
  #if os(iOS)
  /** Una password generata dal sistema e appena messa nel modulo si tiene da parte senza chiedere; per il resto decide chi usa il telefono. */
  @available(iOS 26.2, *)
  override func performWithoutUserInteractionIfPossible(savePasswordRequest r: ASSavePasswordRequest) {
    guard r.event == .generatedPasswordFilled, (try? Riempimento.deposit(arrival(r, target: nil))) != nil else { fail(.userInteractionRequired); return }
    extensionContext.completeSavePasswordRequest(completionHandler: nil)
  }
  @available(iOS 26.2, *)
  override func prepareInterface(for r: ASSavePasswordRequest) {
    let host = Riempimento.host(r.serviceIdentifier), name = r.credential.user, password = r.credential.password
    unlock(say("salvare la password in Safe", "save the password in Safe"), title: say("Salva la password", "Save the password"), site: label(r), user: name) { [weak self] list in
      let here = list.filter { c in host.map { Riempimento.matches(c, hosts: [$0]) } ?? false }
      if here.contains(where: { $0.username.lowercased() == name.lowercased() && $0.password == password }) { self?.extensionContext.completeSavePasswordRequest(completionHandler: nil); return }
      let own = here.filter { $0.ro != true }
      self?.show(Salva(title: say("Salvare la password?", "Save the password?"), site: self?.label(r) ?? "", username: name, options: own,
                       selected: own.first { $0.username.lowercased() == name.lowercased() }?.id, cancel: {
        Riempimento.arrived([r.sessionID]); self?.cancel()
      }) { target in
        guard let self else { return }
        do {
          let a = self.arrival(r, target: target); try Riempimento.deposit(a)
          let site = host.map { $0.replacingOccurrences(of: "http://", with: "") }, plain = host?.hasPrefix("http://") == true
          self.remember(list, Credenziale(id: target?.id ?? a.id, title: a.title, username: a.username, password: password, sites: target?.sites ?? [site].compactMap { $0 }, http: target?.http ?? (plain ? [site].compactMap { $0 } : nil), passkeys: target?.passkeys)) { [weak self] in self?.extensionContext.completeSavePasswordRequest(completionHandler: nil) }
        } catch { self.trouble(error) }
      })
    }
  }
  @available(iOS 26.2, *)
  private func arrival(_ r: ASSavePasswordRequest, target: Credenziale?) -> Arrivo {
    let host = Riempimento.host(r.serviceIdentifier), url = host.map { $0.hasPrefix("http://") ? $0 : "https://" + $0 } ?? ""
    return Arrivo(id: r.sessionID, at: (Date().timeIntervalSince1970 * 1000).rounded(), target: target?.id, title: target?.title ?? label(r), username: r.credential.user.isEmpty ? target?.username ?? "" : r.credential.user, password: r.credential.password, url: url)
  }
  @available(iOS 26.2, *)
  private func label(_ r: ASSavePasswordRequest) -> String {
    if let h = Riempimento.host(r.serviceIdentifier) { return h.replacingOccurrences(of: "http://", with: "") }
    return r.serviceIdentifier.displayName ?? r.title ?? r.serviceIdentifier.identifier
  }
  #endif

  /** Appena scelta Safe nelle impostazioni. */
  override func prepareInterfaceForExtensionConfiguration() {
    show(Avviso(text: say("Safe è pronta per riempire password e passkey. Apri Safe e sblocca il caveau: l'elenco si aggiorna da solo ogni volta che lo apri.", "Safe is ready to fill your passwords and passkeys. Open Safe and unlock your vault: the list updates itself every time you open it."),
                button: say("Fatto", "Done")) { [weak self] in self?.extensionContext.completeExtensionConfigurationRequest() })
  }

  // ---------- ----------

  /** La finestra piccola con il sito e l'account, e l'impronta (dentro la finestra su Mac) o il volto. `reason` completa la frase
   *  del sistema "Safe sta cercando di...". */
  private func unlock(_ reason: String? = nil, title: String = say("Accedi", "Sign in"), site: String?, user: String = "", _ then: @escaping ([Credenziale]) -> Void) {
    let name = site?.replacingOccurrences(of: "http://", with: ""), ctx = LAContext()
    let why = reason ?? name.map { say("accedere a \($0)", "sign in to \($0)") } ?? say("accedere", "sign in")
    show(Attesa(title: title, site: name ?? "", user: user, context: ctx) { [weak self] in ctx.invalidate(); self?.cancel() }, height: 330)
    whenVisible { [weak self] in
      Riempimento.open(reason: why, with: ctx) { r in
        switch r {
        case .success(let list): then(list)
        case .failure(let e as Riempimento.Riprova):
          self?.show(Avviso(text: e.text, button: say("Riprova", "Try again"), done: { self?.unlock(reason, title: title, site: site, user: user, then) }, close: { self?.cancel() }), height: 300)
        case .failure(let e):
          if e.localizedDescription == "SAFE_ANNULLATO" { self?.cancel(); return }
          self?.trouble(e)
        }
      }
    }
  }

  /** Il sistema chiama l'estensione prima di mostrarla, e un volto chiesto allora puo' essere rifiutato: si aspetta la finestra
   *  (con un limite, se il sistema non dicesse che e' comparsa). */
  private var visible = false
  private var waiting: (() -> Void)?
  private func whenVisible(_ f: @escaping () -> Void) {
    if visible { f(); return }
    waiting = f
    DispatchQueue.main.asyncAfter(deadline: .now() + 1) { [weak self] in self?.appeared() }
  }
  private func appeared() { visible = true; let f = waiting; waiting = nil; f?() }
  #if os(iOS)
  override func viewDidAppear(_ animated: Bool) { super.viewDidAppear(animated); appeared() }
  #else
  override func viewDidAppear() { super.viewDidAppear(); appeared() }
  #endif

  private func trouble(_ e: Error) { show(Avviso(text: e.localizedDescription, button: say("Chiudi", "Close")) { [weak self] in self?.cancel() }, height: 300) }

  /** L'elenco del riempimento con la voce nuova o cambiata. Se non riesce non e' grave: l'arrivo c'e' gia' e Safe lo riscrive quando si apre. */
  private func remember(_ list: [Credenziale], _ c: Credenziale, then: @escaping () -> Void) {
    // si aspetta che il sistema la conosca, ma non piu' di due secondi: il sito non deve restare appeso
    var over = false
    let end = { DispatchQueue.main.async { if !over { over = true; then() } } }
    do { try Riempimento.update(list.filter { $0.id != c.id } + [c], done: end) } catch { Self.log.error("elenco non aggiornato: \((error as NSError).domain, privacy: .public) \((error as NSError).code, privacy: .public)"); end() }
    DispatchQueue.main.asyncAfter(deadline: .now() + 2, execute: end)
  }

  private func choose(_ list: [Credenziale], hosts: [String], rp: String? = nil, refused: Bool = false, keys: [Trovata] = [], use: @escaping (Chiave) -> Void = { _ in }) {
    show(Scelta(list: list.filter { !$0.password.isEmpty || !$0.username.isEmpty && ($0.passkeys ?? []).isEmpty }, hosts: hosts, rp: rp, refused: refused, keys: keys, use: use, pick: { [weak self] c in self?.fill(c) }, cancel: { [weak self] in self?.cancel() }))
  }

  private func fill(_ c: Credenziale) {
    extensionContext.completeRequest(withSelectedCredential: ASPasswordCredential(user: c.username, password: c.password), completionHandler: nil)
  }

  private func cancel() { fail(.userCanceled) }
  private func fail(_ c: ASExtensionError.Code) { extensionContext.cancelRequest(withError: NSError(domain: ASExtensionErrorDomain, code: c.rawValue)) }

  private func show<V: View>(_ v: V, height: CGFloat = 460) {
    #if os(iOS)
    children.forEach { $0.willMove(toParent: nil); $0.view.removeFromSuperview(); $0.removeFromParent() }
    let h = UIHostingController(rootView: v)
    addChild(h); h.view.frame = view.bounds; h.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    view.backgroundColor = UIColor(red: 0.039, green: 0.043, blue: 0.043, alpha: 1)
    view.addSubview(h.view); h.didMove(toParent: self)
    #else
    view.subviews.forEach { $0.removeFromSuperview() }
    preferredContentSize = NSSize(width: 400, height: height)
    let h = NSHostingView(rootView: v)
    h.frame = view.bounds; h.autoresizingMask = [.width, .height]
    view.addSubview(h)
    #endif
  }
}
