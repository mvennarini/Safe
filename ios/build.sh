#!/bin/bash
# Costruisce Safe per iPhone e iPad: interfaccia (npm run build), nucleo (ios/core), icona, progetto Xcode.
#   ./ios/build.sh                 -> simulatore, la installa e la apre nel simulatore acceso (o in un iPhone 18 Pro)
#   SAFE_TEAM=<team> ./ios/build.sh --iphone   -> sull'iPhone collegato (Debug, firma automatica del team indicato)
#   SAFE_STORE_TEAM=<team> ./ios/build.sh --ipa    -> archivio e .ipa per l'App Store in ios/build/ (Release,
#        identificativo io.github.mvennarini.safe.ios, certificato Apple Distribution e profilo "Safe App Store")
#   SAFE_STORE_TEAM=<team> SAFE_APPLE_ID=<email> ./ios/build.sh --store  -> come --ipa, poi lo carica su App Store
#        Connect con la password per le app salvata nel Portachiavi alla voce indicata da SAFE_ALTOOL (default safe-altool);
#        il numero di build sale di uno a ogni caricamento.
# Riempimento automatico delle password (estensione "Riempimento", vedi riempimento.yml): sempre nel simulatore; per --ipa e
# --store quando c'e' il profilo "Safe Riempimento App Store"; sull'iPhone con SAFE_RIEMPIMENTO=1. SAFE_RIEMPIMENTO=0 lo toglie.
set -euo pipefail
cd "$(dirname "$0")/.."
echo "Interfaccia..."; npm run build >/dev/null
echo "Nucleo..."; node ios/core/build.mjs
[ -f ios/App/Assets.xcassets/AppIcon.appiconset/icona-1024.png ] || node ios/icona.mjs ios/App/Assets.xcassets
cd ios
SPEC=project.yml
profilo() { grep -alqs "$1" "$HOME/Library/MobileDevice/Provisioning Profiles/"* "$HOME/Library/Developer/Xcode/UserData/Provisioning Profiles/"* 2>/dev/null; }
case "${SAFE_RIEMPIMENTO:-}" in
  1) SPEC=riempimento.yml ;;
  0) ;;
  *) if [[ " $* " != *" --iphone "* ]]; then
       if [[ " $* " == *" --store "* || " $* " == *" --ipa "* ]]; then profilo "Safe Riempimento App Store" && SPEC=riempimento.yml || echo "Senza riempimento automatico: manca il profilo \"Safe Riempimento App Store\"."
       else SPEC=riempimento.yml; fi
     fi ;;
esac
if [[ " $* " == *" --store "* || " $* " == *" --ipa "* ]]; then
  [ -n "${SAFE_STORE_TEAM:-}" ] || { echo "Manca SAFE_STORE_TEAM (il team dell'account sviluppatore)."; exit 1; }
  if [[ " $* " == *" --store "* ]]; then
    # App Store Connect rifiuta due build con lo stesso numero
    N=$(sed -n 's/.*CURRENT_PROJECT_VERSION: "\([0-9]*\)".*/\1/p' project.yml); sed -i '' "s/CURRENT_PROJECT_VERSION: \"$N\"/CURRENT_PROJECT_VERSION: \"$((N + 1))\"/" project.yml
  fi
  SAFE_TEAM="" SAFE_STORE_TEAM="$SAFE_STORE_TEAM" xcodegen generate -q --spec "$SPEC"
  rm -rf build/store && mkdir -p build/store; AR=build/store/Safe.xcarchive
  xcodebuild -project Safe.xcodeproj -scheme Safe -configuration Release -destination 'generic/platform=iOS' -archivePath "$AR" archive -quiet
  cp ExportOptions.plist build/store/opzioni.plist; /usr/libexec/PlistBuddy -c "Set :teamID $SAFE_STORE_TEAM" build/store/opzioni.plist 2>/dev/null || /usr/libexec/PlistBuddy -c "Add :teamID string $SAFE_STORE_TEAM" build/store/opzioni.plist
  [ "$SPEC" = riempimento.yml ] && /usr/libexec/PlistBuddy -c "Add :provisioningProfiles:io.github.mvennarini.safe.ios.riempimento string 'Safe Riempimento App Store'" build/store/opzioni.plist
  xcodebuild -exportArchive -archivePath "$AR" -exportOptionsPlist build/store/opzioni.plist -exportPath build/store -quiet
  IPA=$(ls build/store/*.ipa | head -1); echo "Pronto: ios/$IPA"
  if [[ " $* " == *" --store "* ]]; then
    xcrun altool --upload-app -f "$IPA" -t ios -u "${SAFE_APPLE_ID:?Manca SAFE_APPLE_ID}" -p "@keychain:${SAFE_ALTOOL:-safe-altool}"
    echo "Caricata su App Store Connect: fra qualche minuto compare in TestFlight."
  fi
  exit 0
fi
SAFE_TEAM="${SAFE_TEAM:-}" SAFE_STORE_TEAM="" xcodegen generate -q --spec "$SPEC"
if [[ " $* " == *" --iphone "* ]]; then
  DEV="$(xcrun devicectl list devices 2>/dev/null | grep -E 'iPhone|iPad' | grep -E ' (available|connected)' | grep physical | grep -oE '[0-9A-F]{8}-[0-9A-F]{16}' | head -1)"
  [ -n "$DEV" ] || { echo "Nessun iPhone o iPad collegato e sbloccato."; exit 1; }
  xcodebuild -project Safe.xcodeproj -scheme Safe -configuration Debug -destination "id=$DEV" -derivedDataPath build -allowProvisioningUpdates -quiet build
  xcrun devicectl device install app --device "$DEV" build/Build/Products/Debug-iphoneos/Safe.app && xcrun devicectl device process launch --device "$DEV" io.github.mvennarini.safe
else
  SIM="$(xcrun simctl list devices booted | awk -F'[()]' '/iPhone|iPad/ {print $2; exit}')"
  if [ -z "$SIM" ]; then SIM="$(xcrun simctl list devices available | awk -F'[()]' '/iPhone 18 Pro \(/ {print $2; exit}')"; xcrun simctl boot "$SIM"; fi
  xcodebuild -project Safe.xcodeproj -scheme Safe -configuration Debug -destination "id=$SIM" -derivedDataPath build -quiet build CODE_SIGNING_ALLOWED=NO
  xcrun simctl install "$SIM" build/Build/Products/Debug-iphonesimulator/Safe.app && xcrun simctl launch "$SIM" io.github.mvennarini.safe >/dev/null && echo "Aperta nel simulatore $SIM"
fi
