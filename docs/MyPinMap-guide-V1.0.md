# MyPinMap V1.0 : guide de mise en service

## 1. Adresse de connexion

**https://mypinmap.netlify.app**

- Il existe un seul compte : le vôtre. Les inscriptions publiques sont désactivées, et la base de données refuse tout second compte.
- Le site n'est pas référencé par les moteurs de recherche.

## 2. Installation

**Sur l'ordinateur (Chrome ou Edge)**
1. Ouvrez l'adresse et connectez-vous.
2. Cliquez sur l'icône « Installer », à droite de la barre d'adresse.
3. MyPinMap s'ouvre ensuite comme une application.

**Sur l'iPhone (Safari obligatoirement)**
1. Ouvrez l'adresse dans Safari.
2. Touchez Partager, puis « Sur l'écran d'accueil ».
3. Ouvrez toujours MyPinMap depuis cette icône : c'est indispensable pour la consultation hors connexion.

**Consultation hors connexion**
- Choisissez les références à garder : dans la fiche, « Garder hors connexion » ; dans Réglages, « Garder les références affichées ».
- Elles sont chiffrées sur l'appareil. Votre mot de passe est demandé pour les ouvrir sans réseau.
- La déconnexion efface tout ce qui a été gardé sur l'appareil.

## 3. Sauvegardes et restauration

| | |
|---|---|
| Quand | Chaque nuit à 03 h 17 (heure belge), automatiquement, appareils éteints |
| Où | Backblaze B2, en Europe (compartiment `mypinmap-sauvegarde-iv`). Les tâches tournent dans le dépôt privé `ozbekadem/mypinmap-sauvegardes` |
| Chiffrement | Avant l'envoi, avec deux clés : la clé de service (dans GitHub et dans votre gestionnaire de mots de passe) et la clé de secours (sur papier et dans votre gestionnaire de mots de passe) |
| Conservation | 30 versions quotidiennes et 12 mensuelles. Chaque fichier est verrouillé 30 jours : personne ne peut l'effacer, même avec les clés |
| Vérification | Chaque nuit : contrôle de la structure et relecture d'un trentième des données. Le 2 de chaque mois : restauration intégrale dans un environnement jetable, avec comparaison de chaque fiche et de chaque photo |
| Alertes | Un e-mail de GitHub (ticket ouvert dans le dépôt privé) si une tâche échoue ou si aucune sauvegarde n'a réussi depuis 26 h. L'alerte s'affiche aussi dans MyPinMap › Réglages |

**Restauration complète.**
- Une sauvegarde manuelle reste toujours possible depuis Réglages › Sauvegarde.
- La restauration réelle suit la procédure de `backup/LISEZMOI.md`, déjà testée. Demandez de l'aide pour la réaliser.

**À conserver précieusement.** Sans la clé de service et la clé de secours, les sauvegardes sont illisibles. Gardez-les dans votre gestionnaire de mots de passe, et la clé de secours aussi sur papier.

**Échéance.** Le jeton de lecture de la sauvegarde expire dans 400 jours. Une alerte prévient 30 jours avant.

## 4. Offres gratuites et coûts

| Service | Limite gratuite | Situation actuelle | Si la limite est dépassée |
|---|---|---|---|
| Supabase (compte réservé à MyPinMap) | 500 Mo de base, 1 Go de photos, 5 Go de trafic par mois | base 12 Mo, 0 photo | offre Pro, environ 25 $/mois, uniquement avec votre accord. Les Réglages alertent à 80 % de l'espace photos |
| Supabase : mise en pause | après 7 jours sans activité | la sauvegarde quotidienne devrait suffire à maintenir le projet actif | relance manuelle dans Supabase, sans perte |
| Netlify | 300 crédits par mois, partagés avec vos autres sites | très faible : l'application est gardée sur l'appareil | site suspendu jusqu'au mois suivant, jamais de facture |
| Backblaze B2 | 10 Go | 14 Ko | 6,95 $ par To et par mois au-delà |
| GitHub (dépôt privé) | 2 000 minutes de tâches par mois | environ 150 à 250 minutes par mois | les tâches s'arrêtent jusqu'au mois suivant |
| **Total** | | **0 € par mois** | |

## 5. Résultats des dernières vérifications

| Vérification | Résultat |
|---|---|
| Tests automatisés (environnement de test reproduisant la configuration finale) | 135/135 |
| Sauvegarde puis restauration d'une base vide (environnement isolé) | réussie |
| Production : HTTPS et protections du navigateur | conforme |
| Production : aucune clé secrète dans le site publié | conforme |
| Production : inscription publique | refusée |
| Production : données et photos sans connexion | refusées |
| Production : base de départ | 1 compte, 0 référence, 0 donnée fictive, 0 photo |
| Première sauvegarde réelle (chiffrée, Backblaze) | réussie |
| Restauration intégrale réelle (environnement isolé) | réussie |
| Alerte par e-mail en cas d'échec | vérifiée |
| Sur votre iPhone : mode client, rapport PDF, photos, hors connexion | **à faire** (voir ci-dessous) |

Aucun test n'a été exécuté contre vos données réelles. La production n'a reçu que des contrôles en lecture ou des tentatives refusées.

**À vérifier vous-même sur l'iPhone**, après avoir saisi 2 ou 3 vraies références avec une photo :
1. Ouvrir une fiche et vérifier que la photo s'affiche.
2. Activer le mode client et vérifier que le numéro, la boîte et les notes sont masqués.
3. Générer un rapport PDF.
4. Garder les références hors connexion, passer en mode avion, puis consulter.
5. Se déconnecter et vérifier que les données gardées sur l'iPhone sont effacées.

## 6. Version stable déployée

- **MyPinMap V1.0**, commit `47d447a7fbc4cfdf4fca8bebd047cc0f7fd81b0d`, branche `claude/mypinmap-v1.0-stable` du dépôt `ozbekadem/contenu-immo-`.
- Points de restauration de développement : `phase8-figee` et `v1.0`, avec leurs empreintes de contrôle.
- Projet Supabase : `mypinmap` (Irlande, offre gratuite). Site Netlify : `mypinmap`.

## 7. Petit ménage conseillé

1. GitHub › `mypinmap-sauvegardes` › Settings › Secrets : supprimer `RESTIC_PASSWORD_SECOURS`, utile uniquement à l'initialisation.
2. GitHub › `mypinmap-sauvegardes` › Issues : fermer les tickets d'alerte n°1 à 5, qui viennent des essais.
3. Supabase › Access Tokens : supprimer les jetons « MyPinMap » créés pour la mise en service.
4. GitHub `immo-vision` : supprimer le dépôt vide `mypinmap-sauvegarde`.
5. Si ce n'est pas déjà fait : activer la double authentification sur GitHub et sur Netlify.
