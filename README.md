# MyPinMap — Mes ventes et locations à la carte

Application web privée pour retrouver, en rendez-vous, les biens que **vous** avez vendus ou loués :
une carte, une recherche par commune/localité ou autour de l’adresse d’un client, et la fiche de chaque référence
(prix réellement obtenu ou loyer hors charges, date, caractéristiques).

> Le nom « MyPinMap » est provisoire. Il est centralisé dans la variable `APP_NAME` (Netlify) et `scripts/build.mjs` :
> le changer ne touche ni aux fiches ni aux données.

---

## 1. Plan

### Écrans

| Écran | Smartphone | Ordinateur |
|---|---|---|
| **Connexion** | E-mail + mot de passe d’un **compte unique**, aucune inscription | idem |
| **Accueil = carte** | Carte plein écran, barre de recherche, filtres *Tous / Ventes / Locations*, bouton « Ajouter un bien », liste repliable en bas | Liste à gauche, carte au centre |
| **Fiche du bien** | Feuille qui monte du bas (la carte reste visible au-dessus), précédent / suivant | Panneau à droite (ou au-dessus de la liste si l’écran est plus étroit) |
| **Choix de l’unité** | Quand plusieurs lots partagent une adresse, le repère commun propose la liste des lots | idem |
| **Encodage** | Plein écran, 5 étapes : adresse (localisée + repère déplaçable) → lot/unité → caractéristiques → transaction → photos et notes | Fenêtre centrale |
| **Réglages** | Sauvegarde .zip (fiches + photos) et restauration, archives (restaurer / supprimer définitivement), fond de carte, données de démo, déconnexion | idem |

### Adresses, unités et transactions

```
ADRESSE  (un repère sur la carte : rue, n°, code postal, localité, commune, position)
  └── UNITÉ / LOT  (maison entière, rez commercial, appartement 011, appartement 021…)
        type, chambres, surfaces, jardin, terrasse, parking   — inconnu = vide, jamais « Non » ni 0
        └── TRANSACTION  (vente ou location, datée)
              vente : prix obtenu (+ prix demandé)   location : loyer HC, charges (+ loyer demandé)
              état général, PEB, galerie de photos (pièces nommées, photo principale), notes personnelles, archivage réversible
```

* Relouer l’appartement 011 trois ans plus tard = **nouvelle transaction** sur la même unité : l’ancienne reste dans l’historique.
* Encoder un deuxième lot à une adresse existante : le formulaire le détecte et propose de le **rattacher** au même repère.

### Galerie de photos

* **Encodage** (étape 5) : « Ajouter des photos » ouvre la photothèque ou l’appareil photo de l’iPhone. On peut en ajouter
  plusieurs d’un coup (40 au maximum par transaction) ; elles sont réduites à 1600 px avant l’envoi. Pour chaque photo :
  * le nom de la pièce, facultatif (Cuisine, Séjour, Salle de bains, Jardin… ou texte libre) ;
  * ★ pour en faire la photo principale ;
  * ‹ › pour changer l’ordre ;
  * « Retirer ».
* **Fiche** : la photo principale en grand avec le nombre de photos, puis une bande de vignettes légendées.
  Toucher une photo l’ouvre en plein écran ; on passe aux suivantes en glissant le doigt (flèches et clavier sur ordinateur).
* **Une galerie par transaction** : une relocation après rénovation démarre sans photos. Les photos de l’ancienne
  location restent visibles en touchant cette location dans l’historique du lot.

### Choix techniques (simples à maintenir seul)

* **Netlify** publie l’interface : un site statique (HTML/CSS/JavaScript, carte **Leaflet**), sans serveur à entretenir.
* **Supabase** (projet dédié à MyPinMap) stocke tout le reste :
  * **base PostgreSQL** : adresses, unités, transactions, notes ;
  * **connexion** : un seul compte, inscriptions publiques fermées ;
  * **espace photos privé**.
* **Règles d’accès dans la base (RLS)** : chaque ligne et chaque photo appartient au compte connecté. Un visiteur déconnecté,
  ou tout autre compte, ne lit ni ne modifie rien, même en connaissant l’adresse exacte d’une fiche ou d’une photo.
