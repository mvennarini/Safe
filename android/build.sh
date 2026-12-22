#!/bin/bash
# Costruisce Safe per Android: l'interfaccia (npm run build), il nucleo (core.js, lo stesso dell'app per iPhone), la prima
# pagina, poi l'APK con Gradle.
#   ./android/build.sh              -> android/build/Safe.apk, firmato con android/safe-rilascio.jks (password nel Portachiavi,
#                                      voce safe-android-firma); senza la chiave, con quella di debug
#   ./android/build.sh --installa   -> e lo installa sul telefono o sull'emulatore collegato (adb)
#   ./android/build.sh --prova      -> APK di prova (debug): si puo' ispezionare e fare schermate
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$(pwd)"; A="$ROOT/android"; ASSETS="$A/app/src/main/assets"
export JAVA_HOME="${JAVA_HOME:-/opt/homebrew/opt/openjdk@21}"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
echo "Interfaccia..."; npm run build >/dev/null
echo "Nucleo..."
rm -rf "$ASSETS"; mkdir -p "$ASSETS/scelta/fonts"
node ios/core/build.mjs "$ASSETS/core.js" >/dev/null
cp -R dist "$ASSETS/dist"; cp nativa/suffissi.txt nativa/browser-android.txt "$ASSETS/"
cp nativa/scelta.html "$ASSETS/scelta/"; cp dist/fonts/red-hat-*-latin.woff2 "$ASSETS/scelta/fonts/"; cp dist/icon-192.png "$ASSETS/scelta/icona.png"
[ -f "$A/local.properties" ] || echo "sdk.dir=$ANDROID_HOME" > "$A/local.properties"
TASK=assembleRelease; KIND=release
if [[ " $* " == *" --prova "* ]]; then TASK=assembleDebug; KIND=debug; fi
echo "APK ($KIND)..."
# la password passa nell'ambiente di Gradle, non sulla riga di comando (che altri processi vedono)
PW="$(security find-generic-password -s safe-android-firma -w 2>/dev/null || true)"
(cd "$A" && env ${PW:+"ORG_GRADLE_PROJECT_safe.firma=$PW"} ./gradlew -q "$TASK" -Psafe.build="$(date +%y%m%d%H)" 2>&1 | grep -vE "^w: |warning:|^$" || true)
mkdir -p "$A/build"; SRC="$(ls "$A"/app/build/outputs/apk/$KIND/*.apk | head -1)"; cp "$SRC" "$A/build/Safe.apk"
du -sh "$A/build/Safe.apk" | awk '{print "Pronto: " $2 " (" $1 ")"}'
if [[ " $* " == *" --installa "* ]]; then "$ANDROID_HOME/platform-tools/adb" install -r "$A/build/Safe.apk"; fi
