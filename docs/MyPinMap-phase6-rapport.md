# MyPinMap – Phase 6 : rapport d'estimation PDF

Branche `claude/mypinmap-phase6`, partie de la phase 5 figée (`phase5-figee`). Travail fait uniquement dans l'environnement de test local, avec des données fictives : aucune mise en ligne et aucune dépense.

## Phase 5 figée et vérification demandée

- **Version figée** : branche `claude/mypinmap-phase5-stable`, étiquette `phase5-figee`, et points de restauration de la base et des photos (`phase5-figee.dump`, `phase5-figee-photos.tgz`).
- **Boîtes et identifiants des logements** : la vérification a révélé un manque.
  - Le champ « Boîte ou unité » est un texte libre (par exemple « Appartement 011 » ou « Bte 2 ») et il s'affichait encore en mode client.
  - C'est corrigé : en mode client, seul l'étage reste, s'il est indiqué.
  - Exemples : « Appartement 011 – 2e étage, bte 21 » devient « 2e étage » ; « Bte 2 » et « App. 3B » ne s'affichent plus du tout.
  - Ce filtrage s'applique à la liste, à la fiche, à la comparaison et au rapport.
  - Le mode professionnel affiche toujours le libellé complet.

## Le rapport

**Ouverture.** Le rapport se prépare en mode professionnel, depuis deux endroits :
- « Rapport d'estimation PDF… » dans la liste, dès qu'une adresse ou une commune est recherchée ;
- « Rapport PDF » dans le tableau de comparaison.

**Écran du rapport.** Le formulaire est à gauche et l'aperçu A4 à droite, page par page, identique au PDF. Sur smartphone, deux onglets remplacent les deux colonnes : « Contenu » et « Aperçu ».

| Demande | Réalisation |
|---|---|
| Présentation du bien | L'adresse est reprise de la recherche. Les caractéristiques sont encodées dans le rapport : type, surfaces, chambres, salles de bain, façades, année de construction, état, PEB, jardin, terrasse et parking. S'y ajoute un texte de présentation. Seules les informations remplies apparaissent dans le document. |
| Photos sélectionnées | Jusqu'à 6 photos ajoutées depuis l'appareil, chacune avec sa légende. La première sert de page de garde et l'ordre est modifiable. Ces photos restent sur l'appareil : elles ne sont pas envoyées dans MyPinMap. |
| Carte des références | Elle montre le bien à estimer (étoile jaune), les biens comparés numérotés (noir pour mes transactions, blanc pour le marché) et les autres références de la sélection. |
| Statistiques du marché | Deux encadrés séparés, « Références du marché » et « Mes transactions », avec pour chacun le nombre de références, le prix médian obtenu et le médian au m², et le nombre de références utilisées pour chaque chiffre. La sélection utilisée (rayon, filtres) est indiquée. |
| Comparaison | Les biens cochés « Comparer » (1 à 4) sont repris, mes transactions d'abord, avec l'étiquette « Ma transaction » ou « Référence du marché ». Les numéros correspondent à ceux de la carte. |
| Fourchette d'estimation | Le montant bas et le montant haut sont encodés à la main, avec un commentaire facultatif. Le rapport ne propose aucun chiffre. |
| Observations et recommandations | Deux textes libres. Une ligne qui commence par « - » devient une puce. |
| Date et agence | Date du rapport (modifiable), mention « Établi pour… » et référence du dossier. L'identification de l'agence figure sur chaque page. Elle est reprise de votre charte IMMO VISION (IPI 513.310, adresse, téléphone, site internet), reste modifiable, et un logo peut être ajouté. |
| Choix des sections | 8 cases à cocher. La page de garde et les mentions finales sont toujours incluses. |
| Aperçu et génération | Le PDF reproduit exactement l'aperçu. « Générer le PDF » ouvre la fenêtre d'impression ; il suffit de choisir « Enregistrer au format PDF ». Le fichier est nommé automatiquement, par exemple « Rapport d'estimation – adresse – date ». Le texte reste net, sans service extérieur ni coût. |

**Charte IMMO VISION.** Jaune #fbe134, noir #0c0c0b et blanc, avec les polices Anton (titres) et Exo 2 (textes), reprises de votre outil vidéo IMMO VISION. Ces deux polices sont libres d'utilisation et intégrées à l'application, donc elles fonctionnent hors connexion.

## Règles respectées

- **Confidentialité.** Les règles du mode client s'appliquent toujours aux références du document, même si vous préparez le rapport en mode professionnel :
  - adresses sans numéro, sans boîte ni identifiant de logement ;
  - repères décalés de 90 à 160 m ;
  - distances arrondies ;
  - jamais de notes ni de sources ;
  - jamais de photo masquée en mode client.

  Seul le bien à estimer, celui de votre client, figure à son adresse exacte.
