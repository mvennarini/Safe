// La finestra dell'estensione: dopo il volto o l'impronta, le voci suggerite per il sito o l'app e la ricerca fra tutte.
// Uguale su Mac, iPhone e iPad; i colori sono quelli dell'app (fondo scuro).
import SwiftUI

struct Scelta: View {
  let list: [Credenziale]
  let hosts: [String]
  let pick: (Credenziale) -> Void
  let cancel: () -> Void
  @State private var query = ""
  /** Una voce di un altro sito: prima di darla si chiede. */
  @State private var other: Credenziale?

  private static let bg = Color(red: 0.039, green: 0.043, blue: 0.043)
  private static let surface = Color(red: 0.086, green: 0.094, blue: 0.094)
  private static let ink = Color(red: 0.925, green: 0.933, blue: 0.929)
  private static let muted = Color(red: 0.608, green: 0.631, blue: 0.627)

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
          Text("Safe").font(.system(size: 24, weight: .bold)).foregroundStyle(Self.ink)
          if let h = hosts.first { Text(say("Accesso a \(h)", "Sign in to \(h)")).font(.subheadline).foregroundStyle(Self.muted) }
        }
        Spacer()
        Button(say("Annulla", "Cancel"), action: cancel).buttonStyle(.plain).foregroundStyle(Self.muted)
      }
      TextField(say("Cerca fra tutte le voci", "Search all items"), text: $query)
        .textFieldStyle(.plain).padding(12).foregroundStyle(Self.ink)
        .background(RoundedRectangle(cornerRadius: 12).fill(Self.surface))
        .autocorrectionDisabled()
      ScrollView {
        LazyVStack(alignment: .leading, spacing: 8) {
          if query.trimmingCharacters(in: .whitespaces).isEmpty {
            if list.isEmpty {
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
    .background(Self.bg)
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
    Text(s.uppercased()).font(.caption.weight(.semibold)).tracking(1).foregroundStyle(Self.muted).padding(.leading, 4).padding(.top, 4)
  }
  private func note(_ s: String) -> some View { Text(s).font(.callout).foregroundStyle(Self.muted).padding(.top, 8) }
  private func row(_ c: Credenziale) -> some View {
    Button { if Riempimento.matches(c, hosts: hosts) { pick(c) } else { other = c } } label: {
      VStack(alignment: .leading, spacing: 3) {
        Text(c.title.isEmpty ? (c.sites.first ?? "Safe") : c.title).font(.body.weight(.semibold)).foregroundStyle(Self.ink).lineLimit(1)
        if !c.username.isEmpty { Text(c.username).font(.callout).foregroundStyle(Self.muted).lineLimit(1) }
      }
      .frame(maxWidth: .infinity, alignment: .leading).padding(14)
      .background(RoundedRectangle(cornerRadius: 14).fill(Self.surface))
      .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
  }
}

/** Un messaggio (manca l'elenco, impronte cambiate, configurazione) con un solo pulsante. */
struct Avviso: View {
  let text: String
  let button: String
  let done: () -> Void
  var body: some View {
    VStack(alignment: .leading, spacing: 16) {
      Text("Safe").font(.system(size: 24, weight: .bold)).foregroundStyle(Color(red: 0.925, green: 0.933, blue: 0.929))
      Text(text).font(.body).foregroundStyle(Color(red: 0.608, green: 0.631, blue: 0.627)).fixedSize(horizontal: false, vertical: true)
      Spacer(minLength: 0)
      Button(action: done) { Text(button).font(.body.weight(.semibold)).frame(maxWidth: .infinity).padding(12) }
        .buttonStyle(.plain).foregroundStyle(Color(red: 0.925, green: 0.933, blue: 0.929))
        .background(RoundedRectangle(cornerRadius: 12).fill(Color(red: 0.086, green: 0.094, blue: 0.094)))
    }
    .padding(20)
    .frame(minWidth: 360, minHeight: 220, maxHeight: .infinity, alignment: .top)
    .background(Color(red: 0.039, green: 0.043, blue: 0.043))
    .preferredColorScheme(.dark)
  }
}
