#!/bin/bash
# Copia il codice su un server e ricostruisce il container. Uso: scripts/pubblica.sh utente@server [/opt/safe]
# I dati (data/) e la configurazione (.env) del server non vengono mai toccati.
set -euo pipefail
cd "$(dirname "$0")/.."
DEST=${1:?indica utente@server}; DIR=${2:-/opt/safe}
# rsync --delete cancella cio' che non c'e' qui: solo in una cartella che e' gia' un'installazione di Safe
case "$DIR" in */safe|*/safe/) ;; *) echo "La cartella deve finire in /safe: $DIR"; exit 1 ;; esac
ssh "$DEST" "test -f '$DIR/docker-compose.proxy.yml'" || { echo "In $DEST:$DIR non c'e' un'installazione di Safe"; exit 1; }
npm test && npm run build
rsync -az --delete --exclude node_modules --exclude dist --exclude data --exclude .git --exclude .env --exclude .DS_Store --exclude build --exclude .gradle --exclude .kotlin --exclude 'android/app/src/main/assets' ./ "$DEST:$DIR/"
ssh "$DEST" "cd '$DIR' && docker compose -f docker-compose.proxy.yml build --pull && docker compose -f docker-compose.proxy.yml up -d --wait"