* **Aucune clé secrète dans le navigateur** : le site ne contient que l’adresse du projet Supabase et sa clé *publique*.
  La construction refuse une clé secrète fournie par erreur.
* **Adresses belges** :
  * le registre officiel **ICAR du Service public de Wallonie** (gratuit, sans clé) donne les suggestions et la localisation au numéro près ;
  * un référentiel de **1 984 communes/localités wallonnes**, embarqué dans le site, donne des suggestions instantanées
    qui distinguent commune et localité (ex. *Charleroi — commune entière* vs *Gilly (6060) — localité de Charleroi*).
* **Filtrage et distances** sont calculés sur l’appareil : c’est instantané, même avec plusieurs milliers de références.
* **Enregistrement sans doublon** :
  * l’appareil attribue lui-même les identifiants, et la base enregistre adresse + lot + transaction en une seule opération ;
  * après une coupure réseau, « Réessayer » met à jour la même fiche au lieu d’en créer une seconde ;
  * une relocation est une nouvelle transaction : l’historique est conservé.
* **Identité visuelle propre** : pétrole profond `#14323A` + safran `#F2B84B`, police Inter (hébergée avec le site).
  *Vendu* = brique + « V », *Loué* = indigo + « L » (couleur **et** symbole **et** libellé).

---

## 2. Coûts et quotas

| Service | Offre | Coût pour MyPinMap | Effet sur votre autre application |
|---|---|---|---|
| Netlify | Gratuite (crédits mensuels partagés entre les sites de l’équipe) | 0 € | Les déploiements de MyPinMap consomment des crédits de l’équipe ; le trafic d’un seul utilisateur est négligeable. |
| Supabase | Gratuite : **2 projets actifs maximum par compte** | 0 € si une place gratuite est libre | Projet séparé : base, clés et quotas de base de données distincts. Les quotas de trafic sont comptés par organisation. |
| Supabase | Pro (25 $/mois par organisation) | ~25 $/mois si MyPinMap a sa propre organisation Pro | Aucun si l’organisation est distincte. |

Où consulter vos offres :
* **Supabase** › sélecteur d’organisation › *Billing* et *Usage*.
* **Netlify** › *Team settings* › *Billing* / *Usage*.

En offre gratuite, Supabase met en pause un projet inactif pendant 7 jours. Une utilisation régulière l’évite ; sinon,
un clic sur *Restore* dans le tableau de bord le relance, sans perte de données.

---

## 3. Mise en place (une seule fois)

### a. Projet Supabase dédié

1. Créez un projet **MyPinMap**, dans une organisation qui n’héberge pas l’autre application de préférence. Région : *Frankfurt* ou *Paris*.
2. Appliquez les migrations du dossier `supabase/migrations/`, dans l’ordre :
   * `20261213000000_mypinmap.sql` : les tables et les règles d’accès, l’espace photos privé, la règle « compte unique » ;
   * `20261213010000_galerie.sql` : la galerie (plusieurs photos par vente ou location, ordre, nom de la pièce).
     Sur une base déjà remplie, chaque photo existante est rattachée à sa transaction et reste la photo principale.

   Deux façons de l’appliquer :
   * en ligne de commande : `npx supabase link` puis `npx supabase db push` ;
   * dans le tableau de bord : *SQL Editor* › coller le fichier › *Run*.
3. **Authentication › Sign In / Providers** :
   * désactivez **Allow new users to sign up** ;
   * laissez **Email** activé (c’est la méthode de connexion).
4. **Authentication › Users › Add user › Create new user** :
   * saisissez votre e-mail et un mot de passe solide ;
   * cochez *Auto Confirm User*.

   C’est **le seul** compte possible : la base refuse tout compte supplémentaire.
5. Notez, dans **Project Settings › API Keys**, l’URL du projet et la **Publishable key** (`sb_publishable_…`).
   Ne copiez jamais la *Secret key* ailleurs que dans Supabase.

### b. Site Netlify dédié

1. *Add new project › Import an existing project* › GitHub › ce dépôt, branche `claude/mypinmap-netlify-supabase`
   (ou `main` après fusion).
