#!/bin/bash
# Costruisce Safe.app: l'interfaccia (npm run build), l'app Swift, Node e i file del server, l'icona, la firma.
#   ./mac/build.sh             -> mac/build/Safe.app
#   ./mac/build.sh --installa  -> e la copia in /Applications
#   ./mac/build.sh --dmg       -> anche mac/build/Safe.dmg
# Riempimento automatico delle password (estensione "Riempimento"): entra solo se ci sono i due profili Developer ID,
# dell'app (io.github.mvennarini.safe.mac) e dell'estensione (io.github.mvennarini.safe.mac.autofill), con l'App Group
# <team>.io.github.mvennarini.safe e la capacita' "AutoFill Credential Provider" (vedi docs/app-mac.md):
#   mac/profili/Safe.provisionprofile e mac/profili/Riempimento.provisionprofile (fuori dal repository), oppure
#   SAFE_PROFILO_APP=... SAFE_PROFILO_RIEMPIMENTO=... ./mac/build.sh. Senza, Safe e' la stessa ma senza riempimento.
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$(pwd)"; OUT="$ROOT/mac/build"; APP="$OUT/Safe.app"; VERSION="$(node -p 'require("./package.json").version')"
echo "Interfaccia..."; npm run build >/dev/null
echo "App Swift..."; (cd mac && swift build -c release 2>&1 | grep -E "error|warning: |Build" || true)
rm -rf "$APP"; mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources/server"
cp "mac/.build/release/Safe" "$APP/Contents/MacOS/Safe"

