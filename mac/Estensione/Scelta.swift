// La finestra dell'estensione: dopo il volto o l'impronta, le voci suggerite per il sito o l'app e la ricerca fra tutte.
// Uguale su Mac, iPhone e iPad; i colori sono quelli dell'app (fondo scuro).
import LocalAuthentication
import SwiftUI
#if os(macOS)
import AppKit
import LocalAuthenticationEmbeddedUI
#else
import UIKit
#endif

/** I colori dell'app, gli stessi in tutte le finestre dell'estensione. */
enum Tinta {
  static let bg = Color(red: 0.039, green: 0.043, blue: 0.043)
  static let surface = Color(red: 0.086, green: 0.094, blue: 0.094)
  static let ink = Color(red: 0.925, green: 0.933, blue: 0.929)
  static let muted = Color(red: 0.608, green: 0.631, blue: 0.627)
}

/** L'intestazione di ogni finestra: il sito (la sua iniziale), cosa si sta facendo e per quale account. */
struct Testata: View {
  let title: String
  let site: String
  var user: String = ""
  /** L'iniziale del sito: "hippo.esempio.it" -> H; se davanti c'e' un nome di servizio, quella del dominio: "accounts.google.com" -> G. */
  private var mark: String {
    let generic: Set<Substring> = ["accounts", "account", "accedi", "app", "auth", "id", "login", "m", "secure", "signin", "sso"], first = site.split(separator: ".").first ?? ""
    return ((generic.contains(first) ? Riempimento.base(site) : site).first).map { String($0).uppercased() } ?? ""
  }
  var body: some View {
    HStack(spacing: 14) {
      if mark.isEmpty { Marchio(size: 48) } else { Text(mark).font(.system(size: 22, weight: .semibold))
        .foregroundStyle(Tinta.ink).frame(width: 48, height: 48)
        .background(RoundedRectangle(cornerRadius: 13, style: .continuous).fill(LinearGradient(colors: [Color.white.opacity(0.16), Color.white.opacity(0.06)], startPoint: .top, endPoint: .bottom)))
        .overlay(RoundedRectangle(cornerRadius: 13, style: .continuous).strokeBorder(Color.white.opacity(0.12)))
        .accessibilityHidden(true) }
      VStack(alignment: .leading, spacing: 3) {
        Text(title).font(.title3.weight(.semibold)).foregroundStyle(Tinta.ink)
        if !site.isEmpty { Text(site).font(.callout).foregroundStyle(Tinta.muted).lineLimit(1).truncationMode(.middle) }
        if !user.isEmpty { Text(user).font(.callout).foregroundStyle(Tinta.muted).lineLimit(1).truncationMode(.middle) }
      }
      Spacer(minLength: 0)
      if !mark.isEmpty { Marchio(size: 40) }
    }
  }
}

/** L'icona di Safe: chi guarda sa subito quale app sta chiedendo. E' safe.png, messa nell'estensione dalla build. */
struct Marchio: View {
  let size: CGFloat
  #if os(macOS)
  private static let icon: Image? = Bundle.main.url(forResource: "safe", withExtension: "png").flatMap { NSImage(contentsOf: $0) }.map { Image(nsImage: $0) }
  #else
  private static let icon: Image? = Bundle.main.url(forResource: "safe", withExtension: "png").flatMap { UIImage(contentsOfFile: $0.path) }.map { Image(uiImage: $0) }
  #endif
  var body: some View {
    if let i = Self.icon { i.resizable().interpolation(.high).scaleEffect(1.12).frame(width: size, height: size)
      .background(LinearGradient(colors: [Color(white: 0.17), Color(white: 0.07)], startPoint: .top, endPoint: .bottom))
      .clipShape(RoundedRectangle(cornerRadius: size * 0.26, style: .continuous))
      .overlay(RoundedRectangle(cornerRadius: size * 0.26, style: .continuous).strokeBorder(Color.white.opacity(0.22))).accessibilityLabel("Safe") }
  }
}

