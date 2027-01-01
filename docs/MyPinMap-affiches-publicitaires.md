# MyPinMap : menu « Affiches publicitaires »

Version de test, pas encore en ligne. La production V1.0 n'a pas été modifiée.

## 1. Utilisation

**Deux onglets en haut de l'écran.**
- « Biens vendus et loués » : vos références, inchangées.
- « Affiches publicitaires » : les panneaux posés sur le terrain.

L'application et la connexion sont les mêmes pour les deux onglets.

**Ouverture de l'onglet « Affiches publicitaires ».**
- La carte montre tout de suite tous les emplacements où au moins une affiche est en place, toutes communes confondues. Vous n'avez rien à taper.
- Un filtre choisi dans « Biens » (par exemple Gilly) ou lors d'une visite précédente n'est jamais repris.
- Chaque pancarte indique le nombre d'affiches en place.
- Les pancartes proches forment une bulle. Touchez-la pour zoomer.
- En haut, les totaux s'affichent, par exemple « 8 emplacements · 12 affiches en place ».

**Ajouter un emplacement.**
1. Touchez le bouton « Ajouter un emplacement ».
2. Indiquez l'endroit de l'une de trois façons : « Taper une adresse », « Ma position » ou « Choisir sur la carte ».
3. Faites glisser la pancarte avec le doigt pour viser la bonne façade (terrain sans numéro, commerce d'angle).
4. Vérifiez la date de pose (aujourd'hui par défaut) et le nombre d'affiches (1 par défaut, modifiable).
5. Si vous le souhaitez, ajoutez une photo et une note, par exemple « sur la clôture, côté parking ».
6. Touchez « Enregistrer ».

Si un emplacement actif existe déjà au même endroit, l'application propose d'y ajouter vos affiches. Vous gardez ainsi un seul repère.

**Préparer une tournée.**
- Tapez une commune ou une localité dans la barre de recherche : seules ses affiches restent affichées.
- Le bouton « Voir tous les emplacements » efface le filtre et recadre la carte sur toutes les affiches en place.

**Retirer des affiches.**
1. Touchez une pancarte pour ouvrir sa fiche.
2. Touchez « Retirer des affiches ».
3. Choisissez le nombre d'affiches retirées, ou touchez « Tout retirer ».

Exemple : vous avez posé 3 affiches et en retirez 1. La pancarte reste sur la carte et affiche « 2 affiches en place ».

Quand vous retirez la dernière affiche, la pancarte quitte la carte active. L'emplacement, ses dates de pose et ses dates de retrait restent dans l'historique. Pour le consulter : « Voir la liste », puis « Afficher l'historique ».

**Corriger une erreur d'encodage.** Dans la fiche :
- « Modifier l'emplacement » change la position, l'adresse ou la note ;
- « Supprimer (erreur d'encodage) » supprime l'emplacement, après une confirmation.

## 2. Règles respectées

**Données séparées.**
- Les affiches sont enregistrées dans trois tables à part : emplacements, poses et retraits, photos.
- Une affiche n'est jamais comptée comme une vente ou une location : les statistiques, les comparaisons et les rapports PDF ne lisent pas ces tables.

**Accès.**
- Seul votre compte peut lire et modifier ces données (règles d'accès de la base).
- Les photos sont dans l'espace privé, sans lien public.

**Cohérence.** La base refuse :
- de retirer plus d'affiches qu'il n'y en a en place ;
- une date dans le futur ;
- un retrait daté avant la première pose.

**Sauvegardes.**
- La sauvegarde de nuit, le test de restauration et la sauvegarde téléchargeable dans les Réglages incluent les affiches et leurs photos.
- Les anciennes sauvegardes restent lisibles.

**Mode client.** L'onglet « Affiches publicitaires » est masqué.

**Encodage.** Il reste exclusivement manuel : aucun import.

## 3. Limites

- **Connexion nécessaire.** Les affiches demandent une connexion : elles ne sont pas gardées hors connexion comme les références. Sans réseau, un message l'indique et rien n'est enregistré.
- **Service d'adresses.** La recherche d'adresses et la position la plus proche utilisent le service ICAR du Service public de Wallonie. S'il ne répond pas, vous pouvez toujours placer la pancarte en touchant la carte.
- **Tests et vidéo.**
  - Pendant les tests, le service d'adresses était simulé avec des adresses fictives.
  - Le service cartographique wallon n'acceptait pas les connexions depuis l'environnement de test : son certificat de sécurité était incomplet. La vidéo est donc tournée sur un fond neutre.
  - À vérifier sur votre iPhone : que le fond de carte et la recherche d'adresses s'affichent normalement.

## 4. Mise en production (après votre accord uniquement)

1. **Base de données.** Appliquer une seule migration, `supabase/migrations/20261229000000_affiches.sql`, au projet Supabase `mypinmap`. Elle ajoute trois tables et ne modifie ni ne supprime aucune donnée existante. Il faut pour cela un jeton d'accès Supabase, que vous recréerez vous-même, puis supprimerez.
2. **Sauvegardes.** Mettre à jour le dossier `backup/` du dépôt privé `mypinmap-sauvegardes`, pour que la sauvegarde de nuit inclue les affiches.
3. **Site.** Republier le site `mypinmap` sur Netlify.
4. **Vérification.** Effectuer uniquement des contrôles non destructifs sur la production, comme pour la V1.0.

Coût : 0 €. Tout reste dans les offres gratuites actuelles.
