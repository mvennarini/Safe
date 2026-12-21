#!/bin/bash
# Costruisce Safe per iPhone e iPad: interfaccia (npm run build), nucleo (ios/core), icona, progetto Xcode.
#   ./ios/build.sh                 -> simulatore, la installa e la apre nel simulatore acceso (o in un iPhone 18 Pro)
#   SAFE_TEAM=<team> ./ios/build.sh --iphone   -> sull'iPhone collegato
set -euo pipefail
cd "$(dirname "$0")/.."
echo "Interfaccia..."; npm run build >/dev/null
echo "Nucleo..."; node ios/core/build.mjs
[ -f ios/App/Assets.xcassets/AppIcon.appiconset/icona-1024.png ] || node ios/icona.mjs ios/App/Assets.xcassets
cd ios; SAFE_TEAM="${SAFE_TEAM:-}" xcodegen generate -q
if [[ " $* " == *" --iphone "* ]]; then
  DEV="$(xcrun devicectl list devices 2>/dev/null | grep -E 'iPhone|iPad' | grep -E ' (available|connected)' | grep physical | grep -oE '[0-9A-F]{8}-[0-9A-F]{16}' | head -1)"
  [ -n "$DEV" ] || { echo "Nessun iPhone o iPad collegato e sbloccato."; exit 1; }
  xcodebuild -project Safe.xcodeproj -scheme Safe -configuration Release -destination "id=$DEV" -derivedDataPath build -allowProvisioningUpdates -quiet build
  xcrun devicectl device install app --device "$DEV" build/Build/Products/Release-iphoneos/Safe.app && xcrun devicectl device process launch --device "$DEV" io.github.mvennarini.safe
else
  SIM="$(xcrun simctl list devices booted | awk -F'[()]' '/iPhone|iPad/ {print $2; exit}')"
  if [ -z "$SIM" ]; then SIM="$(xcrun simctl list devices available | awk -F'[()]' '/iPhone 18 Pro \(/ {print $2; exit}')"; xcrun simctl boot "$SIM"; fi
  xcodebuild -project Safe.xcodeproj -scheme Safe -configuration Debug -destination "id=$SIM" -derivedDataPath build -quiet build CODE_SIGNING_ALLOWED=NO
  xcrun simctl install "$SIM" build/Build/Products/Debug-iphonesimulator/Safe.app && xcrun simctl launch "$SIM" io.github.mvennarini.safe >/dev/null && echo "Aperta nel simulatore $SIM"
fi