/** Mentre si aspetta l'impronta o il volto: una cosa sola da fare. Su Mac l'impronta si chiede qui dentro, senza un'altra finestra sopra. */
struct Attesa: View {
  let title: String
  let site: String
  let user: String
  let context: LAContext
  let cancel: () -> Void
  var body: some View {
    VStack(spacing: 0) {
      Testata(title: title, site: site, user: user)
      Spacer(minLength: 16)
      VStack(spacing: 14) {
        #if os(macOS)
        // il simbolo del sistema ha solo misure fisse (.regular: 64 punti) e ignora la cornice: piu' grande finiva sotto il testo
        Impronta(context: context).frame(width: 64, height: 64).padding(20)
          .background(Circle().fill(Tinta.surface)).overlay(Circle().strokeBorder(Color.white.opacity(0.08)))
        Text(say("Tocca il sensore per continuare", "Touch the sensor to continue")).font(.callout).foregroundStyle(Tinta.muted)
        #else
        Image(systemName: context.biometryType == .touchID ? "touchid" : "faceid").font(.system(size: 52, weight: .light)).foregroundStyle(Tinta.ink)
        #endif
      }
      Spacer(minLength: 16)
      Button(action: cancel) { Text(say("Annulla", "Cancel")).font(.body.weight(.medium)).frame(maxWidth: .infinity).padding(10).contentShape(Rectangle()) }
        .buttonStyle(.plain).foregroundStyle(Tinta.ink).background(RoundedRectangle(cornerRadius: 12, style: .continuous).fill(Tinta.surface))
        .keyboardShortcut(.cancelAction)
    }
    .padding(22)
    .frame(minWidth: 340, maxWidth: .infinity, minHeight: 280, maxHeight: .infinity)
    .background(Tinta.bg)
    .preferredColorScheme(.dark)
  }
}
#if os(macOS)
private struct Impronta: NSViewRepresentable {
  let context: LAContext
  func makeNSView(context c: Context) -> LAAuthenticationView { LAAuthenticationView(context: context, controlSize: .regular) }
  func updateNSView(_ v: LAAuthenticationView, context: Context) {}
}
#endif

/** Una passkey del sito, con il nome della voce che la tiene. */
struct Trovata: Identifiable {
  let title: String
  let passkey: Chiave
  var id: String { passkey.id }
}

struct Scelta: View {
  let list: [Credenziale]
  let hosts: [String]
  /** Il sito che chiede (anche) una passkey. */
  let rp: String?
  /** Safe ha una passkey di quel sito, ma il sito in questa richiesta non la accetta. */
  let refused: Bool
  let keys: [Trovata]
  let use: (Chiave) -> Void
  let pick: (Credenziale) -> Void
  let cancel: () -> Void
  @State private var query = ""
  /** Una voce di un altro sito: prima di darla si chiede. */
  @State private var other: Credenziale?

  private var suggested: [Credenziale] { list.filter { Riempimento.matches($0, hosts: hosts) } }
  private var results: [Credenziale] {
    let q = query.trimmingCharacters(in: .whitespaces).lowercased()
    guard !q.isEmpty else { return [] }
    return list.filter { c in c.title.lowercased().contains(q) || c.username.lowercased().contains(q) || c.sites.contains { $0.lowercased().contains(q) } }.prefix(50).map { $0 }
  }