2. Les réglages de construction sont lus depuis `netlify.toml` (`npm run build`, dossier `dist`).
3. *Project configuration › Environment variables* :
   * `SUPABASE_URL` = l’URL du projet ;
   * `SUPABASE_PUBLISHABLE_KEY` = la clé publique ;
   * facultatif : `APP_NAME`, `BASEMAP=spw`.
4. Déployez, puis ouvrez l’adresse `https://….netlify.app` sur l’ordinateur et sur l’iPhone.
   Installez l’icône MyPinMap comme expliqué en *c.* ci-dessous.

Le site applique des en-têtes de sécurité :
* il ne peut joindre que Supabase, ICAR et les fonds de carte ;
* il n’est ni indexé, ni intégrable dans une autre page.

### c. MyPinMap comme application (icône, fenêtre propre)

MyPinMap est une application web installable (PWA). Elle a :
* le nom et l’icône MyPinMap ;
* sa propre fenêtre, sans barre d’adresse ;
* le même compte, donc les mêmes biens et photos sur chaque appareil.

L’installation se fait depuis l’adresse **https://** du site en ligne. Rien à télécharger dans un magasin d’applications.
**Réglages › Application sur cet appareil** rappelle la marche à suivre adaptée à l’appareil.

**iPhone (Safari)**
1. Ouvrez l’adresse du site dans **Safari** et connectez-vous.
2. Touchez **Partager** : le carré avec une flèche vers le haut. Sur iOS 26, il se trouve dans le menu **⋯** à droite de la barre d’adresse.
3. Touchez **Sur l’écran d’accueil**, au besoin après *Afficher plus*.
4. Laissez **Ouvrir comme app web** activé, si l’option apparaît, et le nom « MyPinMap ». Touchez **Ajouter**.
5. Ouvrez MyPinMap depuis sa nouvelle icône et **connectez-vous une fois** : l’application garde sa propre session, distincte de Safari.

**Windows** (Edge ou Chrome)
1. Ouvrez l’adresse du site et connectez-vous.
2. Installez l’application, au choix :
   * cliquez sur l’icône d’installation, à droite de la barre d’adresse ;
   * Edge : menu **… › Applications › Installer ce site en tant qu’application** ;
   * Chrome : menu **⋮ › Caster, enregistrer et partager › Installer la page en tant qu’application**.
   
   Dans Réglages, le bouton **Installer MyPinMap sur cet ordinateur** fait la même chose.
3. MyPinMap s’ouvre dans sa fenêtre. Clic droit sur son icône dans la barre des tâches › **Épingler à la barre des tâches**.
   Elle figure aussi dans le menu Démarrer.

**Mac**
* **Safari** (macOS 14 Sonoma ou plus récent) : menu **Fichier › Ajouter au Dock…**, puis **Ajouter**.
* **Chrome** ou **Edge** : même méthode que sous Windows. L’application se range dans *Applications*.
  Gardez-la dans le Dock : clic droit › **Options › Garder dans le Dock**.

Firefox ne sait pas encore installer ce type d’application sur ordinateur : utilisez Edge, Chrome ou Safari.

**Sans connexion** (par exemple en rendez-vous sans réseau). Le mode hors ligne complet n’est pas prévu à ce stade.
* L’application s’ouvre quand même depuis son icône : son interface est gardée sur l’appareil.
  Elle n’affiche pas d’écran de connexion, même si la session doit être renouvelée.
* Un bandeau « Hors connexion » s’affiche :
  * si la coupure survient pendant l’utilisation, les biens déjà affichés restent consultables : liste, repères, prix et photos déjà vues ;
  * si l’application est ouverte sans réseau, la liste indique « Hors connexion » : les biens et photos sont chez Supabase, pas sur l’appareil.
* Ce qui attend le réseau :
  * l’historique d’un lot et les photos pas encore ouvertes ;
  * les nouvelles zones de carte ;
  * la recherche d’adresse ;
  * tout enregistrement. Une saisie en cours est conservée et « Réessayer » l’enregistre sans doublon.
* Au retour du réseau, tout se recharge automatiquement.

Les mises à jour du site s’appliquent d’elles-mêmes à l’ouverture suivante de l’application.

