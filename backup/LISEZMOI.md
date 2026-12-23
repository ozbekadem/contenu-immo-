# MyPinMap — sauvegarde automatique (phase 2)

**État actuel : développée et testée en local uniquement. Non activée.** Aucun compte externe n'a été créé et rien n'est en ligne. L'activation réelle attend votre accord.

## Fonctionnement

| Élément | Réglage |
|---|---|
| Fréquence | Chaque nuit à **03 h 17, heure belge**, été comme hiver. Deux déclenchements UTC sont prévus ; le script ne travaille qu'à 03 h à Bruxelles. |
| Où | Serveurs d'automatisation GitHub (dépôt privé dédié) : vos appareils peuvent rester éteints. |
| Contenu | Toutes les tables (adresses, lots, transactions avec caractéristiques, commercialisation, notes, archives, galeries) + tous les fichiers photos + le schéma de la base (migrations). |
| Incrémental | Seules les photos **nouvelles ou modifiées** sont téléchargées depuis Supabase (comparaison nom / taille / empreinte / date). Les autres sont reprises de la version précédente sans transfert. Chaque version reste **complète**. |
| Chiffrement | restic (AES-256 + authentification), avant l'envoi. Deux clés : **service** (secret GitHub) et **secours** (papier + gestionnaire de mots de passe). |
| Stockage | Backblaze B2, région Europe, compartiment avec **verrouillage des objets en mode conformité, 30 jours**. |
| Versions | 30 quotidiennes + 12 mensuelles (calendrier belge). |
| Intégrité | Chaque nuit : structure complète + 1/30ᵉ des données relues (donc tout est relu en un mois), contrôle de l'incrémental (`restic diff`), empreinte MD5 de chaque photo téléchargée. Chaque mois : restauration intégrale avec comparaison SHA-256 de chaque photo et de chaque ligne. |
| Alertes | Un e-mail GitHub est envoyé uniquement pour : un échec, l'absence de sauvegarde depuis 26 h (veille vers 08 h 47, 09 h 47 en été), un test mensuel en échec ou en retard, un jeton d'accès qui expire, ou un verrou du stockage absent. L'alerte s'affiche aussi dans les Réglages et à l'ouverture de MyPinMap. |
| Accès à MyPinMap | Jeton du rôle Postgres `mpm_backup` en **lecture seule** (fiches et photos). Sa seule écriture possible est une ligne dans le journal des sauvegardes, par une fonction contrôlée. Ce n'est ni votre compte ni la clé maîtresse Supabase. |

## Fichiers

- `mpm-sauvegarde.mjs` : sauvegarder, veille, verifier, restaurer, test-restauration.
- `stockage_s3.py` : etat (contrôle du verrou), prolonger (tous les 10 jours), revenir-au (après une suppression ou une altération).
- `jeton.mjs` : crée le jeton d'accès en lecture seule.
- `github/*.yml` : **modèles** des tâches planifiées, à copier dans le dépôt privé de sauvegarde lors de l'activation.
- `isole-config.toml` : configuration de l'environnement jetable utilisé pour le test mensuel.

## Activation (après votre accord seulement)

1. **Backblaze**. Vous créez le compte vous-même, puis un compartiment privé en région Europe (`eu-central`) avec :
   - verrouillage des objets activé, mode conformité, 30 jours ;
   - règle de cycle de vie « garder les anciennes versions 31 jours ».

   Vous créez ensuite une **clé d'application limitée à ce compartiment**, sans le droit de contourner le verrou.
2. **Dépôt GitHub privé dédié**. Vous y copiez `backup/` et vous placez les modèles dans `.github/workflows/`. Dans les secrets du dépôt, vous saisissez vous-même :
   - `MPM_URL`, `MPM_APIKEY` (clé publiable) et `MPM_JETON` ;
   - `RESTIC_REPOSITORY` (`s3:https://s3.eu-central-003.backblazeb2.com/<compartiment>/mypinmap`) ;
   - `RESTIC_PASSWORD` (clé de service) ;
   - `B2_KEY_ID` et `B2_KEY`.

   Dans vos réglages de notifications GitHub (Actions), choisissez « Only notify for failed workflows ».
