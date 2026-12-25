# MyPinMap – Proposition de mise en service réelle

Proposition seulement : rien n'est créé, mis en ligne ni payé sans votre accord.

## Principe

MyPinMap reste une application web privée. Vous l'utilisez dans le navigateur de votre ordinateur et vous l'installez sur l'écran d'accueil de votre iPhone. Rien n'est à installer depuis l'App Store.

Trois services, tous à votre nom et propres à MyPinMap, séparés de Prospect'Immo :

| Rôle | Service | Formule proposée |
|---|---|---|
| Base de données, connexion, photos privées | Supabase (nouveau projet « MyPinMap », serveurs en Europe) | Gratuite |
| Site sécurisé (https) | Netlify (nouveau site « MyPinMap ») | Gratuite |
| Copie de sauvegarde hors Supabase | Backblaze B2 (Europe, copies verrouillées 30 jours) | Pratiquement gratuite |

## Étapes (environ une demi-journée, avec vous)

1. **Comptes.** Vous créez ou confirmez vos comptes Supabase, Netlify et Backblaze, avec la double authentification. Je ne crée aucun compte à votre place.
2. **Base de données.** Je crée le projet Supabase MyPinMap et j'y applique les migrations déjà testées. Puis :
   - les inscriptions publiques sont désactivées ;
   - un seul compte, le vôtre ;
   - l'espace photos est privé ;
   - les règles d'accès sont vérifiées.
3. **Site.** Je publie le site Netlify avec la seule clé publique (`publishable`). Aucune clé secrète n'est envoyée au navigateur.
4. **Sauvegardes.** J'active la sauvegarde quotidienne vers Backblaze, puis je fais une vraie restauration d'essai.
5. **Données.** La base réelle démarre vide et l'encodage reste exclusivement manuel. Les données fictives restent dans l'environnement de test : aucune ne passe dans la base réelle.
6. **Appareils.**
   - Ordinateur : Chrome ou Edge, puis « Installer MyPinMap ».
   - iPhone : Safari, puis Partager, puis « Sur l'écran d'accueil ».
   - Le mot de passe est enregistré dans le trousseau iCloud, ce qui permet de se connecter avec Face ID.
7. **Gel.** Une version stable est figée, avec son point de restauration.

## Vérifications indispensables avant d'encoder vos vrais biens

- Seul votre compte se connecte : une inscription ou un second compte sont refusés.
- Un autre compte ne voit et ne modifie rien : adresses, transactions, notes, photos.
- Les photos ne s'ouvrent pas par un lien direct sans connexion.
- Aucune clé secrète n'est présente dans le site publié.
- Le mode client masque les numéros, les boîtes, les notes, les sources et les photos masquées, sur l'ordinateur et sur l'iPhone.
- La sauvegarde quotidienne fonctionne, et une restauration complète est faite au moins une fois.
- Un rapport PDF est généré depuis l'iPhone et depuis l'ordinateur.
- La recherche d'adresses et le fond de carte de Wallonie fonctionnent depuis l'adresse réelle du site.
- Les 124 tests automatiques sont relancés sur la version publiée.

## Coûts

| Poste | Coût |
|---|---|
| Supabase, formule gratuite (500 Mo de données, 1 Go de photos) | 0 € |
| Netlify, formule gratuite | 0 € |
| Backblaze B2 (10 Go gratuits, puis environ 0,006 € par Go et par mois) | 0 € au départ |
| Nom de domaine personnalisé (facultatif, par exemple carte.immobiliervision.be) | 0 € (sous-domaine d'un domaine existant) à environ 15 € par an |
| **Total de départ** | **0 € par mois** |

**À savoir sur les formules gratuites**
- Un projet Supabase gratuit se met en pause après 7 jours sans aucune utilisation. Il se relance depuis votre tableau de bord, sans perte de données.
- Les photos sont réduites à l'encodage. 1 Go représente plusieurs milliers de photos.
- Si un jour les besoins grandissent, Supabase Pro coûte environ 25 $ par mois (pas de mise en pause, sauvegardes quotidiennes incluses). Ce n'est pas nécessaire au départ. Je vous indiquerais ce coût avant toute décision.

Les tarifs sont à reconfirmer sur les sites officiels le jour de la mise en service.

## Ce que j'attendrai de vous

- Votre accord explicite pour lancer la mise en service.
- La création ou la confirmation de vos trois comptes, avec la double authentification.
- Votre choix d'adresse du site : l'adresse Netlify gratuite, ou un sous-domaine de votre site.
