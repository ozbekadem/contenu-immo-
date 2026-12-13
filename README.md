# MyPinMap — Mes ventes et locations à la carte

Application web privée pour retrouver, en rendez-vous, les biens que **vous** avez vendus ou loués :
une carte, une recherche par commune/localité ou autour de l’adresse d’un client, et la fiche de chaque référence
(prix réellement obtenu ou loyer hors charges, date, caractéristiques).

> Le nom « MyPinMap » est provisoire. Il est centralisé dans `server/config.js` (ou la variable `APP_NAME`) :
> le changer ne touche ni aux fiches ni aux données.

---

## 1. Plan

### Écrans

| Écran | Smartphone | Ordinateur |
|---|---|---|
| **Connexion** | Identifiant + mot de passe, aucune inscription | idem |
| **Accueil = carte** | Carte plein écran, barre de recherche, filtres *Tous / Ventes / Locations*, bouton « Ajouter un bien », liste repliable en bas | Liste à gauche, carte au centre |
| **Fiche du bien** | Feuille qui monte du bas (la carte reste visible au-dessus), précédent / suivant | Panneau à droite (ou au-dessus de la liste si l’écran est plus étroit) |
| **Choix de l’unité** | Quand plusieurs lots partagent une adresse, le repère commun propose la liste des lots | idem |
| **Encodage** | Plein écran, 5 étapes : adresse (localisée + repère déplaçable) → lot/unité → caractéristiques → transaction → photo et notes | Fenêtre centrale |
| **Réglages** | Sauvegarde téléchargeable, archives (restaurer), fond de carte, retrait des données de démo, déconnexion | idem |

### Adresses, unités et transactions

```
ADRESSE  (un repère sur la carte : rue, n°, code postal, localité, commune, position)
  └── UNITÉ / LOT  (maison entière, rez commercial, appartement 011, appartement 021…)
        type, chambres, surfaces, jardin, terrasse, parking   — inconnu = vide, jamais « Non » ni 0
        └── TRANSACTION  (vente ou location, datée)
              vente : prix obtenu (+ prix demandé)   location : loyer HC, charges (+ loyer demandé)
              état général, PEB, photo, notes personnelles, archivage réversible
```

* Relouer l’appartement 011 trois ans plus tard = **nouvelle transaction** sur la même unité : l’ancienne reste dans l’historique.
* Encoder un deuxième lot à une adresse existante : le formulaire le détecte et propose de le **rattacher** au même repère.

### Choix techniques (simples à maintenir seul)

* **Un seul programme Node.js** (Express) qui sert l’interface et l’API, et **une base SQLite** (un fichier) + un dossier de photos.
  Pas de service tiers à administrer, pas de compte cloud obligatoire.
* **Interface** : HTML/CSS/JavaScript sans étape de compilation, carte **Leaflet** (2D, légère et rapide).
* **Adresses belges** : registre officiel **ICAR du Service public de Wallonie** (gratuit, sans clé) pour les suggestions
  et la localisation exacte au numéro près ; référentiel local de **1 984 communes/localités wallonnes** pour des suggestions
  instantanées qui distinguent commune et localité (ex. *Charleroi — commune entière* vs *Gilly (6060) — localité de Charleroi*).
* **Fonds de carte** : OpenStreetMap (par défaut, rapide) ou plan officiel du SPW (au choix dans Réglages).
* **Filtrage et distances** calculés sur l’appareil : instantanés, même avec plusieurs milliers de références.
* **Identité visuelle propre** : pétrole profond `#14323A` + safran `#F2B84B`, police Inter (hébergée localement),
  *Vendu* = brique + « V », *Loué* = indigo + « L » (couleur **et** symbole **et** libellé).

---

## 2. Essayer sur votre ordinateur

