# Héberger MyPinMap chez vous (option C)

Principe : MyPinMap tourne en permanence sur **une machine de la maison**. Votre smartphone y accède de partout
(4G, chez le client) grâce à **Tailscale**, un réseau privé chiffré entre **vos** appareils, gratuit pour un usage personnel.

**Pourquoi Tailscale plutôt qu'une adresse publique :**
- l'application n'est **pas exposée sur Internet** : seuls vos appareils connectés à votre compte Tailscale peuvent l'atteindre, en plus de l'identifiant et du mot de passe MyPinMap ;
- rien à configurer sur la box internet ;
- l'adresse est **fixe et en HTTPS**, par exemple `https://mon-pc.tailXXXX.ts.net` ;
- coût : **0 €** (offre gratuite « Personal » ; conditions à vérifier sur tailscale.com).

Contrepartie : l'application Tailscale doit être installée sur le smartphone et activée (elle peut rester activée en permanence :
seul le trafic vers vos appareils passe par elle).

---

## 1. La machine

- **Ce qui convient** : un PC Windows 10/11, un Mac, ou un Linux / Raspberry Pi 4 ou 5. Elle doit rester **allumée et branchée** sur la box (câble conseillé).
- **Mise en veille désactivée** sur secteur :
  - Windows : Paramètres › Système › Alimentation › Mise en veille : **Jamais**.
  - Mac : Réglages Système › Batterie / Économiseur d'énergie › empêcher la suspension automatique, ou `sudo pmset -c sleep 0`.
- **Logiciel** : installez **Node.js 22 LTS** depuis https://nodejs.org.

## 2. Installer MyPinMap

1. Sur GitHub, téléchargez le projet (bouton **Code › Download ZIP** sur la branche) et décompressez-le dans un dossier **stable**, par exemple `C:\MyPinMap` ou `~/MyPinMap`.
2. Ouvrez un terminal dans ce dossier, puis lancez :

```bash
npm install
npm run setup     # votre identifiant + mot de passe (12 caractères min.) ; répondez « o » pour les données de démo si vous voulez essayer
```

## 3. Démarrage automatique

Le serveur démarre tout seul avec la machine et redémarre s'il s'arrête. Il n'écoute que sur la machine elle-même (`127.0.0.1`) :
l'accès depuis l'extérieur passe uniquement par Tailscale.

| Machine | Commande (depuis le dossier du projet) |
|---|---|
| **Windows** | PowerShell **en tant qu'administrateur** : `powershell -ExecutionPolicy Bypass -File scripts\maison\windows-installer.ps1` |
| **Mac** | `bash scripts/maison/mac-installer.sh` |
| **Linux / Raspberry Pi** | `sudo bash scripts/maison/linux-installer.sh` |

Vérification : ouvrez http://localhost:3000 sur la machine.

**Journal** :
- Windows et Mac : `data/serveur.log` ;
- Linux : `journalctl -u mypinmap -f`.

**Remarques selon la machine :**
- Windows : le serveur tourne même sans session ouverte (tâche planifiée « MyPinMap », compte système).
- Mac : le serveur démarre à l'ouverture de votre session. Activez l'ouverture de session automatique si le Mac peut redémarrer seul (par exemple après une coupure de courant).

## 4. Accès depuis le smartphone avec Tailscale

**Une seule fois :**

1. Créez un compte gratuit sur https://tailscale.com (connexion possible avec un compte Google, Microsoft ou Apple).
2. Installez Tailscale **sur la machine** et connectez-vous avec ce compte.
3. Installez l'application Tailscale **sur le smartphone** (App Store / Play Store), avec le **même compte**.
4. Dans la console Tailscale (https://login.tailscale.com/admin/dns), activez **MagicDNS** puis **HTTPS Certificates**.
5. Sur la machine, dans un terminal (administrateur sous Windows, `sudo` sous Linux), publiez MyPinMap :

   ```bash
   tailscale serve --bg 3000
   ```

   La commande affiche l'adresse, par exemple `https://mon-pc.tail1234.ts.net`. `--bg` la conserve après un redémarrage.
6. Sur le smartphone, Tailscale activé, ouvrez cette adresse et connectez-vous à MyPinMap.
7. Ajoutez une icône : Safari › Partager › **Sur l'écran d'accueil**, ou Chrome › ⋮ › **Ajouter à l'écran d'accueil**.

Utilisez la même adresse sur votre ordinateur portable (après y avoir installé Tailscale) : toutes vos fiches sont partagées.

> Pour vérifier ce qui est publié : `tailscale serve status`. Pour arrêter la publication : `tailscale serve reset`.

## 5. Sauvegardes : en garder une copie hors de la maison

La machine fait **une sauvegarde par jour** dans `data/backups/` (14 conservées). Si la machine tombe en panne ou est volée, ces
sauvegardes partent avec elle : copiez-les automatiquement vers un dossier synchronisé (OneDrive, iCloud Drive, Google Drive) ou un disque externe.

| Machine | Réglage |
|---|---|
| **Windows** | Éditez `scripts\maison\windows-demarrer.cmd`, retirez `rem` devant la ligne `set BACKUP_COPY_DIR=…` et indiquez le dossier (par ex. `C:\Users\VOTRE_NOM\OneDrive\Sauvegardes MyPinMap`), puis redémarrez l'ordinateur. |
| **Mac** | `BACKUP_COPY_DIR="$HOME/Library/Mobile Documents/com~apple~CloudDocs/Sauvegardes MyPinMap" bash scripts/maison/mac-installer.sh` |
| **Linux** | `sudo BACKUP_COPY_DIR=/media/disque/sauvegardes-mypinmap bash scripts/maison/linux-installer.sh` |

Complétez **une fois par mois** avec **Réglages › Télécharger une sauvegarde** depuis l'application.

**Restaurer** (voir aussi le README, section 3) :
1. Arrêtez le serveur :
   - Windows : `Stop-ScheduledTask -TaskName MyPinMap` puis `taskkill /IM node.exe /F` (ferme aussi les autres programmes Node.js éventuels) ;
   - Mac : `launchctl bootout gui/$(id -u)/be.mypinmap.app` ;
   - Linux : `sudo systemctl stop mypinmap`.
2. Lancez `npm run restore -- chemin/vers/la/sauvegarde.tar.gz`.
3. Redémarrez la machine, ou relancez le script d'installation de l'étape 3.

## 6. Mettre à jour MyPinMap

1. Arrêtez le serveur (voir ci-dessus).
2. Remplacez les fichiers du projet par la nouvelle version **sans toucher au dossier `data/`**.
3. Lancez `npm install`.
4. Redémarrez la machine.

## 7. En cas de problème

| Symptôme | Que faire |
|---|---|
| http://localhost:3000 ne répond pas sur la machine | Lire le journal (section 3) ; vérifier que `node -v` affiche v22 ou plus. |
| Le smartphone n'ouvre pas l'adresse `ts.net` | Tailscale activé sur le téléphone ? Machine allumée et connectée (visible dans l'app Tailscale) ? `tailscale serve status` sur la machine. |
| « Aucun compte configuré » | `npm run setup` dans le dossier du projet. |
| Mot de passe oublié | `npm run setup` sur la machine : nouveau mot de passe, tous les appareils sont déconnectés. |

## Si un jour vous voulez une adresse publique (sans application sur le téléphone)

Cloudflare Tunnel avec votre propre nom de domaine (~10 €/an pour le domaine) donnerait une adresse publique, par exemple
`https://mypinmap.votredomaine.be`. **Rien n'est engagé** : à décider plus tard si Tailscale ne vous convient pas.
