// L'estensione "Riempimento" di Safe: il sistema la chiama quando un sito o un'app chiede una password e tu scegli Safe
// (sopra la tastiera su iPhone e iPad, nel campo su Mac). Non riempie mai da sola: prima il volto o l'impronta, poi la voce
// che scegli tu. Lo stesso file per Mac e per iPhone.
import AuthenticationServices
import SwiftUI
#if os(iOS)
import UIKit
#else
import AppKit
#endif

final class Fornitore: ASCredentialProviderViewController {
  #if os(macOS)
  override func loadView() { view = NSView(frame: NSRect(x: 0, y: 0, width: 420, height: 520)); preferredContentSize = view.frame.size }
  #endif

  /** Le voci per i siti chiesti (o per l'app, che iOS descrive con il suo sito associato). */
  override func prepareCredentialList(for serviceIdentifiers: [ASCredentialServiceIdentifier]) {
    let hosts = serviceIdentifiers.compactMap(Riempimento.host)
    unlock { [weak self] list in self?.choose(list, hosts: hosts) }
  }

  /** Un suggerimento toccato sopra la tastiera: senza volto o impronta la password non esce, quindi serve la finestra. */
  override func provideCredentialWithoutUserInteraction(for credentialIdentity: ASPasswordCredentialIdentity) {
    extensionContext.cancelRequest(withError: NSError(domain: ASExtensionErrorDomain, code: ASExtensionError.userInteractionRequired.rawValue))
  }

  override func prepareInterfaceToProvideCredential(for credentialIdentity: ASPasswordCredentialIdentity) {
    let hosts = [Riempimento.host(credentialIdentity.serviceIdentifier)].compactMap { $0 }
    unlock { [weak self] list in
      if let c = list.first(where: { $0.id == credentialIdentity.recordIdentifier }) { self?.fill(c) } else { self?.choose(list, hosts: hosts) }
    }
  }

  /** Appena scelta Safe nelle impostazioni. */
  override func prepareInterfaceForExtensionConfiguration() {
    show(Avviso(text: say("Safe è pronta per riempire le password. Apri Safe e sblocca il caveau: l'elenco si aggiorna da solo ogni volta che lo apri.", "Safe is ready to fill your passwords. Open Safe and unlock your vault: the list updates itself every time you open it."),
                button: say("Fatto", "Done")) { [weak self] in self?.extensionContext.completeExtensionConfigurationRequest() })
  }

  // ---------- ----------

  private func unlock(_ then: @escaping ([Credenziale]) -> Void) {
    Riempimento.open(reason: say("riempire la password con Safe", "fill your password with Safe")) { [weak self] r in
      switch r {
      case .success(let list): then(list)
      case .failure(let e):
        if e.localizedDescription == "SAFE_ANNULLATO" { self?.cancel(); return }
        self?.show(Avviso(text: e.localizedDescription, button: say("Chiudi", "Close")) { self?.cancel() })
      }
    }
  }

  private func choose(_ list: [Credenziale], hosts: [String]) {
    show(Scelta(list: list, hosts: hosts, pick: { [weak self] c in self?.fill(c) }, cancel: { [weak self] in self?.cancel() }))
  }

  private func fill(_ c: Credenziale) {
    extensionContext.completeRequest(withSelectedCredential: ASPasswordCredential(user: c.username, password: c.password), completionHandler: nil)
  }

  private func cancel() {
    extensionContext.cancelRequest(withError: NSError(domain: ASExtensionErrorDomain, code: ASExtensionError.userCanceled.rawValue))
  }

  private func show<V: View>(_ v: V) {
    #if os(iOS)
    children.forEach { $0.willMove(toParent: nil); $0.view.removeFromSuperview(); $0.removeFromParent() }
    let h = UIHostingController(rootView: v)
    addChild(h); h.view.frame = view.bounds; h.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    view.backgroundColor = UIColor(red: 0.039, green: 0.043, blue: 0.043, alpha: 1)
    view.addSubview(h.view); h.didMove(toParent: self)
    #else
    view.subviews.forEach { $0.removeFromSuperview() }
    let h = NSHostingView(rootView: v)
    h.frame = view.bounds; h.autoresizingMask = [.width, .height]
    view.addSubview(h)
    #endif
  }
}