---

## 4. Sauvegarde et restauration

**Réglages › Télécharger une sauvegarde** produit un fichier `mypinmap-sauvegarde-AAAA-MM-JJ.zip` qui contient :
* `mypinmap.json` : toutes les adresses, unités et transactions, archives et notes comprises ;
* `photos/` : toutes les photos de toutes les galeries ; leur transaction, leur ordre, le nom de la pièce et la photo principale sont dans `mypinmap.json`.

C’est un .zip standard, qui s’ouvre sur Mac, Windows et iPhone. Conservez-le **hors de Supabase** : ordinateur, clé USB, iCloud Drive…

**Réglages › Restaurer depuis une sauvegarde…** remet chaque fiche et chaque photo du fichier dans son état sauvegardé :
* les fiches encodées depuis la sauvegarde restent intactes ;
* relancer la restauration ne crée aucun doublon ;
* une fiche supprimée définitivement revient avec toute sa galerie (même ordre, mêmes noms de pièces, même photo principale) ;
* une sauvegarde faite avant la galerie se restaure aussi : la photo de chaque fiche redevient sa photo principale.

L’offre gratuite de Supabase ne comprend pas de sauvegarde automatique consultable. Téléchargez donc une sauvegarde
après chaque série d’encodages, par exemple chaque semaine.

---

## 5. Essayer sur votre ordinateur (facultatif)

```bash
npm install
cp .env.example .env   # URL et clé PUBLIQUE de votre projet Supabase
npm run build && npm run serve   # → http://localhost:8080
```

Pour développer sans toucher au projet en ligne, une copie locale complète de Supabase (Docker requis) se lance avec
`npx supabase start` ; elle applique automatiquement les migrations.

---

## 6. Services cartographiques : clés, limites, coûts

| Service | Usage | Clé | Coût | Limites |
|---|---|---|---|---|
| ICAR — géocodage du Service public de Wallonie (`geoservices.wallonie.be/geocodeWS`) | Suggestions d’adresses, localisation au numéro près, commune et localité officielles | Aucune | Gratuit | Couvre la **Wallonie** (Charleroi et environs inclus). Hors Wallonie : placez le repère à la main. Service public sans engagement de disponibilité : si indisponible, vous pouvez toujours placer le repère vous-même. |
| Tuiles OpenStreetMap (`tile.openstreetmap.org`) | Fond de carte par défaut | Aucune | Gratuit | Politique d’usage « raisonnable » : parfaite pour un utilisateur seul. Attribution affichée. Si un jour c’était insuffisant : MapTiler / Stadia (offres gratuites avec clé, puis payantes) — **rien n’est activé**. |
| Plan du SPW (`geoservices.wallonie.be/arcgis`) | Fond officiel alternatif (bâti, noms de rues) | Aucune | Gratuit | Wallonie uniquement, plus lent qu’OSM. |
| Référentiel communes/localités | Suggestions instantanées | — | — | Fichier `public/data/localites.json` généré depuis ICAR ; à régénérer rarement : `npm run build:gazetteer`. |

Ces services sont appelés directement par le navigateur ; ils ne reçoivent que l’adresse recherchée ou la zone de carte affichée.

---

## 7. Données de démonstration (entièrement fictives)

Les rues, les prix et les dates sont inventés (« Rue Fictive des Tilleuls », « Place de la Démo »…), et chaque fiche porte le badge **« Démo – données fictives »**.

Les données comprennent :
* une maison vendue à Châtelineau et une maison vendue à Gilly ;
* un appartement loué à Charleroi ;
* un immeuble à Gilly avec **rez commercial + appartement 011 (deux locations successives) + appartement 021** ;
* un terrain vendu à Jumet.

Chargement : **Réglages › Charger des données de démonstration fictives** (proposé quand le compte est vide).
Retrait en un clic : **Réglages › Retirer les données de démonstration**. Vos fiches ne sont jamais touchées.

---

## 8. Vérifications

Prérequis : Playwright (`npm i -D playwright && npx playwright install chromium`). Captures dans `tests/screenshots/`.