Prérequis : **Node.js 22 LTS** (https://nodejs.org, installeur Windows/Mac).

```bash
npm install
npm run setup        # crée VOTRE identifiant et mot de passe (12 caractères min.) + propose les données de démo
npm start            # → MyPinMap démarré sur http://localhost:3000
```

Ouvrez http://localhost:3000 et connectez-vous.

### Tester sur votre smartphone (même Wi-Fi)

1. Laissez `npm start` tourner sur l’ordinateur.
2. Trouvez l’adresse IP locale de l’ordinateur : Windows `ipconfig` (ligne « Adresse IPv4 », ex. `192.168.1.23`),
   Mac : Réglages › Wi-Fi › Détails.
3. Sur le smartphone connecté au même Wi-Fi : ouvrez `http://192.168.1.23:3000`.
   Si rien ne s’affiche, autorisez Node.js dans le pare-feu de l’ordinateur (Windows le demande au premier lancement).
4. Connectez-vous : vous voyez **les mêmes données** que sur l’ordinateur (une seule base).
5. Optionnel : menu du navigateur › « Ajouter à l’écran d’accueil » pour une icône MyPinMap.

> En local, la connexion n’est pas chiffrée (http) : à réserver aux essais à la maison.
> Pour l’utiliser partout (4G, chez le client), il faut la mettre en ligne avec HTTPS (section 4).

---

## 3. Sauvegarde et restauration

Vos données = **un fichier** `data/mypinmap.sqlite` **+ un dossier** `data/photos/`.

| Quoi | Comment |
|---|---|
| Sauvegarde automatique | Le serveur crée chaque jour `data/backups/auto-AAAA-MM-JJ_HHhMM.tar.gz` (14 dernières conservées). |
| Sauvegarde manuelle | `npm run backup` → `data/backups/sauvegarde-….tar.gz` (ou `npm run backup -- D:\MesSauvegardes`). |
| Copie hors serveur | Dans l’application : **Réglages › Télécharger une sauvegarde** (fichier .tar.gz à garder sur votre PC / clé USB / cloud personnel). **Faites-le au moins une fois par mois.** |

**Restaurer** (par exemple après une erreur, ou pour passer sur un nouveau serveur) :

```bash
# 1. arrêter le serveur (Ctrl+C, ou « docker compose stop app »)
npm run restore -- chemin/vers/sauvegarde-2026-12-13_15h30.tar.gz
# 2. redémarrer : npm start  (ou « docker compose start app »)
```

La restauration vérifie l’intégrité de l’archive, met d’abord vos données actuelles de côté dans
`data/avant-restauration-<date>/`, puis remet la base et les photos de l’archive. Rien n’est perdu si vous vous trompez d’archive.

Avec Docker : `docker compose run --rm app npm run restore -- /data/backups/<fichier>.tar.gz`.

---

## 4. Mise en ligne (accès depuis smartphone partout)

> **Choix retenu : C — machine chez vous + Tailscale (gratuit, rien d’exposé sur Internet).**
> Guide pas à pas : [`docs/HEBERGEMENT-MAISON.md`](docs/HEBERGEMENT-MAISON.md)
> (démarrage automatique Windows / Mac / Linux, accès HTTPS depuis le smartphone, copie des sauvegardes hors de la machine).
> Les autres options restent possibles plus tard.

L’application doit tourner sur une machine allumée en permanence, avec HTTPS. Options, de la plus simple à maintenir à la moins chère :

| Option | Coût indicatif (à vérifier chez le fournisseur) | Ce qu’il faut faire |
|---|---|---|
| **A. Petit serveur loué (VPS)** en Europe, ex. Hetzner, OVHcloud, Scaleway | ~4 à 7 €/mois (+ ~10 €/an si vous voulez un nom de domaine) | Installer Docker, copier le projet, `docker compose up -d --build`, `docker compose exec app npm run setup`. HTTPS automatique par Caddy (fichier `Caddyfile`). |
| **B. Plateforme d’hébergement** avec disque persistant (ex. Fly.io, Render) | ~3 à 10 €/mois selon la plateforme (disque persistant souvent payant) | Déployer le `Dockerfile`, monter un volume sur `/data`. |
| **C. Chez vous** (PC, Mac, mini-PC ou Raspberry Pi) + Tailscale | 0 €/mois | Machine allumée en permanence ; sauvegardes copiées hors de la machine (`BACKUP_COPY_DIR`). Voir `docs/HEBERGEMENT-MAISON.md`. |



Variables utiles en production : `COOKIE_SECURE=1`, `APP_NAME`, `BASEMAP=osm|spw` (voir `.env.example`).

---

## 5. Services cartographiques : clés, limites, coûts

| Service | Usage | Clé | Coût | Limites |
|---|---|---|---|---|
| ICAR — géocodage du Service public de Wallonie (`geoservices.wallonie.be/geocodeWS`) | Suggestions d’adresses, localisation au numéro près, commune et localité officielles | Aucune | Gratuit | Couvre la **Wallonie** (Charleroi et environs inclus). Bruxelles/Flandre : réglage `GEOCODE_SCOPES=WAL,BRU,VLA`, résultats moins complets → placez le repère à la main. Service public sans engagement de disponibilité : si indisponible, vous pouvez toujours placer le repère vous-même. |
| Tuiles OpenStreetMap (`tile.openstreetmap.org`) | Fond de carte par défaut | Aucune | Gratuit | Politique d’usage « raisonnable » : parfaite pour un utilisateur seul. Attribution affichée. Si un jour c’était insuffisant : MapTiler / Stadia (offres gratuites avec clé, puis payantes) — **rien n’est activé**. |
| Plan du SPW (`geoservices.wallonie.be/arcgis`) | Fond officiel alternatif (bâti, noms de rues) | Aucune | Gratuit | Wallonie uniquement, plus lent qu’OSM. |
| Référentiel communes/localités | Suggestions instantanées | — | — | Fichier `public/data/localites.json` généré depuis ICAR ; à régénérer rarement : `npm run build:gazetteer`. |

**Aucun service payant n’est utilisé.**

---

## 6. Données de démonstration (entièrement fictives)

Rues inventées (« Rue Fictive des Tilleuls », « Place de la Démo »…), prix et dates inventés, badge **« Démo – fictif »** sur chaque fiche :
une maison vendue (Châtelineau), une maison vendue (Gilly), un appartement loué (Charleroi), un immeuble à Gilly avec
**rez commercial + appartement 011 (deux locations successives) + appartement 021**, un terrain vendu (Jumet).

Retrait en un clic : **Réglages › Retirer les données de démonstration** (ou `npm run demo:remove`). Vos fiches ne sont jamais touchées.
Rechargement : `npm run demo:load`.

---

## 7. Vérifications

Script automatique : `MPM_USER=… MPM_PASSWORD=… npm run test:e2e` (serveur démarré, données de démo chargées ; nécessite
Playwright : `npm i -D playwright && npx playwright install chromium`). Captures dans `tests/screenshots/`.

| Parcours | Vérifié automatiquement (Chromium, ordinateur 1440 px + smartphone iPhone 13 émulé) |
|---|---|
| 1. Vente encodée sur ordinateur, retrouvée sur smartphone avec le bon prix et la bonne date | ✔ (y compris coupure réseau simulée : saisie conservée, « Réessayer », **une seule** transaction créée ; notes masquées par défaut) |
| 2. Recherche autour d’une adresse : bien dans le rayon même s’il est dans une autre commune | ✔ (adresse à Gilly/Charleroi, bien à Châtelineau/Châtelet à 530 m : absent à 500 m, présent à 1 km, tri par distance, message « Aucune location enregistrée à moins de 500 m » + « Élargir à 1 km ») |
| 3. Deux logements à la même adresse, locations successives d’une même unité | ✔ (choix 011/021 sur le repère commun, historique 620 € → 690 €, nouvelle location du 021 ajoutée sans perdre la précédente) |
| 4. Smartphone : fermer une fiche et retrouver carte, filtres et liste exactement | ✔ (recherche, filtres, rayon, zoom et position de la carte au pixel près, défilement de la liste) |

Testés aussi manuellement en ligne de commande : sauvegarde téléchargeable, restauration, envoi/lecture de photo,
refus de l’accès aux données et photos sans connexion.

Non vérifié ici : affichage sur un vrai smartphone (testé en émulation), tuiles OpenStreetMap (inaccessibles depuis
l’environnement de développement ; le plan SPW a servi pour les captures), mise en ligne HTTPS (à faire selon l’option choisie).

---

## 8. Structure

```
server/            API Express, SQLite, authentification, géocodage ICAR, sauvegardes
  config.js        ← nom de l'application, slogan, point de départ de la carte
public/            interface (HTML, CSS, modules JS), icônes, référentiel des localités
scripts/           setup (compte), backup, restore, demo, build-gazetteer, build-icons
tests/parcours.mjs vérification automatique des 4 parcours
data/              (créé au démarrage, non versionné) base, photos, sauvegardes
```

Changer de mot de passe : `npm run setup` (déconnecte tous les appareils).

## 9. Captures (générées par le test automatique)

`docs/captures/` : fiche sur ordinateur, fiche sur smartphone, recherche par rayon (1 km), message « aucun résultat »,
choix de l'unité à une même adresse, historique des locations du 011, carte avant/après fermeture d'une fiche,
suggestions distinguant commune et localité.
