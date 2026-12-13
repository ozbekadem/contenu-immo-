#!/bin/bash
# Démarrage automatique de MyPinMap sur Mac (à l'ouverture de session, relancé en cas d'arrêt).
# Usage, depuis le dossier du projet :  bash scripts/maison/mac-installer.sh
# Pour retirer : launchctl bootout gui/$(id -u)/be.mypinmap.app && rm ~/Library/LaunchAgents/be.mypinmap.app.plist
set -euo pipefail
PROJET="$(cd "$(dirname "$0")/../.." && pwd)"
NODE="$(command -v node || true)"
[ -n "$NODE" ] || { echo "Node.js introuvable : installez Node.js 22 LTS (https://nodejs.org)."; exit 1; }
PLIST="$HOME/Library/LaunchAgents/be.mypinmap.app.plist"
COPY_DIR="${BACKUP_COPY_DIR:-}"
mkdir -p "$HOME/Library/LaunchAgents" "$PROJET/data"
cat > "$PLIST" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>be.mypinmap.app</string>
  <key>ProgramArguments</key><array><string>$NODE</string><string>server/index.js</string></array>
  <key>WorkingDirectory</key><string>$PROJET</string>
  <key>EnvironmentVariables</key><dict>
    <key>PORT</key><string>3000</string>
    <key>HOST</key><string>127.0.0.1</string>
    <key>BACKUP_COPY_DIR</key><string>$COPY_DIR</string>
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>$PROJET/data/serveur.log</string>
  <key>StandardErrorPath</key><string>$PROJET/data/serveur.log</string>
</dict></plist>
PL
launchctl bootout "gui/$(id -u)/be.mypinmap.app" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"
sleep 3
if curl -fsS http://127.0.0.1:3000/api/session >/dev/null; then
  echo "MyPinMap tourne : http://localhost:3000 (journal : $PROJET/data/serveur.log)"
else
  echo "Installé, mais le serveur ne répond pas encore : voir $PROJET/data/serveur.log"
fi
echo "Pensez à empêcher la mise en veille : Réglages Système > Économiseur d'énergie (ou : sudo pmset -c sleep 0)."
