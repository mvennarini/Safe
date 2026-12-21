// swift-tools-version:5.9
// Safe per Mac: una finestra con la web app di Safe, il server di Safe dentro l'app, Touch ID con il Secure Enclave.
import PackageDescription

let package = Package(
  name: "Safe",
  platforms: [.macOS(.v13)],
  targets: [.executableTarget(name: "Safe", path: "Sources/Safe")]
)
