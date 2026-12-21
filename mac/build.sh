#!/bin/bash
# Costruisce Safe.app: l'interfaccia (npm run build), l'app Swift, Node e i file del server, l'icona, la firma.
#   ./mac/build.sh             -> mac/build/Safe.app
#   ./mac/build.sh --installa  -> e la copia in /Applications
#   ./mac/build.sh --dmg       -> anche mac/build/Safe.dmg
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
  <key>CFBundleDevelopmentRegion</key><string>it</string>
  <key>LSMinimumSystemVersion</key><string>13.0</string>
  <key>LSApplicationCategoryType</key><string>public.app-category.productivity</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSHumanReadableCopyright</key><string>Safe, AGPL-3.0-or-later</string>
  <key>NSFaceIDUsageDescription</key><string>Safe usa Touch ID per aprire il caveau senza scrivere la password.</string>
</dict></plist>
PLIST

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
  codesign "${OPT[@]}" "$APP"
else
  codesign --force --sign - "$RES/node"; codesign --force --sign - "$APP"
fi
codesign --verify --deep --strict "$APP" && echo "Firmata: $(codesign -dvv "$APP" 2>&1 | grep -m1 '^Authority=' | cut -d= -f2 | sed -E 's/ \(.*//')"
du -sh "$APP" | awk '{print "Dimensione: " $1}'

# Notarizzazione: SAFE_NOTARIZZA=<profilo creato con xcrun notarytool store-credentials>
if [ -n "${SAFE_NOTARIZZA:-}" ]; then
  echo "Notarizzazione..."; ZIP="$OUT/Safe.zip"; ditto -c -k --keepParent "$APP" "$ZIP"
  xcrun notarytool submit "$ZIP" --keychain-profile "$SAFE_NOTARIZZA" --wait && xcrun stapler staple "$APP"; rm -f "$ZIP"
fi
if [[ " $* " == *" --dmg "* ]]; then rm -f "$OUT/Safe.dmg"; hdiutil create -volname Safe -srcfolder "$APP" -ov -format UDZO "$OUT/Safe.dmg" >/dev/null && echo "DMG: $OUT/Safe.dmg"; fi
if [[ " $* " == *" --installa "* ]]; then pkill -x Safe 2>/dev/null || true; sleep 0.5; rm -rf /Applications/Safe.app; cp -R "$APP" /Applications/ && echo "Installata in /Applications/Safe.app"; fi
