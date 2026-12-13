#!/bin/bash
# Démarrage automatique de MyPinMap sous Linux / Raspberry Pi OS (service systemd).
# Usage, depuis le dossier du projet :  sudo bash scripts/maison/linux-installer.sh
# Pour retirer : sudo systemctl disable --now mypinmap && sudo rm /etc/systemd/system/mypinmap.service
set -euo pipefail
PROJET="$(cd "$(dirname "$0")/../.." && pwd)"
UTIL="${SUDO_USER:-$(id -un)}"
NODE="$(sudo -u "$UTIL" bash -lc 'command -v node' || true)"
[ -n "$NODE" ] || { echo "Node.js introuvable pour $UTIL : installez Node.js 22 LTS."; exit 1; }
cat > /etc/systemd/system/mypinmap.service <<UNIT
[Unit]
Description=MyPinMap
After=network-online.target
Wants=network-online.target

[Service]
User=$UTIL
WorkingDirectory=$PROJET
Environment=PORT=3000
Environment=HOST=127.0.0.1
Environment=BACKUP_COPY_DIR=${BACKUP_COPY_DIR:-}
ExecStart=$NODE server/index.js
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable --now mypinmap
sleep 3
if curl -fsS http://127.0.0.1:3000/api/session >/dev/null; then
  echo "MyPinMap tourne : http://localhost:3000 (journal : journalctl -u mypinmap -f)"
else
  echo "Installé, mais le serveur ne répond pas encore : journalctl -u mypinmap -e"
fi
