#!/bin/bash
# Safari vuole l'estensione dentro un'app per Mac. Questo script la genera con il convertitore di Xcode, sistema il progetto,
# la compila e la firma (stesso certificato dell'app per Mac: SAFE_FIRMA, poi un Developer ID, poi un Apple Development).
#   ./extension/safari.sh   -> extension/dist/Safe for Safari.app e extension/dist/Safe-safari-<versione>.zip
# Dopo averla aperta una volta: Safari > Impostazioni > Estensioni > Safe.
set -euo pipefail
cd "$(dirname "$0")/.."
VERSION="$(node -p 'require("./package.json").version')"
node extension/build.mjs
WORK="extension/build/safari"; rm -rf "$WORK"; mkdir -p "$WORK"
xcrun safari-web-extension-converter extension/dist/safari --project-location "$WORK" --app-name "Safe for Safari" \
  --bundle-identifier io.github.mvennarini.safe.safari --macos-only --no-open --no-prompt --force --copy-resources >/dev/null
P="$WORK/Safe for Safari"; PROJ="$(ls -d "$P"/*.xcodeproj)"
# l'app deve essere il prefisso dell'estensione; macOS 13 come l'app per Mac; la versione di Safe
for f in "$PROJ"/project.xcproj "$PROJ"/project.pbxproj; do [ -f "$f" ] || continue
  sed -i '' -e 's/"io.github.mvennarini.safe.Safe-for-Safari"/"io.github.mvennarini.safe.safari"/' -e 's/"MACOSX_DEPLOYMENT_TARGET": "[0-9.]*"/"MACOSX_DEPLOYMENT_TARGET": "13.0"/g' \
    -e 's/MACOSX_DEPLOYMENT_TARGET = [0-9.]*;/MACOSX_DEPLOYMENT_TARGET = 13.0;/g' -e "s/\"MARKETING_VERSION\": \"[0-9.]*\"/\"MARKETING_VERSION\": \"$VERSION\"/g" "$f"
done
cp extension/safari/Main.html "$P/Safe for Safari/Resources/Base.lproj/Main.html"
cp extension/safari/Script.js extension/safari/Style.css "$P/Safe for Safari/Resources/"
xcodebuild -project "$PROJ" -scheme "Safe for Safari" -configuration Release -derivedDataPath "$WORK/dd" CODE_SIGNING_ALLOWED=NO build -quiet
APP="extension/dist/Safe for Safari.app"; rm -rf "$APP"; cp -R "$WORK/dd/Build/Products/Release/Safe for Safari.app" "$APP"
IDS="$(security find-identity -v -p codesigning 2>/dev/null || true)"
ID="${SAFE_FIRMA:-$(echo "$IDS" | grep -m1 'Developer ID Application' | awk '{print $2}')}"
ID="${ID:-$(echo "$IDS" | grep -m1 'Apple Development' | awk '{print $2}')}"
OPT=(--force --options runtime --timestamp --sign "${ID:--}")
[ -z "$ID" ] && OPT=(--force --sign -)
codesign "${OPT[@]}" --entitlements extension/safari/estensione.entitlements "$APP/Contents/PlugIns/Safe for Safari Extension.appex"
codesign "${OPT[@]}" --entitlements extension/safari/estensione.entitlements "$APP"
codesign --verify --deep --strict "$APP"
(cd extension/dist && rm -f "Safe-safari-$VERSION.zip" && ditto -c -k --keepParent "Safe for Safari.app" "Safe-safari-$VERSION.zip")
echo "Pronto: $APP ($(codesign -dvv "$APP" 2>&1 | grep -m1 '^Authority=' | cut -d= -f2 | sed -E 's/ \(.*//'))"
