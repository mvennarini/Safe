// La finestra dell'estensione: dopo il volto o l'impronta, le voci suggerite per il sito o l'app e la ricerca fra tutte.
// Uguale su Mac, iPhone e iPad; i colori sono quelli dell'app (fondo scuro).
import SwiftUI

/** I colori dell'app, gli stessi in tutte le finestre dell'estensione. */
enum Tinta {
  static let bg = Color(red: 0.039, green: 0.043, blue: 0.043)
  static let surface = Color(red: 0.086, green: 0.094, blue: 0.094)
  static let ink = Color(red: 0.925, green: 0.933, blue: 0.929)
  static let muted = Color(red: 0.608, green: 0.631, blue: 0.627)
}

/** Una passkey del sito, con il nome della voce che la tiene. */
struct Trovata: Identifiable {
  let title: String
  let passkey: Chiave
  var id: String { passkey.id }
}

struct Scelta: View {
  let list: [Credenziale]
  let hosts: [String]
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
      HStack {
        VStack(alignment: .leading, spacing: 4) {
          Text("Safe").font(.system(size: 24, weight: .bold)).foregroundStyle(Tinta.ink)
          if let h = hosts.first { Text(say("Accesso a \(h)", "Sign in to \(h)")).font(.subheadline).foregroundStyle(Tinta.muted) }
        }
        Spacer()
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
      VStack(alignment: .leading, spacing: 6) {
        Text(title).font(.system(size: 24, weight: .bold)).foregroundStyle(Tinta.ink)
        Text(username.isEmpty ? site : "\(site) · \(username)").font(.callout).foregroundStyle(Tinta.muted).lineLimit(2)
      }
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
      HStack {
        Text("Safe").font(.system(size: 24, weight: .bold)).foregroundStyle(Tinta.ink)
        Spacer()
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