echo "Server e Node..."
RES="$APP/Contents/Resources/server"
NODE="$(python3 -c 'import os,sys;print(os.path.realpath(sys.argv[1]))' "$(command -v node)")"
cp "$NODE" "$RES/node"; chmod 755 "$RES/node"
mkdir -p "$RES/server"; cp server/*.ts "$RES/server/"; cp -R dist "$RES/dist"; cp package.json LICENSE "$RES/"
# solo le dipendenze che servono al server
npm ls --omit=dev --parseable --all 2>/dev/null | tail -n +2 | while read -r d; do rel="${d#$ROOT/}"; mkdir -p "$RES/$(dirname "$rel")"; cp -R "$d" "$RES/$rel"; done

echo "Icona..."
TMP="$(mktemp -d)"; node mac/icona.mjs "$TMP"; SET="$TMP/AppIcon.iconset"; mkdir -p "$SET"
for s in 16 32 128 256 512; do sips -z $s $s "$TMP/icona-1024.png" --out "$SET/icon_${s}x${s}.png" >/dev/null; sips -z $((s*2)) $((s*2)) "$TMP/icona-1024.png" --out "$SET/icon_${s}x${s}@2x.png" >/dev/null; done
iconutil -c icns "$SET" -o "$APP/Contents/Resources/AppIcon.icns"; rm -rf "$TMP"

cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>Safe</string>
  <key>CFBundleDisplayName</key><string>Safe</string>
  <key>CFBundleIdentifier</key><string>io.github.mvennarini.safe</string>
  <key>CFBundleExecutable</key><string>Safe</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$VERSION</string>
  <key>CFBundleVersion</key><string>$VERSION</string>
  <key>CFBundleDevelopmentRegion</key><string>en</string>
  <key>CFBundleLocalizations</key><array><string>en</string><string>it</string></array>
  <key>LSMinimumSystemVersion</key><string>13.0</string>
  <key>LSApplicationCategoryType</key><string>public.app-category.productivity</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSHumanReadableCopyright</key><string>Safe, AGPL-3.0-or-later</string>
  <key>NSFaceIDUsageDescription</key><string>Safe usa Touch ID per aprire il caveau senza scrivere la password.</string>
</dict></plist>
PLIST

# ---------- riempimento automatico ----------
PA="${SAFE_PROFILO_APP:-$ROOT/mac/profili/Safe.provisionprofile}"; PE="${SAFE_PROFILO_RIEMPIMENTO:-$ROOT/mac/profili/Riempimento.provisionprofile}"
X=""; ENT_APP=""; ENT_EXT=""
if [ -f "$PA" ] && [ -f "$PE" ]; then
  echo "Riempimento automatico..."
  TEAM="$(security cms -D -i "$PA" 2>/dev/null | plutil -extract TeamIdentifier.0 raw -)"
  GROUP="$TEAM.io.github.mvennarini.safe"
  # l'identificativo e' quello del profilo (io.github.mvennarini.safe.mac: quello senza .mac non e' del team che firma)
  APPID="$(security cms -D -i "$PA" 2>/dev/null | plutil -extract 'Entitlements.com\.apple\.application-identifier' raw - | sed "s/^$TEAM\.//")"
  EXTID="$APPID.autofill"
  plutil -replace CFBundleIdentifier -string "$APPID" "$APP/Contents/Info.plist"
  X="$APP/Contents/PlugIns/Riempimento.appex"; mkdir -p "$X/Contents/MacOS" "$X/Contents/Resources"; cp nativa/suffissi.txt "$X/Contents/Resources/"; cp web/public/icon-192.png "$X/Contents/Resources/safe.png"
  (cd mac && swiftc -parse-as-library -module-name Riempimento -target arm64-apple-macos13.0 -O -application-extension \
    -Xlinker -e -Xlinker _NSExtensionMain Sources/Safe/Riempimento.swift Sources/Safe/Arrivi.swift Sources/Safe/Passkey.swift Sources/Safe/Lingua.swift Estensione/*.swift -o "$X/Contents/MacOS/Riempimento")
  cp "$PA" "$APP/Contents/embedded.provisionprofile"; cp "$PE" "$X/Contents/embedded.provisionprofile"
  plutil -insert SafeGruppo -string "$GROUP" "$APP/Contents/Info.plist"
  cat > "$X/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>Safe</string>
  <key>CFBundleDisplayName</key><string>Safe</string>
  <key>CFBundleIdentifier</key><string>$EXTID</string>
  <key>CFBundleExecutable</key><string>Riempimento</string>
  <key>CFBundlePackageType</key><string>XPC!</string>
  <key>CFBundleInfoDictionaryVersion</key><string>6.0</string>
  <key>CFBundleSupportedPlatforms</key><array><string>MacOSX</string></array>
  <key>CFBundleShortVersionString</key><string>$VERSION</string>
  <key>CFBundleVersion</key><string>$VERSION</string>
  <key>CFBundleDevelopmentRegion</key><string>en</string>
  <key>CFBundleLocalizations</key><array><string>en</string><string>it</string></array>
  <key>LSMinimumSystemVersion</key><string>13.0</string>
  <key>NSHumanReadableCopyright</key><string>Safe, AGPL-3.0-or-later</string>
  <key>SafeGruppo</key><string>$GROUP</string>
  <key>NSExtension</key><dict>
    <key>NSExtensionPointIdentifier</key><string>com.apple.authentication-services-credential-provider-ui</string>
    <key>NSExtensionPrincipalClass</key><string>Riempimento.Fornitore</string>
    <key>NSExtensionAttributes</key><dict>
      <key>ASCredentialProviderExtensionShowsConfigurationUI</key><true/>
      <key>ASCredentialProviderExtensionCapabilities</key><dict><key>ProvidesPasswords</key><true/><key>ProvidesPasskeys</key><true/></dict>
    </dict>
  </dict>
</dict></plist>
PLIST
  ENT_APP="$OUT/safe.entitlements"; ENT_EXT="$OUT/riempimento.entitlements"
  for f in "$ENT_APP" "$ENT_EXT"; do
    ID_APP="$APPID"; [ "$f" = "$ENT_EXT" ] && ID_APP="$EXTID"
    SANDBOX=""; [ "$f" = "$ENT_EXT" ] && SANDBOX="<key>com.apple.security.app-sandbox</key><true/>"
    cat > "$f" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>com.apple.application-identifier</key><string>$TEAM.$ID_APP</string>
  <key>com.apple.developer.team-identifier</key><string>$TEAM</string>
  <key>com.apple.security.application-groups</key><array><string>$GROUP</string></array>
  <key>com.apple.developer.authentication-services.autofill-credential-provider</key><true/>
  $SANDBOX
</dict></plist>
PLIST
  done
else
  echo "Riempimento automatico: mancano i profili, l'app si costruisce senza (vedi docs/app-mac.md)."
fi

echo "Firma..."
# In ordine: SAFE_FIRMA (nome o impronta di un certificato), poi un "Developer ID Application" (per distribuirla),
# poi un "Apple Development" (solo per i propri Mac), altrimenti una firma locale.
IDS="$(security find-identity -v -p codesigning 2>/dev/null || true)"
ID="${SAFE_FIRMA:-$(echo "$IDS" | grep -m1 'Developer ID Application' | awk '{print $2}')}"
ID="${ID:-$(echo "$IDS" | grep -m1 'Apple Development' | awk '{print $2}')}"
if [ -n "$ID" ]; then
  # runtime protetto e marca temporale: li chiede la notarizzazione, e la firma resta valida anche dopo la scadenza del certificato
  OPT=(--force --options runtime --timestamp --sign "$ID")
  codesign "${OPT[@]}" --entitlements mac/node.entitlements "$RES/node"
  if [ -n "$X" ]; then
    codesign "${OPT[@]}" --entitlements "$ENT_EXT" "$X"
    codesign "${OPT[@]}" --entitlements "$ENT_APP" "$APP"
  else
    codesign "${OPT[@]}" "$APP"
  fi
else
  [ -z "$X" ] || { echo "Il riempimento automatico vuole una firma vera: tolgo l'estensione."; rm -rf "$APP/Contents/PlugIns" "$APP/Contents/embedded.provisionprofile"; plutil -remove SafeGruppo "$APP/Contents/Info.plist"; }
  codesign --force --sign - "$RES/node"; codesign --force --sign - "$APP"
fi
codesign --verify --deep --strict "$APP" && echo "Firmata: $(codesign -dvv "$APP" 2>&1 | grep -m1 '^Authority=' | cut -d= -f2 | sed -E 's/ \(.*//')"
du -sh "$APP" | awk '{print "Dimensione: " $1}'

# Notarizzazione: SAFE_NOTARIZZA=<profilo creato con xcrun notarytool store-credentials>
if [ -n "${SAFE_NOTARIZZA:-}" ]; then
  echo "Notarizzazione..."; ZIP="$OUT/Safe.zip"; ditto -c -k --keepParent "$APP" "$ZIP"
  xcrun notarytool submit "$ZIP" --keychain-profile "$SAFE_NOTARIZZA" --wait && xcrun stapler staple "$APP"; rm -f "$ZIP"
fi
if [[ " $* " == *" --dmg "* ]]; then mac/dmg.sh "$APP" "$OUT/Safe.dmg" "${ID:-}"; fi
if [[ " $* " == *" --installa "* ]]; then pkill -x Safe 2>/dev/null || true; sleep 0.5; rm -rf /Applications/Safe.app; cp -R "$APP" /Applications/ && echo "Installata in /Applications/Safe.app"; fi
