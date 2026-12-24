# MyPinMap – Phase 5 : mode présentation client

Branche `claude/mypinmap-phase5`, à partir de la phase 4 figée (`phase4-figee`).
Le travail a été fait uniquement dans l'environnement de test local, avec des données fictives.
Il n'y a eu aucune mise en ligne et aucune dépense.

## Ce qui a été fait

| Demande | Réalisation |
|---|---|
| Bouton facile d'accès | « Mode client » dans la barre du haut, à côté des réglages. Une fois activé, il passe en jaune safran et affiche « Quitter ». Sur smartphone, seul « Quitter » reste visible pour gagner de la place. Le mode reste actif après un rechargement de la page. |
| Notes, sources, informations confidentielles | Les notes privées et la source des références du marché sont masquées, tout comme les mentions internes « À compléter » et « Type à vérifier ». Les adresses exactes de mes références ne sont plus proposées dans la recherche. |
| Numéros d'adresse | La liste, la fiche, le bandeau et le tableau de comparaison ainsi que les titres des repères affichent la rue, le code postal et la localité, sans le numéro. |
| Repères géographiques | Chaque repère est décalé de 90 à 160 m dans une direction propre à chaque adresse. Le décalage reste toujours le même, pour que le repère ne « saute » pas d'un affichage à l'autre. Les distances sont arrondies (« moins de 200 m », « ≈ 500 m », « ≈ 1,3 km »). |
| Masquer certaines photos | Il suffit d'ouvrir une photo en mode professionnel et d'appuyer sur « Masquer en mode client ». La photo reste visible pour moi, avec une étiquette « Masquée en mode client ». En mode client, elle disparaît de la fiche, de la visionneuse, du bandeau et de la comparaison, et si c'était la photo principale, la suivante prend sa place. Le choix est enregistré dans la base de données et conservé lors d'une modification de la fiche ou d'une sauvegarde. |
| Fonctions conservées | La carte, les recherches, le rayon, les filtres, le prix du marché, les biens similaires et la comparaison restent disponibles. |
| Lecture seule | Les boutons « Ajouter un bien », « Modifier », « Nouvelle transaction », « Ajouter un lot », « Archiver » et les réglages sont retirés, et sont aussi bloqués dans le code lui-même. Le test vérifie qu'aucune écriture n'est envoyée au serveur. |
| Sortie volontaire | Appuyer sur « Quitter » ouvre une demande de confirmation : « Revenir au mode professionnel ? ». « Rester en mode client », la touche Échap ou un appui à côté de la fenêtre gardent le mode client. |
| Tableau de comparaison | Les mêmes règles s'appliquent : pas de numéro, pas de note, pas de source, pas de photo masquée, et des distances arrondies. Une mention l'indique sous le tableau. |

Le design, les couleurs et les fonctions existantes sont inchangés. Il n'y a pas de rapport PDF, comme demandé : il est prévu pour la phase suivante.

## Fichiers modifiés

- Base de données : `supabase/migrations/20261228000000_phase5_mode_client.sql`
  - une seule colonne ajoutée, `photos.client_hidden`, qui vaut « visible » par défaut ;
  - les règles d'accès ne changent pas ;
  - la colonne est incluse dans la sauvegarde automatique.
- Nouveau fichier : `public/js/client.js`, qui contient les règles du mode client.
- Fichiers adaptés :
  - `api.js`, `sheet.js`, `map.js`, `results.js`, `search.js` ;
  - `compare.js`, `lightbox.js`, `editor.js`, `settings.js`, `app.js` ;
  - `index.html`, `app.css`.
- Tests : `tests/phase5-mode-client.mjs` (11 tests).

## Résultats des tests : 103 sur 103 réussis

| Série | Résultat |
|---|---|
| parcours | 5 / 5 |
| sécurité | 16 / 16 |
| application | 3 / 3 |
| phase 1 | 9 / 9 |
| phase 1 – clôture | 6 / 6 |
| migration phase 1 | 10 / 10 |
| phase 2 – sauvegarde | 15 / 15 |
| phase 3 – marché | 14 / 14 |
| phase 4 – comparaison | 14 / 14 |
| **Total des tests existants** | **92 / 92** |
| **Nouveaux tests de la phase 5 (mode client)** | **11 / 11** |

Les nouveaux tests vérifient les points suivants :

1. La migration ajoute la colonne, rien n'est masqué au départ, la colonne est lue par la sauvegarde et les règles d'accès sont intactes.
2. Le bouton fonctionne et le mode est gardé après un rechargement.
3. La fiche n'affiche ni notes, ni source, ni mentions internes, ni boutons de modification, et l'adresse n'a pas de numéro.
4. Dans la liste et sur la carte, il n'y a pas de numéro, les distances sont arrondies et les repères sont décalés de 85 à 165 m, toujours de la même façon. La position exacte revient en mode professionnel.
5. Une photo masquée n'apparaît ni dans la fiche, ni dans la visionneuse, ni dans la comparaison. Elle reste visible en mode professionnel et le choix est enregistré dans la base.
6. La comparaison applique les mêmes règles.
7. La carte, la recherche, le prix du marché, les biens similaires et la comparaison restent disponibles.
8. Aucun ajout, aucune modification, aucun archivage, pas d'accès aux réglages et aucune écriture envoyée.
9. La sortie demande une confirmation, et « Rester », Échap ou un appui à côté gardent le mode client.
10. Sur smartphone : le bouton est lisible, la fiche est conforme, l'écran ne déborde pas et la confirmation est lisible.
11. Modifier une fiche en mode professionnel garde le choix « photo masquée ».

## Captures d'écran (`tests/screenshots/`)

| Fichier | Contenu |
|---|---|
| `phase5-01-fiche-client.png` | Fiche en mode client, sur ordinateur |
| `phase5-02-liste-carte-client.png` | Liste et carte : sans numéro, distances arrondies |
| `phase5-03-photo-masquee-pro.png` | Mode professionnel : photo marquée « Masquée en mode client » |
| `phase5-04-comparaison-client.png` | Tableau de comparaison en mode client |
| `phase5-05-confirmation-sortie.png` | Confirmation de sortie |
| `phase5-06-smartphone-pro.png` | Smartphone, mode professionnel avec le bouton « Mode client » |
| `phase5-07-smartphone-fiche-client.png` | Smartphone, fiche en mode client |
| `phase5-08-smartphone-confirmation.png` | Smartphone, confirmation de sortie |

## Points de restauration

- Les points de restauration de la phase 4 figée restent disponibles : base de données et photos.
- Après la série de tests, la base de test a été remise dans l'état de démonstration de la phase 4, puis la migration de la phase 5 a été appliquée. On retrouve les 24 transactions de démonstration et les 17 photos.

## Limites, à connaître

- Le mode client sert à présenter l'écran à un client. Ce n'est pas un second compte : quelqu'un qui connaît l'appareil peut revenir au mode professionnel, avec confirmation.
- Pour un document remis au client, ce sera le rôle du rapport PDF de la phase 6.
- La feuille de route ne change pas.
