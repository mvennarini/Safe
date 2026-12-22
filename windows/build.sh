#!/bin/bash
# Costruisce Safe per Windows dal Mac: l'interfaccia (npm run build), i file del server, la finestra Electron, l'icona.
#   ./windows/build.sh           -> windows/build/Safe-Installa-x64.exe (programma d'installazione, se c'e' makensis)
#                                   e windows/build/Safe-Windows-x64.zip (da scompattare e aprire, senza installare)
#   ./windows/build.sh --arm64   -> anche per i PC con processore ARM
#   ./windows/build.sh --prova   -> apre l'app su questo Mac, con il codice del progetto (per provarla)
# Il server gira con il Node che sta dentro Electron (ELECTRON_RUN_AS_NODE), lo stesso codice di server/.
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$(pwd)"; OUT="$ROOT/windows/build"; VERSION="$(node -p 'require("./package.json").version')"
[ -d windows/node_modules ] || (cd windows && npm ci --no-audit --no-fund)
echo "Interfaccia..."; npm run build >/dev/null

echo "Icona e prima pagina..."
mkdir -p "$OUT"; node windows/icona.mjs "$OUT"
rm -rf "$OUT/app"; mkdir -p "$OUT/app/scelta/fonts"
cp nativa/scelta.html "$OUT/app/scelta/"; cp "$OUT/icona.png" "$OUT/app/scelta/icona.png"; cp "$OUT/icona.png" "$OUT/app/icona.png"
cp dist/fonts/red-hat-*-latin.woff2 "$OUT/app/scelta/fonts/"
if [[ " $* " == *" --prova "* ]]; then exec windows/node_modules/.bin/electron windows; fi

cp windows/main.cjs windows/preload.cjs "$OUT/app/"
cat > "$OUT/app/package.json" <<JSON
{ "name": "safe", "productName": "Safe", "version": "$VERSION", "main": "main.cjs", "license": "AGPL-3.0-or-later" }
JSON

echo "Server..."
RES="$OUT/server"; rm -rf "$RES"; mkdir -p "$RES/server"
cp server/*.ts "$RES/server/"; cp -R dist "$RES/dist"; cp package.json LICENSE "$RES/"
npm ls --omit=dev --parseable --all 2>/dev/null | tail -n +2 | while read -r d; do rel="${d#$ROOT/}"; mkdir -p "$RES/$(dirname "$rel")"; cp -R "$d" "$RES/$rel"; done

ARCHS="x64"; [[ " $* " == *" --arm64 "* ]] && ARCHS="x64 arm64"
for A in $ARCHS; do
  echo "Pacchetto Windows $A..."
  rm -rf "$OUT/Safe-win32-$A"
  windows/node_modules/.bin/electron-packager "$OUT/app" Safe --platform=win32 --arch="$A" --out "$OUT" --overwrite --asar \
    --extra-resource="$RES" --icon="$OUT/icona.ico" --app-version="$VERSION" --build-version="$VERSION" \
    --app-copyright="Safe, AGPL-3.0-or-later" --win32metadata.ProductName=Safe --win32metadata.FileDescription=Safe \
    --win32metadata.CompanyName="Safe" --win32metadata.OriginalFilename=Safe.exe >/dev/null
  # Electron accetta di suo opzioni e debugger dall'esterno, e un'app al posto di quella firmata: tutto spento.
  # RunAsNode resta acceso: e' il modo in cui parte il server.
  windows/node_modules/.bin/electron-fuses write --app "$OUT/Safe-win32-$A/Safe.exe" EnableNodeOptionsEnvironmentVariable=off EnableNodeCliInspectArguments=off OnlyLoadAppFromAsar=on >/dev/null
  rm -f "$OUT/Safe-Windows-$A.zip"; (cd "$OUT" && ditto -c -k --keepParent "Safe-win32-$A" "Safe-Windows-$A.zip")
  du -sh "$OUT/Safe-Windows-$A.zip" | awk '{print "Pronto: " $2 " (" $1 ")"}'
  if command -v makensis >/dev/null; then
    LC_ALL=en_US.UTF-8 makensis -V2 -DVERSIONE="$VERSION" -DSORGENTE="$OUT/Safe-win32-$A" -DUSCITA="$OUT/Safe-Installa-$A.exe" -DICONA="$OUT/icona.ico" windows/installa.nsi
    du -sh "$OUT/Safe-Installa-$A.exe" | awk '{print "Pronto: " $2 " (" $1 ")"}'
  else echo "Per il programma d'installazione: brew install makensis"; fi
done
