// La prima apertura: dove vive il caveau. Tre strade, una frase ciascuna.
import SwiftUI

struct SetupView: View {
  @EnvironmentObject var host: Host
  @State private var pick: Int? = nil
  @State private var address = ""
  @State private var error = ""
  @State private var busy = false
  @State private var folder = false

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 24) {
        Image("Logo").resizable().frame(width: 64, height: 64).clipShape(RoundedRectangle(cornerRadius: 15, style: .continuous))
        VStack(alignment: .leading, spacing: 6) {
          Text(say("Dove vive il tuo caveau?", "Where does your vault live?")).font(.largeTitle.weight(.semibold)).foregroundStyle(ink).fixedSize(horizontal: false, vertical: true)
          Text(say("Puoi cambiarlo in seguito dalle impostazioni.", "You can change this later in the settings.")).font(.callout).foregroundStyle(muted)
        }
        VStack(spacing: 12) {
          option(0, say("Solo su questo iPhone", "Only on this iPhone"), say("Il caveau resta qui, cifrato. Nessun server e nessun account: bastano la password e, se vuoi, \(Biometria.name).", "The vault stays here, encrypted. No server and no account: all you need is your password and, if you like, \(Biometria.name)."), "lock.iphone")
          option(1, say("Con una cartella", "With a folder"), say("Scegli una cartella di iCloud Drive, Google Drive o Dropbox: porta il caveau sui tuoi altri dispositivi. Dentro ci sono solo dati cifrati.", "Choose a folder in iCloud Drive, Google Drive or Dropbox: it takes the vault to your other devices. It only holds encrypted data."), "folder")
          option(2, say("Con il tuo server Safe", "With your Safe server"), say("Per famiglie e gruppi: condivisione e più persone. Il codice che legge le password resta quello dell'app.", "For families and teams: sharing and several people. The code that reads your passwords is still the app's own."), "server.rack")
        }
        if pick == 2 {
          VStack(spacing: 10) {
            TextField("", text: $address, prompt: Text(say("https://safe.casa.it", "https://safe.example.com")).foregroundStyle(muted.opacity(0.6)))
              .textContentType(.URL).keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled().submitLabel(.go).onSubmit(connect)
              .font(.system(.body, design: .monospaced)).padding(.horizontal, 14).frame(minHeight: 48)
              .background(RoundedRectangle(cornerRadius: 12, style: .continuous).fill(Color.black.opacity(0.4))).overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).stroke(line)).foregroundStyle(ink)
            Button(action: connect) { Text(busy ? say("Controllo…", "Checking…") : say("Collega", "Connect")).frame(maxWidth: .infinity) }.buttonStyle(Primary()).disabled(busy || address.isEmpty)
          }
        }
        if !error.isEmpty { Text(error).font(.callout).foregroundStyle(Color(red: 1, green: 0.55, blue: 0.5)) }
        Text(say("Safe è open source (AGPL). Le chiavi nascono sui tuoi dispositivi e non ne escono mai in chiaro.", "Safe is open source (AGPL). Keys are created on your devices and never leave them unencrypted.")).font(.footnote).foregroundStyle(muted.opacity(0.8))
      }
      .padding(.horizontal, 24).padding(.vertical, 40).frame(maxWidth: 560).frame(maxWidth: .infinity)
    }
    .scrollIndicators(.hidden)
    .fileImporter(isPresented: $folder, allowedContentTypes: [.folder]) { r in
      if case .success(let u) = r { host.choose(.locale, folder: u, server: nil) } else { pick = nil }
    }
  }

  private func option(_ i: Int, _ title: String, _ text: String, _ icon: String) -> some View {
    Button { choose(i) } label: {
      HStack(alignment: .top, spacing: 14) {
        Image(systemName: icon).font(.title3).foregroundStyle(ink).frame(width: 30, height: 30)
        VStack(alignment: .leading, spacing: 4) {
          Text(title).font(.headline).foregroundStyle(ink)
          Text(text).font(.subheadline).foregroundStyle(muted).fixedSize(horizontal: false, vertical: true).multilineTextAlignment(.leading)
        }
        Spacer(minLength: 0)
        Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(muted).padding(.top, 6)
      }
      .padding(16).frame(maxWidth: .infinity, alignment: .leading)
      .background(RoundedRectangle(cornerRadius: 16, style: .continuous).fill(pick == i ? Color.white.opacity(0.07) : card))
      .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).stroke(pick == i ? Color.white.opacity(0.22) : line))
      .contentShape(Rectangle())
    }.buttonStyle(.plain)
  }

  private func choose(_ i: Int) {
    error = ""; pick = i
    if i == 0 { host.choose(.locale, folder: nil, server: nil) }
    if i == 1 { folder = true }
  }

  /** Il server deve rispondere come un Safe: niente indirizzi a caso. */
  private func connect() {
    var a = address.trimmingCharacters(in: .whitespacesAndNewlines); if !a.contains("://") { a = "https://" + a }
    guard let u = URL(string: a), let h = u.host, u.scheme == "https" else { error = say("Serve un indirizzo https, come https://safe.casa.it", "An https address is needed, such as https://safe.example.com"); return }
    let base = URL(string: "https://\(h)\(u.port.map { ":\($0)" } ?? "")")!
    busy = true; error = ""
    var r = URLRequest(url: base.appendingPathComponent("api/stato")); r.timeoutInterval = 10
    URLSession.shared.dataTask(with: r) { d, _, e in
      let ok = d.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }?["version"] != nil
      DispatchQueue.main.async {
        busy = false
        if ok { host.choose(.server, folder: nil, server: base) } else { error = e.map { say("Il server non risponde: ", "The server is not responding: ") + $0.localizedDescription } ?? say("A quell'indirizzo non c'è un server Safe.", "There is no Safe server at that address.") }
      }
    }.resume()
  }
}