  var body: some View {
    VStack(alignment: .leading, spacing: 16) {
      HStack(spacing: 14) {
        Testata(title: say("Accedi", "Sign in"), site: (hosts.first ?? rp ?? "").replacingOccurrences(of: "http://", with: ""))
        Button(say("Annulla", "Cancel"), action: cancel).buttonStyle(.plain).foregroundStyle(Tinta.muted)
      }
      TextField(say("Cerca fra tutte le voci", "Search all items"), text: $query)
        .textFieldStyle(.plain).padding(12).foregroundStyle(Tinta.ink)
        .background(RoundedRectangle(cornerRadius: 12).fill(Tinta.surface))
        .autocorrectionDisabled()
      ScrollView {
        LazyVStack(alignment: .leading, spacing: 8) {
          if query.trimmingCharacters(in: .whitespaces).isEmpty {
            if !keys.isEmpty { header("Passkey"); ForEach(keys) { k in Riga(title: k.title.isEmpty ? k.passkey.rpId : k.title, detail: k.passkey.name) { use(k.passkey) } } }
            if !keys.isEmpty && suggested.isEmpty {
              EmptyView()
            } else if list.isEmpty {
              note(say("L'elenco è vuoto. Apri Safe e sblocca il caveau per aggiornarlo.", "The list is empty. Open Safe and unlock your vault to update it."))
            } else if suggested.isEmpty, let rp {
              note(refused ? say("Safe ha una passkey per \(rp), ma non è fra quelle chieste adesso. Se l'hai appena creata, apri e sblocca Safe e riprova; altrimenti usa un altro metodo.", "Safe has a passkey for \(rp), but it is not among the ones requested now. If you just created it, open and unlock Safe and try again; otherwise use another method.")
                : say("In Safe non c'è ancora una passkey per \(rp). Si crea dalle impostazioni di sicurezza del sito, scegliendo Safe.", "Safe has no passkey for \(rp) yet. Create one in the site's security settings and choose Safe."))
            } else if suggested.isEmpty {
              note(say("Nessuna voce per questo sito. Cercala qui sopra.", "No items for this site. Search above."))
            } else {
              header(say("Suggerite", "Suggested")); ForEach(suggested) { row($0) }
            }
          } else if results.isEmpty {
            note(say("Nessuna voce trovata.", "No items found."))
          } else {
            header(say("Risultati", "Results")); ForEach(results) { row($0) }
          }
        }
      }
      .scrollIndicators(.hidden)
    }
    .padding(20)
    .frame(minWidth: 360, minHeight: 420)
    .background(Tinta.bg)
    .preferredColorScheme(.dark)
    .alert(say("Questa voce non è di questo sito", "This item is not for this site"), isPresented: Binding(get: { other != nil }, set: { if !$0 { other = nil } }), presenting: other) { c in
      Button(say("Annulla", "Cancel"), role: .cancel) {}
      Button(say("Riempi lo stesso", "Fill anyway"), role: .destructive) { pick(c) }
    } message: { c in
      let site = c.sites.first ?? say("nessun sito", "no site"), here = hosts.first ?? say("un'app", "an app")
      Text(say("\"\(c.title)\" è per \(site), ma la password andrebbe a \(here). Se non sei sicuro, potrebbe essere una truffa.", "\"\(c.title)\" is for \(site), but the password would go to \(here). If you are not sure, it could be a scam."))
    }
  }

  private func header(_ s: String) -> some View {
    Text(s.uppercased()).font(.caption.weight(.semibold)).tracking(1).foregroundStyle(Tinta.muted).padding(.leading, 4).padding(.top, 4)
  }
  private func note(_ s: String) -> some View { Text(s).font(.callout).foregroundStyle(Tinta.muted).padding(.top, 8) }
  private func row(_ c: Credenziale) -> some View {
    Riga(title: c.title.isEmpty ? (c.sites.first ?? "Safe") : c.title, detail: c.username) { if Riempimento.matches(c, hosts: hosts) { pick(c) } else { other = c } }
  }
}

