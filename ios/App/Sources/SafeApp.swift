// Safe per iPhone e iPad. La prima volta si sceglie dove vive il caveau; poi c'e' la stessa app di sempre, con il server
// dentro (o il ponte verso il server di casa). Quando l'app va sullo sfondo il contenuto si copre.
import SwiftUI
import WebKit

@main
struct SafeApp: App {
  @StateObject private var host = Host()
  @Environment(\.scenePhase) private var scene
  var body: some Scene {
    WindowGroup {
      Root().environmentObject(host).preferredColorScheme(.dark)
    }
    .onChange(of: scene) { p in
      switch p { case .background: host.background(); case .inactive: host.inactive(); case .active: host.active(); @unknown default: break }
    }
  }
}

let ink = Color(white: 0.93), muted = Color(white: 0.6), line = Color.white.opacity(0.09), card = Color.white.opacity(0.035), ground = Color(red: 0.04, green: 0.04, blue: 0.04)

struct Root: View {
  @EnvironmentObject var host: Host
  var body: some View {
    ZStack {
      ground.ignoresSafeArea()
      switch host.phase {
      case .setup: SetupView()
      case .starting: ProgressView().tint(muted)
      case .ready: if let w = host.web { Web(view: w).ignoresSafeArea() }
      case .failed(let m): Failed(message: m)
      }
      if host.covered { Cover() }
    }
  }
}

/** Nell'elenco delle app aperte si vede solo il logo, mai il contenuto. */
struct Cover: View {
  var body: some View { ZStack { ground.ignoresSafeArea(); Image("Logo").resizable().scaledToFit().frame(width: 88, height: 88).clipShape(RoundedRectangle(cornerRadius: 20, style: .continuous)) } }
}

struct Web: UIViewRepresentable {
  let view: WKWebView
  func makeUIView(context: Context) -> WKWebView { view }
  func updateUIView(_ v: WKWebView, context: Context) {}
}

struct Failed: View {
  @EnvironmentObject var host: Host
  let message: String
  var body: some View {
    VStack(spacing: 16) {
      Text(say("Safe non è partito", "Safe did not start")).font(.title2.weight(.semibold)).foregroundStyle(ink)
      Text(message).font(.callout).foregroundStyle(muted).multilineTextAlignment(.center)
      Button(say("Riprova", "Try again")) { if let m = Settings.mode { host.launch(m) } }.buttonStyle(Primary())
      Button(say("Cambia modalità", "Change mode")) { host.changeMode() }.foregroundStyle(muted)
    }.padding(32).frame(maxWidth: 520)
  }
}

struct Primary: ButtonStyle {
  func makeBody(configuration c: Configuration) -> some View {
    c.label.font(.body.weight(.semibold)).foregroundStyle(Color.black).padding(.horizontal, 18).padding(.vertical, 12)
      .frame(minHeight: 44).background(RoundedRectangle(cornerRadius: 12, style: .continuous).fill(Color(white: c.isPressed ? 0.75 : 0.92)))
  }
}
