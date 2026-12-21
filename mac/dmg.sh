#!/bin/bash
# Il DMG classico: a sinistra Safe, a destra la cartella Applicazioni, una freccia in mezzo. Uso: mac/dmg.sh <Safe.app> <Safe.dmg> [identita' di firma]
set -euo pipefail
APP="$1"; DMG="$2"; ID="${3:-}"; HERE="$(cd "$(dirname "$0")" && pwd)"
TMP="$(mktemp -d)"; STAGE="$TMP/stage"; mkdir -p "$STAGE/.background"
cp -R "$APP" "$STAGE/Safe.app"; ln -s /Applications "$STAGE/Applicazioni"
node "$HERE/fondo-dmg.mjs" "$TMP"
tiffutil -cathidpicheck "$TMP/fondo.png" "$TMP/fondo@2x.png" -out "$STAGE/.background/fondo.tiff" >/dev/null
hdiutil detach "/Volumes/Safe" -quiet 2>/dev/null || true
hdiutil create -volname Safe -srcfolder "$STAGE" -fs HFS+ -format UDRW -ov "$TMP/rw.dmg" >/dev/null
hdiutil attach "$TMP/rw.dmg" -mountpoint "/Volumes/Safe" -noautoopen -quiet
osascript <<OSA
tell application "Finder"
  tell disk "Safe"
    open
    set current view of container window to icon view
    set toolbar visible of container window to false
    set statusbar visible of container window to false
    set the bounds of container window to {200, 120, 860, 548}
    delay 0.5
    set the bounds of container window to {200, 120, 860, 548}
    set o to the icon view options of container window
    set arrangement of o to not arranged
    set icon size of o to 112
    set text size of o to 13
    set background picture of o to file ".background:fondo.tiff"
    set position of item "Safe.app" of container window to {170, 215}
    set position of item "Applicazioni" of container window to {490, 215}
    update without registering applications
    delay 1
    close
  end tell
end tell
OSA
SetFile -a V "/Volumes/Safe/.background" 2>/dev/null || true
sync; hdiutil detach "/Volumes/Safe" -quiet
rm -f "$DMG"; hdiutil convert "$TMP/rw.dmg" -format UDZO -imagekey zlib-level=9 -o "$DMG" >/dev/null
[ -n "$ID" ] && codesign --force --timestamp --sign "$ID" "$DMG"
rm -rf "$TMP"; echo "DMG: $DMG"