- **Aucune estimation automatique.** La fourchette est vide au départ, et le PDF ne peut pas être généré tant qu'elle n'est pas encodée. Une fourchette incohérente (montant bas supérieur au montant haut) est refusée.
- **Prix demandés et prix obtenus jamais mélangés :**
  - deux lignes distinctes dans la comparaison, le prix d'annonce étant marqué « non comparé » ;
  - aucun écart en % ;
  - les statistiques ne comptent que les prix obtenus ;
  - les locations sont exclues d'une estimation de vente, et inversement.
- **Avant la génération,** l'écran signale ce qui manque : adresse, fourchette, texte vide d'une section cochée, comparaison sans bien.
- **Données de démonstration :** si le document en contient, la page de garde l'indique clairement.
- **Déconnexion :** le brouillon (textes, photos et fourchette) est effacé de l'appareil, mais l'identification de l'agence est gardée.

Le design et les fonctions de MyPinMap sont inchangés. La base de données n'a pas été modifiée.

## Fichiers

- **Nouveaux fichiers** :
  - `public/js/report.js` ;
  - `public/css/report.css` ;
  - `tests/phase6-rapport.mjs` (10 tests).
- **Fichiers adaptés** :
  - `client.js` (boîtes et identifiants, règles du mode client applicables au rapport) ;
  - `results.js`, `compare.js`, `market.js` et `store.js` ;
  - `app.js`, `settings.js`, `sheet.js` ;
  - `index.html` et `scripts/build.mjs` ;
  - `package.json`, pour les deux polices.
- **Exemple de rapport** : `docs/MyPinMap-phase6-exemple-rapport.pdf`, avec des données fictives.

## Résultats des tests

**113 tests sur 113 réussis.**

| Série | Résultat |
|---|---|
| parcours | 5 / 5 |
| sécurité | 16 / 16 |
| application | 3 / 3 |
| phase 1 | 9 / 9 |
| phase 1 – clôture | 6 / 6 |
| migration phase 1 | 10 / 10 |
| phase 2 – sauvegarde | 15 / 15 (*) |
| phase 3 – marché | 14 / 14 |
| phase 4 – comparaison | 14 / 14 |
| phase 5 – mode client | 11 / 11 |
| **Total des tests existants** | **103 / 103** |
| **Nouveaux tests de la phase 6 (rapport)** | **10 / 10** |

(*) Lors de la série complète, le stockage de sauvegarde de test (MinIO), qui fonctionne en local, n'a pas démarré à temps : la série « sauvegarde » n'a donc pas pu commencer. Relancée seule une fois le stockage démarré, elle réussit 15 tests sur 15. Le code de la sauvegarde n'a pas été modifié.

Les nouveaux tests vérifient les points suivants :

1. Mode client : ni numéro de boîte ni identifiant de logement dans la liste, la fiche et la comparaison, et l'étage reste. Le rapport n'est ni proposé ni ouvrable en mode client.
2. Accès depuis la liste et depuis la comparaison, avec l'adresse du bien reprise. Échap ferme le rapport et laisse la comparaison ouverte.
3. Aucune estimation calculée : la fourchette est vide au départ, la génération est bloquée sans elle et une fourchette incohérente est refusée.
4. Choix des sections : l'aperçu suit les cases cochées, la page de garde et les mentions finales restent toujours présentes, et le choix est gardé.
5. Confidentialité de l'aperçu, préparé en mode professionnel : aucun numéro, aucune boîte, aucune note, aucune source, aucune photo masquée ; distances arrondies ; repères décalés de 85 à 165 m ; le bien à estimer est à sa vraie place.
6. Prix : prix demandé et prix obtenu sur des lignes séparées, aucun écart en % ; une annonce à 999 000 € n'entre jamais dans les statistiques ; une location n'est pas reprise dans une estimation de vente ; mes transactions et le marché sont séparés.
7. Génération : impression lancée avec le bon nom de fichier, aucune donnée envoyée au serveur, PDF au format A4 avec autant de pages que l'aperçu, et texte du PDF contrôlé (rien de confidentiel, agence, date, fourchette).
8. Photos : ajout depuis l'appareil, première photo en page de garde, ordre modifiable, 6 au maximum.
9. Smartphone : onglets « Contenu » et « Aperçu », page A4 entière à l'écran, aucun débordement.
10. Déconnexion : le brouillon est effacé et l'identification de l'agence est gardée.

## Captures

| Fichier | Contenu |
|---|---|
| `tests/screenshots/phase6-01-client-sans-boite.png` | Mode client : liste et fiche sans boîte ni identifiant de logement |
| `tests/screenshots/phase6-02-apercu-ordinateur.png` | Formulaire et aperçu A4, sur ordinateur |
| `tests/screenshots/phase6-03-smartphone-contenu.png` | Smartphone, onglet « Contenu » |
| `tests/screenshots/phase6-04-smartphone-apercu.png` | Smartphone, onglet « Aperçu » |

## Limites, à connaître

- Le PDF passe par la fenêtre d'impression du navigateur : choisissez « Enregistrer au format PDF ». Sur iPhone, utilisez Partager, puis Enregistrer dans Fichiers.
- Le brouillon du rapport (textes et photos) reste sur l'appareil où il a été préparé.
- La feuille de route ne change pas.
