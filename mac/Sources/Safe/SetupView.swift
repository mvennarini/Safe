// La prima apertura: dove vive il caveau. Tre strade, una frase ciascuna.
import AppKit
import SwiftUI

private let ink = Color(white: 0.93), muted = Color(white: 0.6), line = Color.white.opacity(0.09), card = Color.white.opacity(0.035)

struct StartingView: View {
  var body: some View {
    ZStack { Color(nsColor: AppDelegate.background).ignoresSafeArea(); ProgressView().controlSize(.small).tint(muted) }
  }
}

struct SetupView: View {
  let done: (Mode, String?, URL?) -> Void
  @State private var pick: Int? = nil
  @State private var address = ""
  @State private var error = ""
  @State private var busy = false

  var body: some View {
    ZStack {
      Color(nsColor: AppDelegate.background).ignoresSafeArea()
      VStack(alignment: .leading, spacing: 28) {
        HStack(spacing: 14) {
          Image(nsImage: NSApp.applicationIconImage).resizable().frame(width: 56, height: 56)
          VStack(alignment: .leading, spacing: 4) {
            Text(say("Dove vive il tuo caveau?", "Where does your vault live?")).font(.system(size: 26, weight: .semibold)).foregroundStyle(ink)
            Text(say("Puoi cambiarlo in seguito dal menu Safe.", "You can change this later from the Safe menu.")).font(.system(size: 13)).foregroundStyle(muted)
          }
        }
        VStack(spacing: 12) {
          option(0, say("Solo su questo Mac", "Only on this Mac"), say("Il caveau resta qui, cifrato. Nessun server e nessun account: bastano la password e, se vuoi, Touch ID.", "The vault stays here, encrypted. No server and no account: all you need is your password and, if you like, Touch ID."), "lock.laptopcomputer")
          option(1, say("Su più Mac, con una cartella", "On several Macs, with a folder"), say("Scegli una cartella di iCloud Drive, Google Drive o Dropbox: porta il caveau sugli altri tuoi Mac. Dentro ci sono solo dati cifrati.", "Choose a folder in iCloud Drive, Google Drive or Dropbox: it takes the vault to your other Macs. It only holds encrypted data."), "folder")
          option(2, say("Con il tuo server Safe", "With your Safe server"), say("Per famiglie e gruppi: condivisione, più persone, telefono. Il codice che legge le password resta quello firmato dell'app.", "For families and teams: sharing, several people, phone. The code that reads your passwords is still the app's signed code."), "server.rack")
        }
        if pick == 2 {
          HStack(spacing: 10) {
            TextField(say("https://safe.casa.it", "https://safe.example.com"), text: $address).textFieldStyle(.plain).font(.system(size: 14, design: .monospaced)).padding(.horizontal, 12).padding(.vertical, 9)
              .background(RoundedRectangle(cornerRadius: 9).fill(Color.black.opacity(0.35))).overlay(RoundedRectangle(cornerRadius: 9).stroke(line)).foregroundStyle(ink).onSubmit(connect)
            Button(action: connect) { Text(busy ? say("Controllo…", "Checking…") : say("Collega", "Connect")).frame(minWidth: 80) }.buttonStyle(Primary()).disabled(busy || address.isEmpty)
          }
        }
        if !error.isEmpty { Text(error).font(.system(size: 13)).foregroundStyle(Color(red: 1, green: 0.55, blue: 0.5)) }
        Text(say("Safe è open source (AGPL). Le chiavi nascono sui tuoi dispositivi e non ne escono mai in chiaro.", "Safe is open source (AGPL). Keys are created on your devices and never leave them unencrypted.")).font(.system(size: 12)).foregroundStyle(muted.opacity(0.8))
      }
      .frame(maxWidth: 560).padding(40)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
  }

  private func option(_ i: Int, _ title: String, _ text: String, _ icon: String) -> some View {
    Button { choose(i) } label: {
      HStack(alignment: .top, spacing: 14) {
        Image(systemName: icon).font(.system(size: 18, weight: .regular)).foregroundStyle(ink).frame(width: 28, height: 28)
        VStack(alignment: .leading, spacing: 4) {
          Text(title).font(.system(size: 15, weight: .semibold)).foregroundStyle(ink)
          Text(text).font(.system(size: 13)).foregroundStyle(muted).fixedSize(horizontal: false, vertical: true).multilineTextAlignment(.leading)
        }
        Spacer(minLength: 0)
        Image(systemName: "chevron.right").font(.system(size: 12, weight: .semibold)).foregroundStyle(muted).padding(.top, 6)
      }
      .padding(16).frame(maxWidth: .infinity, alignment: .leading)
      .background(RoundedRectangle(cornerRadius: 14).fill(pick == i ? Color.white.opacity(0.07) : card))
      .overlay(RoundedRectangle(cornerRadius: 14).stroke(pick == i ? Color.white.opacity(0.22) : line))
      .contentShape(Rectangle())
    }.buttonStyle(.plain)
  }

  private func choose(_ i: Int) {
    error = ""; pick = i
    if i == 0 { done(.locale, nil, nil) }
    if i == 1 {
      let p = NSOpenPanel(); p.canChooseDirectories = true; p.canChooseFiles = false; p.canCreateDirectories = true; p.prompt = say("Usa questa cartella", "Use this folder")
      p.message = say("Scegli la cartella dove tenere il caveau cifrato. Se un altro tuo Mac la usa già, scegli la stessa.", "Choose the folder where the encrypted vault will be kept. If another of your Macs already uses one, choose the same.")
      let icloud = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Mobile Documents/com~apple~CloudDocs")
      if FileManager.default.fileExists(atPath: icloud.path) { p.directoryURL = icloud }
      if p.runModal() == .OK, let u = p.url { done(.locale, u.path, nil) } else { pick = nil }
    }
  }

  /** Il server deve rispondere come un Safe: niente indirizzi a caso. */
  private func connect() {
    var a = address.trimmingCharacters(in: .whitespacesAndNewlines); if !a.contains("://") { a = "https://" + a }
    guard let u = URL(string: a), let host = u.host, u.scheme == "https" || host == "localhost" || host == "127.0.0.1" else { error = say("Serve un indirizzo https, come https://safe.casa.it", "An https address is needed, such as https://safe.example.com"); return }
    let base = URL(string: "\(u.scheme!)://\(host)\(u.port.map { ":\($0)" } ?? "")")!
    busy = true; error = ""
    var r = URLRequest(url: base.appendingPathComponent("api/stato")); r.timeoutInterval = 10
    URLSession.shared.dataTask(with: r) { d, _, e in
      let ok = d.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }?["version"] != nil
      DispatchQueue.main.async {
        busy = false
        if ok { done(.server, nil, base) } else { error = e.map { say("Il server non risponde: ", "The server is not responding: ") + $0.localizedDescription } ?? say("A quell'indirizzo non c'è un server Safe.", "There is no Safe server at that address.") }
      }
    }.resume()
  }
}

private struct Primary: ButtonStyle {
  func makeBody(configuration c: Configuration) -> some View {
    c.label.font(.system(size: 13, weight: .semibold)).foregroundStyle(Color.black).padding(.horizontal, 14).padding(.vertical, 9)
      .background(RoundedRectangle(cornerRadius: 9).fill(Color(white: c.isPressed ? 0.75 : 0.9)))
  }
}