```bash
MPM_URL=https://….netlify.app MPM_USER=e-mail MPM_PASSWORD=… npm run test:e2e      # 4 parcours + sauvegarde/restauration
MPM_URL=https://….netlify.app MPM_USER=e-mail MPM_PASSWORD=… npm run test:securite # accès déconnecté / liens directs
MPM_URL=https://….netlify.app MPM_USER=e-mail MPM_PASSWORD=… npm run test:application # installation, sans réseau
```

| Contrôle | Résultat (Chromium, ordinateur 1440 px + iPhone 13 émulé, Supabase local) |
|---|---|
| 1. Vente avec trois photos (Façade, Cuisine, Jardin ; cuisine en photo principale) encodée sur ordinateur, retrouvée sur smartphone | ✔ Coupure réseau simulée pendant l’enregistrement : la saisie est conservée, « Réessayer » enregistre **une seule** transaction. Ordre, pièces et photo principale conservés. Plein écran : glisser au doigt passe de Cuisine à Jardin puis revient à Façade. Notes masquées par défaut. |
| 2. Recherche autour d’une adresse : bien dans le rayon même s’il est dans une autre commune | ✔ Le bien à Châtelineau (Châtelet) est absent à 500 m, présent à 1 km, et la liste est triée par distance. |
| 3. Deux logements à la même adresse, locations successives d’une même unité | ✔ Choix 011/021 sur le repère commun, historique 620 € → 690 €. Relocation du 021 après travaux : la nouvelle location démarre sans photos ; « Séjour avant travaux » reste sur la location à 650 €, « Séjour rénové » va sur celle à 675 €. |
| 4. Smartphone : fermer une fiche et retrouver carte, filtres et liste exactement | ✔ |
| Sauvegarde .zip → suppression définitive → restauration | ✔ Les trois photos sont effacées puis reviennent avec leur ordre, leurs pièces et la photo principale. Prix, date et notes reviennent aussi, sans doublon. Une sauvegarde d’avant la galerie se restaure aussi. |
| Fiche existante avant la mise à jour « galerie » | ✔ Sa photo est rattachée à sa transaction et reste affichée en photo principale. |
| Visiteur déconnecté : tables, fiche par identifiant, enregistrement, photo par lien public ou direct, liste des photos | ✔ Tout est refusé. |
| Application installable (Chrome / Edge : aucune erreur d’installation ; manifeste, icônes iPhone et ordinateur, fenêtre propre) | ✔ |
| Sans réseau : coupure pendant l’utilisation, ouverture depuis l’icône (même avec une session à renouveler), retour du réseau | ✔ La fiche déjà listée s’ouvre ; à la relance, message « Hors connexion » immédiat, sans écran de connexion ; rechargement automatique au retour du réseau. |
| Inscription publique, second compte | ✔ Les deux sont refusés. |
| Autre compte (essai) : lecture, modification, suppression, photo, galerie | ✔ Rien n’est visible ni modifiable : il ne peut ni rattacher une photo du propriétaire à sa fiche, ni vider une galerie du propriétaire. |

---

## 9. Structure

```
public/                      interface (HTML, CSS, modules JS), icônes, référentiel des localités
  js/api.js                  accès aux données (Supabase) et au géocodage
  js/geo.js                  géocodage ICAR (Wallonie)
  js/backup.js               sauvegarde / restauration .zip avec photos
supabase/migrations/         tables, règles d'accès, espace photos privé, compte unique
supabase/config.toml         copie locale de Supabase (développement)
scripts/build.mjs            construction du site pour Netlify (+ en-têtes de sécurité)
netlify.toml                 réglages Netlify
tests/                       parcours.mjs (4 parcours + sauvegarde), securite.mjs (accès)
```

Changer de mot de passe : **Réglages › Changer mon mot de passe** (connecté).
Le compte ne peut pas être supprimé tant qu’il contient des fiches : c’est une protection contre une fausse manœuvre.

## 10. Captures

`docs/captures/` : fiche sur ordinateur, fiche sur smartphone, recherche par rayon (1 km), message « aucun résultat »,
choix de l'unité à une même adresse, historique des locations du 011, carte avant/après fermeture d'une fiche,
suggestions distinguant commune et localité.