3. **Jeton en lecture seule**, depuis votre ordinateur :
   - soit avec le secret JWT existant du projet : `node backup/jeton.mjs --secret <secret> --jours 400` ;
   - soit, de préférence, avec une clé privée ES256 importée comme clé « en attente » (standby) dans Supabase : `node backup/jeton.mjs --cle-privee cle.pem --kid <id> --jours 400`.

   Seul le jeton va dans GitHub. La compatibilité de la méthode avec le projet Supabase réel sera vérifiée lors de l'activation.
4. **Création du dépôt chiffré** : `restic init`, avec la clé de service.
5. **Ajout de la clé de secours** : `restic key add`. Vous la notez sur la fiche papier et dans votre gestionnaire de mots de passe. Elle n'est enregistrée nulle part ailleurs.
6. **Premiers passages** : vous lancez « Sauvegarde MyPinMap » manuellement, puis « Test de restauration MyPinMap ». Ensuite, vous contrôlez la carte « Sauvegardes » des Réglages.

## Récupération des clés (procédure testée)

**Clé de service perdue, exposée ou à remplacer.** Exportez `RESTIC_PASSWORD=<clé de secours>`, puis :

1. `restic key list` : repérez l'identifiant de l'ancienne clé de service.
2. `restic key add` : saisissez la nouvelle clé de service.
3. `restic key remove <ancien id>`.
4. Mettez à jour le secret `RESTIC_PASSWORD` dans GitHub.
5. Lancez la sauvegarde manuellement. L'incrémental est conservé.

**Clé de secours perdue.** Avec la clé de service, ajoutez une nouvelle clé de secours (`restic key add`). Retirez ensuite l'ancienne (`restic key remove`) et remplacez la fiche papier.

**Les deux clés perdues.** Les sauvegardes sont définitivement illisibles, pour tout le monde. Créez immédiatement un nouveau dépôt avec deux nouvelles clés. Les données de MyPinMap ne sont pas touchées.

**Jeton Supabase.** Il expire après 400 jours. L'alerte commence 30 jours avant. Recréez-le avec `jeton.mjs` et remplacez le secret `MPM_JETON`.

> Limite connue de restic : retirer une clé n'en change pas la clé maîtresse interne. Une personne qui aurait copié l'ancien fichier de clé **et** connaîtrait l'ancien mot de passe pourrait encore lire les sauvegardes. En cas de vol avéré, créez un nouveau dépôt chiffré.

## Restauration complète (procédure testée)

1. Vérifier la version : `node backup/mpm-sauvegarde.mjs verifier --version <id|latest>` (chaque photo est comparée par SHA-256).
2. Restaurer vers un projet Supabase, existant ou neuf :

   ```
   node backup/mpm-sauvegarde.mjs restaurer --version <id> \
     --base "<connexion Postgres administrateur>" --api https://<projet>.supabase.co \
     --cle-service <clé secrète du projet, utilisée uniquement ici et par vous> \
     --proprietaire <votre e-mail> [--appliquer-schema] [--remplacer]
   ```

   - `--appliquer-schema` : pour un projet neuf.
   - `--remplacer` : obligatoire si le projet contient déjà des fiches ; sans lui, rien n'est écrasé.

   Le chargement se fait en une seule transaction, horodatages d'origine conservés. Les photos sont remises dans l'espace privé, puis chaque ligne et chaque photo sont comparées.
3. Le test mensuel fait exactement la même chose dans un Supabase **jetable** (`test-restauration`), puis le détruit.

## Après une suppression ou une altération des sauvegardes

Rien ne peut être effacé pendant 30 jours, même avec la clé maîtresse de Backblaze. Les fichiers sont seulement masqués ou remplacés par une nouvelle version. Avec la clé du propriétaire :

1. `python3 backup/stockage_s3.py revenir-au 2026-12-24T03:00:00Z` (aperçu), puis la même commande avec `--confirmer`.
2. `restic unlock`, puis `restic check --read-data`, puis `node backup/mpm-sauvegarde.mjs verifier`.
3. Changez les clés éventuellement volées (voir ci-dessus).