/** Una riga da toccare: nome e nome utente; con `on` fa parte di una scelta e mostra se e' quella. */
struct Riga: View {
  let title: String
  let detail: String
  var on: Bool? = nil
  let action: () -> Void
  var body: some View {
    Button(action: action) {
      HStack(spacing: 12) {
        VStack(alignment: .leading, spacing: 3) {
          Text(title).font(.body.weight(.semibold)).foregroundStyle(Tinta.ink).lineLimit(1)
          if !detail.isEmpty { Text(detail).font(.callout).foregroundStyle(Tinta.muted).lineLimit(1) }
        }
        Spacer(minLength: 0)
        if let on { Image(systemName: on ? "checkmark.circle.fill" : "circle").font(.title3).foregroundStyle(on ? Tinta.ink : Tinta.muted) }
      }
      .frame(maxWidth: .infinity, alignment: .leading).padding(14)
      .background(RoundedRectangle(cornerRadius: 14).fill(Tinta.surface))
      .contentShape(Rectangle())
    }
    .buttonStyle(.plain).accessibilityAddTraits(on == true ? .isSelected : [])
  }
}

/** Una passkey o una password nuova: per quale sito e utente, e in quale voce va (una di quelle del sito, o una nuova). */
struct Salva: View {
  let title: String
  let site: String
  let username: String
  let options: [Credenziale]
  @State var selected: String?
  let cancel: () -> Void
  let save: (Credenziale?) -> Void
  @State private var done = false

  var body: some View {
    VStack(alignment: .leading, spacing: 16) {
      Testata(title: title, site: site, user: username)
      ScrollView {
        VStack(alignment: .leading, spacing: 8) {
          if !options.isEmpty {
            ForEach(options) { c in Riga(title: say("Aggiorna \"\(c.title)\"", "Update \"\(c.title)\""), detail: c.username, on: selected == c.id) { selected = c.id } }
            Riga(title: say("Crea una voce nuova", "Create a new item"), detail: "", on: selected == nil) { selected = nil }
          }
          Text(say("Entra nel caveau la prossima volta che apri Safe. Per accedere da questo dispositivo vale da subito.", "It enters your vault the next time you open Safe. To sign in on this device it works right away."))
            .font(.footnote).foregroundStyle(Tinta.muted).fixedSize(horizontal: false, vertical: true).padding(.top, 4)
        }
      }
      .scrollIndicators(.hidden)
      HStack(spacing: 10) {
        Button(action: cancel) { Text(say("Non salvare", "Don't save")).font(.body.weight(.semibold)).frame(maxWidth: .infinity).padding(12) }
          .foregroundStyle(Tinta.ink).background(RoundedRectangle(cornerRadius: 12).fill(Tinta.surface))
        Button { done = true; save(options.first { $0.id == selected }) } label: { Text(say("Salva", "Save")).font(.body.weight(.semibold)).frame(maxWidth: .infinity).padding(12) }
          .foregroundStyle(Tinta.bg).background(RoundedRectangle(cornerRadius: 12).fill(Tinta.ink))
      }
      .buttonStyle(.plain).disabled(done)
    }
    .padding(20)
    .frame(minWidth: 360, minHeight: 300)
    .background(Tinta.bg)
    .preferredColorScheme(.dark)
  }
}

/** Un messaggio (manca l'elenco, impronte cambiate, configurazione) con un pulsante; con `close` anche Annulla in alto. */
struct Avviso: View {
  let text: String
  let button: String
  let done: () -> Void
  var close: (() -> Void)? = nil
  var body: some View {
    VStack(alignment: .leading, spacing: 16) {
      HStack(spacing: 14) {
        Testata(title: "Safe", site: "")
        if let close { Button(say("Annulla", "Cancel"), action: close).buttonStyle(.plain).foregroundStyle(Tinta.muted) }
      }
      Text(text).font(.body).foregroundStyle(Tinta.muted).fixedSize(horizontal: false, vertical: true)
      Spacer(minLength: 0)
      Button(action: done) { Text(button).font(.body.weight(.semibold)).frame(maxWidth: .infinity).padding(12) }
        .buttonStyle(.plain).foregroundStyle(Tinta.ink)
        .background(RoundedRectangle(cornerRadius: 12).fill(Tinta.surface))
    }
    .padding(20)
    .frame(minWidth: 360, minHeight: 220, maxHeight: .infinity, alignment: .top)
    .background(Tinta.bg)
    .preferredColorScheme(.dark)
  }
}
